import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  NotFoundException,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  noticeInputSchema,
  slugSchema,
  statusPageInputSchema,
  statusPageMonitorsSchema,
  statusPagePatchSchema,
  type NoticeInput,
  type NoticeView,
  type PublicStatusPage,
  type StatusPageInput,
  type StatusPageListItem,
  type StatusPageMonitorsInput,
  type StatusPagePatch,
  type StatusPageView,
} from '@sitesentry/shared';
import type { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard.js';
import { RateLimiter } from '../common/rate-limiter.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentWorkspace, MinRole, WorkspaceGuard, type WorkspaceContext } from '../workspace/workspace.guard.js';
import { StatusPagesService } from './status-pages.service.js';

/** Everyone in the workspace may look; admins and owners change pages (plan, section 2). */
@Controller('status-pages')
@UseGuards(AuthGuard, WorkspaceGuard)
export class StatusPagesController {
  constructor(private readonly pages: StatusPagesService) {}

  @Get()
  list(@CurrentWorkspace() ws: WorkspaceContext): Promise<StatusPageListItem[]> {
    return this.pages.list(ws.id);
  }

  @Post()
  @MinRole('admin')
  create(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Body(new ZodPipe(statusPageInputSchema)) body: StatusPageInput,
  ): Promise<StatusPageView> {
    return this.pages.create(ws.id, body);
  }

  @Get(':id')
  get(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<StatusPageView> {
    return this.pages.get(ws.id, id);
  }

  @Patch(':id')
  @MinRole('admin')
  update(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(statusPagePatchSchema)) body: StatusPagePatch,
  ): Promise<StatusPageView> {
    return this.pages.update(ws.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @MinRole('admin')
  remove(@CurrentWorkspace() ws: WorkspaceContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.pages.remove(ws.id, id);
  }

  @Put(':id/monitors')
  @MinRole('admin')
  setMonitors(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(statusPageMonitorsSchema)) body: StatusPageMonitorsInput,
  ): Promise<StatusPageView> {
    return this.pages.setMonitors(ws.id, id, body);
  }

  @Post(':id/notices')
  @MinRole('admin')
  addNotice(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(noticeInputSchema)) body: NoticeInput,
  ): Promise<NoticeView> {
    return this.pages.addNotice(ws.id, id, body);
  }

  @Delete(':id/notices/:noticeId')
  @HttpCode(204)
  @MinRole('admin')
  removeNotice(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noticeId', ParseUUIDPipe) noticeId: string,
  ): Promise<void> {
    return this.pages.removeNotice(ws.id, id, noticeId);
  }
}

/** The page customers see. No login. */
@Controller('public/status')
export class PublicStatusController {
  constructor(
    private readonly pages: StatusPagesService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get(':slug')
  async get(@Param('slug') slug: string, @Req() req: Request): Promise<PublicStatusPage> {
    await this.limiter.hit(`public-status:ip:${req.ip}`, 120, 60);
    const parsed = slugSchema.safeParse(slug);
    if (!parsed.success) throw new NotFoundException({ statusCode: 404, message: 'Status page not found.' });
    return this.pages.publicPage(parsed.data);
  }
}
