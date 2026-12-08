import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { NeedLogin } from '@lark-apaas/fullstack-nestjs-core';
import type {
  AIProxyChatResponse,
  RoutineCloudStateResponse,
  RoutineSessionResponse,
  SavePushSubscriptionResponse,
  SaveRoutineCloudStateResponse,
  TestPushResponse,
  WebPushConfigResponse,
} from '@shared/api.interface';
import { RoutineService } from './routine.service';
import { RoutinePushService } from './routine-push.service';
import { RoutineAiService } from './routine-ai.service';
import {
  AIProxyChatDto,
  CustomPushDto,
  RemovePushSubscriptionDto,
  SavePushSubscriptionDto,
  SaveRoutineStateDto,
  TestPushDto,
} from './routine.dto';

@Controller('api/routine')
export class RoutineController {
  constructor(
    private readonly routineService: RoutineService,
    private readonly routinePushService: RoutinePushService,
    private readonly routineAiService: RoutineAiService,
  ) {}

  @Get('session')
  async getSession(@Req() req: Request): Promise<RoutineSessionResponse> {
    const ctx = req.userContext ?? {};
    return this.routineService.getSession({
      userId: ctx.userId,
      userName: ctx.userName,
      loginUrl: ctx.loginUrl,
      env: ctx.env,
    });
  }

  @Get('state')
  @NeedLogin()
  async getState(@Req() req: Request): Promise<RoutineCloudStateResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routineService.getUserState(userId);
  }

  @Put('state')
  @NeedLogin()
  async saveState(
    @Req() req: Request,
    @Body() dto: SaveRoutineStateDto,
  ): Promise<SaveRoutineCloudStateResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routineService.saveUserState(userId, dto);
  }

  @Get('push/config')
  @NeedLogin()
  async getPushConfig(@Req() req: Request): Promise<WebPushConfigResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routinePushService.getConfigForUser(userId);
  }

  @Post('push/subscribe')
  @NeedLogin()
  async savePushSubscription(
    @Req() req: Request,
    @Body() dto: SavePushSubscriptionDto,
  ): Promise<SavePushSubscriptionResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routinePushService.saveSubscription(userId, dto);
  }

  @Delete('push/subscribe')
  @NeedLogin()
  async removePushSubscription(
    @Req() req: Request,
    @Body() dto: RemovePushSubscriptionDto,
  ): Promise<SavePushSubscriptionResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routinePushService.removeSubscription(userId, dto.endpoint);
  }

  @Post('push/test')
  @NeedLogin()
  async testPush(
    @Req() req: Request,
    @Body() dto: TestPushDto,
  ): Promise<TestPushResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routinePushService.sendTestPush(userId, dto.scene);
  }

  @Post('push/custom')
  @NeedLogin()
  async customPush(
    @Req() req: Request,
    @Body() dto: CustomPushDto,
  ): Promise<TestPushResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routinePushService.sendCustomPush(userId, dto);
  }

  @Post('ai/chat')
  @NeedLogin()
  async aiChat(
    @Req() req: Request,
    @Body() dto: AIProxyChatDto,
  ): Promise<AIProxyChatResponse> {
    const userId: string | undefined = req.userContext?.userId;
    if (!userId) {
      throw new UnauthorizedException('请先登录飞书账号');
    }
    return this.routineAiService.proxyChat(dto);
  }
}
