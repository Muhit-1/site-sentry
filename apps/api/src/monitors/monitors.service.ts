import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  SLOW_MS,
  type CheckOutcome,
  type CheckRow,
  type MonitorInput,
  type MonitorListItem,
  type MonitorPatch,
  type MonitorView,
  type ResultPoint,
  type ResultRange,
} from '@sitesentry/shared';
import { isIP } from 'node:net';
import { parseTarget, resolveTarget, TargetError, type TargetPolicy } from '../checks/ssrf.js';
import { ENV, type Env } from '../config/env.js';
import type { Monitor } from '../generated/prisma/client.js';
import { LiveService } from '../live/live.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CheckRunner } from './check-runner.service.js';
import { CheckScheduler } from './check-scheduler.service.js';
import { MonitorEvents } from './monitor-events.js';
import { TARGET_POLICY } from './target-policy.js';

const SPARK_POINTS = 12;
const SPARK_BUCKET_MS = 5 * 60 * 1000;

const RANGES: Record<ResultRange, { window: string; bucket: string }> = {
  '1h': { window: '1 hour', bucket: '1 minute' },
  '24h': { window: '24 hours', bucket: '15 minutes' },
  '7d': { window: '7 days', bucket: '1 hour' },
  '30d': { window: '30 days', bucket: '6 hours' },
};

interface UptimeRow {
  monitor_id: string;
  total24: number;
  ok24: number;
  total30: number;
  ok30: number;
}
interface SparkRow {
  monitor_id: string;
  bucket: Date;
  avg_ms: number | null;
}

const percent = (ok: number, total: number): number | null =>
  total === 0 ? null : Math.round((ok / total) * 10000) / 100;

export function toView(m: Monitor, maintenanceUntil: Date | null = null): MonitorView {
  return {
    id: m.id,
    name: m.name,
    url: m.url,
    method: m.method,
    intervalSec: m.intervalSec,
    timeoutMs: m.timeoutMs,
    expectedStatus: m.expectedStatus,
    keyword: m.keyword,
    paused: m.paused,
    state: m.state,
    lastCheckedAt: m.lastCheckedAt?.toISOString() ?? null,
    lastLatencyMs: m.lastLatencyMs,
    lastStatusCode: m.lastStatusCode,
    lastError: m.lastError,
    stateChangedAt: m.stateChangedAt.toISOString(),
    createdAt: m.createdAt.toISOString(),
    sslExpiresAt: m.sslExpiresAt?.toISOString() ?? null,
    sslIssuer: m.sslIssuer,
    domainExpiresAt: m.domainExpiresAt?.toISOString() ?? null,
    maintenanceUntil: maintenanceUntil?.toISOString() ?? null,
  };
}

