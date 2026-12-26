import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

/** Fixed-window rate limiter kept in Redis. */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /**
   * Counts one attempt for `key`. Throws 429 once `limit` attempts happened inside `windowSec`.
   * Fails open if Redis is unreachable, so a Redis outage never locks everyone out.
   */
  async hit(key: string, limit: number, windowSec: number): Promise<void> {
    const redisKey = `rl:${key}`;
    let count: number;
    let ttl: number;
    try {
      count = await this.redis.incr(redisKey);
      if (count === 1) await this.redis.expire(redisKey, windowSec);
      ttl = count > limit ? await this.redis.ttl(redisKey) : windowSec;
    } catch {
      return;
    }
    if (count > limit) {
      const retryAfterSec = ttl > 0 ? ttl : windowSec;
      throw new HttpException(
        {
          statusCode: 429,
          message: `Too many attempts. Try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`,
          retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
