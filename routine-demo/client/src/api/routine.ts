import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  AIProxyChatRequest,
  AIProxyChatResponse,
  CustomPushRequest,
  RemovePushSubscriptionRequest,
  RoutineCloudStateResponse,
  RoutineSessionResponse,
  SavePushSubscriptionRequest,
  SavePushSubscriptionResponse,
  SaveRoutineCloudStateRequest,
  SaveRoutineCloudStateResponse,
  TestPushRequest,
  TestPushResponse,
  WebPushConfigResponse,
} from '@shared/api.interface';

export async function getRoutineSession(): Promise<RoutineSessionResponse> {
  try {
    const response = await axiosForBackend<RoutineSessionResponse>({
      url: '/api/routine/session',
      method: 'GET',
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('获取飞书会话状态失败', error);
    throw error;
  }
}

export async function getRoutineCloudState(): Promise<RoutineCloudStateResponse> {
  try {
    const response = await axiosForBackend<RoutineCloudStateResponse>({
      url: '/api/routine/state',
      method: 'GET',
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('拉取云端节律数据失败', error);
    throw error;
  }
}

export async function saveRoutineCloudState(
  payload: SaveRoutineCloudStateRequest,
): Promise<SaveRoutineCloudStateResponse> {
  try {
    const response = await axiosForBackend<SaveRoutineCloudStateResponse>({
      url: '/api/routine/state',
      method: 'PUT',
      data: payload,
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('保存云端节律数据失败', error);
    throw error;
  }
}

export async function getWebPushConfig(): Promise<WebPushConfigResponse> {
  try {
    const response = await axiosForBackend<WebPushConfigResponse>({
      url: '/api/routine/push/config',
      method: 'GET',
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('获取系统 Push 配置失败', error);
    throw error;
  }
}

export async function saveWebPushSubscription(
  payload: SavePushSubscriptionRequest,
): Promise<SavePushSubscriptionResponse> {
  try {
    const response = await axiosForBackend<SavePushSubscriptionResponse>({
      url: '/api/routine/push/subscribe',
      method: 'POST',
      data: payload,
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('保存系统 Push 订阅失败', error);
    throw error;
  }
}

export async function removeWebPushSubscription(
  payload: RemovePushSubscriptionRequest,
): Promise<SavePushSubscriptionResponse> {
  try {
    const response = await axiosForBackend<SavePushSubscriptionResponse>({
      url: '/api/routine/push/subscribe',
      method: 'DELETE',
      data: payload,
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('移除系统 Push 订阅失败', error);
    throw error;
  }
}

export async function sendTestRoutinePush(
  payload: TestPushRequest,
): Promise<TestPushResponse> {
  try {
    const response = await axiosForBackend<TestPushResponse>({
      url: '/api/routine/push/test',
      method: 'POST',
      data: payload,
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('发送测试系统 Push 失败', error);
    throw error;
  }
}

export async function sendCustomRoutinePush(
  payload: CustomPushRequest,
): Promise<TestPushResponse> {
  try {
    const response = await axiosForBackend<TestPushResponse>({
      url: '/api/routine/push/custom',
      method: 'POST',
      data: payload,
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('发送教练主动 Push 失败', error);
    throw error;
  }
}

export async function callRoutineAiProxy(
  payload: AIProxyChatRequest,
): Promise<AIProxyChatResponse> {
  try {
    const response = await axiosForBackend<AIProxyChatResponse>({
      url: '/api/routine/ai/chat',
      method: 'POST',
      data: payload,
    });
    return response.data;
  } catch (error: unknown) {
    logger.error('调用 AI 接口失败', error);
    throw error;
  }
}
