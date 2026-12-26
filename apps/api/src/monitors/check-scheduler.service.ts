import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CheckRunner } from './check-runner.service.js';

const QUEUE = 'checks';
const PREFIX = 'ss';
const WORKER_CONCURRENCY = 20;

/** BullMQ wants its own connection settings (it needs blocking commands), so parse the URL. */
function connectionFrom(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

/** Spreads monitors across their interval so a thousand checks do not all fire on the same second. */
export function startOffsetMs(monitorId: string, everyMs: number): number {
  const n = createHash('sha1').update(monitorId).digest().readUInt32BE(0);
  return n % everyMs;
}

/** One repeating job per monitor, plus the worker that runs them. */
@Injectable()
export class CheckScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CheckScheduler.name);
  private readonly queue: Queue;
  private worker: Worker | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly runner: CheckRunner,
  ) {
    this.queue = new Queue(QUEUE, { connection: connectionFrom(env.REDIS_URL), prefix: PREFIX });
    // A Redis outage must not crash the API. Health reports it, and BullMQ reconnects on its own.
    this.queue.on('error', (err) => this.logger.error(`Queue error: ${err.message}`));
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.RUN_WORKER) {
      this.worker = new Worker(
        QUEUE,
        async (job) => {
          await this.runner.checkMonitor(String(job.data.monitorId));
        },
        { connection: connectionFrom(this.env.REDIS_URL), prefix: PREFIX, concurrency: WORKER_CONCURRENCY },
      );
      this.worker.on('error', (err) => this.logger.error(`Worker error: ${err.message}`));
      this.worker.on('failed', (job, err) => this.logger.warn(`Check job ${job?.id ?? '?'} failed: ${err.message}`));
    }
    try {
      await this.resync();
    } catch (err) {
      this.logger.error(`Could not rebuild check schedules: ${(err as Error).message}`);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
  }

  /** Creates or updates the repeating check for a monitor. */
  async schedule(monitor: { id: string; intervalSec: number }): Promise<void> {
    const every = monitor.intervalSec * 1000;
    await this.queue.upsertJobScheduler(
      monitor.id,
      { every, offset: startOffsetMs(monitor.id, every) },
      {
        name: 'check',
        data: { monitorId: monitor.id },
        opts: { removeOnComplete: true, removeOnFail: 50, attempts: 1 },
      },
    );
  }

  async unschedule(monitorId: string): Promise<void> {
    await this.queue.removeJobScheduler(monitorId);
  }

  /** Makes the queue match the database: every running monitor scheduled, nothing else. */
  async resync(): Promise<{ scheduled: number; removed: number }> {
    const monitors = await this.prisma.monitor.findMany({
      where: { paused: false },
      select: { id: true, intervalSec: true },
    });
    for (const monitor of monitors) await this.schedule(monitor);

    const wanted = new Set(monitors.map((m) => m.id));
    const existing = await this.queue.getJobSchedulers(0, -1);
    let removed = 0;
    for (const scheduler of existing) {
      const id = scheduler.key ?? scheduler.id;
      if (id && !wanted.has(id)) {
        await this.queue.removeJobScheduler(id);
        removed++;
      }
    }
    return { scheduled: monitors.length, removed };
  }

  /** Ids that currently have a repeating job. Used by tests and health checks. */
  async scheduledIds(): Promise<string[]> {
    const all = await this.queue.getJobSchedulers(0, -1);
    return all.map((s) => s.key ?? s.id ?? '').filter(Boolean);
  }
}
