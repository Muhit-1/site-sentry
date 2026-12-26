import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type { TLSSocket } from 'node:tls';
import type { CheckOutcome } from '@sitesentry/shared';
import { parseTarget, resolveTarget, TargetError, type ResolvedTarget, type TargetPolicy } from './ssrf.js';

export interface CheckConfig {
  url: string;
  method: 'GET' | 'HEAD';
  timeoutMs: number;
  /** null means any 2xx counts as success. */
  expectedStatus: number | null;
  keyword: string | null;
}

const MAX_REDIRECTS = 3;
/** Pages are read only as far as needed. This caps memory and time on huge responses. */
const MAX_BODY_BYTES = 512 * 1024;
const USER_AGENT = 'SiteSentry/1.0 (uptime monitor)';

interface Hop {
  status: number;
  location: string | null;
  body: string;
  connectMs: number | null;
  tlsMs: number | null;
  totalMs: number;
  cert: { expiresAt: string; issuer: string | null } | null;
}

/** Turns a low-level network error into a sentence a person can act on. */
export function describeNetworkError(err: unknown, timeoutMs: number): string {
  const e = err as NodeJS.ErrnoException & { reason?: string };
  switch (e.code) {
    case 'ABORT_ERR':
    case 'ETIMEDOUT':
      return `No response within ${Math.round(timeoutMs / 1000)} seconds.`;
    case 'ECONNREFUSED':
      return 'The server refused the connection.';
    case 'ECONNRESET':
      return 'The connection was closed by the server.';
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return 'The server could not be reached.';
    case 'CERT_HAS_EXPIRED':
      return 'The SSL certificate has expired.';
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
      return 'The SSL certificate is self-signed.';
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':
      return 'The SSL certificate chain could not be verified.';
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return 'The SSL certificate does not match this domain.';
    case 'HPE_INVALID_CONSTANT':
      return 'The server sent a response that is not valid HTTP.';
    default:
      return e.code ? `Network error (${e.code}).` : 'The request failed.';
  }
}

function requestOnce(target: ResolvedTarget, config: CheckConfig, deadlineMs: number): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const started = performance.now();
    let connectMs: number | null = null;
    let tlsMs: number | null = null;
    let cert: Hop['cert'] = null;
    const chunks: Buffer[] = [];
    let received = 0;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadlineMs);
    const done = (fn: () => void) => {
      clearTimeout(timer);
      fn();
    };

    const options: https.RequestOptions = {
      // Connect to the address we validated. The Host header and SNI keep the real name.
      host: target.address,
      family: target.family,
      port: target.port,
      method: config.method,
      path: `${target.url.pathname}${target.url.search}`,
      headers: {
        Host: target.url.host,
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        'Accept-Encoding': 'identity',
      },
      signal: controller.signal,
      agent: false,
      ...(isHttps && !isIP(target.hostname) ? { servername: target.hostname } : {}),
    };

    const req = (isHttps ? https : http).request(options, (res) => {
      const status = res.statusCode ?? 0;
      const wantBody = config.keyword !== null && config.method === 'GET' && status >= 200 && status < 300;
      const location = typeof res.headers.location === 'string' ? res.headers.location : null;

      const finish = () =>
        done(() =>
          resolve({
            status,
            location,
            body: Buffer.concat(chunks).toString('utf8'),
            connectMs,
            tlsMs,
            totalMs: Math.round(performance.now() - started),
            cert,
          }),
        );

      if (!wantBody) {
        // Headers are enough. Drop the body so a huge page cannot slow the check down.
        res.destroy();
        finish();
        return;
      }
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        chunks.push(chunk);
        if (received >= MAX_BODY_BYTES) {
          res.destroy();
          finish();
        }
      });
      res.on('end', finish);
      res.on('error', () => finish());
    });

    req.on('socket', (socket) => {
      socket.once('connect', () => {
        connectMs = Math.round(performance.now() - started);
      });
      socket.once('secureConnect', () => {
        tlsMs = Math.round(performance.now() - started) - (connectMs ?? 0);
        // Remember when the certificate runs out, so expiry can be warned about weeks ahead.
        const peer = (socket as TLSSocket).getPeerCertificate?.();
        const expires = peer?.valid_to ? new Date(peer.valid_to) : null;
        if (expires && !Number.isNaN(expires.getTime())) {
          const issuer = peer.issuer?.O ?? peer.issuer?.CN ?? null;
          cert = { expiresAt: expires.toISOString(), issuer: Array.isArray(issuer) ? (issuer[0] ?? null) : issuer };
        }
      });
    });
    req.on('error', (err) => done(() => reject(err)));
    req.end();
  });
}

/**
 * Runs one check. Never throws: every failure is reported in the outcome, so a broken site or a
 * rejected address is a failed check, not a crashed worker.
 */
export async function runHttpCheck(config: CheckConfig, policy: TargetPolicy): Promise<CheckOutcome> {
  const started = performance.now();
  const fail = (error: string, extra: Partial<CheckOutcome> = {}): CheckOutcome => ({
    ok: false,
    statusCode: null,
    latencyMs: null,
    dnsMs: null,
    connectMs: null,
    tlsMs: null,
    error,
    finalUrl: null,
    ...extra,
  });

  let current = config.url;
  let dnsMs = 0;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const remaining = config.timeoutMs - (performance.now() - started);
      if (remaining <= 0) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });

      // Validated again on every hop, including after each redirect.
      const target = await resolveTarget(parseTarget(current, policy), policy);
      dnsMs += target.dnsMs;
      const result = await requestOnce(target, config, remaining);

      const isRedirect = [301, 302, 303, 307, 308].includes(result.status) && result.location;
      if (isRedirect) {
        if (hop === MAX_REDIRECTS) {
          return fail('Too many redirects.', { statusCode: result.status, finalUrl: current });
        }
        current = new URL(result.location!, current).toString();
        continue;
      }

      const latencyMs = Math.round(performance.now() - started);
      const base: CheckOutcome = {
        ok: true,
        statusCode: result.status,
        latencyMs,
        dnsMs,
        connectMs: result.connectMs,
        tlsMs: result.tlsMs,
        error: null,
        finalUrl: current,
        cert: result.cert,
      };

      const statusOk =
        config.expectedStatus === null ? result.status >= 200 && result.status < 300 : result.status === config.expectedStatus;
      if (!statusOk) {
        return {
          ...base,
          ok: false,
          error:
            config.expectedStatus === null
              ? `The server answered with status ${result.status}.`
              : `Expected status ${config.expectedStatus} but got ${result.status}.`,
        };
      }
      if (config.keyword && config.method === 'GET' && !result.body.toLowerCase().includes(config.keyword.toLowerCase())) {
        return { ...base, ok: false, error: `The text "${config.keyword}" was not found on the page.` };
      }
      return base;
    }
    return fail('Too many redirects.');
  } catch (err) {
    if (err instanceof TargetError) return fail(err.message, { dnsMs: dnsMs || null });
    if (err instanceof TypeError) return fail('The server sent an invalid redirect address.');
    return fail(describeNetworkError(err, config.timeoutMs), { dnsMs: dnsMs || null });
  }
}
