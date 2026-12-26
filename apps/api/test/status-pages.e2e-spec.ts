import type { MonitorListItem, PublicStatusPage, Role, StatusPageListItem, StatusPageView } from '@sitesentry/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, createTestApp, registerUser, startTargetServer, waitFor, type TargetServer, type TestApp, type TestUser } from './helpers.js';

describe('status pages (integration)', () => {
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
  const publicGet = (slug: string) => request(t.app.getHttpServer()).get(`/api/v1/public/status/${slug}`);

  async function teammate(email: string, role: Role) {
    const user = await registerUser(t.app, email, `${email} space`);
    await t.prisma.membership.create({ data: { userId: user.session.user.id, workspaceId: alice.workspaceId, role } });
    return as(t.app, user, alice.workspaceId);
  }

  async function createMonitor(name: string, api = aliceApi()): Promise<MonitorListItem> {
    const res = await api.post('/monitors', { name, url: `${site.url}${name.toLowerCase().replace(/\s/g, '-')}` }).expect(201);
    await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: res.body.id } }))?.lastCheckedAt);
    return res.body;
  }

  async function createPage(slug = 'alice-shop', title = 'Alice Shop status'): Promise<StatusPageView> {
    return (await aliceApi().post('/status-pages', { title, slug }).expect(201)).body;
  }

  it('creates, lists and reads a page, starting as a draft', async () => {
    const page = await createPage('Alice-Shop');
    expect(page.slug).toBe('alice-shop');
    expect(page.published).toBe(false);
    const list: StatusPageListItem[] = (await aliceApi().get('/status-pages').expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ id: page.id, monitorCount: 0, published: false })]);
    expect((await aliceApi().get(`/status-pages/${page.id}`).expect(200)).body.title).toBe('Alice Shop status');
  });

  it('keeps addresses unique across workspaces and refuses reserved or badly shaped ones', async () => {
    await createPage('shared-name');
    const clash = await bobApi().post('/status-pages', { title: 'Bob', slug: 'shared-name' }).expect(409);
    expect(clash.body.fields.slug).toMatch(/taken/);
    await bobApi().post('/status-pages', { title: 'Bob', slug: 'api' }).expect(400);
    await bobApi().post('/status-pages', { title: 'Bob', slug: 'no spaces' }).expect(400);

    const other = (await bobApi().post('/status-pages', { title: 'Bob', slug: 'bob-shop' }).expect(201)).body;
    await bobApi().patch(`/status-pages/${other.id}`, { slug: 'shared-name' }).expect(409);
  });

  it(`stops at the page limit`, async () => {
    for (const slug of ['one-page', 'two-page', 'three-page']) await createPage(slug, slug);
    const res = await aliceApi().post('/status-pages', { title: 'Four', slug: 'four-page' }).expect(400);
    expect(res.body.message).toMatch(/up to 3/);
  });

  it('lets only admins and owners change pages, and hides other workspaces', async () => {
    const page = await createPage();
    for (const role of ['viewer', 'member'] as const) {
      const api = await teammate(`${role}@example.com`, role);
      await api.get(`/status-pages/${page.id}`).expect(200);
      await api.post('/status-pages', { title: 'x', slug: `by-${role}` }).expect(403);
      await api.patch(`/status-pages/${page.id}`, { published: true }).expect(403);
      await api.delete(`/status-pages/${page.id}`).expect(403);
    }
    const admin = await teammate('admin@example.com', 'admin');
    await admin.patch(`/status-pages/${page.id}`, { title: 'Renamed by admin' }).expect(200);

    await bobApi().get(`/status-pages/${page.id}`).expect(404);
    await bobApi().patch(`/status-pages/${page.id}`, { published: true }).expect(404);
    await bobApi().delete(`/status-pages/${page.id}`).expect(404);
  });

  it('sets monitors in order with display names, and refuses monitors from another workspace', async () => {
    const page = await createPage();
    const shop = await createMonitor('Shop');
    const api = await createMonitor('Api');
    const bobs = await createMonitor('Bobs', bobApi());

    await aliceApi()
      .put(`/status-pages/${page.id}/monitors`, { monitors: [{ monitorId: shop.id }, { monitorId: bobs.id }] })
      .expect(400);

    const res = await aliceApi()
      .put(`/status-pages/${page.id}/monitors`, {
        monitors: [{ monitorId: api.id, displayName: 'Public API' }, { monitorId: shop.id }],
      })
      .expect(200);
    const view: StatusPageView = res.body;
    expect(view.monitors).toEqual([
      { monitorId: api.id, monitorName: 'Api', displayName: 'Public API' },
      { monitorId: shop.id, monitorName: 'Shop', displayName: null },
    ]);

    // Deleting a monitor takes it off the page.
    await aliceApi().delete(`/monitors/${api.id}`).expect(204);
    expect((await aliceApi().get(`/status-pages/${page.id}`).expect(200)).body.monitors).toHaveLength(1);
  });

  it('hides drafts and unknown pages from the public', async () => {
    await createPage('draft-page');
    await publicGet('draft-page').expect(404);
    await publicGet('never-made').expect(404);
    await publicGet('BAD slug!').expect(404);
  });

  it('shows a published page with names, states and 90 days of history, and no private details', async () => {
    const page = await createPage();
    const shop = await createMonitor('Shop');
    await aliceApi()
      .put(`/status-pages/${page.id}/monitors`, { monitors: [{ monitorId: shop.id, displayName: 'Online store' }] })
      .expect(200);
    await aliceApi().patch(`/status-pages/${page.id}`, { published: true, description: 'Our shop' }).expect(200);

    // Five days ago: 3 checks passed and 1 failed. Forty days ago: 2 passed. Older than the raw
    // 30-day window on purpose, to show the daily totals are what the page reads.
    const day = (n: number, hour: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() - n, hour));
    const rows = [
      ...[1, 2, 3].map((h) => ({ time: day(5, h), ok: true })),
      { time: day(5, 4), ok: false },
      ...[1, 2].map((h) => ({ time: day(40, h), ok: true })),
    ];
    await t.prisma.checkResult.createMany({ data: rows.map((r) => ({ ...r, monitorId: shop.id, latencyMs: 50 })) });
    await t.prisma.incident.create({
      data: { workspaceId: alice.workspaceId, monitorId: shop.id, status: 'RESOLVED', openedAt: day(5, 4), resolvedAt: day(5, 5), cause: 'connect ECONNREFUSED 10.0.0.5:443' },
    });

    const res = await publicGet('alice-shop').expect(200);
    const body: PublicStatusPage = res.body;
    expect(body.title).toBe('Alice Shop status');
    expect(body.description).toBe('Our shop');
    expect(body.overall).toBe('operational');
    expect(body.components).toHaveLength(1);
    const c = body.components[0]!;
    expect(c.name).toBe('Online store');
    expect(c.state).toBe('operational');
    expect(c.days).toHaveLength(90);
    expect(c.days.at(-1)!.date).toBe(new Date().toISOString().slice(0, 10));
    const fiveAgo = c.days.find((d) => d.date === day(5, 0).toISOString().slice(0, 10))!;
    expect(fiveAgo).toEqual(expect.objectContaining({ uptime: 75, incidents: 1 }));
    expect(c.days.find((d) => d.date === day(40, 0).toISOString().slice(0, 10))!.uptime).toBe(100);
    expect(c.uptime90d).not.toBeNull();
    expect(body.incidents).toEqual([expect.objectContaining({ name: 'Online store', ongoing: false })]);

    // Nothing private leaks: no addresses, ids, monitor names or error text.
    const raw = JSON.stringify(body);
    for (const secret of [site.url, '127.0.0.1', shop.id, alice.workspaceId, 'ECONNREFUSED', '10.0.0.5', '"Shop"']) {
      expect(raw).not.toContain(secret);
    }
  });

  it('shows an outage and updates as soon as the page changes', async () => {
    const page = await createPage();
    const shop = await createMonitor('Shop');
    await aliceApi().put(`/status-pages/${page.id}/monitors`, { monitors: [{ monitorId: shop.id }] }).expect(200);
    await aliceApi().patch(`/status-pages/${page.id}`, { published: true }).expect(200);
    expect((await publicGet('alice-shop').expect(200)).body.overall).toBe('operational');

    await t.prisma.monitor.update({ where: { id: shop.id }, data: { state: 'DOWN' } });
    // Still cached for a few seconds...
    expect((await publicGet('alice-shop').expect(200)).body.overall).toBe('operational');
    // ...but any edit to the page clears the cache straight away.
    const notice = (
      await aliceApi()
        .post(`/status-pages/${page.id}/notices`, { kind: 'INVESTIGATING', title: 'Checkout is slow', body: 'We are looking into it.' })
        .expect(201)
    ).body;
    const after: PublicStatusPage = (await publicGet('alice-shop').expect(200)).body;
    expect(after.overall).toBe('outage');
    expect(after.components[0]!.state).toBe('outage');
    expect(after.notices).toEqual([expect.objectContaining({ kind: 'INVESTIGATING', title: 'Checkout is slow' })]);

    await aliceApi().delete(`/status-pages/${page.id}/notices/${notice.id}`).expect(204);
    expect((await publicGet('alice-shop').expect(200)).body.notices).toEqual([]);

    await aliceApi().patch(`/status-pages/${page.id}`, { published: false }).expect(200);
    await publicGet('alice-shop').expect(404);
  });

  it('validates notices and frees the address when a page is deleted', async () => {
    const page = await createPage();
    await aliceApi().post(`/status-pages/${page.id}/notices`, { kind: 'NOPE', title: 'x', body: 'y' }).expect(400);
    await aliceApi().post(`/status-pages/${page.id}/notices`, { kind: 'RESOLVED', title: '', body: 'y' }).expect(400);
    await aliceApi().delete(`/status-pages/${page.id}`).expect(204);
    await aliceApi().get(`/status-pages/${page.id}`).expect(404);
    await bobApi().post('/status-pages', { title: 'Bob', slug: 'alice-shop' }).expect(201);
  });
});
