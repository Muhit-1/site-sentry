import type { InvitePreview, InviteView, MemberView, Role, Session } from '@sitesentry/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, createTestApp, registerUser, type TestApp, type TestUser } from './helpers.js';

describe('members, roles and invitations (integration)', () => {
  let t: TestApp;
  let owner: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.reset();
    owner = await registerUser(t.app, 'owner@example.com', 'Owner Co');
  });

  const ownerApi = () => as(t.app, owner, owner.workspaceId);
  const server = () => t.app.getHttpServer();

  async function join(email: string, role: Role) {
    const user = await registerUser(t.app, email, `${email} space`);
    await t.prisma.membership.create({ data: { userId: user.session.user.id, workspaceId: owner.workspaceId, role } });
    return { user, id: user.session.user.id, api: as(t.app, user, owner.workspaceId) };
  }
  async function members(): Promise<MemberView[]> {
    return (await ownerApi().get('/workspace/members').expect(200)).body;
  }
  /** The secret from the last invitation email. */
  function lastInviteToken(): string {
    const match = /\/invite\/([A-Za-z0-9_-]+)/.exec(t.mail.last().text);
    if (!match) throw new Error('No invitation link in the email');
    return match[1]!;
  }

  it('renames the workspace (admins and up only)', async () => {
    const member = await join('member@example.com', 'member');
    await member.api.patch('/workspace', { name: 'Nope' }).expect(403);
    await ownerApi().patch('/workspace', { name: 'X' }).expect(400);
    expect((await ownerApi().patch('/workspace', { name: 'Renamed Co' }).expect(200)).body.name).toBe('Renamed Co');
  });

  it('lets the owner change any role but their own', async () => {
    const a = await join('a@example.com', 'member');
    await ownerApi().patch(`/workspace/members/${a.id}`, { role: 'admin' }).expect(204);
    expect((await members()).find((m) => m.userId === a.id)!.role).toBe('admin');
    await ownerApi().patch(`/workspace/members/${owner.session.user.id}`, { role: 'viewer' }).expect(403);
    await ownerApi().patch(`/workspace/members/${a.id}`, { role: 'owner' }).expect(400);
  });

  it('lets admins manage members and viewers but not admins or the owner', async () => {
    const admin = await join('admin@example.com', 'admin');
    const other = await join('other-admin@example.com', 'admin');
    const m = await join('m@example.com', 'member');

    await admin.api.patch(`/workspace/members/${m.id}`, { role: 'viewer' }).expect(204);
    const promote = await admin.api.patch(`/workspace/members/${m.id}`, { role: 'admin' }).expect(403);
    expect(promote.body.message).toMatch(/owner/);
    await admin.api.patch(`/workspace/members/${other.id}`, { role: 'member' }).expect(403);
    await admin.api.patch(`/workspace/members/${owner.session.user.id}`, { role: 'member' }).expect(403);
    await admin.api.delete(`/workspace/members/${other.id}`).expect(403);
    await admin.api.delete(`/workspace/members/${owner.session.user.id}`).expect(403);

    await m.api.patch(`/workspace/members/${admin.id}`, { role: 'viewer' }).expect(403);
  });

  it('removes a member along with their alert channels, and lets people leave', async () => {
    const m = await join('m@example.com', 'member');
    await t.prisma.alertChannel.create({ data: { workspaceId: owner.workspaceId, name: 'M', userId: m.id } });
    await ownerApi().delete(`/workspace/members/${m.id}`).expect(204);
    expect((await members()).map((x) => x.email)).toEqual(['owner@example.com']);
    expect(await t.prisma.alertChannel.count({ where: { userId: m.id, workspaceId: owner.workspaceId } })).toBe(0);
    await m.api.get('/monitors').expect(404); // no longer in the workspace

    const v = await join('v@example.com', 'viewer');
    await v.api.delete(`/workspace/members/${v.id}`).expect(204);
    await ownerApi().delete(`/workspace/members/${owner.session.user.id}`).expect(403);
    await ownerApi().delete(`/workspace/members/${v.id}`).expect(404);
  });

  it('invites by email, and the invited person joins with the role given', async () => {
    const res = await ownerApi().post('/workspace/invites', { email: 'New.Person@Example.com', role: 'viewer' }).expect(201);
    const invite: InviteView = res.body;
    expect(invite.email).toBe('new.person@example.com');
    expect(t.mail.last().to).toBe('new.person@example.com');
    expect(t.mail.last().subject).toMatch(/invited you to Owner Co/);
    const token = lastInviteToken();
    expect(JSON.stringify(invite)).not.toContain(token);
    expect((await ownerApi().get('/workspace/invites').expect(200)).body).toHaveLength(1);

    const preview: InvitePreview = (await request(server()).get(`/api/v1/invites/${token}`).expect(200)).body;
    expect(preview).toEqual({ workspaceName: 'Owner Co', invitedByName: 'owner@example.com', email: 'new.person@example.com', role: 'viewer', problem: null });

    // Accepting needs a login, and only the address it was sent to.
    await request(server()).post(`/api/v1/invites/${token}/accept`).expect(401);
    const stranger = await registerUser(t.app, 'stranger@example.com');
    const wrong = await request(server()).post(`/api/v1/invites/${token}/accept`).set('Authorization', `Bearer ${stranger.token}`).expect(403);
    expect(wrong.body.message).toMatch(/new\.person@example\.com/);

    const invited = await registerUser(t.app, 'new.person@example.com', 'Their own');
    const accepted = await request(server()).post(`/api/v1/invites/${token}/accept`).set('Authorization', `Bearer ${invited.token}`).expect(200);
    expect(accepted.body.workspaceId).toBe(owner.workspaceId);
    expect((await members()).find((m) => m.email === 'new.person@example.com')!.role).toBe('viewer');

    // The session now lists both workspaces.
    const me: Session = (await request(server()).get('/api/v1/auth/me').set('Authorization', `Bearer ${invited.token}`).expect(200)).body;
    expect(me.workspaces.map((w) => w.name).sort()).toEqual(['Owner Co', 'Their own']);

    // A link works once.
    await request(server()).post(`/api/v1/invites/${token}/accept`).set('Authorization', `Bearer ${invited.token}`).expect(410);
    expect((await request(server()).get(`/api/v1/invites/${token}`).expect(200)).body.problem).toBe('used');
    expect((await ownerApi().get('/workspace/invites').expect(200)).body).toHaveLength(0);
  });

  it('refuses expired, revoked, replaced and unknown links', async () => {
    await ownerApi().post('/workspace/invites', { email: 'late@example.com' }).expect(201);
    const first = lastInviteToken();
    await ownerApi().post('/workspace/invites', { email: 'late@example.com' }).expect(201);
    const second = lastInviteToken();
    await request(server()).get(`/api/v1/invites/${first}`).expect(404); // replaced by the new one

    const late = await registerUser(t.app, 'late@example.com');
    await t.prisma.invite.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(server()).get(`/api/v1/invites/${second}`).expect(200)).body.problem).toBe('expired');
    await request(server()).post(`/api/v1/invites/${second}/accept`).set('Authorization', `Bearer ${late.token}`).expect(410);

    const fresh: InviteView = (await ownerApi().post('/workspace/invites', { email: 'late@example.com' }).expect(201)).body;
    const third = lastInviteToken();
    await ownerApi().delete(`/workspace/invites/${fresh.id}`).expect(204);
    await request(server()).get(`/api/v1/invites/${third}`).expect(404);
    await request(server()).get('/api/v1/invites/not-a-real-token-at-all-xyz').expect(404);
  });

  it('applies the role rules to invitations too', async () => {
    const admin = await join('admin@example.com', 'admin');
    const member = await join('member@example.com', 'member');
    await admin.api.post('/workspace/invites', { email: 'x@example.com', role: 'admin' }).expect(403);
    await admin.api.post('/workspace/invites', { email: 'x@example.com', role: 'member' }).expect(201);
    await member.api.post('/workspace/invites', { email: 'y@example.com', role: 'viewer' }).expect(403);
    await member.api.get('/workspace/invites').expect(403);
    const dup = await ownerApi().post('/workspace/invites', { email: 'member@example.com' }).expect(409);
    expect(dup.body.fields.email).toBeDefined();
    await ownerApi().post('/workspace/invites', { email: 'not-an-email' }).expect(400);
  });

  it('keeps the invitation unsent if the email fails', async () => {
    t.mail.failing = new Error('SMTP down');
    await ownerApi().post('/workspace/invites', { email: 'x@example.com' }).expect(400);
    t.mail.failing = null;
    expect((await ownerApi().get('/workspace/invites').expect(200)).body).toHaveLength(0);
  });

  it('updates your name and changes your password, signing out other sessions', async () => {
    const auth = { Authorization: `Bearer ${owner.token}` };
    const named: Session = (await request(server()).patch('/api/v1/auth/me').set(auth).send({ name: 'Olive Owner' }).expect(200)).body;
    expect(named.user.name).toBe('Olive Owner');

    const other = await request(server()).post('/api/v1/auth/login').send({ email: 'owner@example.com', password: 'correct-horse-battery' }).expect(200);
    const otherCookie = other.headers['set-cookie'];

    const wrong = await request(server())
      .post('/api/v1/auth/password')
      .set(auth)
      .send({ currentPassword: 'not-it-at-all', newPassword: 'a-brand-new-password' })
      .expect(400);
    expect(wrong.body.fields.currentPassword).toBeDefined();
    await request(server())
      .post('/api/v1/auth/password')
      .set(auth)
      .send({ currentPassword: 'correct-horse-battery', newPassword: 'short' })
      .expect(400);

    const changed = await request(server())
      .post('/api/v1/auth/password')
      .set(auth)
      .send({ currentPassword: 'correct-horse-battery', newPassword: 'a-brand-new-password' })
      .expect(200);
    expect(changed.headers['set-cookie']).toBeDefined();

    // The other browser's refresh cookie no longer works; the new password does.
    await request(server()).post('/api/v1/auth/refresh').set('Cookie', otherCookie).set('Origin', 'http://localhost:3000').expect(401);
    await request(server()).post('/api/v1/auth/login').send({ email: 'owner@example.com', password: 'correct-horse-battery' }).expect(401);
    await request(server()).post('/api/v1/auth/login').send({ email: 'owner@example.com', password: 'a-brand-new-password' }).expect(200);
  });
});
