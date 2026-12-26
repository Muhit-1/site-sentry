import { z } from 'zod';

/** A window can last up to a week and be planned up to 90 days ahead. */
export const MAX_MAINTENANCE_HOURS = 7 * 24;
export const MAX_MAINTENANCE_AHEAD_DAYS = 90;

const isoDate = z.string().datetime({ offset: true, message: 'Choose a date and time' });

export const maintenanceInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Say what the work is').max(120, 'Use 120 characters or fewer'),
    startsAt: isoDate,
    endsAt: isoDate,
    monitorIds: z.array(z.string().uuid()).min(1, 'Choose at least one monitor').max(100),
  })
  .superRefine((v, ctx) => {
    const start = Date.parse(v.startsAt);
    const end = Date.parse(v.endsAt);
    if (end <= start) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end must be after the start' });
    else if (end - start > MAX_MAINTENANCE_HOURS * 3_600_000) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'A window can last up to 7 days' });
    }
    if (end <= Date.now()) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end is already in the past' });
    if (start > Date.now() + MAX_MAINTENANCE_AHEAD_DAYS * 86_400_000) {
      ctx.addIssue({ code: 'custom', path: ['startsAt'], message: 'Plan up to 90 days ahead' });
    }
  });
export type MaintenanceInput = z.infer<typeof maintenanceInputSchema>;

export type MaintenancePhase = 'upcoming' | 'active' | 'finished';

export interface MaintenanceView {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  phase: MaintenancePhase;
  monitors: { id: string; name: string }[];
  createdByName: string | null;
}

export function maintenancePhase(startsAt: string | Date, endsAt: string | Date, now = Date.now()): MaintenancePhase {
  if (new Date(endsAt).getTime() <= now) return 'finished';
  return new Date(startsAt).getTime() <= now ? 'active' : 'upcoming';
}

/** Planned work as the public status page shows it. */
export interface PublicMaintenance {
  title: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  services: string[];
}
