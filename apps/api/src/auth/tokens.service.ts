import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { ENV, type Env } from '../config/env.js';

export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_SEC = 30 * 24 * 60 * 60;
const ISSUER = 'sitesentry';

export interface AccessClaims {
  userId: string;
  email: string;
}

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** A random secret to hand to the user, plus the hash that is safe to store. */
export function newSecret(bytes = 32): { token: string; hash: string } {
  const token = randomBytes(bytes).toString('base64url');
  return { token, hash: sha256(token) };
}

@Injectable()
export class TokensService {
  private readonly accessKey: Uint8Array;

  constructor(@Inject(ENV) env: Env) {
    this.accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  }

  signAccess(claims: AccessClaims): Promise<string> {
    return new SignJWT({ email: claims.email })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL_SEC}s`)
      .sign(this.accessKey);
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, {
        issuer: ISSUER,
        algorithms: ['HS256'],
      });
      if (!payload.sub || typeof payload.email !== 'string') throw new Error('claims');
      return { userId: payload.sub, email: payload.email };
    } catch {
      throw new UnauthorizedException({ statusCode: 401, message: 'Your session has expired. Log in again.' });
    }
  }
}
