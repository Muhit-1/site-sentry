import { describe, expect, it } from 'vitest';
import { isBlockedAddress, parseTarget, resolveTarget, TargetError, type TargetPolicy } from './ssrf.js';

const strict: TargetPolicy = { allowPrivate: false, allowedHosts: [] };
const dev: TargetPolicy = { allowPrivate: true, allowedHosts: [] };

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254', // cloud metadata
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1', // IPv4 hidden inside IPv6
    '::ffff:7f00:1', // the same address written in hex
    '::ffff:169.254.169.254',
    '64:ff9b::7f00:1', // NAT64 wrapping 127.0.0.1
    '2002:7f00:1::1', // 6to4
    '2001:0:4136:e378:8000:63bf:3fff:fdd2', // Teredo
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.0.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'allows %s',
    (address) => {
      expect(isBlockedAddress(address)).toBe(false);
    },
  );

  it('treats anything that is not an IP address as blocked', () => {
    expect(isBlockedAddress('example.com')).toBe(true);
    expect(isBlockedAddress('999.1.1.1')).toBe(true);
    expect(isBlockedAddress('')).toBe(true);
  });
});

describe('parseTarget', () => {
  it('accepts a normal public address', () => {
    const t = parseTarget('https://example.com/path?x=1', strict);
    expect(t).toMatchObject({ hostname: 'example.com', port: 443 });
    expect(parseTarget('http://example.com', strict).port).toBe(80);
  });

  it.each(['ftp://example.com', 'file:///etc/passwd', 'gopher://example.com', 'javascript:alert(1)'])(
    'rejects the scheme in %s',
    (url) => {
      expect(() => parseTarget(url, strict)).toThrow(TargetError);
    },
  );

  it('rejects an address with a username or password', () => {
    expect(() => parseTarget('https://user:pass@example.com', strict)).toThrow(/username and password/);
  });

  it('only allows ports 80 and 443 in strict mode', () => {
    expect(() => parseTarget('http://example.com:6379', strict)).toThrow(/ports 80 and 443/);
    expect(() => parseTarget('https://example.com:8443', strict)).toThrow(/ports 80 and 443/);
    expect(parseTarget('http://example.com:80', strict).port).toBe(80);
    expect(parseTarget('http://example.com:3000', dev).port).toBe(3000);
  });

  it('lets an exact allowed host use another port', () => {
    const policy: TargetPolicy = { allowPrivate: false, allowedHosts: ['demo-target'] };
    expect(parseTarget('http://demo-target:4100/ok', policy).port).toBe(4100);
    expect(() => parseTarget('http://other:4100', policy)).toThrow();
  });

  it('removes the brackets from an IPv6 host', () => {
    expect(parseTarget('http://[::1]:80/', dev).hostname).toBe('::1');
  });
});

describe('resolveTarget', () => {
  const resolve = (url: string, policy = strict) => resolveTarget(parseTarget(url, policy), policy);

  it.each([
    'http://127.0.0.1/',
    'http://10.1.2.3/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://localhost/',
    'http://printer.local/',
    'http://db.internal/',
    'http://0x7f000001/', // 127.0.0.1 written in hex: the URL parser normalises it
    'http://2130706433/', // 127.0.0.1 written as one number
    'http://127.1/', // shorthand
  ])('refuses %s', async (url) => {
    await expect(resolve(url)).rejects.toThrow(/private network/);
  });

  it('accepts a public IP address and reports the address to connect to', async () => {
    const r = await resolve('https://93.184.216.34/');
    expect(r).toMatchObject({ address: '93.184.216.34', family: 4 });
  });

  it('allows private addresses in development mode', async () => {
    const r = await resolve('http://127.0.0.1:3000/', dev);
    expect(r.address).toBe('127.0.0.1');
  });

  it('allows a private address for an exact allowed host name', async () => {
    const policy: TargetPolicy = { allowPrivate: false, allowedHosts: ['127.0.0.1'] };
    await expect(resolve('http://127.0.0.1:4100/', policy)).resolves.toMatchObject({ address: '127.0.0.1' });
    await expect(resolve('http://127.0.0.2/', policy)).rejects.toThrow(/private network/);
  });

  it('reports a domain that does not exist', async () => {
    await expect(resolve('http://this-domain-does-not-exist.invalid/')).rejects.toThrow(/Could not find this domain/);
  });
});
