import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasRole, type Role } from '@sitesentry/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthedRequest } from '../auth/auth.guard.js';

export interface WorkspaceContext {
  id: string;
  role: Role;
}

export interface WorkspaceRequest extends AuthedRequest {
  workspace: WorkspaceContext;
}

const MIN_ROLE = 'minRole';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lowest role that may call this route. Without it, any member (even a viewer) may read. */
export const MinRole = (role: Role) => SetMetadata(MIN_ROLE, role);

/**
 * Picks the workspace from the X-Workspace-Id header and checks that the logged-in user belongs to
 * it with a high enough role. Use after AuthGuard. A workspace the user is not in looks exactly
 * like one that does not exist, so ids cannot be probed.
 */
@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WorkspaceRequest>();
    const raw = req.headers['x-workspace-id'];
    const workspaceId = Array.isArray(raw) ? raw[0] : raw;
    if (!workspaceId || !UUID.test(workspaceId)) {
      throw new BadRequestException({ statusCode: 400, message: 'Choose a workspace first.' });
    }

    const membership = await this.prisma.membership.findUnique({
      where: { userId_workspaceId: { userId: req.user.userId, workspaceId } },
      select: { role: true },
    });
    if (!membership) throw new NotFoundException({ statusCode: 404, message: 'Workspace not found.' });

    const minimum = this.reflector.getAllAndOverride<Role | undefined>(MIN_ROLE, [context.getHandler(), context.getClass()]);
    if (minimum && !hasRole(membership.role, minimum)) {
      throw new ForbiddenException({ statusCode: 403, message: 'Your role in this workspace cannot do this.' });
    }

    req.workspace = { id: workspaceId, role: membership.role };
    return true;
  }
}

/** Injects the workspace the request is for. */
export const CurrentWorkspace = createParamDecorator((_data: unknown, ctx: ExecutionContext): WorkspaceContext => {
  return ctx.switchToHttp().getRequest<WorkspaceRequest>().workspace;
});
