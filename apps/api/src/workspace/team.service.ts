import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  INVITE_TTL_DAYS,
  ROLE_LABEL,
  canInviteAs,
  canManageMember,
  type AssignableRole,
  type InviteAccepted,
  type InviteInput,
  type InvitePreview,
  type InviteView,
  type Role,
} from '@sitesentry/shared';
import { newSecret, sha256 } from '../auth/tokens.service.js';
import { ENV, type Env } from '../config/env.js';
import type { Invite } from '../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { inviteEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { WorkspaceContext } from './workspace.guard.js';

const forbidden = (message: string) => new ForbiddenException({ statusCode: 403, message });

/** Members, roles and invitations of a workspace. */
@Injectable()
export class TeamService {
  private readonly logger = new Logger(TeamService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async rename(ws: WorkspaceContext, name: string): Promise<{ id: string; name: string }> {
    await this.assertNotDemo(ws.id);
    const updated = await this.prisma.workspace.update({ where: { id: ws.id }, data: { name } });
    return { id: updated.id, name: updated.name };
  }

  async setRole(ws: WorkspaceContext, actorId: string, userId: string, role: AssignableRole): Promise<void> {
    if (userId === actorId) throw forbidden('You cannot change your own role.');
    const target = await this.membership(ws.id, userId);
    if (!canManageMember(ws.role, target.role, role)) {
      throw forbidden(ws.role === 'admin' ? 'Only the owner can make or change admins.' : 'Your role in this workspace cannot do this.');
    }
    await this.prisma.membership.update({ where: { userId_workspaceId: { userId, workspaceId: ws.id } }, data: { role } });
  }

  /** Removes someone, or lets anyone but the owner leave. Their alert channels here go with them. */
  async remove(ws: WorkspaceContext, actorId: string, userId: string): Promise<void> {
    const target = await this.membership(ws.id, userId);
    if (userId === actorId) {
      if (target.role === 'owner') throw forbidden('The owner cannot leave their own workspace.');
    } else if (!canManageMember(ws.role, target.role)) {
      throw forbidden(ws.role === 'admin' ? 'Only the owner can remove an admin.' : 'Your role in this workspace cannot do this.');
    }
    await this.prisma.$transaction([
      this.prisma.alertChannel.deleteMany({ where: { workspaceId: ws.id, userId } }),
      this.prisma.membership.delete({ where: { userId_workspaceId: { userId, workspaceId: ws.id } } }),
    ]);
  }

  async listInvites(workspaceId: string): Promise<InviteView[]> {
    const invites = await this.prisma.invite.findMany({
      where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      include: { invitedBy: { select: { name: true, email: true } } },
    });
    return invites.map((i) => this.inviteView(i, i.invitedBy?.name ?? i.invitedBy?.email ?? null));
  }

  /** Sends an invitation by email. A new one to the same address replaces the old link. */
  async invite(ws: WorkspaceContext, actorId: string, input: InviteInput): Promise<InviteView> {
    if (!canInviteAs(ws.role, input.role)) throw forbidden('Only the owner can invite admins.');
    await this.assertNotDemo(ws.id);

    const alreadyIn = await this.prisma.membership.findFirst({
      where: { workspaceId: ws.id, user: { email: input.email } },
      select: { userId: true },
    });
    if (alreadyIn) {
      throw new ConflictException({
        statusCode: 409,
        message: 'That person is already in this workspace.',
        fields: { email: 'Already a member' },
      });
    }

    const [workspace, actor] = await Promise.all([
      this.prisma.workspace.findUniqueOrThrow({ where: { id: ws.id }, select: { name: true } }),
      this.prisma.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true, email: true } }),
    ]);
    const { token, hash } = newSecret();
    const [, invite] = await this.prisma.$transaction([
      this.prisma.invite.deleteMany({ where: { workspaceId: ws.id, email: input.email, acceptedAt: null } }),
      this.prisma.invite.create({
        data: {
          workspaceId: ws.id,
          email: input.email,
          role: input.role,
          tokenHash: hash,
          invitedById: actorId,
          expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
        },
      }),
    ]);

    const inviter = actor.name ?? actor.email;
    try {
      await this.mail.send(
        inviteEmail(input.email, {
          workspaceName: workspace.name,
          invitedByName: inviter,
          role: ROLE_LABEL[input.role].toLowerCase(),
          url: `${this.env.APP_URL}/invite/${token}`,
          days: INVITE_TTL_DAYS,
        }),
      );
    } catch (err) {
      this.logger.error(`Could not send an invitation email: ${(err as Error).message}`);
      await this.prisma.invite.delete({ where: { id: invite.id } });
      throw new BadRequestException({ statusCode: 400, message: 'The invitation email could not be sent. Try again in a minute.' });
    }
    return this.inviteView(invite, inviter);
  }

  async revokeInvite(workspaceId: string, id: string): Promise<void> {
    const { count } = await this.prisma.invite.deleteMany({ where: { id, workspaceId, acceptedAt: null } });
    if (count === 0) throw new NotFoundException({ statusCode: 404, message: 'Invitation not found.' });
  }

  /** What the link shows before anyone logs in. An unknown token is a plain 404. */
  async preview(token: string): Promise<InvitePreview> {
    const invite = await this.findByToken(token);
    return {
      workspaceName: invite.workspace.name,
      invitedByName: invite.invitedBy?.name ?? invite.invitedBy?.email ?? null,
      email: invite.email,
      role: invite.role as AssignableRole,
      problem: invite.acceptedAt ? 'used' : invite.expiresAt <= new Date() ? 'expired' : null,
    };
  }

  /** Joins the workspace. Only the account the invitation was sent to can use it. */
  async accept(token: string, userId: string): Promise<InviteAccepted> {
    const invite = await this.findByToken(token);
    if (invite.acceptedAt) throw new GoneException({ statusCode: 410, message: 'This invitation has already been used.' });
    if (invite.expiresAt <= new Date()) {
      throw new GoneException({ statusCode: 410, message: 'This invitation has expired. Ask for a new one.' });
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    if (user.email !== invite.email) {
      throw forbidden(`This invitation was sent to ${invite.email}. Log in with that address to accept it.`);
    }

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invite.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count !== 1) throw new GoneException({ statusCode: 410, message: 'This invitation has already been used.' });
      await tx.membership.upsert({
        where: { userId_workspaceId: { userId, workspaceId: invite.workspaceId } },
        update: {},
        create: { userId, workspaceId: invite.workspaceId, role: invite.role },
      });
    });
    return { workspaceId: invite.workspaceId };
  }

  private async findByToken(token: string) {
    if (token.length < 20 || token.length > 200) throw new NotFoundException({ statusCode: 404, message: 'Invitation not found.' });
    const invite = await this.prisma.invite.findUnique({
      where: { tokenHash: sha256(token) },
      include: { workspace: { select: { name: true } }, invitedBy: { select: { name: true, email: true } } },
    });
    if (!invite) throw new NotFoundException({ statusCode: 404, message: 'Invitation not found.' });
    return invite;
  }

  private async membership(workspaceId: string, userId: string): Promise<{ role: Role }> {
    const m = await this.prisma.membership.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
      select: { role: true },
    });
    if (!m) throw new NotFoundException({ statusCode: 404, message: 'That person is not in this workspace.' });
    return m;
  }

  private async assertNotDemo(workspaceId: string): Promise<void> {
    const ws = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { isDemo: true } });
    if (ws?.isDemo) throw forbidden('The demo workspace cannot be changed.');
  }

  private inviteView(i: Invite, invitedByName: string | null): InviteView {
    return {
      id: i.id,
      email: i.email,
      role: i.role as AssignableRole,
      invitedByName,
      expiresAt: i.expiresAt.toISOString(),
      createdAt: i.createdAt.toISOString(),
    };
  }
}
