import { Controller, Get, UseGuards } from '@nestjs/common';
import type { MemberView } from '@sitesentry/shared';
import { AuthGuard } from '../auth/auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentWorkspace, WorkspaceGuard, type WorkspaceContext } from './workspace.guard.js';

/** What anyone in a workspace may see about it. */
@Controller('workspace')
@UseGuards(AuthGuard, WorkspaceGuard)
export class WorkspaceController {
  constructor(private readonly prisma: PrismaService) {}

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
}
