import type { PublicDay } from '@sitesentry/shared';
import { dayColor, describeDay } from '@/lib/status-page-ui';

/**
 * Ninety thin bars, one per day. Colour shows how the day went; a day with an outage also gets a
 * small square under its bar, so the bars never rely on colour alone.
 */
export function UptimeBars({ days, label }: { days: PublicDay[]; label: string }) {
  const withOutages = days.filter((d) => d.incidents > 0).length;
  const measured = days.filter((d) => d.uptime !== null).length;
  return (
    <div>
      <p className="sr-only">
        {label}: {measured} of the last {days.length} days have checks, {withOutages === 0 ? 'none' : withOutages} with an
        outage.
      </p>
      <div className="flex h-11 items-end gap-[2px]" aria-hidden="true">
        {days.map((d, i) => (
          <div
            key={d.date}
            className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-[3px] ${i < days.length - 30 ? 'max-sm:hidden' : ''}`}
            title={describeDay(d)}
          >
            <span
              className="bar-grow block w-full rounded-[2px]"
              style={{ height: '32px', background: dayColor(d), animationDelay: `${Math.min(i * 6, 540)}ms` }}
            />
            <span className={`block size-[5px] ${d.incidents > 0 ? 'bg-down' : 'bg-transparent'}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
