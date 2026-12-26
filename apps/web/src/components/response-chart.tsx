'use client';

import type { ResultPoint, ResultRange } from '@sitesentry/shared';
import { useMemo, useState } from 'react';
import { formatMs } from '@/lib/monitor-ui';

const W = 800;
const H = 260;
const M = { top: 16, right: 16, bottom: 30, left: 72 };
const PW = W - M.left - M.right;
const PH = H - M.top - M.bottom;

/** A round axis maximum, so gridlines land on readable numbers. */
function niceMax(value: number): number {
  const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  return steps.find((s) => value <= s) ?? Math.ceil(value / 10000) * 10000;
}

function formatTick(iso: string, range: ResultRange): string {
  const d = new Date(iso);
  if (range === '1h' || range === '24h') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatFull(iso: string): string {
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Response time over a range. Failed checks are marked with a cross and a tinted band, so an outage
 * is visible without colour. Hover or touch a point to read its values.
 */
export function ResponseChart({ points, range }: { points: ResultPoint[]; range: ResultRange }) {
  const [hover, setHover] = useState<number | null>(null);

  const geometry = useMemo(() => {
    if (points.length === 0) return null;
    const times = points.map((p) => new Date(p.t).getTime());
    const t0 = times[0]!;
    const t1 = times[times.length - 1]!;
    const span = Math.max(t1 - t0, 1);
    const maxLatency = Math.max(...points.map((p) => p.latencyMs ?? 0), 50);
    const top = niceMax(maxLatency * 1.1);
    const x = (i: number) => M.left + (points.length === 1 ? PW / 2 : ((times[i]! - t0) / span) * PW);
    const y = (ms: number) => M.top + PH - (ms / top) * PH;

    let line = '';
    let pen = false;
    points.forEach((p, i) => {
      if (p.latencyMs === null) {
        pen = false;
        return;
      }
      line += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.latencyMs).toFixed(1)} `;
      pen = true;
    });
    // One bucket's width, but never wider than a slim stripe, so a chart with a handful of
    // points does not turn into a solid block.
    const bandWidth = Math.min(Math.max(PW / Math.max(points.length, 1), 4), 28);
    return { x, y, top, line: line.trim(), bandWidth };
  }, [points]);

  if (!geometry) {
    return (
      <div className="flex h-[260px] items-center justify-center rounded-panel border border-dashed border-line text-[15px] text-label">
        No checks in this time range yet.
      </div>
    );
  }

  const { x, y, top, line, bandWidth } = geometry;
  const ticks = [0, top / 2, top];
  const labelIdx = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  const active = hover !== null ? points[hover] : null;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestDist = Infinity;
    points.forEach((_, i) => {
      const d = Math.abs(x(i) - px);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    });
    setHover(best);
  }

  const summary = `Response time over the selected range. ${points.reduce((n, p) => n + p.failed, 0)} failed checks out of ${points.reduce((n, p) => n + p.total, 0)}.`;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-pan-y"
        role="img"
        aria-label={summary}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="#ccd3c8" strokeWidth="1" strokeDasharray={t === 0 ? undefined : '3 4'} />
            <text x={M.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#3f5a50" fontFamily="var(--font-mono)">
              {formatMs(Math.round(t))}
            </text>
          </g>
        ))}

        {points.map((p, i) =>
          p.failed > 0 ? (
            <g key={p.t}>
              <rect x={x(i) - bandWidth / 2} y={M.top} width={bandWidth} height={PH} fill="#b23a1f" opacity="0.1" />
              <path
                d={`M${x(i) - 4} ${M.top + PH - 12} l8 8 m0 -8 l-8 8`}
                stroke="#b23a1f"
                strokeWidth="2"
                fill="none"
                strokeLinecap="round"
              />
            </g>
          ) : null,
        )}

        {line ? <path d={line} fill="none" stroke="#12322a" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /> : null}
        {points.length === 1 && points[0]!.latencyMs !== null ? <circle cx={x(0)} cy={y(points[0]!.latencyMs!)} r="3.5" fill="#12322a" /> : null}

        {labelIdx.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={H - 8}
            textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
            fontSize="11"
            fill="#3f5a50"
            fontFamily="var(--font-mono)"
          >
            {formatTick(points[i]!.t, range)}
          </text>
        ))}

        {active && hover !== null ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + PH} stroke="#12322a" strokeOpacity="0.4" />
            {active.latencyMs !== null ? <circle cx={x(hover)} cy={y(active.latencyMs)} r="4" fill="#eef0ea" stroke="#12322a" strokeWidth="2" /> : null}
          </g>
        ) : null}
      </svg>

      {active ? (
        <div
          className="pointer-events-none absolute top-2 rounded-panel border border-line bg-surface px-3 py-2 text-xs shadow-sm"
          style={{ left: `${Math.min(Math.max((x(hover!) / W) * 100, 14), 86)}%`, transform: 'translateX(-50%)' }}
          role="status"
        >
          <div className="font-mono text-label">{formatFull(active.t)}</div>
          <div className="mt-0.5 font-semibold">
            {active.latencyMs === null ? 'No successful check' : formatMs(active.latencyMs)}
          </div>
          <div className={active.failed > 0 ? 'text-down' : 'text-label'}>
            {active.failed > 0 ? `${active.failed} of ${active.total} checks failed` : `${active.total} check${active.total === 1 ? '' : 's'} passed`}
          </div>
        </div>
      ) : null}
    </div>
  );
}
