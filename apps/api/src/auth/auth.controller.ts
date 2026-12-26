import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  passwordChangeSchema,
  profilePatchSchema,
  type PasswordChangeInput,
  type ProfilePatch,
  loginSchema,
  registerSchema,
  verifyEmailSchema,
  type DemoCredentials,
  type LoginInput,
  type RegisterInput,
  type Session,
  type VerifyEmailInput,
} from '@sitesentry/shared';
import type { Request, Response } from 'express';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ENV, type Env } from '../config/env.js';
import { AuthGuard, CurrentUser, type AuthedRequest } from './auth.guard.js';
import { AuthService, type IssuedSession } from './auth.service.js';
import { REFRESH_TTL_SEC, type AccessClaims } from './tokens.service.js';

export const REFRESH_COOKIE = 'ss_refresh';
/**
 * A plain flag the web app can read (the refresh cookie is HttpOnly). It holds no secret: it only
 * tells the page whether a silent refresh is worth trying, so visitors without a session make no
 * failing request.
 */
export const SESSION_HINT_COOKIE = 'ss_session';
const COOKIE_PATH = '/api/v1/auth';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly limiter: RateLimiter,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('register')
  async register(
    @Body(new ZodPipe(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    await this.limiter.hit(`register:ip:${req.ip}`, 10, 60 * 60);
    return this.respond(res, await this.auth.register(body));
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    await this.limiter.hit(`login:ip:${req.ip}`, 60, 15 * 60);
    await this.limiter.hit(`login:email:${body.email}`, 10, 15 * 60);
    return this.respond(res, await this.auth.login(body));
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<Session> {
    this.assertSameOrigin(req);
    await this.limiter.hit(`refresh:ip:${req.ip}`, 300, 15 * 60);
    try {
      return this.respond(res, await this.auth.refresh(this.cookie(req)));
    } catch (err) {
      this.clearCookie(res);
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    this.assertSameOrigin(req);
    await this.auth.logout(this.cookie(req));
    this.clearCookie(res);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentUser() user: AccessClaims, @Req() req: AuthedRequest): Promise<Session> {
    return this.auth.current(user.userId, req.headers.authorization!.slice(7));
  }

  @Patch('me')
  @UseGuards(AuthGuard)
  async updateMe(
    @CurrentUser() user: AccessClaims,
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(profilePatchSchema)) body: ProfilePatch,
  ): Promise<Session> {
    return this.auth.updateProfile(user.userId, body.name, req.headers.authorization!.slice(7));
  }

  @Post('password')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async changePassword(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodPipe(passwordChangeSchema)) body: PasswordChangeInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    await this.limiter.hit(`password:user:${user.userId}`, 10, 15 * 60);
    return this.respond(res, await this.auth.changePassword(user.userId, body));
  }

  @Post('verify-email')
  @HttpCode(204)
  async verifyEmail(
    @Body(new ZodPipe(verifyEmailSchema)) body: VerifyEmailInput,
    @Req() req: Request,
  ): Promise<void> {
    await this.limiter.hit(`verify:ip:${req.ip}`, 30, 60 * 60);
    await this.auth.verifyEmail(body.token);
  }

  @Post('resend-verification')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async resend(@CurrentUser() user: AccessClaims): Promise<void> {
    await this.limiter.hit(`resend:user:${user.userId}`, 5, 60 * 60);
    await this.auth.resendVerification(user.userId);
  }

  /** The public read-only demo account, printed on the login page. */
  @Get('demo-credentials')
  demoCredentials(): DemoCredentials {
    if (!this.env.DEMO_ENABLED || !this.env.DEMO_PASSWORD) throw new NotFoundException();
    return { email: 'demo@example.com', password: this.env.DEMO_PASSWORD };
  }

  private respond(res: Response, issued: IssuedSession): Session {
    res.cookie(REFRESH_COOKIE, issued.refreshToken, {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: COOKIE_PATH,
      maxAge: REFRESH_TTL_SEC * 1000,
    });
    res.cookie(SESSION_HINT_COOKIE, '1', {
      httpOnly: false,
      secure: this.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: REFRESH_TTL_SEC * 1000,
    });
    res.setHeader('Cache-Control', 'no-store');
    return issued.session;
  }

  private clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
    res.clearCookie(SESSION_HINT_COOKIE, { path: '/' });
  }

  private cookie(req: Request): string | undefined {
    const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
    return typeof value === 'string' ? value : undefined;
  }

  /** Cookie-based routes only accept requests that come from our own web app. */
  private assertSameOrigin(req: Request): void {
    const origin = req.headers.origin;
    if (origin && origin !== new URL(this.env.APP_URL).origin) {
      throw new ForbiddenException({ statusCode: 403, message: 'This request was blocked.' });
    }
  }
}
