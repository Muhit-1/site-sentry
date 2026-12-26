import type { AddressInfo } from 'node:net';
import { LIVE_PATH, type LiveEvent } from '@sitesentry/shared';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, createTestApp, registerUser, startTargetServer, waitFor, type TargetServer, type TestApp, type TestUser } from './helpers.js';

describe('live updates (integration)', () => {
  let t: TestApp;
  let site: TargetServer;
  let base: string;
  let alice: TestUser;
  let bob: TestUser;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    site = await startTargetServer();
    await t.app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await site.close();
    await t.close();
  });
  beforeEach(async () => {
    await t.reset();
    alice = await registerUser(t.app, 'alice@example.com', 'Alice Co');
    bob = await registerUser(t.app, 'bob@example.com', 'Bob Co');
  });
  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });

  /** Connects and resolves with the outcome: 'ready' or 'denied'. */
  function connect(auth: Record<string, unknown>): Promise<{ socket: Socket; outcome: 'ready' | 'denied'; events: LiveEvent[] }> {
    const socket = io(base, { path: LIVE_PATH, addTrailingSlash: false, auth, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(socket);
    const events: LiveEvent[] = [];
    socket.on('live', (e: LiveEvent) => events.push(e));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No answer from the live server')), 4000);
      socket.once('ready', () => {
        clearTimeout(timer);
        resolve({ socket, outcome: 'ready', events });
      });
      socket.once('denied', () => {
        clearTimeout(timer);
        resolve({ socket, outcome: 'denied', events });
      });
    });
  }

  it('lets members in and keeps everyone else out', async () => {
    expect((await connect({ token: alice.token, workspaceId: alice.workspaceId })).outcome).toBe('ready');
    expect((await connect({ token: alice.token, workspaceId: bob.workspaceId })).outcome).toBe('denied');
    expect((await connect({ token: 'not-a-token', workspaceId: alice.workspaceId })).outcome).toBe('denied');
    expect((await connect({ token: alice.token, workspaceId: 'nope' })).outcome).toBe('denied');
    expect((await connect({})).outcome).toBe('denied');
  });

  it('nudges only the workspace where something changed', async () => {
    const a = await connect({ token: alice.token, workspaceId: alice.workspaceId });
    const b = await connect({ token: bob.token, workspaceId: bob.workspaceId });

    const created = await as(t.app, alice, alice.workspaceId).post('/monitors', { name: 'Shop', url: site.url }).expect(201);
    const id = created.body.id as string;

    await waitFor(async () => a.events.some((e) => e.type === 'monitor.changed' && e.monitorId === id));
    // The first check runs straight away and announces itself too.
    await waitFor(async () => a.events.some((e) => e.type === 'monitor.checked' && e.monitorId === id));
    await new Promise((r) => setTimeout(r, 200));
    expect(b.events).toEqual([]);

    // Events carry ids only, never data.
    for (const e of a.events) expect(Object.keys(e).sort()).toEqual(['monitorId', 'type']);
  });
});
