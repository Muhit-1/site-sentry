import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  /** A real hash of a throwaway value, used to keep login timing the same for unknown emails. */
  private dummyHash: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return argon2.hash(password, OPTIONS);
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /** Spends the same time as a real check, then answers false. */
  async verifyDummy(password: string): Promise<false> {
    this.dummyHash ??= this.hash('sitesentry-dummy-password');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
