import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import {
  inviteInputSchema,
  memberRoleSchema,
  workspacePatchSchema,
  type InviteAccepted,
  type InviteInput,
  type InvitePreview,
  type InviteView,
  type MemberRoleInput,
  type MemberView,
  type WorkspacePatch,
} from '@sitesentry/shared';
import type { Request } from 'express';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { AccessClaims } from '../auth/tokens.service.js';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TeamService } from './team.service.js';
import { CurrentWorkspace, MinRole, WorkspaceGuard, type WorkspaceContext } from './workspace.guard.js';

/** The workspace itself and the people in it. Anyone in it may look. */
@Controller('workspace')
@UseGuards(AuthGuard, WorkspaceGuard)
export class WorkspaceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly team: TeamService,
    private readonly limiter: RateLimiter,
  ) {}

  @Patch()
  @MinRole('admin')
  rename(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Body(new ZodPipe(workspacePatchSchema)) body: WorkspacePatch,
  ): Promise<{ id: string; name: string }> {
    return this.team.rename(ws, body.name);
  }

  /** The people in this workspace, oldest member first. */
  @Get('members')
  async members(@CurrentWorkspace() ws: WorkspaceContext): Promise<MemberView[]> {
    const rows = await this.prisma.membership.findMany({
      where: { workspaceId: ws.id },
      include: { user: { select: { id: true, name: true, email: true, emailVerifiedAt: true } } },
      orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
    });
    return rows.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      emailVerified: m.user.emailVerifiedAt != null,
    }));
  }

  @Patch('members/:userId')
  @HttpCode(204)
  @MinRole('admin')
  setRole(
    @CurrentWorkspace() ws: WorkspaceContext,
    @CurrentUser() user: AccessClaims,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(memberRoleSchema)) body: MemberRoleInput,
  ): Promise<void> {
    return this.team.setRole(ws, user.userId, userId, body.role);
  }

  /** Removes someone. Anyone may remove themselves (leave), except the owner. */
  @Delete('members/:userId')
  @HttpCode(204)
  remove(
    @CurrentWorkspace() ws: WorkspaceContext,
    @CurrentUser() user: AccessClaims,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.team.remove(ws, user.userId, userId);
  }

  @Get('invites')
  @MinRole('admin')
  invites(@CurrentWorkspace() ws: WorkspaceContext): Promise<InviteView[]> {
    return this.team.listInvites(ws.id);
  }

  @Post('invites')
  @MinRole('admin')
  async invite(
    @CurrentWorkspace() ws: WorkspaceContext,
    @CurrentUser() user: AccessClaims,
    @Body(new ZodPipe(inviteInputSchema)) body: InviteInput,
  ): Promise<InviteView> {
    await this.limiter.hit(`invite:workspace:${ws.id}`, 20, 60 * 60);
    return this.team.invite(ws, user.userId, body);
  }

  @Delete('invites/:id')
  @HttpCode(204)
  @MinRole('admin')
  revoke(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.team.revokeInvite(ws.id, id);
  }
}

/** The link in an invitation email. Looking needs no login; accepting does. */
@Controller('invites')
export class InvitesController {
  constructor(
    private readonly team: TeamService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get(':token')
  async preview(@Param('token') token: string, @Req() req: Request): Promise<InvitePreview> {
    await this.limiter.hit(`invite-preview:ip:${req.ip}`, 30, 60 * 15);
    return this.team.preview(token);
  }

  @Post(':token/accept')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async accept(@Param('token') token: string, @CurrentUser() user: AccessClaims): Promise<InviteAccepted> {
    await this.limiter.hit(`invite-accept:user:${user.userId}`, 10, 60 * 15);
    return this.team.accept(token, user.userId);
  }
}
