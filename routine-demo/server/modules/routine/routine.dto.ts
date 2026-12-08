import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  PUSH_SCENES,
  type AIChatMessage,
  type AIProxyChatRequest,
  type AIToolCall,
  type AIToolCallFunction,
  type AIToolDefinition,
  type AIToolFunctionSpec,
  type CustomPushRequest,
  type PushScene,
  type RemovePushSubscriptionRequest,
  type SavePushSubscriptionRequest,
  type SaveRoutineCloudStateRequest,
  type TestPushRequest,
} from '@shared/api.interface';

export class SaveRoutineStateDto implements SaveRoutineCloudStateRequest {
  @IsString()
  @MaxLength(2_000_000)
  stateJson!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  schemaVersion?: number;
}

export class SavePushSubscriptionDto implements SavePushSubscriptionRequest {
  @IsString()
  @MaxLength(2048)
  endpoint!: string;

  @IsString()
  @MaxLength(512)
  p256dh!: string;

  @IsString()
  @MaxLength(256)
  auth!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  userAgent?: string;
}

export class RemovePushSubscriptionDto implements RemovePushSubscriptionRequest {
  @IsString()
  @MaxLength(2048)
  endpoint!: string;
}

export class TestPushDto implements TestPushRequest {
  @IsString()
  @IsIn(PUSH_SCENES)
  scene!: PushScene;
}

export class CustomPushDto implements CustomPushRequest {
  @IsString()
  @MaxLength(60)
  title!: string;

  @IsString()
  @MaxLength(240)
  body!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  tag?: string;
}

export class AIToolCallFunctionDto implements AIToolCallFunction {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsString()
  @MaxLength(20_000)
  arguments!: string;
}

export class AIToolCallDto implements AIToolCall {
  @IsString()
  @MaxLength(120)
  id!: string;

  @IsString()
  @IsIn(['function'])
  type!: 'function';

  @ValidateNested()
  @Type(() => AIToolCallFunctionDto)
  function!: AIToolCallFunctionDto;
}

export class AIToolFunctionSpecDto implements AIToolFunctionSpec {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsObject()
  parameters!: Record<string, unknown>;
}

export class AIToolDefinitionDto implements AIToolDefinition {
  @IsString()
  @IsIn(['function'])
  type!: 'function';

  @ValidateNested()
  @Type(() => AIToolFunctionSpecDto)
  function!: AIToolFunctionSpecDto;
}

export class AIChatMessageDto implements AIChatMessage {
  @IsString()
  @IsIn(['system', 'user', 'assistant', 'tool'])
  role!: 'system' | 'user' | 'assistant' | 'tool';

  @IsOptional()
  @IsString()
  @MaxLength(30_000)
  content!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  tool_call_id?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => AIToolCallDto)
  tool_calls?: AIToolCallDto[];
}

export class AIProxyChatDto implements AIProxyChatRequest {
  @IsString()
  @MaxLength(500)
  baseUrl!: string;

  @IsString()
  @MaxLength(500)
  apiKey!: string;

  @IsString()
  @MaxLength(200)
  model!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => AIChatMessageDto)
  messages!: AIChatMessageDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @IsOptional()
  @IsInt()
  @Min(64)
  @Max(4096)
  maxTokens?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @ValidateNested({ each: true })
  @Type(() => AIToolDefinitionDto)
  tools?: AIToolDefinitionDto[];

  @IsOptional()
  @IsString()
  @IsIn(['auto', 'none'])
  toolChoice?: 'auto' | 'none';
}
