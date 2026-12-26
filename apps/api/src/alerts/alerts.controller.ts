import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  alertChannelInputSchema,
  alertChannelPatchSchema,
  type AlertChannelInput,
  type AlertChannelPatch,
  type AlertChannelView,
  type AlertDeliveryView,
  type TestAlertResult,
} from '@sitesentry/shared';
import { z } from 'zod';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { AccessClaims } from '../auth/tokens.service.js';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentWorkspace, MinRole, WorkspaceGuard, type WorkspaceContext } from '../workspace/workspace.guard.js';
import { AlertsService } from './alerts.service.js';

const limitQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

/** Everyone in a workspace may see its alerts. Admins and owners manage the channels (plan, section 2). */
@Controller('alerts')
@UseGuards(AuthGuard, WorkspaceGuard)
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get('channels')
  list(@CurrentWorkspace() ws: WorkspaceContext): Promise<AlertChannelView[]> {
    return this.alerts.listChannels(ws.id);
  }

  @Post('channels')
  @MinRole('admin')
  create(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Body(new ZodPipe(alertChannelInputSchema)) body: AlertChannelInput,
  ): Promise<AlertChannelView> {
    return this.alerts.createChannel(ws.id, body);
  }

  @Patch('channels/:id')
  @MinRole('admin')
  update(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(alertChannelPatchSchema)) body: AlertChannelPatch,
  ): Promise<AlertChannelView> {
    return this.alerts.updateChannel(ws.id, id, body);
  }

  @Delete('channels/:id')
  @HttpCode(204)
  @MinRole('admin')
  async remove(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.alerts.deleteChannel(ws.id, id);
  }

  @Post('channels/:id/test')
  @HttpCode(200)
  @MinRole('admin')
  async test(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<TestAlertResult> {
    await this.limiter.hit(`alert-test:user:${user.userId}`, 10, 60);
    return this.alerts.sendTest(ws.id, id);
  }

  @Get('deliveries')
  deliveries(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query(new ZodPipe(limitQuery)) query: { limit: number },
  ): Promise<AlertDeliveryView[]> {
    return this.alerts.recentDeliveries(ws.id, query.limit);
  }
}
