'use client';

import { useEffect, useState } from 'react';

type State = 'checking' | 'ok' | 'down';

/** Reads the real API health, so the footer never claims "all normal" when it is not. */
export function StatusChip() {
  const [state, setState] = useState<State>('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/health', { signal: controller.signal, cache: 'no-store' })
      .then((res) => setState(res.ok ? 'ok' : 'down'))
      .catch((err: unknown) => {
        if ((err as Error).name !== 'AbortError') setState('down');
      });
    return () => controller.abort();
  }, []);

  const label = { checking: 'Checking status', ok: 'All systems normal', down: 'Some systems are down' }[state];

  return (
    <span
      role="status"
      className="inline-flex min-h-11 items-center gap-2.5 self-start rounded-full border border-forest-line px-4 text-sm text-forest-text"
    >
      {state === 'down' ? (
        <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
          <rect width="9" height="9" fill="#ff9b7a" />
        </svg>
      ) : (
        <span className={`size-2 rounded-full bg-mint ${state === 'ok' ? 'anim-pulse' : 'opacity-40'}`} />
      )}
      {label}
    </span>
  );
}
