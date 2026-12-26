import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { DemoAccountService } from './demo-account.service.js';
import { PasswordService } from './password.service.js';
import { TokensService } from './tokens.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, PasswordService, TokensService, DemoAccountService],
  exports: [AuthGuard, TokensService, PasswordService],
})
export class AuthModule {}
