'use client';

import { useState } from 'react';

type Kind = 'up' | 'warn' | 'down';

interface Row {
  name: string;
  host: string;
  status: string;
  kind: Kind;
  resp: string;
  uptime: string;
  spark: string;
}

const CALM = 'M0 14 L10 12 L20 15 L30 11 L40 13 L50 10 L60 14 L70 12 L80 13';

const FIXED_ROWS: Row[] = [
  { name: 'Demo shop', host: 'shop.demo.site', status: 'Up', kind: 'up', resp: '212 ms', uptime: '99.98%', spark: CALM },
  {
    name: 'Slow API',
    host: 'api.demo.site',
    status: 'Slow',
    kind: 'warn',
    resp: '2.4 s',
    uptime: '99.71%',
    spark: 'M0 16 L10 12 L20 9 L30 13 L40 6 L50 10 L60 4 L70 8 L80 5',
  },
  {
    name: 'Checkout SSL',
    host: 'pay.demo.site',
    status: 'SSL ends in 6 days',
    kind: 'warn',
    resp: '188 ms',
    uptime: '100%',
    spark: 'M0 13 L10 14 L20 12 L30 13 L40 12 L50 14 L60 12 L70 13 L80 12',
  },
  {
    name: 'Old offer page',
    host: 'demo.site/old-offer',
    status: 'Down',
    kind: 'down',
    resp: '404',
    uptime: '96.10%',
    spark: 'M0 12 L10 13 L20 11 L30 12 L40 13 L48 12 L52 22 L80 22',
  },
];

const breakable = (broken: boolean): Row =>
  broken
    ? {
        name: 'Breakable site',
        host: 'break.demo.site',
        status: 'Down',
        kind: 'down',
        resp: '500',
        uptime: '99.40%',
        spark: 'M0 13 L10 12 L20 14 L30 12 L40 13 L50 12 L58 13 L62 22 L80 22',
      }
    : { name: 'Breakable site', host: 'break.demo.site', status: 'Up', kind: 'up', resp: '164 ms', uptime: '99.42%', spark: CALM };

const COLOR: Record<Kind, string> = { up: 'text-ink', warn: 'text-warn', down: 'text-down' };
const STROKE: Record<Kind, string> = { up: '#12322a', warn: '#7a5200', down: '#b23a1f' };

/** Status is always a shape plus a word, never colour alone. */
function StatusMark({ kind }: { kind: Kind }) {
  if (kind === 'down')
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <rect x="1" y="1" width="10" height="10" fill="#b23a1f" />
      </svg>
    );
  if (kind === 'warn')
    return (
      <svg width="13" height="12" viewBox="0 0 13 12" aria-hidden="true">
        <path d="M6.5 1 L12 11 L1 11 Z" fill="none" stroke="#7a5200" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="5" fill="#12322a" />
    </svg>
  );
}

const GRID = 'grid grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_88px_80px_112px] gap-3.5 px-6';

