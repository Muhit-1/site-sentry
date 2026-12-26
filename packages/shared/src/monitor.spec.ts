import { describe, expect, it } from 'vitest';
import { applyCheck, monitorInputSchema, type StateSnapshot } from './monitor.js';

const up: StateSnapshot = { state: 'UP', failCount: 0, successCount: 0 };

/** Feeds a list of results (true = ok) through the machine and returns every step. */
function run(start: StateSnapshot, results: boolean[]) {
  const steps = [];
  let current = start;
  for (const ok of results) {
    const step = applyCheck(current, ok);
    steps.push(step);
    current = step;
  }
  return steps;
}

describe('applyCheck', () => {
  it('stays UP while checks pass', () => {
    const steps = run(up, [true, true, true]);
    expect(steps.every((s) => s.state === 'UP' && s.changed === null)).toBe(true);
  });

  it('goes SUSPECT on the first failure and back to UP on a success', () => {
    const [a, b] = run(up, [false, true]);
    expect(a).toMatchObject({ state: 'SUSPECT', failCount: 1, changed: { from: 'UP', to: 'SUSPECT' } });
    expect(b).toMatchObject({ state: 'UP', failCount: 0, changed: { from: 'SUSPECT', to: 'UP' } });
  });

  it('goes DOWN only after three failures in a row', () => {
    const steps = run(up, [false, false, false]);
    expect(steps.map((s) => s.state)).toEqual(['SUSPECT', 'SUSPECT', 'DOWN']);
    expect(steps[2]!.changed).toEqual({ from: 'SUSPECT', to: 'DOWN' });
  });

  it('does not count failures that are separated by a success', () => {
    const steps = run(up, [false, false, true, false, false]);
    expect(steps.at(-1)!.state).toBe('SUSPECT');
  });

  it('needs two successes in a row to leave DOWN', () => {
    const down: StateSnapshot = { state: 'DOWN', failCount: 3, successCount: 0 };
    const steps = run(down, [true, true]);
    expect(steps.map((s) => s.state)).toEqual(['RECOVERING', 'UP']);
    expect(steps[1]!.changed).toEqual({ from: 'RECOVERING', to: 'UP' });
  });

  it('falls back to DOWN when a recovering monitor fails again', () => {
    const down: StateSnapshot = { state: 'DOWN', failCount: 3, successCount: 0 };
    const steps = run(down, [true, false]);
    expect(steps.map((s) => s.state)).toEqual(['RECOVERING', 'DOWN']);
  });

  it('needs the successes in a row, not in total', () => {
    const down: StateSnapshot = { state: 'DOWN', failCount: 3, successCount: 0 };
    const steps = run(down, [true, false, true, false, true]);
    expect(steps.at(-1)!.state).toBe('RECOVERING');
  });

  it('never changes a paused or maintenance monitor', () => {
    for (const state of ['PAUSED', 'MAINTENANCE'] as const) {
      const steps = run({ state, failCount: 0, successCount: 0 }, [false, false, false, true]);
      expect(steps.every((s) => s.state === state && s.changed === null)).toBe(true);
    }
  });
});

describe('monitorInputSchema', () => {
  const valid = { name: 'Shop', url: 'https://example.com' };

  it('applies defaults', () => {
    expect(monitorInputSchema.parse(valid)).toMatchObject({
      method: 'GET',
      intervalSec: 60,
      timeoutMs: 10000,
      expectedStatus: null,
      keyword: null,
    });
  });

  it('trims the name and the address', () => {
    const m = monitorInputSchema.parse({ name: '  Shop  ', url: '  https://example.com/a  ' });
    expect(m.name).toBe('Shop');
    expect(m.url).toBe('https://example.com/a');
  });

  it.each(['ftp://example.com', 'javascript:alert(1)', 'example.com', 'file:///etc/passwd', ''])(
    'rejects the address %j',
    (url) => {
      expect(monitorInputSchema.safeParse({ ...valid, url }).success).toBe(false);
    },
  );

  it('only allows 1, 5 or 15 minute intervals', () => {
    expect(monitorInputSchema.safeParse({ ...valid, intervalSec: 300 }).success).toBe(true);
    expect(monitorInputSchema.safeParse({ ...valid, intervalSec: 10 }).success).toBe(false);
  });

  it('refuses a keyword on a HEAD request', () => {
    const result = monitorInputSchema.safeParse({ ...valid, method: 'HEAD', keyword: 'hello' });
    expect(result.success).toBe(false);
  });
});
