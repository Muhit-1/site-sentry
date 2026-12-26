import { anim } from '@/lib/motion';

const label = 'absolute whitespace-nowrap font-mono text-[11px]';

/** One tile of the strip chart. Two tiles sit side by side and scroll left forever. */
function Tile({ decorative }: { decorative: boolean }) {
  return (
    <div
      aria-hidden={decorative || undefined}
      className="relative h-full w-1/2"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(238,240,234,.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(238,240,234,.07) 1px, transparent 1px)',
        backgroundSize: '48px 37px',
      }}
    >
      <svg viewBox="0 0 1200 224" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <rect x="610" y="0" width="136" height="224" fill="rgba(255,155,122,.10)" />
        <path
          d="M0 142 L24 138 L48 145 L72 136 L96 141 L120 133 L144 147 L168 139 L192 143 L216 135 L240 140 L264 137 L288 146 L312 134 L336 141 L360 138 L384 144 L408 132 L432 140 L456 145 L480 136 L504 141 L528 128 L552 112 L576 84 L600 52"
          fill="none"
          stroke="#eef0ea"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
        <path
          d="M600 52 L610 200 L746 200 L756 150"
          fill="none"
          stroke="#ff9b7a"
          strokeWidth="2"
          strokeDasharray="5 6"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M630 192 L642 208 M642 192 L630 208 M672 192 L684 208 M684 192 L672 208 M714 192 L726 208 M726 192 L714 208"
          stroke="#ff9b7a"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M756 150 L768 139 L792 144 L816 136 L840 143 L864 138 L888 141 L912 134 L936 146 L960 139 L984 142 L1008 135 L1032 140 L1056 137 L1080 145 L1104 133 L1128 141 L1152 138 L1176 144 L1200 142"
          fill="none"
          stroke="#eef0ea"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      </svg>
      <span className={`${label} left-[40%] top-1 text-down-soft`} style={anim('ss-pop', 0.4, 2.3)}>
        1 · Slowing to 9.8 s
      </span>
      <span className={`${label} bottom-[-4px] left-[51.5%] text-down-soft`} style={anim('ss-pop', 0.4, 2.6)}>
        2 · Three failed checks → incident opened 14:02
      </span>
      <span className={`${label} left-[64%] top-[40%] text-forest-mist`} style={anim('ss-pop', 0.4, 2.95)}>
        3 · Recovered · 4 min down
      </span>
    </div>
  );
}

/**
 * The page's signature. A recorder-paper trace that draws left to right, tells the whole incident
 * story (slow, three failures, recovery) and then keeps drifting slowly.
 */
export function TraceBand() {
  return (
    <section
      aria-label="Sample response time trace: the site slows down, three checks fail, an incident opens and the site recovers"
      className="relative h-[410px] overflow-hidden bg-forest text-forest-text sm:h-[360px]"
    >
      <div
        className="absolute left-6 right-6 top-6 z-[2] flex flex-wrap justify-between gap-2 font-mono text-[11px] tracking-[0.03em] text-forest-label sm:left-8 sm:right-8"
        style={anim('ss-fade', 0.6, 1.3, 'ease-out')}
      >
        <span>Sample trace · break.demo.site · checked every 20 s</span>
        <span className="hidden text-forest-text sm:inline">An incident opens and closes</span>
      </div>

      <div
        className="absolute inset-x-0 bottom-[110px] top-[76px] overflow-hidden sm:bottom-[60px]"
        style={anim('ss-wipe', 2.4, 1.4, 'cubic-bezier(0.45, 0, 0.25, 1)')}
      >
        <div className="flex h-full w-[200%]" style={{ animation: 'ss-scroll 52s linear 3.9s infinite' }}>
          <Tile decorative={false} />
          <Tile decorative />
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[110px] left-6 top-[76px] flex flex-col justify-between font-mono text-[10px] text-forest-label sm:bottom-[60px] sm:left-8"
        style={anim('ss-fade', 0.6, 1.4, 'ease-out')}
      >
        <span>10 s</span>
        <span>1 s</span>
        <span>0</span>
      </div>

      <div
        aria-hidden="true"
        className="absolute bottom-[98px] right-[16%] top-16 w-px bg-forest-text/45 sm:bottom-12"
        style={anim('ss-fade', 0.5, 3.6, 'ease-out')}
      />
      <span
        aria-hidden="true"
        className="absolute top-[46px] flex items-center gap-1.5 font-mono text-[11px]"
        style={{ right: 'calc(16% - 18px)', ...anim('ss-fade', 0.5, 3.6, 'ease-out') }}
      >
        <span className="anim-pulse size-[7px] rounded-full bg-forest-text" />
        now
      </span>

      <div
        className="absolute inset-x-6 bottom-5 flex flex-wrap gap-6 font-mono text-[11px] text-forest-soft sm:inset-x-8"
        style={anim('ss-fade', 0.6, 3.2, 'ease-out')}
      >
        <span className="inline-flex items-center gap-2">
          <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
            <path d="M0 4 H18" stroke="#eef0ea" strokeWidth="2" />
          </svg>
          Response time
        </span>
        <span className="inline-flex items-center gap-2">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 1 L9 9 M9 1 L1 9" stroke="#ff9b7a" strokeWidth="2" />
          </svg>
          Failed check
        </span>
        <span className="inline-flex items-center gap-2">
          <svg width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">
            <rect width="14" height="10" fill="rgba(255,155,122,.28)" />
          </svg>
          Incident
        </span>
      </div>
    </section>
  );
}
