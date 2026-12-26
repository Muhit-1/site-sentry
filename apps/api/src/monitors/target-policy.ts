import type { Provider } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import type { TargetPolicy } from '../checks/ssrf.js';

export const TARGET_POLICY = Symbol('TARGET_POLICY');

export function buildTargetPolicy(env: Env): TargetPolicy {
  return {
    allowPrivate: env.ALLOW_PRIVATE_TARGETS,
    allowedHosts: env.INTERNAL_ALLOWED_HOSTS.split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  };
}

export const targetPolicyProvider: Provider = {
  provide: TARGET_POLICY,
  inject: [ENV],
  useFactory: buildTargetPolicy,
};
