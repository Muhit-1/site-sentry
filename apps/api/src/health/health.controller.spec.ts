import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';

function make(db: 'up' | 'down', redis: 'up' | 'down') {
  const prisma = {
    $queryRaw: db === 'up' ? vi.fn().mockResolvedValue([{ '?column?': 1 }]) : vi.fn().mockRejectedValue(new Error('x')),
  };
  const client = {
    ping: redis === 'up' ? vi.fn().mockResolvedValue('PONG') : vi.fn().mockRejectedValue(new Error('x')),
  };
  return new HealthController(prisma as never, client as never);
}

describe('HealthController', () => {
  it('reports ok when the database and redis answer', async () => {
    const res = await make('up', 'up').check();
    expect(res.status).toBe('ok');
    expect(res.checks).toEqual({ database: 'up', redis: 'up' });
  });

  it('answers 503 when the database is down', async () => {
    await expect(make('down', 'up').check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('answers 503 when redis is down', async () => {
    await expect(make('up', 'down').check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
