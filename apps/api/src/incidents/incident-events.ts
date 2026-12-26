import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';

export interface IncidentOpened {
  kind: 'opened';
  incidentId: string;
  workspaceId: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  cause: string;
  openedAt: Date;
}

export interface IncidentResolved {
  kind: 'resolved';
  incidentId: string;
  workspaceId: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  openedAt: Date;
  resolvedAt: Date;
  /** The site recovered, or the monitor was paused. A paused monitor is silent, so it sends no alert. */
  reason: 'recovered' | 'paused';
}

export type IncidentEvent = IncidentOpened | IncidentResolved;

/** In-process events about incidents. Alerts (and later live updates) listen here. */
@Injectable()
export class IncidentEvents {
  private readonly emitter = new EventEmitter();

  on(listener: (event: IncidentEvent) => void | Promise<void>): () => void {
    const wrapped = (event: IncidentEvent) => {
      // A failing listener must never break the work that announced the event.
      Promise.resolve(listener(event)).catch(() => undefined);
    };
    this.emitter.on('incident', wrapped);
    return () => this.emitter.off('incident', wrapped);
  }

  emit(event: IncidentEvent): void {
    this.emitter.emit('incident', event);
  }
}
