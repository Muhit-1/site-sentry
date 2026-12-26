import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  ALERT_ATTEMPTS,
  type AlertChannelInput,
  type AlertChannelPatch,
  type AlertChannelView,
  type AlertDeliveryView,
  type AlertKind,
  type TestAlertResult,
} from '@sitesentry/shared';
import { Queue, Worker } from 'bullmq';
import { bullConnection, QUEUE_PREFIX } from '../common/bull-connection.js';
import { ENV, type Env } from '../config/env.js';
import { Prisma } from '../generated/prisma/client.js';
import { IncidentEvents, type IncidentEvent } from '../incidents/incident-events.js';
import { MailService, type Mail } from '../mail/mail.service.js';
import { incidentOpenedEmail, incidentResolvedEmail, testAlertEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';

const QUEUE = 'alerts';
const RETRY_BACKOFF_MS = 10_000;

const channelInclude = { user: { select: { name: true, email: true, emailVerifiedAt: true } } } satisfies Prisma.AlertChannelInclude;
type ChannelRow = Prisma.AlertChannelGetPayload<{ include: typeof channelInclude }>;

function toChannelView(row: ChannelRow): AlertChannelView {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    enabled: row.enabled,
    userId: row.userId,
    recipientName: row.user?.name ?? null,
    recipientEmail: row.user?.email ?? null,
    recipientVerified: row.user?.emailVerifiedAt != null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class AlertsService implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AlertsService.name);
  private readonly queue: Queue;
  private worker: Worker | null = null;
  private stopListening: (() => void) | null = null;
  /** Fan-outs that are still writing, so tests (and shutdown) can wait for them. */
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly incidentEvents: IncidentEvents,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.queue = new Queue(QUEUE, { connection: bullConnection(env.REDIS_URL), prefix: QUEUE_PREFIX });
    // A Redis outage must not crash the API. Health reports it, and BullMQ reconnects on its own.
    this.queue.on('error', (err) => this.logger.error(`Alert queue error: ${err.message}`));
  }

  onModuleInit(): void {
    this.stopListening = this.incidentEvents.on((event) => {
      const work = this.fanOut(event).catch((err: unknown) => {
        this.logger.error(`Could not queue alerts for incident ${event.incidentId}: ${err instanceof Error ? err.message : String(err)}`);
      });
      this.inFlight.add(work);
      void work.finally(() => this.inFlight.delete(work));
    });
  }

  /** Resolves once every alert that is being queued right now has been written. */
  async settled(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all(this.inFlight);
  }

  onApplicationBootstrap(): void {
    if (!this.env.RUN_WORKER) return;
    this.worker = new Worker(
      QUEUE,
      async (job) => {
        // attemptsMade counts finished tries, so this try is the last when it is one short of the limit.
        await this.deliver(String(job.data.deliveryId), job.attemptsMade + 1 >= ALERT_ATTEMPTS);
      },
      { connection: bullConnection(this.env.REDIS_URL), prefix: QUEUE_PREFIX, concurrency: 5 },
    );
    this.worker.on('error', (err) => this.logger.error(`Alert worker error: ${err.message}`));
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopListening?.();
    await this.settled();
    await this.worker?.close();
    await this.queue.close();
  }

  // ---- turning incidents into deliveries ------------------------------------------------------

  /** Decides who hears about an incident event and queues one delivery for each. */
  async fanOut(event: IncidentEvent): Promise<void> {
    if (event.kind === 'resolved' && event.reason === 'paused') return; // paused monitors are silent

    const kind: AlertKind = event.kind === 'opened' ? 'INCIDENT_OPENED' : 'INCIDENT_RESOLVED';
    let channelIds: string[];

    if (event.kind === 'opened') {
      const channels = await this.prisma.alertChannel.findMany({
        where: { workspaceId: event.workspaceId, enabled: true },
        select: { id: true },
      });
      channelIds = channels.map((c) => c.id);
    } else {
      // Only tell people about the recovery of an outage they were told about.
      const told = await this.prisma.alertDelivery.findMany({
        where: {
          incidentId: event.incidentId,
          kind: 'INCIDENT_OPENED',
          status: { in: ['PENDING', 'SENT'] },
          channel: { enabled: true },
        },
        select: { channelId: true },
      });
      channelIds = told.map((d) => d.channelId);
    }

    for (const channelId of channelIds) {
      const id = await this.createDelivery(channelId, event.incidentId, kind);
      if (id) {
        // The delivery id doubles as the job id, so queueing it twice is harmless.
        await this.queue.add(
          'deliver',
          { deliveryId: id },
          {
            jobId: id,
            attempts: ALERT_ATTEMPTS,
            backoff: { type: 'exponential', delay: RETRY_BACKOFF_MS },
            removeOnComplete: true,
            removeOnFail: 100,
          },
        );
      }
    }
  }

  /** Creates the delivery, or returns null when this channel already has one for this incident and kind. */
  private async createDelivery(channelId: string, incidentId: string, kind: AlertKind): Promise<string | null> {
    try {
      const row = await this.prisma.alertDelivery.create({ data: { channelId, incidentId, kind }, select: { id: true } });
      return row.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null; // the dedupe key
      throw err;
    }
  }

  /**
   * Sends one delivery. Throws when sending failed and there are tries left, so the queue retries it.
   * On the last try the failure is recorded instead, so it shows on the Alerts page.
   */
  async deliver(deliveryId: string, lastAttempt: boolean): Promise<void> {
    const delivery = await this.prisma.alertDelivery.findUnique({
      where: { id: deliveryId },
      include: {
        channel: { include: channelInclude },
        incident: { include: { monitor: { select: { name: true, url: true } } } },
      },
    });
    if (!delivery || delivery.status !== 'PENDING') return; // gone, or already dealt with

    const { channel, incident } = delivery;
    const recipient = channel.user;
    const skip = async (why: string) => {
      await this.prisma.alertDelivery.update({ where: { id: deliveryId }, data: { status: 'SKIPPED', lastError: why } });
    };

    if (!channel.enabled) return skip('This channel was turned off.');
    if (!recipient) return skip('This channel has no recipient.');
    if (!recipient.emailVerifiedAt) return skip('The recipient has not confirmed their email address yet.');

    const base = {
      monitorName: incident.monitor.name,
      monitorUrl: incident.monitor.url,
      incidentUrl: `${this.env.APP_URL}/incidents/${incident.id}`,
      openedAt: incident.openedAt,
    };
    const mail: Mail =
      delivery.kind === 'INCIDENT_OPENED'
        ? incidentOpenedEmail(recipient.email, recipient.name, { ...base, cause: incident.cause ?? 'The check failed.' })
        : incidentResolvedEmail(recipient.email, recipient.name, { ...base, resolvedAt: incident.resolvedAt ?? new Date() });

    try {
      await this.mail.send(mail);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.prisma.alertDelivery.update({
        where: { id: deliveryId },
        data: { attempts: { increment: 1 }, lastError: message, ...(lastAttempt ? { status: 'FAILED' } : {}) },
      });
      this.logger.warn(`Alert ${deliveryId} failed${lastAttempt ? ' for good' : ', will retry'}: ${message}`);
      if (!lastAttempt) throw err;
      return;
    }
    await this.prisma.alertDelivery.update({
      where: { id: deliveryId },
      data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
    });
  }

  // ---- what people ask for --------------------------------------------------------------------

  async listChannels(workspaceId: string): Promise<AlertChannelView[]> {
    const rows = await this.prisma.alertChannel.findMany({
      where: { workspaceId },
      include: channelInclude,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toChannelView);
  }

  async createChannel(workspaceId: string, input: AlertChannelInput): Promise<AlertChannelView> {
    const member = await this.prisma.membership.findUnique({
      where: { userId_workspaceId: { userId: input.userId, workspaceId } },
      select: { userId: true },
    });
    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        message: 'That person is not in this workspace.',
        fields: { userId: 'Choose someone from this workspace' },
      });
    }
    const row = await this.prisma.alertChannel.create({
      data: { workspaceId, userId: input.userId, name: input.name },
      include: channelInclude,
    });
    return toChannelView(row);
  }

  async updateChannel(workspaceId: string, id: string, patch: AlertChannelPatch): Promise<AlertChannelView> {
    await this.findChannel(workspaceId, id);
    const row = await this.prisma.alertChannel.update({ where: { id }, data: patch, include: channelInclude });
    return toChannelView(row);
  }

  async deleteChannel(workspaceId: string, id: string): Promise<void> {
    await this.findChannel(workspaceId, id);
    await this.prisma.alertChannel.delete({ where: { id } });
  }

  /** Sends a real email to the channel's recipient now, so people can see that it works. */
  async sendTest(workspaceId: string, id: string): Promise<TestAlertResult> {
    const channel = await this.findChannel(workspaceId, id);
    if (!channel.user) throw new NotFoundException({ statusCode: 404, message: 'This channel has no recipient.' });
    if (!channel.user.emailVerifiedAt) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'The recipient has not confirmed their email address yet, so nothing can be sent to it.',
      });
    }
    await this.mail.send(testAlertEmail(channel.user.email, channel.user.name, channel.name, `${this.env.APP_URL}/alerts`));
    return { sentTo: channel.user.email };
  }

  async recentDeliveries(workspaceId: string, limit: number): Promise<AlertDeliveryView[]> {
    const rows = await this.prisma.alertDelivery.findMany({
      where: { channel: { workspaceId } },
      include: { channel: { select: { name: true } }, incident: { select: { monitor: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((d) => ({
      id: d.id,
      channelName: d.channel.name,
      kind: d.kind,
      status: d.status,
      attempts: d.attempts,
      lastError: d.lastError,
      incidentId: d.incidentId,
      monitorName: d.incident.monitor.name,
      createdAt: d.createdAt.toISOString(),
      sentAt: d.sentAt?.toISOString() ?? null,
    }));
  }

  private async findChannel(workspaceId: string, id: string): Promise<ChannelRow> {
    const channel = await this.prisma.alertChannel.findFirst({ where: { id, workspaceId }, include: channelInclude });
    if (!channel) throw new NotFoundException({ statusCode: 404, message: 'Alert channel not found.' });
    return channel;
  }
}
