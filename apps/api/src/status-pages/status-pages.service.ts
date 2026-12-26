import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  MAX_STATUS_PAGES,
  STATUS_HISTORY_DAYS,
  lastUtcDays,
  overallState,
  publicState,
  type NoticeInput,
  type NoticeView,
  type PublicDay,
  type PublicStatusPage,
  type StatusPageInput,
  type StatusPageListItem,
  type StatusPageMonitorsInput,
  type StatusPagePatch,
  type StatusPageView,
} from '@sitesentry/shared';
import type { Redis } from 'ioredis';
import { Prisma, type StatusNotice } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';

/** A public page is rebuilt at most this often, however many people are looking at it. */
const PUBLIC_CACHE_SEC = 15;
const RECENT_INCIDENT_DAYS = 14;
const PUBLIC_NOTICES = 10;

interface DailyRow {
  monitor_id: string;
  day: Date;
  total: number;
  ok: number;
}
interface IncidentDayRow {
  monitor_id: string;
  day: string;
  count: number;
}

const noticeView = (n: StatusNotice): NoticeView => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  createdAt: n.createdAt.toISOString(),
});

const taken = () =>
  new ConflictException({
    statusCode: 409,
    message: 'That address is already taken. Choose another.',
    fields: { slug: 'That address is already taken' },
  });

