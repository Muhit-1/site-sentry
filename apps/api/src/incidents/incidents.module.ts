import { Module } from '@nestjs/common';
import { MonitorsModule } from '../monitors/monitors.module.js';
import { IncidentEvents } from './incident-events.js';
import { IncidentsController } from './incidents.controller.js';
import { IncidentsService } from './incidents.service.js';

@Module({
  imports: [MonitorsModule],
  controllers: [IncidentsController],
  providers: [IncidentsService, IncidentEvents],
  exports: [IncidentsService, IncidentEvents],
})
export class IncidentsModule {}
