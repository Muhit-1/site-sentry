import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MaintenanceView, MonitorListItem, PublicStatusPage, Role } from '@sitesentry/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExpiryService } from '../src/expiry/expiry.service.js';
import { CheckRunner } from '../src/monitors/check-runner.service.js';
import { as, createTestApp, registerUser, startTargetServer, waitFor, type TargetServer, type TestApp, type TestUser } from './helpers.js';

describe('maintenance windows and expiry warnings (integration)', () => {
  let t: TestApp;
  let site: TargetServer;
  let rdap: http.Server;
  let rdapHits: string[];
  let rdapExpiry: string | null;
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    rdap = http.createServer((req, res) => {
      rdapHits.push(req.url ?? '');
      res.setHeader('Content-Type', 'application/rdap+json');
      res.end(JSON.stringify({ events: rdapExpiry ? [{ eventAction: 'registration', eventDate: '2001-01-01T00:00:00Z' }, { eventAction: 'expiration', eventDate: rdapExpiry }] : [] }));
    });
    await new Promise<void>((r) => rdap.listen(0, '127.0.0.1', r));
    t = await createTestApp({ RDAP_URL: `http://127.0.0.1:${(rdap.address() as AddressInfo).port}/domain/` });
    site = await startTargetServer();
  });
  afterAll(async () => {
    await site.close();
    await new Promise((r) => rdap.close(r));
    await t.close();
  });
  beforeEach(async () => {
    await t.reset();
    site.setStatus(200);
    rdapHits = [];
    rdapExpiry = null;
    alice = await registerUser(t.app, 'alice@example.com', 'Alice Co');
    bob = await registerUser(t.app, 'bob@example.com', 'Bob Co');
    await t.prisma.user.update({ where: { email: 'alice@example.com' }, data: { emailVerifiedAt: new Date() } });
  });

  const api = () => as(t.app, alice, alice.workspaceId);
  const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const check = (id: string) => t.app.get(CheckRunner).checkMonitor(id);

  async function createMonitor(name: string): Promise<MonitorListItem> {
    const res = await api().post('/monitors', { name, url: `${site.url}${name.toLowerCase()}` }).expect(201);
    await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: res.body.id } }))?.lastCheckedAt);
    return res.body;
  }
  const state = async (id: string) => (await t.prisma.monitor.findUniqueOrThrow({ where: { id } })).state;

  describe('maintenance', () => {
    it('validates windows and keeps them to admins and to the workspace', async () => {
      const shop = await createMonitor('Shop');
      const bobs = (await as(t.app, bob, bob.workspaceId).post('/monitors', { name: 'B', url: site.url }).expect(201)).body;

      await api().post('/maintenance', { title: 'x', startsAt: iso(2 * HOUR), endsAt: iso(HOUR), monitorIds: [shop.id] }).expect(400);
      await api().post('/maintenance', { title: 'x', startsAt: iso(HOUR), endsAt: iso(9 * DAY), monitorIds: [shop.id] }).expect(400);
      await api().post('/maintenance', { title: 'x', startsAt: iso(-2 * HOUR), endsAt: iso(-HOUR), monitorIds: [shop.id] }).expect(400);
      await api().post('/maintenance', { title: 'x', startsAt: iso(HOUR), endsAt: iso(2 * HOUR), monitorIds: [] }).expect(400);
      await api().post('/maintenance', { title: 'x', startsAt: iso(HOUR), endsAt: iso(2 * HOUR), monitorIds: [bobs.id] }).expect(400);

      const viewer = await registerUser(t.app, 'viewer@example.com');
      await t.prisma.membership.create({ data: { userId: viewer.session.user.id, workspaceId: alice.workspaceId, role: 'viewer' satisfies Role } });
      const viewerApi = as(t.app, viewer, alice.workspaceId);
      await viewerApi.post('/maintenance', { title: 'x', startsAt: iso(HOUR), endsAt: iso(2 * HOUR), monitorIds: [shop.id] }).expect(403);

      const created: MaintenanceView = (
        await api().post('/maintenance', { title: 'Database upgrade', startsAt: iso(HOUR), endsAt: iso(2 * HOUR), monitorIds: [shop.id] }).expect(201)
      ).body;
      expect(created).toEqual(expect.objectContaining({ title: 'Database upgrade', phase: 'upcoming', monitors: [{ id: shop.id, name: 'Shop' }] }));
      expect((await viewerApi.get('/maintenance').expect(200)).body).toHaveLength(1);
      await as(t.app, bob, bob.workspaceId).delete(`/maintenance/${created.id}`).expect(404);
      await api().delete(`/maintenance/${created.id}`).expect(204);
      expect((await api().get('/maintenance').expect(200)).body).toHaveLength(0);
    });

    it('freezes the state during a window: failures open no incident', async () => {
      const shop = await createMonitor('Shop');
      const w: MaintenanceView = (
        await api().post('/maintenance', { title: 'Upgrade', startsAt: iso(-60_000), endsAt: iso(HOUR), monitorIds: [shop.id] }).expect(201)
      ).body;
      expect(w.phase).toBe('active');

      site.setStatus(500);
      for (let i = 0; i < 4; i++) await check(shop.id);
      expect(await state(shop.id)).toBe('MAINTENANCE');
      expect(await t.prisma.incident.count()).toBe(0);
      const view: MonitorListItem = (await api().get(`/monitors/${shop.id}`).expect(200)).body;
      expect(view.state).toBe('MAINTENANCE');
      expect(view.maintenanceUntil).toBe(w.endsAt);

      // Ending the window early: the monitor goes back to normal checking.
      await api().delete(`/maintenance/${w.id}`).expect(204);
      for (let i = 0; i < 3; i++) await check(shop.id);
      expect(await state(shop.id)).toBe('DOWN');
      await waitFor(async () => (await t.prisma.incident.count()) === 1);
    });

    it('lets an incident from before the window close after it', async () => {
      const shop = await createMonitor('Shop');
      site.setStatus(500);
      for (let i = 0; i < 3; i++) await check(shop.id);
      expect(await state(shop.id)).toBe('DOWN');

      const w = (await api().post('/maintenance', { title: 'Fix', startsAt: iso(-60_000), endsAt: iso(HOUR), monitorIds: [shop.id] }).expect(201)).body;
      await waitFor(async () => (await state(shop.id)) === 'MAINTENANCE');
      site.setStatus(200);
      await api().delete(`/maintenance/${w.id}`).expect(204);
      await check(shop.id);
      await check(shop.id);
      await waitFor(async () => (await t.prisma.incident.findFirst())?.status === 'RESOLVED');
      expect(await state(shop.id)).toBe('UP');
    });

    it('shows planned work on the public status page, naming only the services it shows', async () => {
      const shop = await createMonitor('Shop');
      const secret = await createMonitor('Secret');
      const page = (await api().post('/status-pages', { title: 'Status', slug: 'alice-status' }).expect(201)).body;
      await api().put(`/status-pages/${page.id}/monitors`, { monitors: [{ monitorId: shop.id, displayName: 'Store' }] }).expect(200);
      await api().patch(`/status-pages/${page.id}`, { published: true }).expect(200);
      await api().post('/maintenance', { title: 'Payment upgrade', startsAt: iso(DAY), endsAt: iso(DAY + HOUR), monitorIds: [shop.id, secret.id] }).expect(201);
      await api().post('/maintenance', { title: 'Far away', startsAt: iso(30 * DAY), endsAt: iso(30 * DAY + HOUR), monitorIds: [shop.id] }).expect(201);

      const pub: PublicStatusPage = (await request(t.app.getHttpServer()).get('/api/v1/public/status/alice-status').expect(200)).body;
      expect(pub.maintenance).toEqual([expect.objectContaining({ title: 'Payment upgrade', active: false, services: ['Store'] })]);
      expect(JSON.stringify(pub)).not.toContain('Secret');
    });
  });

  describe('expiry warnings', () => {
    it('warns once per stage before a certificate expires, and starts over after a renewal', async () => {
      const shop = await createMonitor('Shop');
      const sweep = () => t.app.get(ExpiryService).sweep();

      await t.prisma.monitor.update({ where: { id: shop.id }, data: { sslExpiresAt: new Date(Date.now() + 10 * DAY + HOUR) } });
      await sweep();
      const warnings = () => t.mail.sent.filter((m) => /SSL certificate/.test(m.subject));
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]!.subject).toBe('The SSL certificate for 127.0.0.1 expires in 10 days');
      expect(warnings()[0]!.to).toBe('alice@example.com');

      await sweep();
      expect(warnings()).toHaveLength(1); // same stage: nothing new

      await t.prisma.monitor.update({ where: { id: shop.id }, data: { sslExpiresAt: new Date(Date.now() + 5 * DAY + HOUR) } });
      await sweep();
      expect(warnings()).toHaveLength(2);
      expect(warnings()[1]!.subject).toMatch(/expires in 5 days/);

      // Far away: no warning.
      await t.prisma.monitor.update({ where: { id: shop.id }, data: { sslExpiresAt: new Date(Date.now() + 60 * DAY), sslWarnStage: null } });
      await sweep();
      expect(warnings()).toHaveLength(2);
    });

    it('skips unconfirmed addresses and disabled channels', async () => {
      const shop = await createMonitor('Shop');
      await t.prisma.user.update({ where: { email: 'alice@example.com' }, data: { emailVerifiedAt: null } });
      await t.prisma.monitor.update({ where: { id: shop.id }, data: { sslExpiresAt: new Date(Date.now() + 3 * DAY) } });
      await t.app.get(ExpiryService).sweep();
      expect(t.mail.sent.filter((m) => /SSL/.test(m.subject))).toHaveLength(0);
    });

    it('looks up domain registrations over RDAP, once per domain, and warns before they run out', async () => {
      const a = await createMonitor('Alpha');
      const b = await createMonitor('Beta');
      await t.prisma.monitor.update({ where: { id: a.id }, data: { url: 'https://www.shop.example.co.uk/' } });
      await t.prisma.monitor.update({ where: { id: b.id }, data: { url: 'https://checkout.shop.example.co.uk/pay' } });
      rdapExpiry = new Date(Date.now() + 6 * DAY + HOUR).toISOString();

      const result = await t.app.get(ExpiryService).sweep();
      expect(result.domainsLooked).toBe(1);
      expect(rdapHits).toEqual(['/domain/example.co.uk']);
      const stored = await t.prisma.monitor.findUniqueOrThrow({ where: { id: a.id } });
      expect(stored.domainExpiresAt?.toISOString()).toBe(rdapExpiry);
      const domainMails = t.mail.sent.filter((m) => /The domain/.test(m.subject));
      expect(domainMails.map((m) => m.subject)).toEqual([
        'The domain example.co.uk expires in 6 days',
        'The domain example.co.uk expires in 6 days',
      ]);

      // Checked again only after a day.
      await t.app.get(ExpiryService).sweep();
      expect(rdapHits).toHaveLength(1);
    });

    it('keeps the last known date when the registry does not answer', async () => {
      const a = await createMonitor('Alpha');
      const known = new Date(Date.now() + 200 * DAY);
      await t.prisma.monitor.update({ where: { id: a.id }, data: { url: 'https://example.com/', domainExpiresAt: known } });
      rdapExpiry = null;
      await t.app.get(ExpiryService).sweep();
      expect((await t.prisma.monitor.findUniqueOrThrow({ where: { id: a.id } })).domainExpiresAt?.toISOString()).toBe(known.toISOString());
    });
  });
});
