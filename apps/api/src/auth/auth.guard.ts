import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { TokensService, type AccessClaims } from './tokens.service.js';

export interface AuthedRequest extends Request {
  user: AccessClaims;
}

/** Requires a valid access token in the Authorization header. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly tokens: TokensService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedException({ statusCode: 401, message: 'Log in to continue.' });
    }
    req.user = await this.tokens.verifyAccess(header.slice(7));
    return true;
  }
}

/** Injects the logged-in user's claims. Use together with AuthGuard. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AccessClaims => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().user;
});
