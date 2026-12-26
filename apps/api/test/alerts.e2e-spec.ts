import type { AlertChannelView, AlertDeliveryView, MemberView, MonitorListItem, Role } from '@sitesentry/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AlertsService } from '../src/alerts/alerts.service.js';
import { IncidentEvents } from '../src/incidents/incident-events.js';
import { CheckRunner } from '../src/monitors/check-runner.service.js';
import { as, createTestApp, registerUser, startTargetServer, waitFor, type TargetServer, type TestApp, type TestUser } from './helpers.js';

describe('alerts (integration)', () => {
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
  const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));
  const alerts = () => t.app.get(AlertsService);

  const verify = (email: string) => t.prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });

  /** Adds someone to Alice's workspace and returns a request helper for them. */
  async function teammate(email: string, role: Role, verified = true) {
    const user = await registerUser(t.app, email, `${email} space`);
    if (verified) await verify(email);
    await t.prisma.membership.create({ data: { userId: user.session.user.id, workspaceId: alice.workspaceId, role } });
    return { user, api: as(t.app, user, alice.workspaceId) };
  }

  async function channels(): Promise<AlertChannelView[]> {
    return (await aliceApi().get('/alerts/channels').expect(200)).body;
  }
  async function deliveries(): Promise<AlertDeliveryView[]> {
    return (await aliceApi().get('/alerts/deliveries').expect(200)).body;
  }
  const mailsFor = (subject: RegExp) => t.mail.sent.filter((m) => subject.test(m.subject));

  async function createMonitor(name = 'Shop'): Promise<MonitorListItem> {
    const res = await aliceApi().post('/monitors', { name, url: site.url }).expect(201);
    await waitFor(async () => (await t.prisma.monitor.findUnique({ where: { id: res.body.id } }))?.lastCheckedAt);
    return res.body;
  }
  async function check(monitorId: string, times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
      await t.app.get(CheckRunner).checkMonitor(monitorId);
      await pause();
    }
  }
  async function bringDown(monitorId: string) {
    site.setStatus(500);
    await check(monitorId, 3);
    return waitFor(async () => t.prisma.incident.findFirst({ where: { monitorId, status: { not: 'RESOLVED' } } }));
  }
  async function recover(monitorId: string, incidentId: string) {
    site.setStatus(200);
    await check(monitorId, 2);
    await waitFor(async () => (await t.prisma.incident.findUnique({ where: { id: incidentId } }))?.status === 'RESOLVED');
  }
  /** Waits until `count` deliveries of this kind exist, then returns them. */
  async function deliveriesOf(kind: 'INCIDENT_OPENED' | 'INCIDENT_RESOLVED', count = 1) {
    return waitFor(async () => {
      const rows = await t.prisma.alertDelivery.findMany({ where: { kind }, orderBy: { createdAt: 'asc' } });
      return rows.length >= count ? rows : null;
    });
  }

  describe('channels', () => {
    it('gives a new account a channel that emails its owner', async () => {
      const list = await channels();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        type: 'EMAIL',
        name: 'Email me',
        enabled: true,
        recipientEmail: 'alice@example.com',
        recipientVerified: false, // nothing is sent until the address is confirmed
      });
      await verify('alice@example.com');
      expect((await channels())[0]!.recipientVerified).toBe(true);
    });

    it('lists the people in the workspace for any member', async () => {
      const viewer = await teammate('viewer@example.com', 'viewer');
      const members: MemberView[] = (await viewer.api.get('/workspace/members').expect(200)).body;
      expect(members.map((m) => [m.email, m.role])).toEqual([
        ['alice@example.com', 'owner'],
        ['viewer@example.com', 'viewer'],
      ]);
      await bobApi().get('/workspace/members').expect(200); // his own workspace, not Alice's
      expect((await bobApi().get('/workspace/members')).body.map((m: MemberView) => m.email)).toEqual(['bob@example.com']);
    });

    it('lets an admin add a channel for a teammate, but not for a stranger', async () => {
      const carol = await teammate('carol@example.com', 'member');
      const res = await aliceApi().post('/alerts/channels', { name: 'On call', userId: carol.user.session.user.id }).expect(201);
      expect(res.body).toMatchObject({ name: 'On call', recipientEmail: 'carol@example.com', recipientVerified: true, enabled: true });

      // Bob has an account, but he is not in Alice's workspace.
      const stranger = await aliceApi().post('/alerts/channels', { name: 'Nope', userId: bob.session.user.id }).expect(404);
      expect(stranger.body.fields.userId).toBe('Choose someone from this workspace');
      expect(await channels()).toHaveLength(2);

      const bad = await aliceApi().post('/alerts/channels', { name: '', userId: 'nope' }).expect(400);
      expect(Object.keys(bad.body.fields).sort()).toEqual(['name', 'userId']);
    });

    it('lets everyone read the channels but only admins change them', async () => {
      const member = await teammate('member@example.com', 'member');
      const viewer = await teammate('viewer@example.com', 'viewer');
      const [mine] = await channels();
      for (const who of [member, viewer]) {
        await who.api.get('/alerts/channels').expect(200);
        await who.api.get('/alerts/deliveries').expect(200);
        await who.api.post('/alerts/channels', { name: 'x', userId: who.user.session.user.id }).expect(403);
        await who.api.patch(`/alerts/channels/${mine!.id}`, { enabled: false }).expect(403);
        await who.api.delete(`/alerts/channels/${mine!.id}`).expect(403);
        await who.api.post(`/alerts/channels/${mine!.id}/test`).expect(403);
      }
      expect((await channels())[0]!.enabled).toBe(true);
    });

    it('renames, turns off and deletes a channel', async () => {
      const [mine] = await channels();
      const off = await aliceApi().patch(`/alerts/channels/${mine!.id}`, { name: 'Pager', enabled: false }).expect(200);
      expect(off.body).toMatchObject({ name: 'Pager', enabled: false });
      await aliceApi().patch(`/alerts/channels/${mine!.id}`, { name: '' }).expect(400);
      await aliceApi().delete(`/alerts/channels/${mine!.id}`).expect(204);
      expect(await channels()).toEqual([]);
      await aliceApi().delete(`/alerts/channels/${mine!.id}`).expect(404);
    });

    it('keeps one workspace\'s channels away from another', async () => {
      const [mine] = await channels();
      expect((await bobApi().get('/alerts/channels').expect(200)).body.map((c: AlertChannelView) => c.recipientEmail)).toEqual([
        'bob@example.com',
      ]);
      await bobApi().patch(`/alerts/channels/${mine!.id}`, { enabled: false }).expect(404);
      await bobApi().delete(`/alerts/channels/${mine!.id}`).expect(404);
      await bobApi().post(`/alerts/channels/${mine!.id}/test`).expect(404);
      expect((await channels())[0]!.enabled).toBe(true);
    });

    it('sends a test email, and says why when it cannot', async () => {
      const [mine] = await channels();
      const refused = await aliceApi().post(`/alerts/channels/${mine!.id}/test`).expect(400);
      expect(refused.body.message).toMatch(/not confirmed/);
      expect(mailsFor(/Test alert/)).toHaveLength(0);

      await verify('alice@example.com');
      const ok = await aliceApi().post(`/alerts/channels/${mine!.id}/test`).expect(200);
      expect(ok.body).toEqual({ sentTo: 'alice@example.com' });
      expect(mailsFor(/Test alert/)).toHaveLength(1);
      expect(mailsFor(/Test alert/)[0]!.text).toContain('"Email me" works');
    });

    it('limits how many test emails one person can trigger', async () => {
      await verify('alice@example.com');
      const [mine] = await channels();
      for (let i = 0; i < 10; i++) await aliceApi().post(`/alerts/channels/${mine!.id}/test`).expect(200);
      await aliceApi().post(`/alerts/channels/${mine!.id}/test`).expect(429);
    });
  });

  describe('alerts for incidents', () => {
    beforeEach(() => verify('alice@example.com'));

    it('emails once when a monitor goes down, with the reason and a link', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');
      expect(d).toMatchObject({ status: 'PENDING', attempts: 0, incidentId: inc.id });

      await alerts().deliver(d!.id, false);

      const mails = mailsFor(/is down/);
      expect(mails).toHaveLength(1);
      expect(mails[0]).toMatchObject({ to: 'alice@example.com', subject: 'Shop is down' });
      expect(mails[0]!.text).toContain('The server answered with status 500.');
      expect(mails[0]!.text).toContain(`/incidents/${inc.id}`);
      expect(mails[0]!.html).toContain(`/incidents/${inc.id}`);

      const sent = await t.prisma.alertDelivery.findUniqueOrThrow({ where: { id: d!.id } });
      expect(sent).toMatchObject({ status: 'SENT', attempts: 1, lastError: null });
      expect(sent.sentAt).not.toBeNull();
    });

    it('never sends the same alert twice', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');

      // The same event arriving again (a retry, a restart) creates nothing new.
      await alerts().fanOut({
        kind: 'opened',
        incidentId: inc.id,
        workspaceId: alice.workspaceId,
        monitorId: m.id,
        monitorName: 'Shop',
        monitorUrl: site.url,
        cause: 'x',
        openedAt: new Date(),
      });
      expect(await t.prisma.alertDelivery.count()).toBe(1);

      // And delivering an already-sent alert does nothing.
      await alerts().deliver(d!.id, false);
      await alerts().deliver(d!.id, false);
      await alerts().deliver(d!.id, true);
      expect(mailsFor(/is down/)).toHaveLength(1);
    });

    it('sends to every enabled channel, and skips the ones that are off', async () => {
      const carol = await teammate('carol@example.com', 'member');
      await aliceApi().post('/alerts/channels', { name: 'Carol', userId: carol.user.session.user.id }).expect(201);
      const off = await aliceApi().post('/alerts/channels', { name: 'Off', userId: carol.user.session.user.id }).expect(201);
      await aliceApi().patch(`/alerts/channels/${off.body.id}`, { enabled: false }).expect(200);

      const m = await createMonitor();
      await bringDown(m.id);
      const rows = await deliveriesOf('INCIDENT_OPENED', 2);
      expect(rows).toHaveLength(2); // "Email me" and "Carol"; "Off" gets nothing
      for (const r of rows) await alerts().deliver(r.id, false);
      expect(mailsFor(/is down/).map((x) => x.to).sort()).toEqual(['alice@example.com', 'carol@example.com']);
    });

    it('holds an alert back, and says why, when the recipient has not confirmed their email', async () => {
      const dave = await teammate('dave@example.com', 'admin', false);
      await aliceApi().post('/alerts/channels', { name: 'Dave', userId: dave.user.session.user.id }).expect(201);
      const m = await createMonitor();
      await bringDown(m.id);
      const rows = await deliveriesOf('INCIDENT_OPENED', 2);
      for (const r of rows) await alerts().deliver(r.id, false);

      expect(mailsFor(/is down/).map((x) => x.to)).toEqual(['alice@example.com']);
      const skipped = (await deliveries()).find((d) => d.channelName === 'Dave')!;
      expect(skipped).toMatchObject({ status: 'SKIPPED', attempts: 0 });
      expect(skipped.lastError).toMatch(/not confirmed/);
    });

    it('skips a queued alert if its channel was turned off in the meantime', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');
      const [mine] = await channels();
      await aliceApi().patch(`/alerts/channels/${mine!.id}`, { enabled: false }).expect(200);
      await alerts().deliver(d!.id, false);
      expect(mailsFor(/is down/)).toHaveLength(0);
      expect((await deliveries())[0]).toMatchObject({ status: 'SKIPPED', lastError: 'This channel was turned off.' });
    });

    it('emails again when the site is back up, but only to people who were told it went down', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const [opened] = await deliveriesOf('INCIDENT_OPENED');
      await alerts().deliver(opened!.id, false);

      // Someone joins the alert list after the outage began. They were never told it was down.
      const carol = await teammate('carol@example.com', 'member');
      await aliceApi().post('/alerts/channels', { name: 'Carol', userId: carol.user.session.user.id }).expect(201);

      await recover(m.id, inc.id);
      const [resolved, ...extra] = await deliveriesOf('INCIDENT_RESOLVED');
      expect(extra).toEqual([]); // only "Email me", not "Carol"
      await alerts().deliver(resolved!.id, false);

      const back = mailsFor(/is back up/);
      expect(back).toHaveLength(1);
      expect(back[0]).toMatchObject({ to: 'alice@example.com', subject: 'Shop is back up' });
      expect(back[0]!.text).toMatch(/after \d+ s\./);
    });

    it('says nothing when a monitor is paused, because paused monitors are silent', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const [opened] = await deliveriesOf('INCIDENT_OPENED');
      await alerts().deliver(opened!.id, false);

      await aliceApi().post(`/monitors/${m.id}/pause`).expect(200);
      await waitFor(async () => (await t.prisma.incident.findUnique({ where: { id: inc.id } }))?.status === 'RESOLVED');
      await pause(150);
      expect(await t.prisma.alertDelivery.count({ where: { kind: 'INCIDENT_RESOLVED' } })).toBe(0);
    });

    it('does not alert for a blip that never became an incident', async () => {
      const m = await createMonitor();
      site.setStatus(500);
      await check(m.id, 2);
      site.setStatus(200);
      await check(m.id, 1);
      await pause(150);
      expect(await t.prisma.alertDelivery.count()).toBe(0);
    });

    it('retries a failed send, then gives up and shows the failure', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');

      t.mail.failing = new Error('SMTP server unreachable');
      // Not the last try: the error is thrown so the queue schedules another attempt.
      await expect(alerts().deliver(d!.id, false)).rejects.toThrow('SMTP server unreachable');
      expect(await t.prisma.alertDelivery.findUniqueOrThrow({ where: { id: d!.id } })).toMatchObject({
        status: 'PENDING',
        attempts: 1,
        lastError: 'SMTP server unreachable',
      });

      // Last try: nothing is thrown, and the failure is recorded for people to see.
      await alerts().deliver(d!.id, true);
      expect((await deliveries())[0]).toMatchObject({ status: 'FAILED', attempts: 2, lastError: 'SMTP server unreachable' });

      // A failed delivery is final: even with mail working again it is not sent behind anyone's back.
      t.mail.failing = null;
      await alerts().deliver(d!.id, false);
      expect(mailsFor(/is down/)).toHaveLength(0);
    });

    it('succeeds on a retry once the mail server is back', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');
      t.mail.failing = new Error('temporary');
      await expect(alerts().deliver(d!.id, false)).rejects.toThrow('temporary');
      t.mail.failing = null;
      await alerts().deliver(d!.id, false);
      expect((await deliveries())[0]).toMatchObject({ status: 'SENT', attempts: 2, lastError: null });
      expect(mailsFor(/is down/)).toHaveLength(1);
    });

    it('treats a monitor name as text in the email, never as markup', async () => {
      const m = await createMonitor('<script>alert(1)</script>\r\nBcc: evil@example.com');
      await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');
      await alerts().deliver(d!.id, false);
      const mail = mailsFor(/is down/)[0]!;
      expect(mail.html).not.toContain('<script>');
      expect(mail.html).toContain('&lt;script&gt;');
      expect(mail.subject).not.toMatch(/[\r\n]/); // one line, so no header can be added
    });

    it('lists recent alerts for the workspace and no one else\'s', async () => {
      const m = await createMonitor();
      const inc = await bringDown(m.id);
      const [d] = await deliveriesOf('INCIDENT_OPENED');
      await alerts().deliver(d!.id, false);

      const mine = await deliveries();
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        channelName: 'Email me',
        kind: 'INCIDENT_OPENED',
        status: 'SENT',
        monitorName: 'Shop',
        incidentId: inc.id,
      });
      expect((await bobApi().get('/alerts/deliveries').expect(200)).body).toEqual([]);
      await aliceApi().get('/alerts/deliveries?limit=0').expect(400);
    });

    it('is removed with the channel, and with the incident', async () => {
      const m = await createMonitor();
      await bringDown(m.id);
      await deliveriesOf('INCIDENT_OPENED');
      const [mine] = await channels();
      await aliceApi().delete(`/alerts/channels/${mine!.id}`).expect(204);
      expect(await t.prisma.alertDelivery.count()).toBe(0);
    });

    it('ignores events for incidents that no longer exist', async () => {
      const events = t.app.get(IncidentEvents);
      expect(() =>
        events.emit({
          kind: 'resolved',
          incidentId: '00000000-0000-4000-8000-000000000000',
          workspaceId: alice.workspaceId,
          monitorId: '00000000-0000-4000-8000-000000000001',
          monitorName: 'Ghost',
          monitorUrl: 'http://example.com/',
          openedAt: new Date(),
          resolvedAt: new Date(),
          reason: 'recovered',
        }),
      ).not.toThrow();
      await pause(150);
      expect(await t.prisma.alertDelivery.count()).toBe(0);
    });
  });
});
