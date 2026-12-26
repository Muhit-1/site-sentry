import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/**
 * Guards against server-side request forgery. Users give us addresses to visit, so a monitor must
 * never be able to reach our own network, the cloud metadata service or another private host.
 */

export interface TargetPolicy {
  /** Development only: allow private addresses and any port. */
  allowPrivate: boolean;
  /** Exact host names that skip the address block (for example the built-in demo target). */
  allowedHosts: readonly string[];
}

/** A rejected address. The message is safe to show to the user. */
export class TargetError extends Error {
  override readonly name = 'TargetError';
  constructor(
    message: string,
    /** invalid: not a usable address. private: points at a private network. dns: the name did not resolve. */
    readonly kind: 'invalid' | 'private' | 'dns' = 'invalid',
  ) {
    super(message);
  }
}

const blocked = new BlockList();
const V4_RANGES: [string, number][] = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, includes the 169.254.169.254 cloud metadata address
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, includes broadcast
];
const V6_RANGES: [string, number][] = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['100::', 64], // discard
  ['2001::', 32], // Teredo tunnelling
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4: embeds an IPv4 address we cannot trust
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // deprecated site-local
  ['ff00::', 8], // multicast
];
for (const [net, prefix] of V4_RANGES) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of V6_RANGES) blocked.addSubnet(net, prefix, 'ipv6');

/** Expands an IPv6 address to its eight 16-bit groups, or null if it is not valid. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase().split('%')[0] ?? '';
  // Turn a trailing dotted IPv4 part (::ffff:1.2.3.4) into two hex groups.
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number) as [number, number, number, number];
    if ([a, b, c, d].some((n) => n > 255)) return null;
    text = text.replace(dotted[0], `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`);
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const parts = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  const groups = parts.map((p) => parseInt(p, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

/** The IPv4 address hidden inside an IPv6 one (mapped ::ffff:a.b.c.d, or NAT64 64:ff9b::/96). */
function embeddedIpv4(address: string): string | null {
  const g = ipv6Groups(address);
  if (!g) return null;
  const firstFiveZero = g.slice(0, 5).every((x) => x === 0);
  const isMapped = firstFiveZero && g[5] === 0xffff;
  const isNat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
  if (!isMapped && !isNat64) return null;
  const hi = g[6] ?? 0;
  const lo = g[7] ?? 0;
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

/** True when the address must not be visited. Anything that is not a valid IP counts as blocked. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family === 6) {
    const inner = embeddedIpv4(address);
    if (inner) return blocked.check(inner, 'ipv4');
    return ipv6Groups(address) === null ? true : blocked.check(address, 'ipv6');
  }
  return true;
}

export interface Target {
  url: URL;
  hostname: string;
  port: number;
}

/** Static checks on an address: scheme, credentials and port. No network access. */
export function parseTarget(raw: string, policy: TargetPolicy): Target {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new TargetError('This is not a valid address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TargetError('Only http and https addresses can be monitored.');
  }
  if (url.username || url.password) {
    throw new TargetError('Remove the username and password from the address.');
  }
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const exempt = policy.allowedHosts.includes(hostname);
  if (!policy.allowPrivate && !exempt && port !== 80 && port !== 443) {
    throw new TargetError('Only ports 80 and 443 can be monitored.');
  }
  return { url, hostname, port };
}

export interface ResolvedTarget extends Target {
  /** The validated address to connect to. Connecting to this, not the name, stops DNS rebinding. */
  address: string;
  family: 4 | 6;
  dnsMs: number;
}

/**
 * Resolves the host name and refuses it if any address it points to is private. Every address is
 * checked, not only the first, because the name could rotate between safe and unsafe answers.
 */
export async function resolveTarget(target: Target, policy: TargetPolicy): Promise<ResolvedTarget> {
  const exempt = policy.allowedHosts.includes(target.hostname);
  const start = performance.now();
  const literal = isIP(target.hostname);

  let addresses: { address: string; family: number }[];
  if (literal) {
    addresses = [{ address: target.hostname, family: literal }];
  } else {
    if (!policy.allowPrivate && !exempt && /(^|\.)(localhost|local|internal|localdomain)$/.test(target.hostname)) {
      throw new TargetError('This address points to a private network, which cannot be monitored.', 'private');
    }
    try {
      addresses = await lookup(target.hostname, { all: true, verbatim: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      throw new TargetError(
        code === 'ENOTFOUND' || code === 'ENODATA'
          ? 'Could not find this domain. Check the spelling.'
          : 'The domain name lookup failed.',
        'dns',
      );
    }
  }
  if (addresses.length === 0) throw new TargetError('Could not find this domain. Check the spelling.', 'dns');

  if (!policy.allowPrivate && !exempt && addresses.some((a) => isBlockedAddress(a.address))) {
    throw new TargetError('This address points to a private network, which cannot be monitored.', 'private');
  }

  const chosen = addresses[0]!;
  return { ...target, address: chosen.address, family: chosen.family === 6 ? 6 : 4, dnsMs: Math.round(performance.now() - start) };
}
