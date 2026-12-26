import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Load the repository .env for the database password etc. Variables already set always win.
for (const rel of ['.', '..', '../..']) {
  const file = resolve(process.cwd(), rel, '.env');
  if (existsSync(file)) {
    process.loadEnvFile(file);
    break;
  }
}

process.env.NODE_ENV = 'test';

// Always use a dedicated test database and Redis db 1, never the development data.
const dbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
process.env.DATABASE_URL = dbUrl.replace(/\/[^/?]+(\?.*)?$/, '/sitesentry_test$1');
const redisBase = (process.env.REDIS_URL ?? 'redis://127.0.0.1:6379').replace(/\/\d+$/, '');
process.env.REDIS_URL = `${redisBase}/1`;

process.env.APP_URL = 'http://localhost:3000';
process.env.DEMO_ENABLED = 'true';
process.env.DEMO_PASSWORD = 'demo-pass-1234';

// Tests run checks by hand, so the background worker stays off. Tests use a local web server as the
// thing to monitor, so private addresses are allowed unless a test turns them off.
process.env.RUN_WORKER = 'false';
process.env.ALLOW_PRIVATE_TARGETS = 'true';
process.env.INTERNAL_ALLOWED_HOSTS = '';
process.env.MAX_MONITORS_PER_WORKSPACE = '50';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef0123';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-0123456789abcdef012';
