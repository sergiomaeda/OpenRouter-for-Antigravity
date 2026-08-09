import { EffortLevel, ModelCapability } from '../types';

export class ModelCatalogManager {
  private catalogCache: Map<string, ModelCapability> = new Map();

  constructor() {
    // Populate default known capabilities fallback
    this.registerFallbackModel({
      id: 'anthropic/claude-3.5-sonnet',
      name: 'Claude 3.5 Sonnet',
      description: 'Anthropic flagship model with strong reasoning & tool calling',
      contextWindow: 200000,
      supportsTools: true,
      supportsEffort: false,
      pricing: { prompt: 3.0, completion: 15.0 },
    });
    this.registerFallbackModel({
      id: 'openai/gpt-4o',
      name: 'GPT-4o',
      description: 'OpenAI high intelligence flagship model',
      contextWindow: 128000,
      supportsTools: true,
      supportsEffort: false,
      pricing: { prompt: 2.5, completion: 10.0 },
    });
    this.registerFallbackModel({
      id: 'google/gemini-2.5-flash-001',
      name: 'Gemini 2.5 Flash',
      description: 'Fast, lightweight multimodal model',
      contextWindow: 1000000,
      supportsTools: true,
      supportsEffort: false,
      pricing: { prompt: 0.15, completion: 0.6 },
    });
    this.registerFallbackModel({
      id: 'deepseek/deepseek-r1',
      name: 'DeepSeek R1',
      description: 'Reasoning model with effort capabilities',
      contextWindow: 64000,
      supportsTools: true,
      supportsEffort: true,
      pricing: { prompt: 0.55, completion: 2.19 },
    });
  }

  public registerFallbackModel(cap: ModelCapability): void {
    if (!this.catalogCache.has(cap.id)) {
      this.catalogCache.set(cap.id, cap);
    }
  }

  public updateCatalog(models: ModelCapability[]): void {
    for (const m of models) {
      this.catalogCache.set(m.id, m);
    }
  }

  public getModelCapability(modelId: string): ModelCapability {
    const existing = this.catalogCache.get(modelId);
    if (existing) {
      return existing;
    }
    // Fallback for custom or unlisted model IDs
    return {
      id: modelId,
      name: modelId,
      description: 'User specified model',
      contextWindow: 32000,
      supportsTools: true,
      supportsEffort: false,
      pricing: { prompt: 1.0, completion: 3.0 },
    };
  }

  public getAvailableModels(enabledModelIds: string[]): ModelCapability[] {
    const result: ModelCapability[] = [];
    for (const id of enabledModelIds) {
      result.push(this.getModelCapability(id));
    }
    return result;
  }

  public formatEffortNotice(modelId: string): string {
    const cap = this.getModelCapability(modelId);
    if (!cap.supportsEffort) {
      return 'Este modelo não expõe controle de esforço.';
    }
    return '';
  }

  public normalizeEffortLabel(effort: EffortLevel): string {
    switch (effort) {
      case 'economic':
        return 'Econômico';
      case 'normal':
        return 'Normal';
      case 'deep':
        return 'Profundo';
    }
  }
}
