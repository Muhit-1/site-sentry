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

      const step = applyCheck(
        { state: monitor.state, failCount: monitor.failCount, successCount: monitor.successCount },
        outcome.ok,
      );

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
          ...(step.changed ? { stateChangedAt: at } : {}),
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
