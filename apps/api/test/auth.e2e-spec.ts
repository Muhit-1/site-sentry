import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DemoAccountService } from '../src/auth/demo-account.service.js';
import { createTestApp, type TestApp } from './helpers.js';

const PASSWORD = 'correct-horse-battery';
const signup = (email = 'ada@example.com') => ({
  email,
  password: PASSWORD,
  name: 'Ada',
  workspaceName: 'Ada Studio',
});

describe('auth (integration)', () => {
  let t: TestApp;
  const server = () => t.app.getHttpServer();

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.reset();
  });

  describe('register', () => {
    it('creates the account, an owner workspace, a refresh cookie and a verification email', async () => {
      const res = await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);

      expect(res.body.user).toMatchObject({ email: 'ada@example.com', name: 'Ada', emailVerified: false });
      expect(res.body.workspaces).toHaveLength(1);
      expect(res.body.workspaces[0]).toMatchObject({ name: 'Ada Studio', role: 'owner', isDemo: false });
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');

      const cookie = (res.headers['set-cookie'] as unknown as string[]).join(';');
      expect(cookie).toContain('ss_refresh=');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      // A readable flag (not HttpOnly, no secret) lets the web app skip pointless refresh calls.
      const hint = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('ss_session='))!;
      expect(hint).toContain('ss_session=1');
      expect(hint).not.toContain('HttpOnly');

      expect(t.mail.last().to).toBe('ada@example.com');
      expect(t.mail.last().text).toMatch(/\/verify-email\?token=/);
    });

    it('stores a hash of the password, never the password', async () => {
      await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'ada@example.com' } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.passwordHash).not.toContain(PASSWORD);
    });

    it('rejects an email that is already registered', async () => {
      await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const res = await request(server()).post('/api/v1/auth/register').send(signup()).expect(409);
      expect(res.body.fields.email).toBeDefined();
    });

    it('treats email case and spaces as the same address', async () => {
      await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      await request(server()).post('/api/v1/auth/register').send(signup('  ADA@Example.com ')).expect(409);
    });

    it('returns a message per field for invalid input', async () => {
      const res = await request(server())
        .post('/api/v1/auth/register')
        .send({ email: 'nope', password: 'short', workspaceName: 'x' })
        .expect(400);
      expect(Object.keys(res.body.fields).sort()).toEqual(['email', 'password', 'workspaceName']);
    });
  });

  describe('login', () => {
    beforeEach(async () => {
      await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
    });

    it('logs in with the right password', async () => {
      const res = await request(server())
        .post('/api/v1/auth/login')
        .send({ email: 'ADA@example.com', password: PASSWORD })
        .expect(200);
      expect(res.body.user.email).toBe('ada@example.com');
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const wrong = await request(server())
        .post('/api/v1/auth/login')
        .send({ email: 'ada@example.com', password: 'wrong-password-1' })
        .expect(401);
      const unknown = await request(server())
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong-password-1' })
        .expect(401);
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('blocks the eleventh attempt for one email inside 15 minutes', async () => {
      for (let i = 0; i < 10; i++) {
        await request(server()).post('/api/v1/auth/login').send({ email: 'ada@example.com', password: 'bad-pass-12345' }).expect(401);
      }
      const res = await request(server())
        .post('/api/v1/auth/login')
        .send({ email: 'ada@example.com', password: PASSWORD })
        .expect(429);
      expect(res.body.message).toMatch(/too many attempts/i);
    });
  });

  describe('me', () => {
    it('needs a token', async () => {
      await request(server()).get('/api/v1/auth/me').expect(401);
      await request(server()).get('/api/v1/auth/me').set('Authorization', 'Bearer not-a-token').expect(401);
    });

    it('returns the logged-in user and their workspaces', async () => {
      const reg = await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const res = await request(server())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${reg.body.accessToken}`)
        .expect(200);
      expect(res.body.user.email).toBe('ada@example.com');
      expect(res.body.workspaces[0].role).toBe('owner');
    });
  });

  describe('refresh and logout', () => {
    it('rotates the refresh token and rejects the old one', async () => {
      const agent = request.agent(server());
      await agent.post('/api/v1/auth/register').send(signup()).expect(201);
      const firstCookie = (await t.prisma.refreshToken.findFirstOrThrow()).tokenHash;

      const res = await agent.post('/api/v1/auth/refresh').expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));

      const tokens = await t.prisma.refreshToken.findMany({ orderBy: { createdAt: 'asc' } });
      expect(tokens).toHaveLength(2);
      expect(tokens[0]!.tokenHash).toBe(firstCookie);
      expect(tokens[0]!.revokedAt).not.toBeNull();
      expect(tokens[1]!.revokedAt).toBeNull();
    });

    it('signs the user out everywhere when a used token is replayed later', async () => {
      const reg = await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const oldCookie = (reg.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;

      // First use rotates the token (this is the real browser).
      const rotated = await request(server()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(200);
      const newCookie = (rotated.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;

      // A minute later, someone replays the old token: it fails and kills the new one too.
      await t.prisma.refreshToken.updateMany({
        where: { revokedAt: { not: null } },
        data: { revokedAt: new Date(Date.now() - 60_000) },
      });
      await request(server()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(401);
      await request(server()).post('/api/v1/auth/refresh').set('Cookie', newCookie).expect(401);
    });

    it('does not sign anyone out when two tabs refresh at the same moment', async () => {
      const reg = await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const oldCookie = (reg.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;

      const rotated = await request(server()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(200);
      const newCookie = (rotated.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;

      // The second tab still holds the old token for a moment. It is refused, but the session survives.
      await request(server()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(401);
      await request(server()).post('/api/v1/auth/refresh').set('Cookie', newCookie).expect(200);
    });

    it('refuses to refresh without a cookie', async () => {
      await request(server()).post('/api/v1/auth/refresh').expect(401);
    });

    it('refuses a refresh that comes from another website', async () => {
      const agent = request.agent(server());
      await agent.post('/api/v1/auth/register').send(signup()).expect(201);
      await agent.post('/api/v1/auth/refresh').set('Origin', 'https://evil.example').expect(403);
      await agent.post('/api/v1/auth/refresh').set('Origin', 'http://localhost:3000').expect(200);
    });

    it('logout ends the session', async () => {
      const agent = request.agent(server());
      await agent.post('/api/v1/auth/register').send(signup()).expect(201);
      const out = await agent.post('/api/v1/auth/logout').expect(204);
      expect((out.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(/ss_session=;/);
      await agent.post('/api/v1/auth/refresh').expect(401);
    });
  });

  describe('email verification', () => {
    const tokenFromMail = () => /token=([\w-]+)/.exec(t.mail.last().text)![1]!;

    it('confirms the address once', async () => {
      const reg = await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const token = tokenFromMail();

      await request(server()).post('/api/v1/auth/verify-email').send({ token }).expect(204);
      const me = await request(server()).get('/api/v1/auth/me').set('Authorization', `Bearer ${reg.body.accessToken}`);
      expect(me.body.user.emailVerified).toBe(true);

      await request(server()).post('/api/v1/auth/verify-email').send({ token }).expect(400);
    });

    it('rejects a made-up token', async () => {
      await request(server()).post('/api/v1/auth/verify-email').send({ token: 'x'.repeat(43) }).expect(400);
    });

    it('sends a new link on request, and stops once confirmed', async () => {
      const reg = await request(server()).post('/api/v1/auth/register').send(signup()).expect(201);
      const auth = { Authorization: `Bearer ${reg.body.accessToken}` };

      await request(server()).post('/api/v1/auth/resend-verification').set(auth).expect(204);
      expect(t.mail.sent).toHaveLength(2);

      await request(server()).post('/api/v1/auth/verify-email').send({ token: tokenFromMail() }).expect(204);
      await request(server()).post('/api/v1/auth/resend-verification').set(auth).expect(400);
    });
  });

  describe('demo account', () => {
    beforeEach(async () => {
      await t.app.get(DemoAccountService).ensure();
    });

    it('prints the public credentials', async () => {
      const res = await request(server()).get('/api/v1/auth/demo-credentials').expect(200);
      expect(res.body).toEqual({ email: 'demo@example.com', password: 'demo-pass-1234' });
    });

    it('logs in as a read-only viewer of the demo workspace', async () => {
      const res = await request(server())
        .post('/api/v1/auth/login')
        .send({ email: 'demo@example.com', password: 'demo-pass-1234' })
        .expect(200);
      expect(res.body.workspaces).toHaveLength(1);
      expect(res.body.workspaces[0]).toMatchObject({ role: 'viewer', isDemo: true });
      expect(res.body.user.emailVerified).toBe(true);
    });
  });
});
