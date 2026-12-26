import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Session } from '@sitesentry/shared';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { AlertsService } from '../src/alerts/alerts.service.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { MailService, type Mail } from '../src/mail/mail.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { REDIS } from '../src/redis/redis.module.js';

export class FakeMail {
  sent: Mail[] = [];
  /** Set to make every send fail, like an SMTP server that is down. */
  failing: Error | null = null;
  async send(mail: Mail): Promise<void> {
    if (this.failing) throw this.failing;
    this.sent.push(mail);
  }
  last(): Mail {
    const mail = this.sent.at(-1);
    if (!mail) throw new Error('No email was sent');
    return mail;
  }
}

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  redis: Redis;
  mail: FakeMail;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Starts the whole API against the test database. `env` overrides settings for this app only, for
 * example ALLOW_PRIVATE_TARGETS=false to test the strict address rules.
 */
export async function createTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }

  const mail = new FakeMail();
  let app: INestApplication;
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  } finally {
    // Settings are read once at startup, so they can be put back straight away.
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  const prisma = app.get(PrismaService);
  const redis = app.get<Redis>(REDIS);

  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!url.pathname.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${url.pathname}": the database name must end in _test`);
  }

  return {
    app,
    prisma,
    redis,
    mail,
    async reset() {
      // Alerts are queued in the background after an incident opens. Let them finish writing first,
      // or the wipe below can deadlock with them.
      await app.get(AlertsService).settled();
      // Wipe every table except the migration history.
      const tables = await prisma.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
      const list = tables.map((t) => `"${t.tablename}"`).join(', ');
      // A check from the previous test may still be writing its result. Postgres then picks one side
      // of the lock cycle as the deadlock victim; if that is this wipe, it is safe to simply run it again.
      for (let attempt = 1; ; attempt++) {
        try {
          await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
          break;
        } catch (err) {
          const deadlock = err instanceof Error && /40P01|deadlock detected/.test(err.message);
          if (!deadlock || attempt >= 5) throw err;
          await new Promise((r) => setTimeout(r, 100 * attempt));
        }
      }
      await redis.flushdb();
      mail.sent = [];
      mail.failing = null;
    },
    async close() {
      await app.close();
    },
  };
}

export interface TestUser {
  email: string;
  token: string;
  workspaceId: string;
  session: Session;
}

/** Signs up a new user (who owns a fresh workspace) and returns their token and workspace. */
export async function registerUser(app: INestApplication, email: string, workspaceName = 'Test Space'): Promise<TestUser> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({ email, password: 'correct-horse-battery', workspaceName })
    .expect(201);
  const session = res.body as Session;
  return { email, token: session.accessToken, workspaceId: session.workspaces[0]!.id, session };
}

/** Request helpers that send the token and the workspace header. */
export function as(app: INestApplication, user: { token: string }, workspaceId: string) {
  const server = app.getHttpServer();
  const headers = { Authorization: `Bearer ${user.token}`, 'X-Workspace-Id': workspaceId };
  return {
    get: (path: string) => request(server).get(`/api/v1${path}`).set(headers),
    post: (path: string, body?: object) => request(server).post(`/api/v1${path}`).set(headers).send(body),
    patch: (path: string, body?: object) => request(server).patch(`/api/v1${path}`).set(headers).send(body),
    put: (path: string, body?: object) => request(server).put(`/api/v1${path}`).set(headers).send(body),
    delete: (path: string) => request(server).delete(`/api/v1${path}`).set(headers),
  };
}

export interface TargetServer {
  url: string;
  /** Change what the site answers with. */
  setStatus(status: number): void;
  close(): Promise<void>;
}

/** A tiny website for monitors to check. Answers 200 until told otherwise. */
export async function startTargetServer(): Promise<TargetServer> {
  let status = 200;
  const server = http.createServer((_req, res) => {
    res.statusCode = status;
    res.end(status === 200 ? 'all good' : 'broken');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    setStatus: (s) => {
      status = s;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Polls until `fn` returns a truthy value, or fails after `timeoutMs`. */
export async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 4000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Timed out waiting for the condition');
    await new Promise((r) => setTimeout(r, 50));
  }
}
