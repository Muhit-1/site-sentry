import { sparkPath, TONE_STROKE, type Tone } from '@/lib/monitor-ui';

/** The last hour of response times as a tiny line. Decorative: the numbers sit beside it. */
export function Sparkline({ values, tone, width = 80, height = 24 }: { values: (number | null)[]; tone: Tone; width?: number; height?: number }) {
  const d = sparkPath(values, width, height);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="shrink-0">
      {d ? (
        <path d={d} fill="none" stroke={TONE_STROKE[tone]} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      ) : (
        <path d={`M0 ${height / 2} H${width}`} stroke="#ccd3c8" strokeWidth="1.5" strokeDasharray="2 3" />
      )}
    </svg>
  );
}
