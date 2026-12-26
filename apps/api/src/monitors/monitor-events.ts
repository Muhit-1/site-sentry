import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';
import type { CheckOutcome, MonitorState } from '@sitesentry/shared';

export interface MonitorStateChanged {
  monitorId: string;
  workspaceId: string;
  name: string;
  url: string;
  from: MonitorState;
  to: MonitorState;
  outcome: CheckOutcome;
  at: Date;
}

export interface MonitorPausedChanged {
  monitorId: string;
  workspaceId: string;
  paused: boolean;
}

/**
 * In-process events about monitors. Incidents, alerts and live updates listen here, so the checker
 * does not need to know about them.
 */
@Injectable()
export class MonitorEvents {
  private readonly emitter = new EventEmitter();

  onPausedChanged(listener: (event: MonitorPausedChanged) => void | Promise<void>): () => void {
    const wrapped = (event: MonitorPausedChanged) => {
      Promise.resolve(listener(event)).catch(() => undefined);
    };
    this.emitter.on('paused-changed', wrapped);
    return () => this.emitter.off('paused-changed', wrapped);
  }

  emitPausedChanged(event: MonitorPausedChanged): void {
    this.emitter.emit('paused-changed', event);
  }

  onStateChanged(listener: (event: MonitorStateChanged) => void | Promise<void>): () => void {
    const wrapped = (event: MonitorStateChanged) => {
      // A failing listener must never break checking.
      Promise.resolve(listener(event)).catch(() => undefined);
    };
    this.emitter.on('state-changed', wrapped);
    return () => this.emitter.off('state-changed', wrapped);
  }

  emitStateChanged(event: MonitorStateChanged): void {
    this.emitter.emit('state-changed', event);
  }
}