@Injectable()
export class MonitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: CheckScheduler,
    private readonly runner: CheckRunner,
    private readonly events: MonitorEvents,
    private readonly live: LiveService,
    @Inject(TARGET_POLICY) private readonly policy: TargetPolicy,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(workspaceId: string): Promise<MonitorListItem[]> {
    const monitors = await this.prisma.monitor.findMany({ where: { workspaceId }, orderBy: [{ name: 'asc' }, { createdAt: 'asc' }] });
    return this.withStats(monitors);
  }

  async get(workspaceId: string, id: string): Promise<MonitorListItem> {
    const monitor = await this.find(workspaceId, id);
    const [item] = await this.withStats([monitor]);
    return item!;
  }

  async create(workspaceId: string, input: MonitorInput): Promise<MonitorListItem> {
    await this.assertSaveable(input.url);
    const count = await this.prisma.monitor.count({ where: { workspaceId } });
    if (count >= this.env.MAX_MONITORS_PER_WORKSPACE) {
      throw new BadRequestException({
        statusCode: 400,
        message: `This workspace has reached its limit of ${this.env.MAX_MONITORS_PER_WORKSPACE} monitors. Delete one to add another.`,
      });
    }

    const monitor = await this.prisma.monitor.create({ data: { workspaceId, ...input } });
    await this.scheduler.schedule(monitor);
    this.live.publish(workspaceId, { type: 'monitor.changed', monitorId: monitor.id });
    // Do not make the user wait a whole interval to see the first result.
    void this.runner.checkMonitor(monitor.id).catch(() => undefined);
    return (await this.withStats([monitor]))[0]!;
  }

  async update(workspaceId: string, id: string, patch: MonitorPatch): Promise<MonitorListItem> {
    const current = await this.find(workspaceId, id);
    if (patch.url !== undefined) await this.assertSaveable(patch.url);

    const method = patch.method ?? current.method;
    const keyword = patch.keyword === undefined ? current.keyword : patch.keyword;
    if (keyword && method === 'HEAD') {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Check the highlighted fields and try again.',
        fields: { keyword: 'A HEAD request has no page to search. Use GET to check for a keyword.' },
      });
    }

    const monitor = await this.prisma.monitor.update({ where: { id }, data: patch });
    if (!monitor.paused) await this.scheduler.schedule(monitor);
    this.live.publish(workspaceId, { type: 'monitor.changed', monitorId: id });
    return (await this.withStats([monitor]))[0]!;
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    await this.find(workspaceId, id);
    // check_results has no foreign key (see the schema), so its rows are removed explicitly.
    await this.prisma.$transaction([
      this.prisma.checkResult.deleteMany({ where: { monitorId: id } }),
      this.prisma.monitor.delete({ where: { id } }),
    ]);
    await this.scheduler.unschedule(id);
    this.live.publish(workspaceId, { type: 'monitor.changed', monitorId: id });
  }

  async setPaused(workspaceId: string, id: string, paused: boolean): Promise<MonitorListItem> {
    await this.find(workspaceId, id);
    const monitor = await this.prisma.monitor.update({
      where: { id },
      data: paused
        ? { paused: true, state: 'PAUSED', failCount: 0, successCount: 0, stateChangedAt: new Date() }
        : { paused: false, state: 'UP', failCount: 0, successCount: 0, stateChangedAt: new Date() },
    });
    if (paused) {
      await this.scheduler.unschedule(id);
    } else {
      await this.scheduler.schedule(monitor);
      void this.runner.checkMonitor(id).catch(() => undefined);
    }
    this.events.emitPausedChanged({ monitorId: id, workspaceId, paused });
    this.live.publish(workspaceId, { type: 'monitor.changed', monitorId: id });
    return (await this.withStats([monitor]))[0]!;
  }

  /** Runs a check right now and returns the updated monitor. */
  async checkNow(workspaceId: string, id: string): Promise<MonitorListItem> {
    const monitor = await this.find(workspaceId, id);
    if (monitor.paused) {
      throw new BadRequestException({ statusCode: 400, message: 'This monitor is paused. Resume it to run checks.' });
    }
    await this.runner.checkMonitor(id);
    return this.get(workspaceId, id);
  }

  /** The "Test now" button: runs a check for a form that has not been saved. */
  async test(input: MonitorInput): Promise<CheckOutcome> {
    return this.runner.run({
      url: input.url,
      method: input.method,
      timeoutMs: input.timeoutMs,
      expectedStatus: input.expectedStatus,
      keyword: input.keyword,
    });
  }

  async results(workspaceId: string, id: string, range: ResultRange): Promise<ResultPoint[]> {
    await this.find(workspaceId, id);
    const { window, bucket } = RANGES[range];
    const rows = await this.prisma.$queryRaw<{ bucket: Date; latency: number | null; failed: number; total: number }[]>`
      SELECT time_bucket(${bucket}::interval, time)               AS bucket,
             avg(latency_ms) FILTER (WHERE ok)::float             AS latency,
             (count(*) FILTER (WHERE NOT ok))::int                AS failed,
             count(*)::int                                        AS total
        FROM check_results
       WHERE monitor_id = ${id}::uuid
         AND time > now() - ${window}::interval
       GROUP BY 1
       ORDER BY 1`;
    return rows.map((r) => ({
      t: r.bucket.toISOString(),
      latencyMs: r.latency === null ? null : Math.round(r.latency),
      failed: r.failed,
      total: r.total,
    }));
  }

  async recentChecks(workspaceId: string, id: string, limit: number): Promise<CheckRow[]> {
    await this.find(workspaceId, id);
    const rows = await this.prisma.checkResult.findMany({
      where: { monitorId: id },
      orderBy: { time: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    return rows.map((r) => ({
      time: r.time.toISOString(),
      ok: r.ok,
      statusCode: r.statusCode,
      latencyMs: r.latencyMs,
      error: r.error,
    }));
  }

  // ---- helpers ----------------------------------------------------------------

  /** Finds a monitor in this workspace. Another workspace's monitor looks like it does not exist. */
  private async find(workspaceId: string, id: string): Promise<Monitor> {
    const monitor = await this.prisma.monitor.findFirst({ where: { id, workspaceId } });
    if (!monitor) throw new NotFoundException({ statusCode: 404, message: 'Monitor not found.' });
    return monitor;
  }

  /**
   * Refuses addresses that can never be monitored (wrong scheme, private network). A domain that
   * does not resolve yet is allowed: the monitor will simply show as down until it does.
   */
  private async assertSaveable(url: string): Promise<void> {
    try {
      const target = parseTarget(url, this.policy);
      if (isIP(target.hostname) || !this.policy.allowPrivate) await resolveTarget(target, this.policy);
    } catch (err) {
      if (err instanceof TargetError && err.kind !== 'dns') {
        throw new BadRequestException({
          statusCode: 400,
          message: 'Check the highlighted fields and try again.',
          fields: { url: err.message },
        });
      }
      if (!(err instanceof TargetError)) throw err;
    }
  }

  private async withStats(monitors: Monitor[]): Promise<MonitorListItem[]> {
    if (monitors.length === 0) return [];
    const ids = monitors.map((m) => m.id);

    const [uptime, spark, windows] = await Promise.all([
      this.prisma.$queryRaw<UptimeRow[]>`
        SELECT monitor_id::text,
               (count(*) FILTER (WHERE time > now() - interval '24 hours'))::int            AS total24,
               (count(*) FILTER (WHERE ok AND time > now() - interval '24 hours'))::int     AS ok24,
               count(*)::int                                                                AS total30,
               (count(*) FILTER (WHERE ok))::int                                            AS ok30
          FROM check_results
         WHERE monitor_id = ANY(${ids}::uuid[]) AND time > now() - interval '30 days'
         GROUP BY monitor_id`,
      this.prisma.$queryRaw<SparkRow[]>`
        SELECT monitor_id::text,
               time_bucket('5 minutes', time)       AS bucket,
               avg(latency_ms) FILTER (WHERE ok)::float AS avg_ms
          FROM check_results
         WHERE monitor_id = ANY(${ids}::uuid[]) AND time > now() - interval '1 hour'
         GROUP BY 1, 2`,
      this.prisma.maintenanceWindowMonitor.findMany({
        where: { monitorId: { in: ids }, window: { startsAt: { lte: new Date() }, endsAt: { gt: new Date() } } },
        select: { monitorId: true, window: { select: { endsAt: true } } },
      }),
    ]);
    const maintenanceUntil = new Map<string, Date>();
    for (const w of windows) {
      const known = maintenanceUntil.get(w.monitorId);
      if (!known || w.window.endsAt > known) maintenanceUntil.set(w.monitorId, w.window.endsAt);
    }

    const uptimeById = new Map(uptime.map((u) => [u.monitor_id, u]));
    const sparkById = new Map<string, Map<number, number | null>>();
    for (const row of spark) {
      const slots = sparkById.get(row.monitor_id) ?? new Map<number, number | null>();
      slots.set(row.bucket.getTime(), row.avg_ms === null ? null : Math.round(row.avg_ms));
      sparkById.set(row.monitor_id, slots);
    }

    // The last hour as twelve 5-minute slots, oldest first. A slot with no data stays null.
    const currentBucket = Math.floor(Date.now() / SPARK_BUCKET_MS) * SPARK_BUCKET_MS;
    const slotsFor = (id: string): (number | null)[] => {
      const known = sparkById.get(id);
      return Array.from({ length: SPARK_POINTS }, (_, i) => {
        const start = currentBucket - (SPARK_POINTS - 1 - i) * SPARK_BUCKET_MS;
        return known?.get(start) ?? null;
      });
    };

    return monitors.map((m) => {
      const u = uptimeById.get(m.id);
      return {
        ...toView(m, maintenanceUntil.get(m.id) ?? null),
        uptime24h: u ? percent(u.ok24, u.total24) : null,
        uptime30d: u ? percent(u.ok30, u.total30) : null,
        spark: slotsFor(m.id),
        slow: m.state === 'UP' && m.lastLatencyMs !== null && m.lastLatencyMs >= SLOW_MS,
      };
    });
  }
}
