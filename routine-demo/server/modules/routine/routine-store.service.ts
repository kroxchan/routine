import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, eq } from 'drizzle-orm';
import {
  routinePushSubscriptions,
  routineUserStates,
} from '@server/database/schema';

export interface StoredUserStateRecord {
  ownerUserId: string;
  larkUserId: string | null;
  stateJson: string;
  schemaVersion: number;
  updatedAt: string;
}

export interface DeviceSubscriptionRecord {
  ownerUserId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
}

// Miaoda Cloud Redis enforces TTL strictly within [30, 86400] seconds.
// Our 30-min cron renews all active user keys on every scan so data stays alive indefinitely.
const REDIS_TTL_MS = 86_400 * 1000;
const KEY_STATE_USERS = 'routine:v1:state_users';
const KEY_PUSH_USERS = 'routine:v1:push_users';
const keyStateForUser = (uid: string) => `routine:v1:state:${uid}`;
const keySubsForUser = (uid: string) => `routine:v1:push_subs:${uid}`;

/**
 * Unified persistence layer for Routine user states and Web Push device subscriptions.
 * Priority:
 *   1. Postgres (DRIZZLE_DATABASE) when DataPaas is active
 *   2. Miaoda Cloud Redis (CACHE_MANAGER via MIAODA_CACHE_URL) when DataPaas is disabled
 *   3. In-memory Map fallback (pure offline local dev only)
 */
@Injectable()
export class RoutineStoreService {
  private readonly logger = new Logger(RoutineStoreService.name);
  private readonly memStates = new Map<string, StoredUserStateRecord>();
  private readonly memSubs = new Map<string, DeviceSubscriptionRecord>();
  private readonly useRedis: boolean;

  constructor(
    @Optional()
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase | undefined,
    @Optional()
    @Inject(CACHE_MANAGER)
    private readonly cache: Cache | undefined,
  ) {
    this.useRedis = Boolean(!this.db && this.cache && process.env.MIAODA_CACHE_URL);
    if (this.db) {
      this.logger.log('RoutineStoreService 初始化完成: storage=Postgres (DRIZZLE_DATABASE)');
    } else if (this.useRedis) {
      this.logger.log('RoutineStoreService 初始化完成: storage=Miaoda Cloud Redis (CACHE_MANAGER)');
    } else {
      this.logger.warn('RoutineStoreService 初始化完成: storage=Local Memory Fallback');
    }
  }

  public getStorageBackend(): 'postgres' | 'redis' | 'memory' {
    if (this.db) return 'postgres';
    if (this.useRedis) return 'redis';
    return 'memory';
  }

