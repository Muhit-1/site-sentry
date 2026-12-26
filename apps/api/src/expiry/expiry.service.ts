import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { daysUntil, describeDaysLeft, expiryStage, registrableDomain } from '@sitesentry/shared';
import type { Redis } from 'ioredis';
import { ENV, type Env } from '../config/env.js';
import { MailService } from '../mail/mail.service.js';
import { expiryWarningEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';

const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_SWEEP_MS = 60 * 1000;
const DOMAIN_RECHECK_MS = 24 * 60 * 60 * 1000;
const DOMAINS_PER_SWEEP = 50;
const LOCK_KEY = 'lock:expiry-sweep';

interface SweepResult {
  domainsLooked: number;
  warningsSent: number;
}

/**
 * Warns before an SSL certificate or a domain registration runs out: 14 days, 7 days and the day
 * before, each warning once. Certificate dates come from the normal HTTPS checks; domain dates are
 * looked up over RDAP about once a day. Runs in the worker every few hours.
 */
@Injectable()
export class ExpiryService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ExpiryService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.RUN_WORKER || this.env.NODE_ENV === 'test') return;
    const run = () => void this.sweepWithLock().catch((err: Error) => this.logger.error(`Expiry sweep failed: ${err.message}`));
    this.timers.push(setTimeout(run, FIRST_SWEEP_MS), setInterval(run, SWEEP_EVERY_MS));
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearTimeout(t);
  }

  /** Only one worker sweeps at a time. */
  private async sweepWithLock(): Promise<void> {
    const got = await this.redis.set(LOCK_KEY, '1', 'EX', 30 * 60, 'NX');
    if (!got) return;
    try {
      const r = await this.sweep();
      if (r.domainsLooked || r.warningsSent) this.logger.log(`Expiry sweep: ${r.domainsLooked} domains looked up, ${r.warningsSent} warnings sent`);
    } finally {
      await this.redis.del(LOCK_KEY);
    }
  }

  async sweep(now = new Date()): Promise<SweepResult> {
    const domainsLooked = await this.refreshDomains(now);
    const warningsSent = await this.sendWarnings(now);
    return { domainsLooked, warningsSent };
  }

  /** Looks up registration dates for monitors not checked in the last day. */
  private async refreshDomains(now: Date): Promise<number> {
    const due = await this.prisma.monitor.findMany({
      where: {
        paused: false,
        OR: [{ domainCheckedAt: null }, { domainCheckedAt: { lt: new Date(now.getTime() - DOMAIN_RECHECK_MS) } }],
      },
      orderBy: { domainCheckedAt: { sort: 'asc', nulls: 'first' } },
      take: DOMAINS_PER_SWEEP,
      select: { id: true, url: true, domainExpiresAt: true },
    });
    const cache = new Map<string, Date | null>();
    let looked = 0;
    for (const m of due) {
      const domain = registrableDomain(new URL(m.url).hostname);
      let expires: Date | null = null;
      if (domain) {
        if (!cache.has(domain)) {
          cache.set(domain, await this.lookupDomain(domain));
          looked++;
        }
        expires = cache.get(domain) ?? null;
      }
      const moved = (expires?.getTime() ?? null) !== (m.domainExpiresAt?.getTime() ?? null);
      await this.prisma.monitor.update({
        where: { id: m.id },
        data: {
          domainCheckedAt: now,
          // Keep the last known date when a lookup fails, rather than forgetting it.
          ...(expires ? { domainExpiresAt: expires } : {}),
          ...(expires && moved ? { domainWarnStage: null } : {}),
        },
      });
    }
    return looked;
  }

  /** The registration's expiry date from RDAP, or null when the registry does not say. */
  async lookupDomain(domain: string): Promise<Date | null> {
    try {
      const res = await fetch(`${this.env.RDAP_URL}${encodeURIComponent(domain)}`, {
        // The public RDAP redirector refuses requests that do not say who they are.
        headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'SiteSentry/1.0 (domain expiry check)' },
        signal: AbortSignal.timeout(10_000),
        redirect: 'follow',
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { events?: { eventAction?: string; eventDate?: string }[] };
      const event = body.events?.find((e) => e.eventAction === 'expiration');
      const date = event?.eventDate ? new Date(event.eventDate) : null;
      return date && !Number.isNaN(date.getTime()) ? date : null;
    } catch {
      return null;
    }
  }

  private async sendWarnings(now: Date): Promise<number> {
    const soon = new Date(now.getTime() + 15 * 86_400_000);
    const monitors = await this.prisma.monitor.findMany({
      where: { paused: false, OR: [{ sslExpiresAt: { lte: soon } }, { domainExpiresAt: { lte: soon } }] },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        url: true,
        sslExpiresAt: true,
        sslWarnStage: true,
        domainExpiresAt: true,
        domainWarnStage: true,
      },
    });

    let sent = 0;
    for (const m of monitors) {
      const host = new URL(m.url).hostname;
      for (const kind of ['ssl', 'domain'] as const) {
        const expiresAt = kind === 'ssl' ? m.sslExpiresAt : m.domainExpiresAt;
        const lastStage = kind === 'ssl' ? m.sslWarnStage : m.domainWarnStage;
        if (!expiresAt) continue;
        const days = daysUntil(expiresAt, now.getTime());
        const stage = expiryStage(days);
        if (stage === null || (lastStage !== null && stage >= lastStage)) continue;

        // Claim the warning first, so two sweeps can never both send it.
        const claimed = await this.prisma.monitor.updateMany({
          where: { id: m.id, ...(kind === 'ssl' ? { sslWarnStage: lastStage } : { domainWarnStage: lastStage }) },
          data: kind === 'ssl' ? { sslWarnStage: stage } : { domainWarnStage: stage },
        });
        if (claimed.count !== 1) continue;
        sent += await this.notify(m.workspaceId, {
          kind,
          monitorName: m.name,
          subject: kind === 'ssl' ? host : (registrableDomain(host) ?? host),
          expiresAt,
          daysLeft: describeDaysLeft(days),
          monitorUrl: `${this.env.APP_URL}/monitors/${m.id}`,
        });
      }
    }
    return sent;
  }

  /** Emails everyone on an enabled channel whose address is confirmed. */
  private async notify(workspaceId: string, d: Parameters<typeof expiryWarningEmail>[2]): Promise<number> {
    const channels = await this.prisma.alertChannel.findMany({
      where: { workspaceId, enabled: true, type: 'EMAIL', user: { emailVerifiedAt: { not: null } } },
      select: { user: { select: { email: true, name: true } } },
    });
    const recipients = new Map(channels.filter((c) => c.user).map((c) => [c.user!.email, c.user!.name]));
    let sent = 0;
    for (const [email, name] of recipients) {
      try {
        await this.mail.send(expiryWarningEmail(email, name, d));
        sent++;
      } catch (err) {
        this.logger.error(`Could not send an expiry warning: ${(err as Error).message}`);
      }
    }
    return sent;
  }
}
