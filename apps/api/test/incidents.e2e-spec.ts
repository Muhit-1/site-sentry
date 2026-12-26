import type { IncidentDetail, IncidentListItem, MonitorListItem, Role } from '@sitesentry/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { CheckRunner } from '../src/monitors/check-runner.service.js';
import { as, createTestApp, registerUser, startTargetServer, waitFor, type TargetServer, type TestApp, type TestUser } from './helpers.js';

describe('incidents (integration)', () => {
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
  const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms)); // results are keyed by time

  /** Adds someone to Alice's workspace with the given role and returns a request helper for them. */
  async function teammate(email: string, role: Role) {
    const user = await registerUser(t.app, email, `${email} space`);
    await t.prisma.membership.create({ data: { userId: user.session.user.id, workspaceId: alice.workspaceId, role } });
    return as(t.app, user, alice.workspaceId);
  }

  async function createMonitor(name = 'Shop'): Promise<MonitorListItem> {
    const res = await aliceApi().post('/monitors', { name, url: site.url }).expect(201);
    const id = res.body.id as string;
    await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id } }))?.lastCheckedAt); // the first check
    return res.body;
  }

  /** Runs one check against the test site and waits for the timestamps to differ. */
  async function check(monitorId: string, times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
      await t.app.get(CheckRunner).checkMonitor(monitorId);
      await pause();
    }
  }

  async function incidents(query = ''): Promise<IncidentListItem[]> {
    return (await aliceApi().get(`/incidents${query}`).expect(200)).body;
  }

  /** Takes a monitor down and returns its incident. */
  async function bringDown(monitorId: string): Promise<IncidentListItem> {
    site.setStatus(500);
    await check(monitorId, 3);
    return waitFor(async () => (await incidents('?status=open'))[0]);
  }

  async function detail(id: string): Promise<IncidentDetail> {
    return (await aliceApi().get(`/incidents/${id}`).expect(200)).body;
  }

  describe('opening and closing', () => {
    it('opens one incident when a monitor goes down, and not before', async () => {
      const m = await createMonitor();
      site.setStatus(500);

      await check(m.id, 2);
      await pause(100);
      expect(await incidents()).toEqual([]); // two failures only make it suspect

      await check(m.id);
      const inc = await waitFor(async () => (await incidents())[0]);
      expect(inc).toMatchObject({
        monitorId: m.id,
        monitorName: 'Shop',
        monitorUrl: site.url,
        status: 'OPEN',
        cause: 'The server answered with status 500.',
        acknowledgedAt: null,
        resolvedAt: null,
      });

      const full = await detail(inc.id);
      expect(full.monitorState).toBe('DOWN');
      expect(full.events.map((e) => e.type)).toEqual(['OPENED']);
      expect(full.events[0]!.message).toBe('The server answered with status 500.');
    });

    it('does not open another incident while the monitor stays down', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      await check(m.id, 3);
      await pause(100);
      expect(await incidents()).toHaveLength(1);
    });

    it('closes by itself after two passing checks, and writes how long it lasted', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);

      site.setStatus(200);
      await check(m.id);
      const recovering = await waitFor(async () => {
        const d = await detail(inc.id);
        return d.events.some((e) => e.type === 'RECOVERING') ? d : null;
      });
      expect(recovering.status).toBe('OPEN'); // one passing check is not enough yet

      await check(m.id);
      const done = await waitFor(async () => {
        const d = await detail(inc.id);
        return d.status === 'RESOLVED' ? d : null;
      });
      expect(done.resolvedAt).not.toBeNull();
      expect(done.events.map((e) => e.type)).toEqual(['OPENED', 'RECOVERING', 'RESOLVED']);
      expect(done.events.at(-1)!.message).toMatch(/^The site is back up\. It lasted \d+ s\.$/);
      expect(done.events.at(-1)!.userName).toBeNull(); // the system did it
    });

    it('stays the same incident when the site fails again while recovering', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);

      site.setStatus(200);
      await check(m.id);
      site.setStatus(503);
      await check(m.id);
      await waitFor(async () => (await detail(inc.id)).events.some((e) => e.type === 'FAILING_AGAIN'));

      const d = await detail(inc.id);
      expect(d.status).toBe('OPEN');
      expect(d.events.map((e) => e.type)).toEqual(['OPENED', 'RECOVERING', 'FAILING_AGAIN']);
      expect(d.events.at(-1)!.message).toContain('status 503');
      expect(await incidents()).toHaveLength(1);
    });

    it('keeps the history: a second outage is a second incident', async () => {
      const m = await createMonitor();
      const first = await bringDown(m.id);
      site.setStatus(200);
      await check(m.id, 2);
      await waitFor(async () => (await detail(first.id)).status === 'RESOLVED');

      const second = await bringDown(m.id);
      expect(second.id).not.toBe(first.id);

      expect((await incidents('?status=open')).map((i) => i.id)).toEqual([second.id]);
      expect((await incidents('?status=resolved')).map((i) => i.id)).toEqual([first.id]);
      expect(await incidents('?status=all')).toHaveLength(2);
      expect((await incidents()).map((i) => i.id)).toEqual([second.id, first.id]); // newest first
    });

    it('closes when the monitor is paused, because a paused monitor is silent', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      await aliceApi().post(`/monitors/${m.id}/pause`).expect(200);

      const d = await waitFor(async () => {
        const x = await detail(inc.id);
        return x.status === 'RESOLVED' ? x : null;
      });
      expect(d.events.at(-1)!.message).toMatch(/^The monitor was paused, so this incident was closed\./);
    });

    it('is deleted with its monitor', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      await aliceApi().delete(`/monitors/${m.id}`).expect(204);
      expect(await incidents()).toEqual([]);
      expect(await t.prisma.incidentEvent.count()).toBe(0);
    });

    it('can never have two unresolved incidents for one monitor', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      await expect(
        t.prisma.incident.create({ data: { workspaceId: alice.workspaceId, monitorId: m.id } }),
      ).rejects.toSatisfy((err) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002');
      // ... but a resolved one does not count.
      await t.prisma.incident.create({
        data: { workspaceId: alice.workspaceId, monitorId: m.id, status: 'RESOLVED', resolvedAt: new Date() },
      });
    });

    it('filters by monitor', async () => {
      const a = await createMonitor('A');
      const b = await createMonitor('B');
      await bringDown(a.id);
      await bringDown(b.id);
      expect(await incidents()).toHaveLength(2);
      expect((await incidents(`?monitorId=${a.id}`)).map((i) => i.monitorName)).toEqual(['A']);
      await aliceApi().get('/incidents?monitorId=nope').expect(400);
      await aliceApi().get('/incidents?status=sideways').expect(400);
    });
  });

  describe('acknowledging', () => {
    it('lets a member acknowledge once, and records who', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const carol = await teammate('carol@example.com', 'member');

      const res = await carol.post(`/incidents/${inc.id}/acknowledge`).expect(200);
      expect(res.body).toMatchObject({ status: 'ACKNOWLEDGED', acknowledgedByName: 'carol@example.com' });
      expect(res.body.acknowledgedAt).not.toBeNull();

      // Doing it again changes nothing and adds nothing to the timeline.
      await aliceApi().post(`/incidents/${inc.id}/acknowledge`).expect(200);
      const d = await detail(inc.id);
      expect(d.acknowledgedByName).toBe('carol@example.com');
      expect(d.events.filter((e) => e.type === 'ACKNOWLEDGED')).toHaveLength(1);
      expect(d.events.find((e) => e.type === 'ACKNOWLEDGED')!.userName).toBe('carol@example.com');
    });

    it('keeps an acknowledged incident open until the site is back', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      await aliceApi().post(`/incidents/${inc.id}/acknowledge`).expect(200);
      site.setStatus(200);
      await check(m.id, 2);
      const d = await waitFor(async () => {
        const x = await detail(inc.id);
        return x.status === 'RESOLVED' ? x : null;
      });
      expect(d.acknowledgedAt).not.toBeNull(); // the acknowledgement is kept in the history
    });

    it('refuses to acknowledge an incident that is already resolved', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      site.setStatus(200);
      await check(m.id, 2);
      await waitFor(async () => (await detail(inc.id)).status === 'RESOLVED');
      const res = await aliceApi().post(`/incidents/${inc.id}/acknowledge`).expect(409);
      expect(res.body.message).toBe('This incident is already resolved.');
    });

    it('does not let a viewer acknowledge', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const viewer = await teammate('viewer@example.com', 'viewer');
      await viewer.get(`/incidents/${inc.id}`).expect(200); // may read
      await viewer.post(`/incidents/${inc.id}/acknowledge`).expect(403);
      expect((await detail(inc.id)).status).toBe('OPEN');
    });
  });

  describe('comments', () => {
    it('adds a comment to the timeline for members', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const carol = await teammate('carol@example.com', 'member');

      const res = await carol.post(`/incidents/${inc.id}/comments`, { body: '  Restarting the web server.  ' }).expect(201);
      expect(res.body).toMatchObject({ type: 'COMMENT', message: 'Restarting the web server.', userName: 'carol@example.com' });

      const d = await detail(inc.id);
      expect(d.events.map((e) => e.type)).toEqual(['OPENED', 'COMMENT']);
    });

    it('allows a comment on a resolved incident, for the write-up afterwards', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      site.setStatus(200);
      await check(m.id, 2);
      await waitFor(async () => (await detail(inc.id)).status === 'RESOLVED');
      await aliceApi().post(`/incidents/${inc.id}/comments`, { body: 'Cause: expired certificate.' }).expect(201);
      expect((await detail(inc.id)).events.at(-1)!.message).toBe('Cause: expired certificate.');
    });

    it('rejects empty and oversized comments, and viewers', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const empty = await aliceApi().post(`/incidents/${inc.id}/comments`, { body: '   ' }).expect(400);
      expect(empty.body.fields.body).toBe('Write a comment first');
      const long = await aliceApi().post(`/incidents/${inc.id}/comments`, { body: 'x'.repeat(2001) }).expect(400);
      expect(long.body.fields.body).toMatch(/2000/);

      const viewer = await teammate('viewer@example.com', 'viewer');
      await viewer.post(`/incidents/${inc.id}/comments`, { body: 'hello' }).expect(403);
      expect((await detail(inc.id)).events).toHaveLength(1);
    });

    it('stores comments as plain text, never as markup', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const text = '<img src=x onerror=alert(1)>';
      await aliceApi().post(`/incidents/${inc.id}/comments`, { body: text }).expect(201);
      expect((await detail(inc.id)).events.at(-1)!.message).toBe(text); // the page renders it as text
    });
  });

  describe('isolation between workspaces', () => {
    it('never shows, changes or comments on another workspace\'s incident', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);

      expect((await bobApi().get('/incidents').expect(200)).body).toEqual([]);
      await bobApi().get(`/incidents/${inc.id}`).expect(404);
      await bobApi().post(`/incidents/${inc.id}/acknowledge`).expect(404);
      await bobApi().post(`/incidents/${inc.id}/comments`, { body: 'hi' }).expect(404);
      // Bob cannot reach it by naming Alice's workspace either.
      await as(t.app, bob, alice.workspaceId).get('/incidents').expect(404);

      const d = await detail(inc.id);
      expect(d.status).toBe('OPEN');
      expect(d.events).toHaveLength(1);
    });

    it('needs a login and a workspace', async () => {
      const bare = as(t.app, { token: 'nope' }, alice.workspaceId);
      await bare.get('/incidents').expect(401);
    });
  });
});
