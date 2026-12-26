import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runHttpCheck, type CheckConfig } from './http-check.js';
import type { TargetPolicy } from './ssrf.js';

const dev: TargetPolicy = { allowPrivate: true, allowedHosts: [] };

let server: http.Server;
let base: string;
let hits: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url} host=${req.headers.host}`);
    const url = new URL(req.url ?? '/', 'http://x');
    switch (url.pathname) {
      case '/ok':
        res.end('<html><body>Welcome to the Shop</body></html>');
        break;
      case '/teapot':
        res.statusCode = 418;
        res.end('short and stout');
        break;
      case '/error':
        res.statusCode = 500;
        res.end('boom');
        break;
      case '/redirect':
        res.writeHead(302, { Location: '/ok' });
        res.end();
        break;
      case '/loop':
        res.writeHead(302, { Location: '/loop' });
        res.end();
        break;
      case '/to-metadata':
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        break;
      case '/slow':
        // Never answers: the check must give up on its own.
        break;
      case '/huge':
        res.write('a'.repeat(2 * 1024 * 1024));
        res.end(' needle');
        break;
      default:
        res.statusCode = 404;
        res.end('not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const check = (path: string, extra: Partial<CheckConfig> = {}, policy = dev) =>
  runHttpCheck(
    { url: `${base}${path}`, method: 'GET', timeoutMs: 3000, expectedStatus: null, keyword: null, ...extra },
    policy,
  );

describe('runHttpCheck', () => {
  it('passes for a 200 response and measures timings', async () => {
    hits = [];
    const r = await check('/ok');
    expect(r).toMatchObject({ ok: true, statusCode: 200, error: null, finalUrl: `${base}/ok` });
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(r.connectMs).not.toBeNull();
    expect(r.tlsMs).toBeNull(); // plain http
    expect(hits[0]).toContain(`host=${new URL(base).host}`); // the real Host header is sent
  });

  it('fails on a 5xx response', async () => {
    const r = await check('/error');
    expect(r).toMatchObject({ ok: false, statusCode: 500 });
    expect(r.error).toMatch(/status 500/);
  });

  it('fails on a 404 when any 2xx is expected', async () => {
    expect((await check('/missing')).ok).toBe(false);
  });

  it('passes when the expected status is exactly what came back', async () => {
    expect((await check('/teapot', { expectedStatus: 418 })).ok).toBe(true);
    const wrong = await check('/ok', { expectedStatus: 201 });
    expect(wrong).toMatchObject({ ok: false, statusCode: 200 });
    expect(wrong.error).toBe('Expected status 201 but got 200.');
  });

  it('follows a redirect and reports the final address', async () => {
    const r = await check('/redirect');
    expect(r).toMatchObject({ ok: true, statusCode: 200, finalUrl: `${base}/ok` });
  });

  it('stops after three redirects', async () => {
    const r = await check('/loop');
    expect(r).toMatchObject({ ok: false, error: 'Too many redirects.' });
  });

  it('finds a keyword, ignoring case', async () => {
    expect((await check('/ok', { keyword: 'welcome to the shop' })).ok).toBe(true);
  });

  it('fails when the keyword is missing, even with a 200', async () => {
    const r = await check('/ok', { keyword: 'checkout' });
    expect(r).toMatchObject({ ok: false, statusCode: 200 });
    expect(r.error).toContain('"checkout" was not found');
  });

  it('does not read a body for a HEAD request', async () => {
    hits = [];
    const r = await check('/ok', { method: 'HEAD' });
    expect(r.ok).toBe(true);
    expect(hits[0]).toMatch(/^HEAD /);
  });

  it('stops reading a huge page instead of loading all of it', async () => {
    const r = await check('/huge', { keyword: 'needle' });
    // The keyword sits past the 512 KiB cap, so it is not seen. The check still ends quickly.
    expect(r.ok).toBe(false);
    expect(r.latencyMs).toBeLessThan(3000);
  });

  it('gives up when the server never answers', async () => {
    const started = Date.now();
    const r = await check('/slow', { timeoutMs: 1000 });
    expect(r).toMatchObject({ ok: false, error: 'No response within 1 seconds.' });
    expect(Date.now() - started).toBeLessThan(2500);
  });

  it('reports a refused connection', async () => {
    const dead = http.createServer();
    await new Promise<void>((resolve) => dead.listen(0, '127.0.0.1', resolve));
    const port = (dead.address() as AddressInfo).port;
    await new Promise<void>((resolve) => dead.close(() => resolve()));
    const r = await runHttpCheck(
      { url: `http://127.0.0.1:${port}/`, method: 'GET', timeoutMs: 3000, expectedStatus: null, keyword: null },
      dev,
    );
    expect(r).toMatchObject({ ok: false, error: 'The server refused the connection.' });
  });

  describe('safety', () => {
    it('never connects to a private address in strict mode', async () => {
      hits = [];
      const r = await check('/ok', {}, { allowPrivate: false, allowedHosts: [] });
      expect(r).toMatchObject({ ok: false });
      expect(r.error).toMatch(/private network|ports 80 and 443/);
      expect(hits).toHaveLength(0);
    });

    it('checks the address again after a redirect', async () => {
      hits = [];
      // The first host is allowed by name, but the redirect points at the cloud metadata address.
      const policy: TargetPolicy = { allowPrivate: false, allowedHosts: ['127.0.0.1'] };
      const r = await check('/to-metadata', {}, policy);
      expect(r).toMatchObject({ ok: false });
      expect(r.error).toMatch(/private network/);
      expect(hits).toEqual([expect.stringContaining('GET /to-metadata')]); // nothing else was requested
    });

    it('refuses an address with credentials and a non-http scheme', async () => {
      const a = await runHttpCheck({ url: 'http://user:pw@example.com', method: 'GET', timeoutMs: 1000, expectedStatus: null, keyword: null }, dev);
      expect(a.error).toMatch(/username and password/);
      const b = await runHttpCheck({ url: 'file:///etc/passwd', method: 'GET', timeoutMs: 1000, expectedStatus: null, keyword: null }, dev);
      expect(b.error).toMatch(/Only http and https/);
    });
  });
});