  private async cacheGet<T>(key: string): Promise<T | null> {
    if (!this.cache) return null;
    try {
      const val = await this.cache.get<T>(key);
      return val === undefined || val === null ? null : val;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Redis 读取失败 key=${key}: ${msg}`);
      return null;
    }
  }

  private async cacheSet<T>(key: string, value: T): Promise<boolean> {
    if (!this.cache) return false;
    try {
      await this.cache.set(key, value, REDIS_TTL_MS);
      return true;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Redis 写入失败 key=${key}: ${msg}`);
      return false;
    }
  }

  private async addUserToIndex(indexKey: string, userId: string): Promise<void> {
    const existing = (await this.cacheGet<string[]>(indexKey)) ?? [];
    if (!existing.includes(userId)) {
      await this.cacheSet(indexKey, [...existing, userId]);
    }
  }

  async getUserState(ownerUserId: string): Promise<StoredUserStateRecord | null> {
    if (this.db) {
      const rows = await this.db
        .select()
        .from(routineUserStates)
        .where(eq(routineUserStates.ownerUserId, ownerUserId))
        .limit(1);
      const row = rows[0];
      if (!row) return null;
      return {
        ownerUserId: row.ownerUserId,
        larkUserId: row.larkUserId ?? null,
        stateJson: row.stateJson,
        schemaVersion: row.schemaVersion,
        updatedAt:
          row.updatedAt instanceof Date
            ? row.updatedAt.toISOString()
            : String(row.updatedAt),
      };
    }

    if (this.useRedis) {
      const rec = await this.cacheGet<StoredUserStateRecord>(
        keyStateForUser(ownerUserId),
      );
      if (rec) {
        this.memStates.set(ownerUserId, rec);
        return rec;
      }
    }

    return this.memStates.get(ownerUserId) ?? null;
  }

  async saveUserState(record: StoredUserStateRecord): Promise<void> {
    if (this.db) {
      const now = new Date(record.updatedAt);
      await this.db
        .insert(routineUserStates)
        .values({
          ownerUserId: record.ownerUserId,
          larkUserId: record.larkUserId,
          stateJson: record.stateJson,
          schemaVersion: record.schemaVersion,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: routineUserStates.ownerUserId,
          set: {
            stateJson: record.stateJson,
            schemaVersion: record.schemaVersion,
            ...(record.larkUserId ? { larkUserId: record.larkUserId } : {}),
            updatedAt: now,
          },
        });
      return;
    }

    this.memStates.set(record.ownerUserId, record);

    if (this.useRedis) {
      await this.cacheSet(keyStateForUser(record.ownerUserId), record);
      await this.addUserToIndex(KEY_STATE_USERS, record.ownerUserId);
    }
  }

  async listAllUserStates(): Promise<StoredUserStateRecord[]> {
    if (this.db) {
      const rows = await this.db.select().from(routineUserStates);
      return rows.map((row) => ({
        ownerUserId: row.ownerUserId,
        larkUserId: row.larkUserId ?? null,
        stateJson: row.stateJson,
        schemaVersion: row.schemaVersion,
        updatedAt:
          row.updatedAt instanceof Date
            ? row.updatedAt.toISOString()
            : String(row.updatedAt),
      }));
    }

    if (this.useRedis) {
      const userIds = (await this.cacheGet<string[]>(KEY_STATE_USERS)) ?? [];
      const uniqueIds = Array.from(
        new Set([...userIds, ...Array.from(this.memStates.keys())]),
      );
      const list: StoredUserStateRecord[] = [];
      for (const uid of uniqueIds) {
        const rec =
          (await this.cacheGet<StoredUserStateRecord>(keyStateForUser(uid))) ??
          this.memStates.get(uid) ??
          null;
        if (rec) list.push(rec);
      }
      return list;
    }

    return Array.from(this.memStates.values());
  }

  async listUserSubscriptions(
    ownerUserId: string,
  ): Promise<DeviceSubscriptionRecord[]> {
    if (this.db) {
      const rows = await this.db
        .select()
        .from(routinePushSubscriptions)
        .where(eq(routinePushSubscriptions.ownerUserId, ownerUserId));
      return rows.map((r) => ({
        ownerUserId: r.ownerUserId,
        endpoint: r.endpoint,
        p256dh: r.p256dh,
        auth: r.auth,
        userAgent: r.userAgent ?? null,
      }));
    }

    if (this.useRedis) {
      const subs = await this.cacheGet<DeviceSubscriptionRecord[]>(
        keySubsForUser(ownerUserId),
      );
      if (subs) {
        return subs;
      }
    }

    return Array.from(this.memSubs.values()).filter(
      (s: DeviceSubscriptionRecord) => s.ownerUserId === ownerUserId,
    );
  }

  async listAllSubscriptions(): Promise<DeviceSubscriptionRecord[]> {
    if (this.db) {
      const rows = await this.db.select().from(routinePushSubscriptions);
      return rows.map((r) => ({
        ownerUserId: r.ownerUserId,
        endpoint: r.endpoint,
        p256dh: r.p256dh,
        auth: r.auth,
        userAgent: r.userAgent ?? null,
      }));
    }

    if (this.useRedis) {
      const userIds = (await this.cacheGet<string[]>(KEY_PUSH_USERS)) ?? [];
      const memUsers = Array.from(this.memSubs.values()).map(
        (s: DeviceSubscriptionRecord) => s.ownerUserId,
      );
      const uniqueIds = Array.from(new Set([...userIds, ...memUsers]));
      const all: DeviceSubscriptionRecord[] = [];
      for (const uid of uniqueIds) {
        const subs = await this.listUserSubscriptions(uid);
        all.push(...subs);
      }
      return all;
    }

    return Array.from(this.memSubs.values());
  }

  async upsertSubscription(record: DeviceSubscriptionRecord): Promise<void> {
    if (this.db) {
      const now = new Date();
      await this.db
        .insert(routinePushSubscriptions)
        .values({
          ownerUserId: record.ownerUserId,
          endpoint: record.endpoint,
          p256dh: record.p256dh,
          auth: record.auth,
          userAgent: record.userAgent,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: routinePushSubscriptions.endpoint,
          set: {
            ownerUserId: record.ownerUserId,
            p256dh: record.p256dh,
            auth: record.auth,
            userAgent: record.userAgent,
            updatedAt: now,
          },
        });
      return;
    }

    this.memSubs.set(record.endpoint, record);

    if (this.useRedis) {
      const existing = await this.listUserSubscriptions(record.ownerUserId);
      const filtered = existing.filter(
        (s: DeviceSubscriptionRecord) => s.endpoint !== record.endpoint,
      );
      await this.cacheSet(keySubsForUser(record.ownerUserId), [
        ...filtered,
        record,
      ]);
      await this.addUserToIndex(KEY_PUSH_USERS, record.ownerUserId);
    }
  }

  async deleteSubscription(
    ownerUserId: string,
    endpoint: string,
  ): Promise<void> {
    if (this.db) {
      await this.db
        .delete(routinePushSubscriptions)
        .where(
          and(
            eq(routinePushSubscriptions.ownerUserId, ownerUserId),
            eq(routinePushSubscriptions.endpoint, endpoint),
          ),
        );
      return;
    }

    const mem = this.memSubs.get(endpoint);
    if (mem && mem.ownerUserId === ownerUserId) {
      this.memSubs.delete(endpoint);
    }

    if (this.useRedis) {
      const existing = await this.listUserSubscriptions(ownerUserId);
      const remaining = existing.filter(
        (s: DeviceSubscriptionRecord) => s.endpoint !== endpoint,
      );
      await this.cacheSet(keySubsForUser(ownerUserId), remaining);
    }
  }

  /**
   * Called by the 30-min Cron to slide the 24h Redis TTL forward on all active
   * user states and push subscriptions so cloud storage stays persistent.
   */
  async renewAllRedisKeys(): Promise<void> {
    if (!this.useRedis) return;
    const stateUsers = (await this.cacheGet<string[]>(KEY_STATE_USERS)) ?? [];
    if (stateUsers.length > 0) {
      await this.cacheSet(KEY_STATE_USERS, stateUsers);
      for (const uid of stateUsers) {
        const rec = await this.cacheGet<StoredUserStateRecord>(
          keyStateForUser(uid),
        );
        if (rec) {
          await this.cacheSet(keyStateForUser(uid), rec);
        }
      }
    }

    const pushUsers = (await this.cacheGet<string[]>(KEY_PUSH_USERS)) ?? [];
    if (pushUsers.length > 0) {
      await this.cacheSet(KEY_PUSH_USERS, pushUsers);
      for (const uid of pushUsers) {
        const subs = await this.cacheGet<DeviceSubscriptionRecord[]>(
          keySubsForUser(uid),
        );
        if (subs && subs.length > 0) {
          await this.cacheSet(keySubsForUser(uid), subs);
        }
      }
    }
  }
}
