import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';

export const DEMO_EMAIL = 'demo@example.com';
export const DEMO_WORKSPACE_SLUG = 'demo-shop';

/**
 * Keeps the public read-only demo login in place. The account is a viewer, so it can look at
 * everything and change nothing. The password is public by design and comes from DEMO_PASSWORD.
 */
@Injectable()
export class DemoAccountService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoAccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.DEMO_ENABLED || this.env.DEMO_PASSWORD.length < 8) return;
    try {
      await this.ensure();
    } catch (err) {
      this.logger.error(`Could not prepare the demo account: ${(err as Error).message}`);
    }
  }

  async ensure(): Promise<void> {
    const passwordHash = await this.passwords.hash(this.env.DEMO_PASSWORD);
    const workspace = await this.prisma.workspace.upsert({
      where: { slug: DEMO_WORKSPACE_SLUG },
      update: {},
      create: { name: 'Demo shop (read only)', slug: DEMO_WORKSPACE_SLUG, isDemo: true },
    });
    const existing = await this.prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
    const user = existing
      ? await this.prisma.user.update({ where: { id: existing.id }, data: { passwordHash } })
      : await this.prisma.user.create({
          data: { email: DEMO_EMAIL, name: 'Demo visitor', passwordHash, emailVerifiedAt: new Date() },
        });
    await this.prisma.membership.upsert({
      where: { userId_workspaceId: { userId: user.id, workspaceId: workspace.id } },
      update: { role: 'viewer' },
      create: { userId: user.id, workspaceId: workspace.id, role: 'viewer' },
    });
  }
}
