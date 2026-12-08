import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AuthNPaasService } from '@lark-apaas/fullstack-nestjs-core';
import type {
  RoutineCloudStateResponse,
  RoutineSessionResponse,
  SaveRoutineCloudStateResponse,
} from '@shared/api.interface';
import type { SaveRoutineStateDto } from './routine.dto';
import { RoutineStoreService } from './routine-store.service';

interface SessionUserInfo {
  userId?: string;
  userName?: string;
  loginUrl?: string;
  env?: 'preview' | 'runtime';
}

@Injectable()
export class RoutineService {
  private readonly logger = new Logger(RoutineService.name);

  constructor(
    private readonly store: RoutineStoreService,
    private readonly authnService: AuthNPaasService,
  ) {}

  private async safeGetCurrentLarkUserId(): Promise<string | null> {
    try {
      const larkId: string | null =
        await this.authnService.getCurrentUserLarkUserId();
      return larkId ?? null;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`获取当前飞书 user_id 失败（已忽略）: ${msg}`);
      return null;
    }
  }

  async getSession(user: SessionUserInfo): Promise<RoutineSessionResponse> {
    const userId: string | null =
      typeof user.userId === 'string' && user.userId.trim().length > 0
        ? user.userId.trim()
        : null;

    if (!userId) {
      return {
        authenticated: false,
        userId: null,
        userName: null,
        larkUserId: null,
        loginUrl: user.loginUrl ?? null,
        env: user.env ?? null,
      };
    }

    const larkUserId = await this.safeGetCurrentLarkUserId();

    return {
      authenticated: true,
      userId,
      userName: user.userName ?? null,
      larkUserId,
      loginUrl: user.loginUrl ?? null,
      env: user.env ?? null,
    };
  }

  async getUserState(ownerUserId: string): Promise<RoutineCloudStateResponse> {
    const row = await this.store.getUserState(ownerUserId);
    if (!row) {
      return {
        exists: false,
        ownerUserId,
        larkUserId: null,
        stateJson: null,
        schemaVersion: 1,
        updatedAt: null,
      };
    }

    return {
      exists: true,
      ownerUserId: row.ownerUserId,
      larkUserId: row.larkUserId,
      stateJson: row.stateJson,
      schemaVersion: row.schemaVersion,
      updatedAt: row.updatedAt,
    };
  }

  async saveUserState(
    ownerUserId: string,
    dto: SaveRoutineStateDto,
  ): Promise<SaveRoutineCloudStateResponse> {
    try {
      const parsed: unknown = JSON.parse(dto.stateJson);
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new BadRequestException('stateJson 必须是合法的 JSON 对象');
      }
    } catch (error: unknown) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('stateJson 解析失败');
    }

    const existing = await this.store.getUserState(ownerUserId);
    const larkUserId =
      existing?.larkUserId ?? (await this.safeGetCurrentLarkUserId());
    const schemaVersion: number = dto.schemaVersion ?? 1;
    const updatedAt = new Date().toISOString();

    await this.store.saveUserState({
      ownerUserId,
      larkUserId,
      stateJson: dto.stateJson,
      schemaVersion,
      updatedAt,
    });

    return {
      saved: true,
      ownerUserId,
      updatedAt,
    };
  }
}
