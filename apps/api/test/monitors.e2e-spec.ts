import type { MonitorListItem } from '@sitesentry/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DemoAccountService } from '../src/auth/demo-account.service.js';
import { CheckRunner } from '../src/monitors/check-runner.service.js';
import { CheckScheduler } from '../src/monitors/check-scheduler.service.js';
import { MonitorEvents, type MonitorStateChanged } from '../src/monitors/monitor-events.js';
import { as, createTestApp, registerUser, startTargetServer, waitFor, type TargetServer, type TestApp, type TestUser } from './helpers.js';

describe('monitors (integration)', () => {
  let t: TestApp;
  let site: TargetServer;
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    site = await startTargetServer();
  });
  afterAll(async () => {
    await site.close();
    await t.close();
  });
  beforeEach(async () => {
    await t.reset();
    site.setStatus(200);
    alice = await registerUser(t.app, 'alice@example.com', 'Alice Co');
    bob = await registerUser(t.app, 'bob@example.com', 'Bob Co');
  });

  const aliceApi = () => as(t.app, alice, alice.workspaceId);
  const bobApi = () => as(t.app, bob, bob.workspaceId);
  const input = (extra: object = {}) => ({ name: 'Shop', url: site.url, ...extra });
  const create = async (extra: object = {}): Promise<MonitorListItem> =>
    (await aliceApi().post('/monitors', input(extra)).expect(201)).body;

  describe('access', () => {
    it('needs a login and a workspace', async () => {
      await request(t.app.getHttpServer()).get('/api/v1/monitors').expect(401);
      await request(t.app.getHttpServer())
        .get('/api/v1/monitors')
        .set('Authorization', `Bearer ${alice.token}`)
        .expect(400);
    });

    it('treats a workspace you are not in like one that does not exist', async () => {
      await as(t.app, alice, bob.workspaceId).get('/monitors').expect(404);
      await as(t.app, alice, '00000000-0000-4000-8000-000000000000').get('/monitors').expect(404);
    });

    it('never lets one workspace see or change another workspace\'s monitors', async () => {
      const mine = await create();

      // Bob's own workspace does not list it ...
      expect((await bobApi().get('/monitors').expect(200)).body).toEqual([]);
      // ... and every direct route says it does not exist.
      await bobApi().get(`/monitors/${mine.id}`).expect(404);
      await bobApi().get(`/monitors/${mine.id}/results?range=1h`).expect(404);
      await bobApi().get(`/monitors/${mine.id}/checks`).expect(404);
      await bobApi().patch(`/monitors/${mine.id}`, { name: 'Hacked' }).expect(404);
      await bobApi().post(`/monitors/${mine.id}/pause`).expect(404);
      await bobApi().post(`/monitors/${mine.id}/check-now`).expect(404);
      await bobApi().delete(`/monitors/${mine.id}`).expect(404);

      const still = (await aliceApi().get(`/monitors/${mine.id}`).expect(200)).body;
      expect(still.name).toBe('Shop');
    });

    it('lets everyone in the workspace read, but only admins and owners change things', async () => {
      const mine = await create();
      await t.app.get(DemoAccountService).ensure();
      const demo = await registerUser(t.app, 'carol@example.com', 'Carol Co');

      // Give Carol a viewer seat, then a member seat, in Alice's workspace.
      for (const role of ['viewer', 'member', 'admin'] as const) {
        await t.prisma.membership.upsert({
          where: { userId_workspaceId: { userId: demo.session.user.id, workspaceId: alice.workspaceId } },
          update: { role },
          create: { userId: demo.session.user.id, workspaceId: alice.workspaceId, role },
        });
        const api = as(t.app, demo, alice.workspaceId);

        await api.get('/monitors').expect(200);
        await api.get(`/monitors/${mine.id}`).expect(200);

        const allowed = role === 'admin';
        await api.post('/monitors', input()).expect(allowed ? 201 : 403);
        await api.patch(`/monitors/${mine.id}`, { name: 'Renamed' }).expect(allowed ? 200 : 403);
        await api.post('/monitors/test', input()).expect(allowed ? 200 : 403);
        await api.post(`/monitors/${mine.id}/pause`).expect(allowed ? 200 : 403);
        if (allowed) await api.post(`/monitors/${mine.id}/resume`).expect(200);
      }
    });

    it('keeps the public demo login read only', async () => {
      await t.app.get(DemoAccountService).ensure();
      const login = await request(t.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'demo@example.com', password: 'demo-pass-1234' })
        .expect(200);
      const demo = { token: login.body.accessToken };
      const wsId = login.body.workspaces[0].id;
      await as(t.app, demo, wsId).get('/monitors').expect(200);
      await as(t.app, demo, wsId).post('/monitors', input()).expect(403);
    });
  });

  describe('create, read, update, delete', () => {
    it('creates a monitor with sensible defaults, schedules it and runs a first check', async () => {
      const created = await create();
      expect(created).toMatchObject({
        name: 'Shop',
        url: site.url,
        method: 'GET',
        intervalSec: 60,
        timeoutMs: 10000,
        expectedStatus: null,
        keyword: null,
        paused: false,
        state: 'UP',
      });

      expect(await t.app.get(CheckScheduler).scheduledIds()).toContain(created.id);

      const checked = await waitFor(async () => {
        const m = (await aliceApi().get(`/monitors/${created.id}`)).body as MonitorListItem;
        return m.lastCheckedAt ? m : null;
      });
      expect(checked).toMatchObject({ lastStatusCode: 200, lastError: null, state: 'UP', uptime24h: 100 });
    });

    it('lists only this workspace\'s monitors, sorted by name', async () => {
      await create({ name: 'Zeta' });
      await create({ name: 'Alpha' });
      await bobApi().post('/monitors', input({ name: 'Bob only' })).expect(201);
      const list = (await aliceApi().get('/monitors').expect(200)).body as MonitorListItem[];
      expect(list.map((m) => m.name)).toEqual(['Alpha', 'Zeta']);
    });

    it('returns a message for each invalid field', async () => {
      const res = await aliceApi()
        .post('/monitors', { name: '', url: 'not a url', intervalSec: 10, timeoutMs: 50 })
        .expect(400);
      expect(Object.keys(res.body.fields).sort()).toEqual(['intervalSec', 'name', 'timeoutMs', 'url']);
    });

    it('updates a monitor and moves its schedule', async () => {
      const m = await create();
      const res = await aliceApi().patch(`/monitors/${m.id}`, { name: 'Shop (EU)', intervalSec: 300 }).expect(200);
      expect(res.body).toMatchObject({ name: 'Shop (EU)', intervalSec: 300 });
      expect(await t.app.get(CheckScheduler).scheduledIds()).toContain(m.id);
    });

    it('refuses a keyword on a HEAD request', async () => {
      const m = await create();
      const res = await aliceApi().patch(`/monitors/${m.id}`, { method: 'HEAD', keyword: 'x' }).expect(400);
      expect(res.body.fields.keyword).toBeDefined();
    });

    it('deletes a monitor, its results and its schedule', async () => {
      const m = await create();
      await t.app.get(CheckRunner).checkMonitor(m.id);
      await aliceApi().delete(`/monitors/${m.id}`).expect(204);

      await aliceApi().get(`/monitors/${m.id}`).expect(404);
      expect(await t.app.get(CheckScheduler).scheduledIds()).not.toContain(m.id);
      expect(await t.prisma.checkResult.count({ where: { monitorId: m.id } })).toBe(0);
    });

    it('stops at the workspace limit', async () => {
      const small = await createTestApp({ MAX_MONITORS_PER_WORKSPACE: '2' });
      try {
        const u = await registerUser(small.app, 'limit@example.com');
        const api = as(small.app, u, u.workspaceId);
        await api.post('/monitors', input()).expect(201);
        await api.post('/monitors', input()).expect(201);
        const res = await api.post('/monitors', input()).expect(400);
        expect(res.body.message).toMatch(/limit of 2 monitors/);
      } finally {
        await small.close();
      }
    });
  });

  describe('pause and resume', () => {
    it('pausing stops the schedule and checks; resuming brings both back', async () => {
      const m = await create();
      const scheduler = t.app.get(CheckScheduler);

      const paused = (await aliceApi().post(`/monitors/${m.id}/pause`).expect(200)).body;
      expect(paused).toMatchObject({ paused: true, state: 'PAUSED' });
      expect(await scheduler.scheduledIds()).not.toContain(m.id);

      // A check that fires after pausing does nothing.
      expect(await t.app.get(CheckRunner).checkMonitor(m.id)).toBeNull();
      await aliceApi().post(`/monitors/${m.id}/check-now`).expect(400);

      const resumed = (await aliceApi().post(`/monitors/${m.id}/resume`).expect(200)).body;
      expect(resumed).toMatchObject({ paused: false, state: 'UP' });
      expect(await scheduler.scheduledIds()).toContain(m.id);
    });
  });

  describe('checking and state', () => {
    it('goes DOWN after three failures and UP again after two successes, announcing each change', async () => {
      const m = await create();
      await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: m.id } }))?.lastCheckedAt);
      const runner = t.app.get(CheckRunner);
      const seen: MonitorStateChanged[] = [];
      t.app.get(MonitorEvents).onStateChanged((e) => {
        seen.push(e);
      });
      const state = async () => (await t.prisma.monitor.findUniqueOrThrow({ where: { id: m.id } })).state;
      const tick = async () => {
        await runner.checkMonitor(m.id);
        await new Promise((r) => setTimeout(r, 5)); // results are keyed by time, keep them apart
      };

      site.setStatus(500);
      await tick();
      expect(await state()).toBe('SUSPECT');
      await tick();
      expect(await state()).toBe('SUSPECT');
      await tick();
      expect(await state()).toBe('DOWN');

      site.setStatus(200);
      await tick();
      expect(await state()).toBe('RECOVERING');
      await tick();
      expect(await state()).toBe('UP');

      expect(seen.map((e) => `${e.from}>${e.to}`)).toEqual([
        'UP>SUSPECT',
        'SUSPECT>DOWN',
        'DOWN>RECOVERING',
        'RECOVERING>UP',
      ]);
      const down = seen.find((e) => e.to === 'DOWN')!;
      expect(down).toMatchObject({ monitorId: m.id, workspaceId: alice.workspaceId, name: 'Shop' });
      expect(down.outcome).toMatchObject({ ok: false, statusCode: 500 });
    });

    it('a single blip does not open anything', async () => {
      const m = await create();
      await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: m.id } }))?.lastCheckedAt);
      const runner = t.app.get(CheckRunner);
      site.setStatus(500);
      await runner.checkMonitor(m.id);
      site.setStatus(200);
      await new Promise((r) => setTimeout(r, 5));
      await runner.checkMonitor(m.id);
      expect((await t.prisma.monitor.findUniqueOrThrow({ where: { id: m.id } })).state).toBe('UP');
    });

    it('stores every result and reports uptime, history and the sparkline', async () => {
      const m = await create();
      await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: m.id } }))?.lastCheckedAt);
      const runner = t.app.get(CheckRunner);
      site.setStatus(500);
      await new Promise((r) => setTimeout(r, 5));
      await runner.checkMonitor(m.id);
      site.setStatus(200);
      await new Promise((r) => setTimeout(r, 5));
      await runner.checkMonitor(m.id);

      const detail = (await aliceApi().get(`/monitors/${m.id}`).expect(200)).body as MonitorListItem;
      // 3 checks: the one made on creation (ok), one failure, one success.
      expect(detail.uptime24h).toBeCloseTo(66.67, 1);
      expect(detail.uptime30d).toBeCloseTo(66.67, 1);
      expect(detail.spark).toHaveLength(12);
      expect(detail.spark.at(-1)).not.toBeNull();

      const checks = (await aliceApi().get(`/monitors/${m.id}/checks?limit=10`).expect(200)).body;
      expect(checks).toHaveLength(3);
      expect(checks.map((c: { ok: boolean }) => c.ok)).toEqual([true, false, true]); // newest first
      expect(checks[1]).toMatchObject({ statusCode: 500, error: expect.stringContaining('500') });

      for (const range of ['1h', '24h', '7d', '30d']) {
        const points = (await aliceApi().get(`/monitors/${m.id}/results?range=${range}`).expect(200)).body;
        expect(points.length).toBeGreaterThan(0);
        const total = points.reduce((n: number, p: { total: number }) => n + p.total, 0);
        expect(total).toBe(3);
      }
      await aliceApi().get(`/monitors/${m.id}/results?range=1y`).expect(400);
    });

    it('check-now runs a check and returns the updated monitor', async () => {
      const m = await create();
      await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: m.id } }))?.lastCheckedAt);
      site.setStatus(503);
      const res = await aliceApi().post(`/monitors/${m.id}/check-now`).expect(200);
      expect(res.body).toMatchObject({ lastStatusCode: 503, state: 'SUSPECT' });
    });

    it('records a monitor whose site is unreachable as a failed check, not a crash', async () => {
      const m = (await aliceApi().post('/monitors', input({ url: 'http://127.0.0.1:1/' })).expect(201)).body;
      const checked = await waitFor(async () => {
        const row = await t.prisma.monitor.findUnique({ where: { id: m.id } });
        return row?.lastCheckedAt ? row : null;
      });
      expect(checked).toMatchObject({ state: 'SUSPECT', lastError: 'The server refused the connection.' });
    });
  });

  describe('test now', () => {
    it('checks an address without saving anything', async () => {
      const ok = (await aliceApi().post('/monitors/test', input()).expect(200)).body;
      expect(ok).toMatchObject({ ok: true, statusCode: 200, error: null });
      site.setStatus(500);
      const bad = (await aliceApi().post('/monitors/test', input()).expect(200)).body;
      expect(bad).toMatchObject({ ok: false, statusCode: 500 });
      expect(await t.prisma.monitor.count()).toBe(0);
      expect(await t.prisma.checkResult.count()).toBe(0);
    });

    it('is rate limited per user', async () => {
      for (let i = 0; i < 20; i++) await aliceApi().post('/monitors/test', input()).expect(200);
      await aliceApi().post('/monitors/test', input()).expect(429);
      // Another user is not affected.
      await bobApi().post('/monitors/test', input()).expect(200);
    });
  });

  describe('the schedule', () => {
    it('rebuilds missing schedules from the database and drops stale ones', async () => {
      const a = await create({ name: 'A' });
      const b = await create({ name: 'B' });
      const scheduler = t.app.get(CheckScheduler);

      // Simulate a Redis wipe plus a leftover from a monitor that no longer exists.
      await t.redis.flushdb();
      await scheduler.schedule({ id: '11111111-1111-4111-8111-111111111111', intervalSec: 60 });
      expect(await scheduler.scheduledIds()).toEqual(['11111111-1111-4111-8111-111111111111']);

      const result = await scheduler.resync();
      expect(result).toEqual({ scheduled: 2, removed: 1 });
      expect((await scheduler.scheduledIds()).sort()).toEqual([a.id, b.id].sort());
    });
  });

  describe('private addresses', () => {
    it('refuses to save or test a private address when private targets are not allowed', async () => {
      const strict = await createTestApp({ ALLOW_PRIVATE_TARGETS: 'false' });
      try {
        const u = await registerUser(strict.app, 'strict@example.com');
        const api = as(strict.app, u, u.workspaceId);

        for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://10.0.0.5/']) {
          const res = await api.post('/monitors', { name: 'Evil', url }).expect(400);
          expect(res.body.fields.url).toMatch(/private network/);
        }
        const port = await api.post('/monitors', { name: 'Redis', url: 'http://example.com:6379/' }).expect(400);
        expect(port.body.fields.url).toMatch(/ports 80 and 443/);

        // The test button reports the same refusal as a failed check and never connects.
        const test = (await api.post('/monitors/test', { name: 'Evil', url: 'http://127.0.0.1/' }).expect(200)).body;
        expect(test).toMatchObject({ ok: false });
        expect(test.error).toMatch(/private network/);

        expect(await strict.prisma.monitor.count()).toBe(0);
      } finally {
        await strict.close();
      }
    });
  });
});
