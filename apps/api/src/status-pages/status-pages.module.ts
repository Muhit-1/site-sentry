import { Module } from '@nestjs/common';
import { PublicStatusController, StatusPagesController } from './status-pages.controller.js';
import { StatusPagesService } from './status-pages.service.js';

@Module({
  controllers: [StatusPagesController, PublicStatusController],
  providers: [StatusPagesService],
  exports: [StatusPagesService],
})
export class StatusPagesModule {}
