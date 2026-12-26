import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  monitorInputSchema,
  monitorPatchSchema,
  resultRangeSchema,
  type CheckOutcome,
  type CheckRow,
  type MonitorInput,
  type MonitorListItem,
  type MonitorPatch,
  type ResultPoint,
  type ResultRange,
} from '@sitesentry/shared';
import { z } from 'zod';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { AccessClaims } from '../auth/tokens.service.js';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentWorkspace, MinRole, WorkspaceGuard, type WorkspaceContext } from '../workspace/workspace.guard.js';
import { MonitorsService } from './monitors.service.js';

const rangeQuery = z.object({ range: resultRangeSchema.default('24h') });
const limitQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

/** Everyone in a workspace may read. Admins and owners change things (plan, section 2). */
@Controller('monitors')
@UseGuards(AuthGuard, WorkspaceGuard)
export class MonitorsController {
  constructor(
    private readonly monitors: MonitorsService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get()
  list(@CurrentWorkspace() ws: WorkspaceContext): Promise<MonitorListItem[]> {
    return this.monitors.list(ws.id);
  }

  /** Declared before ':id' so "test" is not read as an id. */
  @Post('test')
  @HttpCode(200)
  @MinRole('admin')
  async test(
    @Body(new ZodPipe(monitorInputSchema)) body: MonitorInput,
    @CurrentUser() user: AccessClaims,
  ): Promise<CheckOutcome> {
    await this.limiter.hit(`monitor-test:user:${user.userId}`, 20, 60);
    return this.monitors.test(body);
  }

  @Post()
  @MinRole('admin')
  create(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Body(new ZodPipe(monitorInputSchema)) body: MonitorInput,
  ): Promise<MonitorListItem> {
    return this.monitors.create(ws.id, body);
  }

  @Get(':id')
  get(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<MonitorListItem> {
    return this.monitors.get(ws.id, id);
  }

  @Patch(':id')
  @MinRole('admin')
  update(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(monitorPatchSchema)) body: MonitorPatch,
  ): Promise<MonitorListItem> {
    return this.monitors.update(ws.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @MinRole('admin')
  async remove(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.monitors.remove(ws.id, id);
  }

  @Post(':id/pause')
  @HttpCode(200)
  @MinRole('admin')
  pause(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<MonitorListItem> {
    return this.monitors.setPaused(ws.id, id, true);
  }

  @Post(':id/resume')
  @HttpCode(200)
  @MinRole('admin')
  resume(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<MonitorListItem> {
    return this.monitors.setPaused(ws.id, id, false);
  }

  @Post(':id/check-now')
  @HttpCode(200)
  @MinRole('admin')
  async checkNow(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<MonitorListItem> {
    await this.limiter.hit(`monitor-check-now:user:${user.userId}`, 20, 60);
    return this.monitors.checkNow(ws.id, id);
  }

  @Get(':id/results')
  results(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(rangeQuery)) query: { range: ResultRange },
  ): Promise<ResultPoint[]> {
    return this.monitors.results(ws.id, id, query.range);
  }

  @Get(':id/checks')
  checks(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(limitQuery)) query: { limit: number },
  ): Promise<CheckRow[]> {
    return this.monitors.recentChecks(ws.id, id, query.limit);
  }
}
