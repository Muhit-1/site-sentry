import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { maintenanceInputSchema, type MaintenanceInput, type MaintenanceView } from '@sitesentry/shared';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { AccessClaims } from '../auth/tokens.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentWorkspace, MinRole, WorkspaceGuard, type WorkspaceContext } from '../workspace/workspace.guard.js';
import { MaintenanceService } from './maintenance.service.js';

/** Everyone may see planned work; admins and owners plan it. */
@Controller('maintenance')
@UseGuards(AuthGuard, WorkspaceGuard)
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  list(@CurrentWorkspace() ws: WorkspaceContext): Promise<MaintenanceView[]> {
    return this.maintenance.list(ws.id);
  }

  @Post()
  @MinRole('admin')
  create(
    @CurrentWorkspace() ws: WorkspaceContext,
    @CurrentUser() user: AccessClaims,
    @Body(new ZodPipe(maintenanceInputSchema)) body: MaintenanceInput,
  ): Promise<MaintenanceView> {
    return this.maintenance.create(ws.id, user.userId, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @MinRole('admin')
  remove(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.maintenance.remove(ws.id, id);
  }
}
