import { Module } from '@nestjs/common';
import { CheckRunner } from './check-runner.service.js';
import { CheckScheduler } from './check-scheduler.service.js';
import { MonitorEvents } from './monitor-events.js';
import { MonitorsController } from './monitors.controller.js';
import { MonitorsService } from './monitors.service.js';
import { targetPolicyProvider } from './target-policy.js';

@Module({
  controllers: [MonitorsController],
  providers: [MonitorsService, CheckRunner, CheckScheduler, MonitorEvents, targetPolicyProvider],
  exports: [MonitorEvents, CheckRunner, CheckScheduler],
})
export class MonitorsModule {}
