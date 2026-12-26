import { Global, Module } from '@nestjs/common';
import { TeamService } from './team.service.js';
import { InvitesController, WorkspaceController } from './workspace.controller.js';
import { WorkspaceGuard } from './workspace.guard.js';

@Global()
@Module({
  controllers: [WorkspaceController, InvitesController],
  providers: [WorkspaceGuard, TeamService],
  exports: [WorkspaceGuard],
})
export class WorkspaceModule {}
