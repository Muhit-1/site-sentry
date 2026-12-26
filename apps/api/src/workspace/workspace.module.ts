import { Global, Module } from '@nestjs/common';
import { WorkspaceGuard } from './workspace.guard.js';

@Global()
@Module({
  providers: [WorkspaceGuard],
  exports: [WorkspaceGuard],
})
export class WorkspaceModule {}
