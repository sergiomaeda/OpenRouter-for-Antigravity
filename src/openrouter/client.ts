import { EffortLevel, ModelCapability, OpenRouterCatalogResponseSchema, ToolCall } from '../types';

export interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

export interface OpenRouterToolDeclaration {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface OpenRouterCompletionResponse {
  id: string;
  model: string;
  choices: Array<{
    finish_reason: string;
    message: {
      role: 'assistant';
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: {
          name: string;
          arguments: string;
        };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export class OpenRouterClient {
  private baseUrl = 'https://openrouter.ai/api/v1';

  constructor(private apiKeyProvider: () => Promise<string | undefined>) {}

  public async fetchModelsCatalog(): Promise<ModelCapability[]> {
    const apiKey = await this.apiKeyProvider();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://vscode.modelrelay.local',
      'X-Title': 'Model Relay VS Code Extension',
    };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const response = await fetch(`${this.baseUrl}/models`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch OpenRouter model catalog: ${response.status} ${response.statusText}`);
    }

    const json = await response.json();
    const parsed = OpenRouterCatalogResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`Invalid response format from OpenRouter catalog: ${parsed.error.message}`);
    }

    return parsed.data.data.map((m) => {
      const contextWindow = m.context_length || m.top_provider?.context_length || 4096;
      const supportedParams = m.supported_parameters || [];
      const supportsTools = supportedParams.includes('tools') || supportedParams.includes('function_calling');
      const supportsEffort = supportedParams.includes('reasoning') || supportedParams.includes('effort') || supportedParams.includes('reasoning_effort');

      let promptPricing = 0;
      let completionPricing = 0;
      if (m.pricing) {
        promptPricing = typeof m.pricing.prompt === 'number' ? m.pricing.prompt * 1_000_000 : parseFloat(m.pricing.prompt || '0') * 1_000_000;
        completionPricing = typeof m.pricing.completion === 'number' ? m.pricing.completion * 1_000_000 : parseFloat(m.pricing.completion || '0') * 1_000_000;
      }

      return {
        id: m.id,
        name: m.name || m.id,
        description: m.description,
        contextWindow,
        supportsTools,
        supportsEffort,
        pricing: {
          prompt: promptPricing,
          completion: completionPricing,
        },
      };
    });
  }

  public async createChatCompletion(options: {
    modelId: string;
    messages: OpenRouterMessage[];
    tools?: OpenRouterToolDeclaration[];
    effort?: EffortLevel;
    supportsEffort?: boolean;
    supportsTools?: boolean;
  }): Promise<{
    content: string;
    toolCalls: ToolCall[];
    usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  }> {
    const apiKey = await this.apiKeyProvider();
    if (!apiKey) {
      throw new Error('OpenRouter API key is not configured. Please set your API key in Settings or via command.');
    }

    const body: Record<string, unknown> = {
      model: options.modelId,
      messages: options.messages,
    };

    if (options.tools && options.tools.length > 0 && options.supportsTools !== false) {
      body.tools = options.tools;
    }

    if (options.supportsEffort && options.effort) {
      const effortMap: Record<EffortLevel, string> = {
        economic: 'low',
        normal: 'medium',
        deep: 'high',
      };
      body.reasoning = { effort: effortMap[options.effort] };
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://vscode.modelrelay.local',
        'X-Title': 'Model Relay VS Code Extension',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`OpenRouter API call failed (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as OpenRouterCompletionResponse;
    const choice = data.choices && data.choices[0];
    if (!choice) {
      throw new Error('OpenRouter returned an empty response (no choices).');
    }

    const message = choice.message;
    const content = message.content || '';
    const toolCalls: ToolCall[] = [];

    if (message.tool_calls) {
      for (const tc of message.tool_calls) {
        let args: Record<string, unknown> = {};
        const rawArgs = tc.function.arguments as any;
        if (typeof rawArgs === 'object' && rawArgs !== null) {
          args = rawArgs;
        } else if (typeof rawArgs === 'string') {
          try {
            args = JSON.parse(rawArgs);
          } catch {
            args = { raw: rawArgs };
          }
        }
        toolCalls.push({
          id: tc.id && tc.id.trim() ? tc.id : `call_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: tc.function.name,
          arguments: args,
        });
      }
    }

    return {
      content,
      toolCalls,
      usage: data.usage,
    };
  }
}
