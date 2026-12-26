import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AlertsModule } from './alerts/alerts.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CommonModule } from './common/common.module.js';
import { ConfigModule } from './config/config.module.js';
import { ENV, type Env } from './config/env.js';
import { HealthController } from './health/health.controller.js';
import { LiveModule } from './live/live.module.js';
import { ExpiryModule } from './expiry/expiry.module.js';
import { MailModule } from './mail/mail.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { MonitorsModule } from './monitors/monitors.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { WorkspaceModule } from './workspace/workspace.module.js';
import { RedisModule } from './redis/redis.module.js';
import { StatusPagesModule } from './status-pages/status-pages.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        pinoHttp: {
          level: env.NODE_ENV === 'test' ? 'silent' : 'info',
          // Never log credentials.
          redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
          autoLogging: { ignore: (req) => req.url === '/health' },
          transport:
            env.NODE_ENV === 'development'
              ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } }
              : undefined,
        },
      }),
    }),
    PrismaModule,
    RedisModule,
    CommonModule,
    LiveModule,
    MailModule,
    AuthModule,
    WorkspaceModule,
    MonitorsModule,
    IncidentsModule,
    AlertsModule,
    StatusPagesModule,
    MaintenanceModule,
    ExpiryModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
