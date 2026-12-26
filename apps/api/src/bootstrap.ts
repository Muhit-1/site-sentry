import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { Express } from 'express';

/** Settings shared by the real server and the integration tests. */
export function configureApp(app: INestApplication): void {
  const http = app.getHttpAdapter().getInstance() as Express;

  // The web app proxies API calls, so the real client address arrives in X-Forwarded-For.
  http.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  http.disable('x-powered-by');

  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
}
