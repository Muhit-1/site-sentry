import { ConflictException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { formatDuration, type IncidentDetail, type IncidentEventView, type IncidentListItem, type IncidentListQuery } from '@sitesentry/shared';
import { Prisma } from '../generated/prisma/client.js';
import { LiveService } from '../live/live.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MonitorEvents, type MonitorPausedChanged, type MonitorStateChanged } from '../monitors/monitor-events.js';
import { IncidentEvents } from './incident-events.js';

/** What is needed to close an incident and to tell others about it. */
interface Unresolved {
  id: string;
  workspaceId: string;
  monitorId: string;
  openedAt: Date;
  monitor: { name: string; url: string };
}

const incidentInclude = {
  monitor: { select: { name: true, url: true, state: true } },
  acknowledgedBy: { select: { name: true, email: true } },
} satisfies Prisma.IncidentInclude;

type IncidentRow = Prisma.IncidentGetPayload<{ include: typeof incidentInclude }>;
type EventRow = Prisma.IncidentEventGetPayload<{ include: { user: { select: { name: true; email: true } } } }>;

/** A person's name as teammates see it: their name, or their email when they never set one. */
const displayName = (user: { name: string | null; email: string } | null): string | null =>
  user ? user.name?.trim() || user.email : null;

function toListItem(row: IncidentRow): IncidentListItem {
  return {
    id: row.id,
    monitorId: row.monitorId,
    monitorName: row.monitor.name,
    monitorUrl: row.monitor.url,
    status: row.status,
    cause: row.cause,
    openedAt: row.openedAt.toISOString(),
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    acknowledgedByName: displayName(row.acknowledgedBy),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}

function toEventView(row: EventRow): IncidentEventView {
  return {
    id: row.id,
    type: row.type,
    message: row.message,
    userName: displayName(row.user),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class IncidentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IncidentsService.name);
  private stop: (() => void)[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: MonitorEvents,
    private readonly announce: IncidentEvents,
    private readonly live: LiveService,
  ) {}

  onModuleInit(): void {
    this.stop = [
      this.events.onStateChanged((e) => this.guard('state change', () => this.onStateChanged(e))),
      this.events.onPausedChanged((e) => this.guard('pause', () => this.onPausedChanged(e))),
    ];
  }

  onModuleDestroy(): void {
    for (const off of this.stop) off();
    this.stop = [];
  }

  /** A listener must never throw into the checker, but a failure should not vanish either. */
  private async guard(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.logger.error(`Could not update incidents after a ${what}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- reacting to monitors -------------------------------------------------------------------

  private async onStateChanged(e: MonitorStateChanged): Promise<void> {
    const open = await this.findUnresolved(e.monitorId);

    if (e.to === 'DOWN') {
      const cause = e.outcome.error ?? (e.outcome.statusCode ? `The server answered with status ${e.outcome.statusCode}.` : 'The check failed.');
      if (!open) {
        await this.open(e, cause);
      } else if (e.from === 'RECOVERING') {
        await this.addEvent(open.id, 'FAILING_AGAIN', `The site failed again: ${cause}`);
      }
      return;
    }

    if (!open) return;

    if (e.to === 'RECOVERING') {
      await this.addEvent(open.id, 'RECOVERING', 'The first check passed again. One more passing check will close this incident.');
    } else if (e.to === 'UP') {
      await this.resolve(open, e.at, 'The site is back up.', 'recovered');
    }
  }

  private async onPausedChanged(e: MonitorPausedChanged): Promise<void> {
    if (!e.paused) return;
    const open = await this.findUnresolved(e.monitorId);
    if (open) await this.resolve(open, new Date(), 'The monitor was paused, so this incident was closed.', 'paused');
  }

  private findUnresolved(monitorId: string): Promise<Unresolved | null> {
    return this.prisma.incident.findFirst({
      where: { monitorId, status: { not: 'RESOLVED' } },
      select: { id: true, workspaceId: true, monitorId: true, openedAt: true, monitor: { select: { name: true, url: true } } },
    });
  }

  private async open(e: MonitorStateChanged, cause: string): Promise<void> {
    try {
      const incident = await this.prisma.incident.create({
        data: {
          workspaceId: e.workspaceId,
          monitorId: e.monitorId,
          cause,
          openedAt: e.at,
          events: { create: { type: 'OPENED', message: cause, createdAt: e.at } },
        },
      });
      this.logger.log(`Incident opened for "${e.name}"`);
      this.live.publish(e.workspaceId, { type: 'incident.changed', incidentId: incident.id, monitorId: e.monitorId });
      this.announce.emit({
        kind: 'opened',
        incidentId: incident.id,
        workspaceId: e.workspaceId,
        monitorId: e.monitorId,
        monitorName: e.name,
        monitorUrl: e.url,
        cause,
        openedAt: e.at,
      });
    } catch (err) {
      // The unique index says this monitor already has an unresolved incident: someone else won the race.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return;
      throw err;
    }
  }

  private async resolve(incident: Unresolved, at: Date, lead: string, reason: 'recovered' | 'paused'): Promise<void> {
    // The status and its timeline entry change together, so nobody ever sees "Resolved" without the
    // entry that explains it. The status in the filter makes closing safe to repeat: only one caller wins.
    const won = await this.prisma.$transaction(async (tx) => {
      const closed = await tx.incident.updateMany({
        where: { id: incident.id, status: { not: 'RESOLVED' } },
        data: { status: 'RESOLVED', resolvedAt: at },
      });
      if (closed.count === 0) return false;
      const lasted = formatDuration(at.getTime() - incident.openedAt.getTime());
      await this.addEvent(incident.id, 'RESOLVED', `${lead} It lasted ${lasted}.`, null, at, tx);
      return true;
    });
    // Announce only after the change is committed, and only from the caller that made it.
    if (won) {
      this.live.publish(incident.workspaceId, { type: 'incident.changed', incidentId: incident.id, monitorId: incident.monitorId });
      this.announce.emit({
        kind: 'resolved',
        incidentId: incident.id,
        workspaceId: incident.workspaceId,
        monitorId: incident.monitorId,
        monitorName: incident.monitor.name,
        monitorUrl: incident.monitor.url,
        openedAt: incident.openedAt,
        resolvedAt: at,
        reason,
      });
    }
  }

  private async addEvent(
    incidentId: string,
    type: IncidentEventView['type'],
    message: string | null,
    userId: string | null = null,
    createdAt?: Date,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<EventRow> {
    return client.incidentEvent.create({
      data: { incidentId, type, message, userId, ...(createdAt ? { createdAt } : {}) },
      include: { user: { select: { name: true, email: true } } },
    });
  }

  // ---- what people ask for --------------------------------------------------------------------

  async list(workspaceId: string, query: IncidentListQuery): Promise<IncidentListItem[]> {
    const rows = await this.prisma.incident.findMany({
      where: {
        workspaceId,
        ...(query.monitorId ? { monitorId: query.monitorId } : {}),
        ...(query.status === 'open' ? { status: { not: 'RESOLVED' } } : query.status === 'resolved' ? { status: 'RESOLVED' } : {}),
      },
      include: incidentInclude,
      orderBy: { openedAt: 'desc' },
      take: query.limit,
    });
    return rows.map(toListItem);
  }

  async get(workspaceId: string, id: string): Promise<IncidentDetail> {
    const row = await this.prisma.incident.findFirst({
      where: { id, workspaceId },
      include: {
        ...incidentInclude,
        events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { user: { select: { name: true, email: true } } } },
      },
    });
    if (!row) throw new NotFoundException({ statusCode: 404, message: 'Incident not found.' });
    return { ...toListItem(row), monitorState: row.monitor.state, events: row.events.map(toEventView) };
  }

  async acknowledge(workspaceId: string, id: string, userId: string): Promise<IncidentDetail> {
    const current = await this.get(workspaceId, id);
    if (current.status === 'RESOLVED') {
      throw new ConflictException({ statusCode: 409, message: 'This incident is already resolved.' });
    }
    if (current.status === 'ACKNOWLEDGED') return current; // someone already did: nothing to add

    await this.prisma.$transaction(async (tx) => {
      const won = await tx.incident.updateMany({
        where: { id, workspaceId, status: 'OPEN' },
        data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedById: userId },
      });
      if (won.count === 1) await this.addEvent(id, 'ACKNOWLEDGED', null, userId, undefined, tx);
    });
    this.live.publish(workspaceId, { type: 'incident.changed', incidentId: id, monitorId: current.monitorId });
    return this.get(workspaceId, id);
  }

  async comment(workspaceId: string, id: string, userId: string, body: string): Promise<IncidentEventView> {
    const incident = await this.get(workspaceId, id); // 404 for an incident in another workspace
    const view = toEventView(await this.addEvent(id, 'COMMENT', body, userId));
    this.live.publish(workspaceId, { type: 'incident.changed', incidentId: id, monitorId: incident.monitorId });
    return view;
  }
}
