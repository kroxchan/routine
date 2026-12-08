import { Module } from '@nestjs/common';
import { RoutineController } from './routine.controller';
import { RoutineStoreService } from './routine-store.service';
import { RoutineService } from './routine.service';
import { RoutinePushService } from './routine-push.service';
import { RoutineAiService } from './routine-ai.service';
import { RoutineAutomationTasksService } from './routine.automation';

@Module({
  controllers: [RoutineController],
  providers: [
    RoutineStoreService,
    RoutineService,
    RoutinePushService,
    RoutineAiService,
    RoutineAutomationTasksService,
  ],
})
export class RoutineModule {}
