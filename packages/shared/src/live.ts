/** The path the live connection uses. It sits under the API prefix so the web proxy forwards it. */
export const LIVE_PATH = '/api/v1/live';

/**
 * A small nudge sent to everyone looking at a workspace: "this changed, load it again". It
 * carries ids only, never the data itself, so it cannot leak anything a page would not load anyway.
 */
export type LiveEvent =
  | { type: 'monitor.checked'; monitorId: string }
  | { type: 'monitor.changed'; monitorId: string }
  | { type: 'incident.changed'; incidentId: string; monitorId: string }
  | { type: 'agent.changed'; agentId: string };

export type LiveEventType = LiveEvent['type'];
