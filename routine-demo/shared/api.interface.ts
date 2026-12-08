/* 前后端共享的类型定义 */

export const PUSH_SCENES = [
  'evening_wrapup',
  'bedtime_winddown',
  'morning_wake',
  'weekly_digest',
  'dan_koe_interrupt',
  'coach_reminder',
] as const;

export type PushScene = (typeof PUSH_SCENES)[number];

export const isPushScene = (v: string): v is PushScene =>
  (PUSH_SCENES as readonly string[]).includes(v);

export const PUSH_SCENE_LABELS: Record<PushScene, string> = {
  evening_wrapup: '收尾提醒',
  bedtime_winddown: '睡前提醒',
  morning_wake: '起床提醒',
  weekly_digest: '每周小结',
  dan_koe_interrupt: '白天提醒',
  coach_reminder: '教练约定提醒',
};

export interface RoutineSessionResponse {
  authenticated: boolean;
  userId: string | null;
  userName: string | null;
  larkUserId: string | null;
  loginUrl: string | null;
  env: 'preview' | 'runtime' | null;
}

export interface RoutineCloudStateResponse {
  exists: boolean;
  ownerUserId: string;
  larkUserId: string | null;
  stateJson: string | null;
  schemaVersion: number;
  updatedAt: string | null;
}

export interface SaveRoutineCloudStateRequest {
  stateJson: string;
  schemaVersion?: number;
}

export interface SaveRoutineCloudStateResponse {
  saved: boolean;
  ownerUserId: string;
  updatedAt: string;
}

export interface WebPushConfigResponse {
  configured: boolean;
  vapidPublicKey: string | null;
  deviceCount: number;
  storageBackend?: 'postgres' | 'redis' | 'memory';
  recentSentSlots?: Record<string, string>;
}

export interface AIToolCallFunction {
  name: string;
  arguments: string;
}

export interface AIToolCall {
  id: string;
  type: 'function';
  function: AIToolCallFunction;
}

export interface AIToolFunctionSpec {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

export interface AIToolDefinition {
  type: 'function';
  function: AIToolFunctionSpec;
}

export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  tool_calls?: AIToolCall[];
}

export interface AIProxyChatRequest {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: AIChatMessage[];
  temperature?: number;
  maxTokens?: number;
  tools?: AIToolDefinition[];
  toolChoice?: 'auto' | 'none';
}

export interface AIProxyChatResponse {
  content: string;
  model?: string;
  toolCalls?: AIToolCall[];
  fallbackNoTools?: boolean;
}

export interface SavePushSubscriptionRequest {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}

export interface SavePushSubscriptionResponse {
  subscribed: boolean;
  deviceCount: number;
}

export interface RemovePushSubscriptionRequest {
  endpoint: string;
}

export interface TestPushRequest {
  scene: PushScene;
}

export interface CustomPushRequest {
  title: string;
  body: string;
  tag?: string;
}

export interface TestPushResponse {
  deliveredCount: number;
  failedCount: number;
  title: string;
  body: string;
  message: string;
}
