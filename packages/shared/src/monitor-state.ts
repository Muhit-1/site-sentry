import { z } from 'zod';

/** Monitor states. See plan section 8.3. */
export const MONITOR_STATES = [
  'UP',
  'SUSPECT',
  'DOWN',
  'RECOVERING',
  'PAUSED',
  'MAINTENANCE',
] as const;

export const monitorStateSchema = z.enum(MONITOR_STATES);
export type MonitorState = z.infer<typeof monitorStateSchema>;

/** Failures in a row that move a monitor from SUSPECT to DOWN. */
export const FAILURES_TO_DOWN = 3;
/** Successes in a row that move a monitor from RECOVERING to UP. */
export const SUCCESSES_TO_UP = 2;

/** States that never send alerts. */
export const SILENT_STATES: readonly MonitorState[] = ['PAUSED', 'MAINTENANCE'];
