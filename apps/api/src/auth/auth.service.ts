import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { LoginInput, PasswordChangeInput, RegisterInput, Session } from '@sitesentry/shared';
import { DEMO_EMAIL } from './demo-account.service.js';
import { ENV, type Env } from '../config/env.js';
import { MailService } from '../mail/mail.service.js';
import { verificationEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { ACCESS_TTL_SEC, REFRESH_TTL_SEC, TokensService, newSecret, sha256 } from './tokens.service.js';

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const REUSE_GRACE_MS = 10_000;

export interface IssuedSession {
  session: Session;
  refreshToken: string;
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'workspace'}-${randomBytes(3).toString('hex')}`;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokensService,
    private readonly mail: MailService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async register(input: RegisterInput): Promise<IssuedSession> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        message: 'An account with this email already exists. Log in instead.',
        fields: { email: 'This email is already registered' },
      });
    }

    const passwordHash = await this.passwords.hash(input.password);
    // The account, its workspace and the first alert channel are created together or not at all.
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email,
          name: input.name ?? null,
          passwordHash,
          memberships: {
            create: {
              role: 'owner',
              workspace: { create: { name: input.workspaceName, slug: slugify(input.workspaceName) } },
            },
          },
        },
        include: { memberships: { select: { workspaceId: true } } },
      });
      // Someone who signs up wants to hear when their site goes down, so alerts start out on.
      await tx.alertChannel.create({
        data: { workspaceId: created.memberships[0]!.workspaceId, userId: created.id, name: 'Email me' },
      });
      return created;
    });

    await this.sendVerification(user.id, user.email, user.name);
    return this.issue(user.id);
  }

  async login(input: LoginInput): Promise<IssuedSession> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const valid = user
      ? await this.passwords.verify(user.passwordHash, input.password)
      : await this.passwords.verifyDummy(input.password);
    if (!user || !valid) {
      throw new UnauthorizedException({ statusCode: 401, message: 'Email or password is incorrect.' });
    }
    return this.issue(user.id);
  }

  /** Swaps a refresh token for a new session. The old token stops working. */
  async refresh(refreshToken: string | undefined): Promise<IssuedSession> {
    if (!refreshToken) throw new UnauthorizedException({ statusCode: 401, message: 'Log in to continue.' });

    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (!stored) throw new UnauthorizedException({ statusCode: 401, message: 'Log in to continue.' });

    if (stored.revokedAt) {
      // Two tabs (or a retry) can present the same token within moments of each other. That is a
      // harmless race, so only reject it. A token replayed later is treated as theft.
      const justRotated = Date.now() - stored.revokedAt.getTime() < REUSE_GRACE_MS;
      if (!justRotated) {
        await this.prisma.refreshToken.updateMany({
          where: { userId: stored.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        this.logger.warn(`Refresh token reuse detected for user ${stored.userId}; all sessions revoked`);
      }
      throw new UnauthorizedException({ statusCode: 401, message: 'Your session has expired. Log in again.' });
    }
    if (stored.expiresAt <= new Date()) {
      throw new UnauthorizedException({ statusCode: 401, message: 'Your session has expired. Log in again.' });
    }

    // Revoke atomically: if two requests race with the same token, only one wins.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw new UnauthorizedException({ statusCode: 401, message: 'Your session has expired. Log in again.' });
    }
    return this.issue(stored.userId);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async verifyEmail(token: string): Promise<void> {
    const stored = await this.prisma.emailVerificationToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!stored || stored.usedAt || stored.expiresAt <= new Date()) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'This confirmation link has expired or was already used. Request a new one.',
      });
    }
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: stored.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException({ statusCode: 401, message: 'Log in to continue.' });
    if (user.emailVerifiedAt) {
      throw new BadRequestException({ statusCode: 400, message: 'Your email is already confirmed.' });
    }
    await this.sendVerification(user.id, user.email, user.name);
  }

  async updateProfile(userId: string, name: string, accessToken: string): Promise<Session> {
    await this.assertNotDemoUser(userId);
    await this.prisma.user.update({ where: { id: userId }, data: { name } });
    return this.buildSession(userId, accessToken);
  }

  /**
   * Changes the password after checking the current one. Every other session is signed out, and
   * this browser gets a fresh one.
   */
  async changePassword(userId: string, input: PasswordChangeInput): Promise<IssuedSession> {
    await this.assertNotDemoUser(userId);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await this.passwords.verify(user.passwordHash, input.currentPassword))) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Your current password is not right.',
        fields: { currentPassword: 'This is not your current password' },
      });
    }
    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return this.issue(userId);
  }

  private async assertNotDemoUser(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (user?.email === DEMO_EMAIL) {
      throw new ForbiddenException({ statusCode: 403, message: 'The demo account cannot be changed.' });
    }
  }

  /** The session for an already-authenticated user (used by GET /auth/me). */
  async current(userId: string, accessToken: string): Promise<Session> {
    return this.buildSession(userId, accessToken);
  }

  private async sendVerification(userId: string, email: string, name: string | null): Promise<void> {
    const { token, hash } = newSecret();
    await this.prisma.emailVerificationToken.create({
      data: { userId, tokenHash: hash, expiresAt: new Date(Date.now() + VERIFY_TTL_MS) },
    });
    const url = `${this.env.APP_URL}/verify-email?token=${token}`;
    try {
      await this.mail.send(verificationEmail(email, name, url));
    } catch (err) {
      // Signing up must not fail because the mail server is down; the user can request a new link.
      this.logger.error(`Could not send verification email: ${(err as Error).message}`);
    }
  }

  private async issue(userId: string): Promise<IssuedSession> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const accessToken = await this.tokens.signAccess({ userId: user.id, email: user.email });
    const refresh = newSecret();
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: refresh.hash,
        expiresAt: new Date(Date.now() + REFRESH_TTL_SEC * 1000),
      },
    });
    // Housekeeping: forget tokens that expired long ago.
    void this.prisma.refreshToken
      .deleteMany({ where: { userId, expiresAt: { lt: new Date(Date.now() - 7 * 86_400_000) } } })
      .catch(() => undefined);
    return { session: await this.buildSession(userId, accessToken), refreshToken: refresh.token };
  }

  private async buildSession(userId: string, accessToken: string): Promise<Session> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: { include: { workspace: true }, orderBy: { createdAt: 'asc' } } },
    });
    return {
      accessToken,
      expiresIn: ACCESS_TTL_SEC,
      user: { id: user.id, email: user.email, name: user.name, emailVerified: user.emailVerifiedAt !== null },
      workspaces: user.memberships.map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        slug: m.workspace.slug,
        role: m.role,
        isDemo: m.workspace.isDemo,
      })),
    };
  }
}
