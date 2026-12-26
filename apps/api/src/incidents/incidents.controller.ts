import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  incidentCommentSchema,
  incidentListQuerySchema,
  type IncidentCommentInput,
  type IncidentDetail,
  type IncidentEventView,
  type IncidentListItem,
  type IncidentListQuery,
} from '@sitesentry/shared';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { AccessClaims } from '../auth/tokens.service.js';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentWorkspace, MinRole, WorkspaceGuard, type WorkspaceContext } from '../workspace/workspace.guard.js';
import { IncidentsService } from './incidents.service.js';

/** Everyone in a workspace may read. Members and above acknowledge and comment (plan, section 2). */
@Controller('incidents')
@UseGuards(AuthGuard, WorkspaceGuard)
export class IncidentsController {
  constructor(
    private readonly incidents: IncidentsService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get()
  list(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query(new ZodPipe(incidentListQuerySchema)) query: IncidentListQuery,
  ): Promise<IncidentListItem[]> {
    return this.incidents.list(ws.id, query);
  }

  @Get(':id')
  get(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<IncidentDetail> {
    return this.incidents.get(ws.id, id);
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @MinRole('member')
  acknowledge(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<IncidentDetail> {
    return this.incidents.acknowledge(ws.id, id, user.userId);
  }

  @Post(':id/comments')
  @MinRole('member')
  async comment(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(incidentCommentSchema)) body: IncidentCommentInput,
    @CurrentUser() user: AccessClaims,
  ): Promise<IncidentEventView> {
    await this.limiter.hit(`incident-comment:user:${user.userId}`, 30, 60);
    return this.incidents.comment(ws.id, id, user.userId, body.body);
  }
}
