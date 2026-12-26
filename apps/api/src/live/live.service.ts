import { Inject, Injectable, Logger } from '@nestjs/common';
import type { LiveEvent } from '@sitesentry/shared';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

export const LIVE_CHANNEL = 'ss:live';

export interface LiveMessage {
  workspaceId: string;
  event: LiveEvent;
}

/**
 * Announces changes to everyone looking at a workspace. Messages go through Redis, so a check that
 * runs in a separate worker process still reaches browsers connected to the API process.
 */
@Injectable()
export class LiveService {
  private readonly logger = new Logger(LiveService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  publish(workspaceId: string, event: LiveEvent): void {
    const message: LiveMessage = { workspaceId, event };
    // Fire and forget: a live nudge is a nicety, and pages still refresh on their own.
    this.redis.publish(LIVE_CHANNEL, JSON.stringify(message)).catch((err: Error) => {
      this.logger.warn(`Could not publish a live update: ${err.message}`);
    });
  }
}
