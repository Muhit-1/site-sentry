import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { maintenancePhase, type MaintenanceInput, type MaintenanceView } from '@sitesentry/shared';
import { LiveService } from '../live/live.service.js';
import { CheckRunner } from '../monitors/check-runner.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const FINISHED_SHOWN_DAYS = 30;

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: CheckRunner,
    private readonly live: LiveService,
  ) {}

  async list(workspaceId: string): Promise<MaintenanceView[]> {
    const rows = await this.prisma.maintenanceWindow.findMany({
      where: { workspaceId, endsAt: { gt: new Date(Date.now() - FINISHED_SHOWN_DAYS * 86_400_000) } },
      orderBy: { startsAt: 'desc' },
      take: 100,
      include: {
        monitors: { include: { monitor: { select: { id: true, name: true } } } },
        createdBy: { select: { name: true, email: true } },
      },
    });
    return rows.map((w) => ({
      id: w.id,
      title: w.title,
      startsAt: w.startsAt.toISOString(),
      endsAt: w.endsAt.toISOString(),
      phase: maintenancePhase(w.startsAt, w.endsAt),
      monitors: w.monitors.map((m) => m.monitor).sort((a, b) => a.name.localeCompare(b.name)),
      createdByName: w.createdBy?.name ?? w.createdBy?.email ?? null,
    }));
  }

  async create(workspaceId: string, userId: string, input: MaintenanceInput): Promise<MaintenanceView> {
    const ids = [...new Set(input.monitorIds)];
    const owned = await this.prisma.monitor.count({ where: { workspaceId, id: { in: ids } } });
    if (owned !== ids.length) {
      throw new BadRequestException({ statusCode: 400, message: 'One of those monitors is not in this workspace.' });
    }
    const window = await this.prisma.maintenanceWindow.create({
      data: {
        workspaceId,
        title: input.title,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        createdById: userId,
        monitors: { create: ids.map((monitorId) => ({ monitorId })) },
      },
    });
    await this.recheck(workspaceId, ids);
    const view = (await this.list(workspaceId)).find((w) => w.id === window.id);
    return view!;
  }

  /** Cancels planned work, or ends it early. */
  async remove(workspaceId: string, id: string): Promise<void> {
    const window = await this.prisma.maintenanceWindow.findFirst({
      where: { id, workspaceId },
      include: { monitors: { select: { monitorId: true } } },
    });
    if (!window) throw new NotFoundException({ statusCode: 404, message: 'Maintenance window not found.' });
    await this.prisma.maintenanceWindow.delete({ where: { id } });
    await this.recheck(workspaceId, window.monitors.map((m) => m.monitorId));
  }

  /** Runs a check now, so a window that starts or ends right away shows on the dashboard at once. */
  private async recheck(workspaceId: string, monitorIds: string[]): Promise<void> {
    const active = await this.prisma.monitor.findMany({ where: { id: { in: monitorIds }, paused: false }, select: { id: true } });
    for (const m of active) {
      void this.runner.checkMonitor(m.id).catch(() => undefined);
      this.live.publish(workspaceId, { type: 'monitor.changed', monitorId: m.id });
    }
  }
}
