import { Inject, Injectable, Logger } from '@nestjs/common';
import { applyCheck, type CheckOutcome } from '@sitesentry/shared';
import { runHttpCheck, type CheckConfig } from '../checks/http-check.js';
import type { TargetPolicy } from '../checks/ssrf.js';
import { LiveService } from '../live/live.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MonitorEvents } from './monitor-events.js';
import { TARGET_POLICY } from './target-policy.js';

@Injectable()
export class CheckRunner {
  private readonly logger = new Logger(CheckRunner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: MonitorEvents,
    private readonly live: LiveService,
    @Inject(TARGET_POLICY) private readonly policy: TargetPolicy,
  ) {}

  /** Runs a check for a configuration that is not saved (the "Test now" button). Stores nothing. */
  run(config: CheckConfig): Promise<CheckOutcome> {
    return runHttpCheck(config, this.policy);
  }

  /**
   * Checks a saved monitor, stores the result and moves its state. Returns null when the monitor was
   * deleted or paused, so a job that fires just after a change does nothing.
   */
  async checkMonitor(monitorId: string): Promise<CheckOutcome | null> {
    const monitor = await this.prisma.monitor.findUnique({ where: { id: monitorId } });
    if (!monitor || monitor.paused) return null;

    const outcome = await runHttpCheck(
      {
        url: monitor.url,
        method: monitor.method,
        timeoutMs: monitor.timeoutMs,
        expectedStatus: monitor.expectedStatus,
        keyword: monitor.keyword,
      },
      this.policy,
    );
    await this.record(monitorId, outcome);
    return outcome;
  }

  private async record(monitorId: string, outcome: CheckOutcome): Promise<void> {
    const at = new Date();

    const changed = await this.prisma.$transaction(async (tx) => {
      // Lock the row so two checks for one monitor can never move its state at the same time.
      await tx.$queryRaw`SELECT id FROM monitors WHERE id = ${monitorId}::uuid FOR UPDATE`;
      const monitor = await tx.monitor.findUnique({ where: { id: monitorId } });
      if (!monitor || monitor.paused) return null; // changed while the check was running

      // During planned maintenance the result is kept, but the state is frozen: no incident, no alert.
      const inMaintenance =
        (await tx.maintenanceWindowMonitor.count({
          where: { monitorId, window: { startsAt: { lte: at }, endsAt: { gt: at } } },
        })) > 0;
      // Coming out of maintenance starts again from a clean slate: UP, or DOWN when an incident from
      // before the window is still open, so that incident can still recover and close.
      const leaving = !inMaintenance && monitor.state === 'MAINTENANCE';
      const stillOpen = leaving && (await tx.incident.count({ where: { monitorId, status: { not: 'RESOLVED' } } })) > 0;
      const step = inMaintenance
        ? { state: 'MAINTENANCE' as const, failCount: 0, successCount: 0, changed: null }
        : applyCheck(
            leaving
              ? { state: stillOpen ? 'DOWN' : 'UP', failCount: 0, successCount: 0 }
              : { state: monitor.state, failCount: monitor.failCount, successCount: monitor.successCount },
            outcome.ok,
          );
      const entered = step.state !== monitor.state && (step.state === 'MAINTENANCE' || monitor.state === 'MAINTENANCE');

      await tx.checkResult.createMany({
        data: [
          {
            time: at,
            monitorId,
            ok: outcome.ok,
            statusCode: outcome.statusCode,
            latencyMs: outcome.latencyMs,
            dnsMs: outcome.dnsMs,
            connectMs: outcome.connectMs,
            tlsMs: outcome.tlsMs,
            error: outcome.error,
          },
        ],
        skipDuplicates: true,
      });
      await tx.monitor.update({
        where: { id: monitorId },
        data: {
          state: step.state,
          failCount: step.failCount,
          successCount: step.successCount,
          lastCheckedAt: at,
          lastLatencyMs: outcome.latencyMs,
          lastStatusCode: outcome.statusCode,
          lastError: outcome.error,
          ...(step.changed || entered ? { stateChangedAt: at } : {}),
          // A renewed certificate moves the date, so the warnings start over.
          ...(outcome.cert
            ? {
                sslExpiresAt: new Date(outcome.cert.expiresAt),
                sslIssuer: outcome.cert.issuer,
                ...(monitor.sslExpiresAt?.toISOString() !== outcome.cert.expiresAt ? { sslWarnStage: null } : {}),
              }
            : {}),
        },
      });

      return { monitor, change: step.changed };
    });
    if (!changed) return;
    this.live.publish(changed.monitor.workspaceId, { type: 'monitor.checked', monitorId });

    if (changed.change) {
      this.logger.log(`Monitor "${changed.monitor.name}" went ${changed.change.from} → ${changed.change.to}`);
      this.events.emitStateChanged({
        monitorId,
        workspaceId: changed.monitor.workspaceId,
        name: changed.monitor.name,
        url: changed.monitor.url,
        from: changed.change.from,
        to: changed.change.to,
        outcome,
        at,
      });
    }
  }
}