export function Demo() {
  const [broken, setBroken] = useState(false);
  const [acked, setAcked] = useState(false);
  const [tried, setTried] = useState(false);

  const rows = [...FIXED_ROWS, breakable(broken)];
  const down = rows.filter((r) => r.kind === 'down').length;

  function toggle() {
    setBroken((b) => !b);
    setAcked(false);
    setTried(true);
  }

  return (
    <section id="demo" className="mx-auto max-w-[1240px] px-6 pb-[104px] pt-[120px] sm:px-8">
      <div className="reveal mb-10 flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-[640px]">
          <h2 className="m-0 mb-3 font-display text-[clamp(34px,4.2vw,58px)] font-semibold leading-none tracking-[-0.035em]">
            Break a site. Watch it recover.
          </h2>
          <p className="m-0 text-[17px] text-ink-soft">
            This is the live demo in miniature. Break the test site, and the dashboard opens an incident the way it
            would for yours.
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-pressed={broken}
          className={`btn-lift min-h-[52px] cursor-pointer rounded-full border-0 px-[26px] py-3.5 text-base font-semibold text-ground ${
            broken ? 'bg-ink' : 'bg-down'
          }`}
          style={tried ? undefined : { animation: 'ss-ring 2.4s ease-out 4.2s infinite' }}
        >
          {broken ? 'Fix the site' : 'Break the site'}
        </button>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="reveal min-w-0 flex-[999_1_620px] overflow-hidden rounded-card border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-[18px]">
            <span className="flex items-center gap-2.5 font-display text-[19px] font-semibold">
              Monitors
              <span className="font-mono text-[10px] font-normal text-label">Sample data</span>
            </span>
            <span className="font-mono text-[11px] text-label" aria-live="polite">
              {rows.length - down} up · {down} down
            </span>
          </div>
          <div className="overflow-x-auto">
            <div role="table" aria-label="Monitors" className="min-w-[660px] text-[15px]">
              <div role="row" className={`${GRID} py-3 font-mono text-[11px] text-label`}>
                <span role="columnheader">Monitor</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Last hour</span>
                <span role="columnheader" className="text-right">
                  Response
                </span>
                <span role="columnheader" className="text-right">
                  Uptime, 30 d
                </span>
              </div>
              {rows.map((m) => {
                const flash = m.name === 'Breakable site' && broken;
                return (
                  <div
                    key={m.name + m.status}
                    role="row"
                    className={`${GRID} items-center border-t border-line-soft py-3.5`}
                    style={flash ? { background: 'rgba(178,58,31,.07)', animation: 'ss-flash 1.4s ease-out' } : undefined}
                  >
                    <div role="cell">
                      <div className="font-semibold">{m.name}</div>
                      <div className="font-mono text-[11px] text-label">{m.host}</div>
                    </div>
                    <div role="cell">
                      <span className={`inline-flex items-center gap-2 font-medium ${COLOR[m.kind]}`}>
                        <StatusMark kind={m.kind} />
                        {m.status}
                      </span>
                    </div>
                    <div role="cell">
                      <svg width="80" height="24" viewBox="0 0 80 24" aria-hidden="true">
                        <path d={m.spark} fill="none" stroke={STROKE[m.kind]} strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <div role="cell" className="text-right font-mono text-[13px]">
                      {m.resp}
                    </div>
                    <div role="cell" className="text-right font-mono text-[13px]">
                      {m.uptime}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <aside
          aria-label="Incident"
          aria-live="polite"
          className="reveal flex min-w-0 flex-[1_1_360px] flex-col gap-5 rounded-card bg-forest p-7 text-forest-text"
        >
          {broken ? <Incident acked={acked} onAck={() => setAcked(true)} /> : <Calm />}
        </aside>
      </div>
    </section>
  );
}

function Calm() {
  return (
    <div className="flex flex-col gap-3">
      <span className="inline-flex items-center gap-2 font-mono text-[11px] text-forest-label">
        <span className="anim-pulse size-[7px] rounded-full bg-forest-text" />
        Watching · next check in 20 s
      </span>
      <p className="m-0 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.02em]">
        No open incident on Breakable site.
      </p>
      <p className="m-0 text-forest-soft">
        Select Break the site. After three failed checks, the incident, its alert and the AI suggestion appear here,
        in that order.
      </p>
    </div>
  );
}

const STEP = (delay: number) => ({ animation: `ss-up 0.4s ease-out ${delay}s both` });

function Incident({ acked, onAck }: { acked: boolean; onAck: () => void }) {
  return (
    <div className="flex flex-col gap-[18px]">
      <div style={{ animation: 'ss-up 0.5s ease-out both' }}>
        <span className="inline-flex items-center gap-2 font-mono text-[11px] text-down-soft">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect width="10" height="10" fill="#ff9b7a" />
          </svg>
          Incident open · 14:02
        </span>
        <p className="m-0 mt-2 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.02em]">
          Breakable site is down
        </p>
      </div>

      <ol className="m-0 flex list-none flex-col gap-2 border-l border-label p-0 pl-4 font-mono text-xs text-forest-soft">
        <li style={STEP(0.15)}>14:02:10 · Check failed · 500</li>
        <li style={STEP(0.3)}>14:02:30 · Check failed · 500</li>
        <li style={STEP(0.45)} className="text-down-soft">
          14:02:50 · Check failed · incident opened
        </li>
        <li style={STEP(0.6)}>14:02:51 · Alert sent to demo inbox</li>
        {acked ? (
          <li style={STEP(0)} className="text-forest-text">
            14:03:12 · Acknowledged by you
          </li>
        ) : null}
      </ol>

      <div className="flex flex-col gap-2.5 rounded-panel bg-forest-raised p-[18px]" style={{ animation: 'ss-up 0.5s ease-out 0.85s both' }}>
        <span className="font-mono text-[11px] text-forest-label">AI suggestion, please verify · confidence medium</span>
        <p className="m-0 text-[15px]">
          The app itself is likely returning errors: three checks got 500 while the server stayed reachable.
        </p>
        <ul className="m-0 list-disc pl-[18px] text-sm text-forest-soft">
          <li>Look at the app&apos;s error log around 14:02</li>
          <li>Restart the app service if it stopped responding</li>
        </ul>
      </div>

      <button
        type="button"
        onClick={onAck}
        disabled={acked}
        className="btn-lift min-h-11 cursor-pointer self-start rounded-full border-[1.5px] border-forest-text bg-transparent px-5 py-3 text-base font-semibold text-forest-text disabled:cursor-default disabled:opacity-80"
        style={{ animation: 'ss-up 0.5s ease-out 1s both' }}
      >
        {acked ? 'Acknowledged' : 'Acknowledge'}
      </button>
    </div>
  );
}
