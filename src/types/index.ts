import { z } from 'zod';

export type EffortLevel = 'economic' | 'normal' | 'deep';

export interface ModelCapability {
  id: string;
  name: string;
  description?: string;
  contextWindow: number;
  supportsTools: boolean;
  supportsEffort: boolean;
  pricing?: {
    prompt: number; // USD per 1M tokens
    completion: number; // USD per 1M tokens
  };
}

export type PermissionMode = 'consultation' | 'review' | 'supervised' | 'custom';

export interface SecurityPolicy {
  mode: PermissionMode;
  autoRead: boolean;
  requireApprovalForWrite: boolean;
  requireApprovalForTerminal: boolean;
}

export interface SafetyLimits {
  maxStepsPerRun: number;
  maxCommandsPerRun: number;
  maxFilesEditedPerRun: number;
  maxEstimatedTokens: number;
  maxDurationSeconds: number;
  maxCostUsd: number;
}

export interface AttachmentItem {
  id: string;
  type: 'file' | 'selection' | 'folder';
  filePath: string;
  content: string;
  startLine?: number;
  endLine?: number;
}

export interface MessageRole {
  role: 'user' | 'assistant' | 'system' | 'tool';
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  name: string;
  success: boolean;
  output: string;
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  timestamp: number;
  modelId?: string;
  effort?: EffortLevel;
  toolCalls?: ToolCall[];
  toolResult?: ToolResult;
}

export interface StructuredSummary {
  goal: string;
  summary: string;
  decisions: string[];
  hypotheses: string[];
  relevantFiles: string[];
  appliedDiffs: Array<{ filePath: string; summary: string }>;
  testResults: Array<{ command: string; success: boolean; outputSnippet: string }>;
  pendingItems: string[];
}

export interface SessionMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  stepCount: number;
  commandCount: number;
  filesEditedCount: number;
}

export interface Session {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  currentModelId: string;
  currentEffort: EffortLevel;
  objective: string;
  summary: StructuredSummary;
  messages: ChatMessage[];
  attachments: AttachmentItem[];
  metrics: SessionMetrics;
}

export interface ContinuityPackage {
  sessionId: string;
  objective: string;
  structuredSummary: StructuredSummary;
  relevantFiles: string[];
  recentMessages: ChatMessage[];
  metrics: SessionMetrics;
}

export interface PendingApproval {
  id: string;
  type: 'write' | 'terminal';
  toolName: string;
  actionDescription: string;
  affectedFiles: string[];
  diffContent?: string;
  commandLine?: string;
  rationale: string;
  expectedImpact: string;
}

export interface AgentExecutionOptions {
  sessionId: string;
  prompt: string;
  modelId: string;
  effort: EffortLevel;
  attachments?: AttachmentItem[];
}

export interface WalkthroughData {
  sessionId: string;
  goal: string;
  modelId: string;
  effort: EffortLevel;
  investigationSummary: string;
  filesConsulted: string[];
  filesModified: string[];
  diffsApproved: Array<{ filePath: string; summary: string }>;
  commandsExecuted: Array<{ command: string; exitCode: number; durationMs: number }>;
  testResultsSummary: string;
  metrics: SessionMetrics;
  pendingItems: string[];
  risksAndLimitations: string[];
}

// Zod schemas for runtime boundary validation
export const OpenRouterModelSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  context_length: z.number().optional(),
  architecture: z.object({
    modality: z.string().optional(),
    tokenizer: z.string().optional(),
    instruct_type: z.string().optional(),
  }).optional(),
  pricing: z.object({
    prompt: z.string().or(z.number()).optional(),
    completion: z.string().or(z.number()).optional(),
  }).optional(),
  top_provider: z.object({
    context_length: z.number().optional(),
    max_completion_tokens: z.number().optional(),
    is_moderated: z.boolean().optional(),
  }).optional(),
  supported_parameters: z.array(z.string()).optional(),
});

export const OpenRouterCatalogResponseSchema = z.object({
  data: z.array(OpenRouterModelSchema),
});
