import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Health } from '@sitesentry/shared';
import type { Redis } from 'ioredis';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Used by Docker, the deploy pipeline and the outside heartbeat. 503 when a dependency is down. */
  @Get()
  async check(): Promise<Health> {
    const [database, redis] = await Promise.all([this.pingDatabase(), this.pingRedis()]);
    const body: Health = {
      status: database === 'up' && redis === 'up' ? 'ok' : 'degraded',
      version: process.env.npm_package_version ?? '0.0.0',
      uptimeSec: Math.round(process.uptime()),
      checks: { database, redis },
    };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }

  private async pingDatabase(): Promise<'up' | 'down'> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'up';
    } catch {
      return 'down';
    }
  }

  private async pingRedis(): Promise<'up' | 'down'> {
    try {
      return (await this.redis.ping()) === 'PONG' ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }
}