@Injectable()
export class StatusPagesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async list(workspaceId: string): Promise<StatusPageListItem[]> {
    const pages = await this.prisma.statusPage.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { monitors: true } } },
    });
    return pages.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      published: p.published,
      monitorCount: p._count.monitors,
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  async get(workspaceId: string, id: string): Promise<StatusPageView> {
    const page = await this.prisma.statusPage.findFirst({
      where: { id, workspaceId },
      include: {
        monitors: { orderBy: { position: 'asc' }, include: { monitor: { select: { name: true } } } },
        notices: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!page) throw new NotFoundException({ statusCode: 404, message: 'Status page not found.' });
    return {
      id: page.id,
      slug: page.slug,
      title: page.title,
      description: page.description,
      published: page.published,
      monitors: page.monitors.map((m) => ({ monitorId: m.monitorId, monitorName: m.monitor.name, displayName: m.displayName })),
      notices: page.notices.map(noticeView),
      createdAt: page.createdAt.toISOString(),
      updatedAt: page.updatedAt.toISOString(),
    };
  }

  async create(workspaceId: string, input: StatusPageInput): Promise<StatusPageView> {
    const count = await this.prisma.statusPage.count({ where: { workspaceId } });
    if (count >= MAX_STATUS_PAGES) {
      throw new BadRequestException({
        statusCode: 400,
        message: `A workspace can have up to ${MAX_STATUS_PAGES} status pages. Delete one to add another.`,
      });
    }
    try {
      const page = await this.prisma.statusPage.create({ data: { workspaceId, ...input } });
      return this.get(workspaceId, page.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw taken();
      throw err;
    }
  }

  async update(workspaceId: string, id: string, patch: StatusPagePatch): Promise<StatusPageView> {
    const before = await this.find(workspaceId, id);
    try {
      await this.prisma.statusPage.update({ where: { id }, data: patch });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw taken();
      throw err;
    }
    await this.forget(before.slug);
    return this.get(workspaceId, id);
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    const page = await this.find(workspaceId, id);
    await this.prisma.statusPage.delete({ where: { id } });
    await this.forget(page.slug);
  }

  /** Replaces the monitors the page shows. Every monitor must belong to this workspace. */
  async setMonitors(workspaceId: string, id: string, input: StatusPageMonitorsInput): Promise<StatusPageView> {
    const page = await this.find(workspaceId, id);
    const ids = input.monitors.map((m) => m.monitorId);
    const owned = await this.prisma.monitor.count({ where: { workspaceId, id: { in: ids } } });
    if (owned !== ids.length) {
      throw new BadRequestException({ statusCode: 400, message: 'One of those monitors is not in this workspace.' });
    }
    await this.prisma.$transaction([
      this.prisma.statusPageMonitor.deleteMany({ where: { statusPageId: id } }),
      this.prisma.statusPageMonitor.createMany({
        data: input.monitors.map((m, position) => ({
          statusPageId: id,
          monitorId: m.monitorId,
          position,
          displayName: m.displayName || null,
        })),
      }),
      this.prisma.statusPage.update({ where: { id }, data: { updatedAt: new Date() } }),
    ]);
    await this.forget(page.slug);
    return this.get(workspaceId, id);
  }

  async addNotice(workspaceId: string, id: string, input: NoticeInput): Promise<NoticeView> {
    const page = await this.find(workspaceId, id);
    const notice = await this.prisma.statusNotice.create({ data: { statusPageId: id, ...input } });
    await this.forget(page.slug);
    return noticeView(notice);
  }

  async removeNotice(workspaceId: string, id: string, noticeId: string): Promise<void> {
    const page = await this.find(workspaceId, id);
    const { count } = await this.prisma.statusNotice.deleteMany({ where: { id: noticeId, statusPageId: id } });
    if (count === 0) throw new NotFoundException({ statusCode: 404, message: 'Update not found.' });
    await this.forget(page.slug);
  }

  /**
   * What anyone may see. Only published pages exist here; a draft looks exactly like a page that
   * was never made. Built at most every few seconds and kept in Redis.
   */
  async publicPage(slug: string): Promise<PublicStatusPage> {
    const key = this.cacheKey(slug);
    try {
      const cached = await this.redis.get(key);
      if (cached) return JSON.parse(cached) as PublicStatusPage;
    } catch {
      // Redis down: build it from the database.
    }

    const page = await this.prisma.statusPage.findUnique({
      where: { slug },
      include: {
        monitors: {
          orderBy: { position: 'asc' },
          include: { monitor: { select: { id: true, name: true, state: true, lastCheckedAt: true } } },
        },
        notices: { orderBy: { createdAt: 'desc' }, take: PUBLIC_NOTICES },
      },
    });
    if (!page || !page.published) throw new NotFoundException({ statusCode: 404, message: 'Status page not found.' });

    const ids = page.monitors.map((m) => m.monitorId);
    const nameOf = new Map(page.monitors.map((m) => [m.monitorId, m.displayName || m.monitor.name]));
    const days = lastUtcDays(STATUS_HISTORY_DAYS);
    const since = new Date(`${days[0]}T00:00:00Z`);

    const [daily, incidentDays, recent, windows] =
      ids.length === 0
        ? [[], [], [], []]
        : await Promise.all([
            this.prisma.$queryRaw<DailyRow[]>`
              SELECT monitor_id::text, day, total, ok
                FROM check_daily
               WHERE monitor_id = ANY(${ids}::uuid[]) AND day >= ${since}`,
            this.prisma.$queryRaw<IncidentDayRow[]>`
              SELECT monitor_id::text, to_char(opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
                FROM incidents
               WHERE monitor_id = ANY(${ids}::uuid[]) AND opened_at >= ${since}
               GROUP BY 1, 2`,
            this.prisma.incident.findMany({
              where: { monitorId: { in: ids }, openedAt: { gte: new Date(Date.now() - RECENT_INCIDENT_DAYS * 86_400_000) } },
              orderBy: { openedAt: 'desc' },
              take: 20,
              select: { monitorId: true, openedAt: true, resolvedAt: true },
            }),
            this.prisma.maintenanceWindow.findMany({
              where: {
                monitors: { some: { monitorId: { in: ids } } },
                endsAt: { gt: new Date() },
                startsAt: { lt: new Date(Date.now() + 14 * 86_400_000) },
              },
              orderBy: { startsAt: 'asc' },
              take: 10,
              select: { title: true, startsAt: true, endsAt: true, monitors: { select: { monitorId: true } } },
            }),
          ]);

    const checks = new Map<string, { total: number; ok: number }>();
    for (const row of daily) {
      checks.set(`${row.monitor_id}:${row.day.toISOString().slice(0, 10)}`, { total: row.total, ok: row.ok });
    }
    const outages = new Map(incidentDays.map((r) => [`${r.monitor_id}:${r.day}`, r.count]));

    const components = page.monitors.map(({ monitor, monitorId }) => {
      let total = 0;
      let ok = 0;
      const bars: PublicDay[] = days.map((date) => {
        const c = checks.get(`${monitorId}:${date}`);
        if (c) {
          total += c.total;
          ok += c.ok;
        }
        return {
          date,
          uptime: c && c.total > 0 ? Math.round((c.ok / c.total) * 10000) / 100 : null,
          incidents: outages.get(`${monitorId}:${date}`) ?? 0,
        };
      });
      return {
        name: nameOf.get(monitorId) ?? monitor.name,
        state: publicState(monitor.state, monitor.lastCheckedAt),
        uptime90d: total > 0 ? Math.round((ok / total) * 10000) / 100 : null,
        days: bars,
      };
    });

    const result: PublicStatusPage = {
      title: page.title,
      description: page.description,
      overall: overallState(components.map((c) => c.state)),
      components,
      incidents: recent.map((i) => ({
        name: nameOf.get(i.monitorId) ?? 'Service',
        ongoing: i.resolvedAt === null,
        startedAt: i.openedAt.toISOString(),
        resolvedAt: i.resolvedAt?.toISOString() ?? null,
      })),
      notices: page.notices.map(noticeView),
      maintenance: windows.map((w) => ({
        title: w.title,
        startsAt: w.startsAt.toISOString(),
        endsAt: w.endsAt.toISOString(),
        active: w.startsAt <= new Date(),
        // Only the services this page shows; other monitors in the window stay private.
        services: w.monitors.filter((m) => nameOf.has(m.monitorId)).map((m) => nameOf.get(m.monitorId)!),
      })),
      generatedAt: new Date().toISOString(),
    };

    try {
      await this.redis.set(key, JSON.stringify(result), 'EX', PUBLIC_CACHE_SEC);
    } catch {
      // Not cached this time.
    }
    return result;
  }

  private cacheKey(slug: string): string {
    return `status-page:${slug}`;
  }

  /** Drops the cached public copy so a change shows straight away. */
  private async forget(slug: string): Promise<void> {
    try {
      await this.redis.del(this.cacheKey(slug));
    } catch {
      // It expires by itself within seconds.
    }
  }

  private async find(workspaceId: string, id: string) {
    const page = await this.prisma.statusPage.findFirst({ where: { id, workspaceId } });
    if (!page) throw new NotFoundException({ statusCode: 404, message: 'Status page not found.' });
    return page;
  }
}
