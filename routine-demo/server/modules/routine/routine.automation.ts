import { Logger } from '@nestjs/common';
import { Automation, BindTrigger } from '@lark-apaas/fullstack-nestjs-core';
import { RoutinePushService } from './routine-push.service';

@Automation()
export class RoutineAutomationTasksService {
  private readonly logger = new Logger(RoutineAutomationTasksService.name);

  constructor(private readonly pushService: RoutinePushService) {}

  /**
   * 固定每 30 分钟触发一次，按每位用户自己的表盘作息与当天完成状态智能决定是否推送
   */
  @BindTrigger('routinePushCron')
  async handleScheduledRoutinePush(): Promise<void> {
    this.logger.log('开始执行 Routine 智能节律推送扫描');
    const result = await this.pushService.runScheduledPushScan();
    this.logger.log(
      `Routine 推送扫描结束: scanned=${result.scannedUsers}, sent=${result.sentCount}`,
    );
  }
}
