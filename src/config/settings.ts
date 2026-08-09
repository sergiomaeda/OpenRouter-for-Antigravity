import * as vscode from 'vscode';
import { PermissionMode, SafetyLimits, SecurityPolicy } from '../types';

export class SettingsManager {
  private static SECTION = 'modelRelay';

  public static getEnabledModels(): string[] {
    const config = vscode.workspace.getConfiguration(this.SECTION);
    const models = config.get<string[]>('enabledModels', [
      'anthropic/claude-3.5-sonnet',
      'openai/gpt-4o',
      'google/gemini-2.5-flash-001',
      'deepseek/deepseek-r1'
    ]);
    return Array.isArray(models) ? models : [];
  }

  public static async setEnabledModels(models: string[]): Promise<void> {
    const config = vscode.workspace.getConfiguration(this.SECTION);
    await config.update('enabledModels', models, vscode.ConfigurationTarget.Global);
  }

  public static async addEnabledModel(modelId: string): Promise<void> {
    const current = this.getEnabledModels();
    const cleanId = modelId.trim();
    if (cleanId && !current.includes(cleanId)) {
      current.push(cleanId);
      await this.setEnabledModels(current);
    }
  }

  public static async removeEnabledModel(modelId: string): Promise<void> {
    const current = this.getEnabledModels();
    const updated = current.filter((m) => m !== modelId);
    await this.setEnabledModels(updated);
  }

  public static getDefaultModel(): string {
    const config = vscode.workspace.getConfiguration(this.SECTION);
    return config.get<string>('defaultModel', 'anthropic/claude-3.5-sonnet');
  }

  public static getPermissionMode(): PermissionMode {
    const config = vscode.workspace.getConfiguration(this.SECTION);
    const mode = config.get<PermissionMode>('permissionMode', 'supervised');
    return ['consultation', 'review', 'supervised', 'custom'].includes(mode) ? mode : 'supervised';
  }

  public static getSecurityPolicy(): SecurityPolicy {
    const mode = this.getPermissionMode();
    switch (mode) {
      case 'consultation':
        return {
          mode: 'consultation',
          autoRead: false,
          requireApprovalForWrite: true,
          requireApprovalForTerminal: true,
        };
      case 'review':
        return {
          mode: 'review',
          autoRead: true,
          requireApprovalForWrite: true,
          requireApprovalForTerminal: true,
        };
      case 'supervised':
        return {
          mode: 'supervised',
          autoRead: true,
          requireApprovalForWrite: true,
          requireApprovalForTerminal: true,
        };
      case 'custom':
      default:
        return {
          mode: 'custom',
          autoRead: true,
          requireApprovalForWrite: true,
          requireApprovalForTerminal: true,
        };
    }
  }

  public static getSafetyLimits(): SafetyLimits {
    const config = vscode.workspace.getConfiguration(this.SECTION);
    return {
      maxStepsPerRun: config.get<number>('maxStepsPerRun', 30),
      maxCommandsPerRun: config.get<number>('maxCommandsPerRun', 10),
      maxFilesEditedPerRun: config.get<number>('maxFilesEditedPerRun', 20),
      maxEstimatedTokens: config.get<number>('maxEstimatedTokens', 32000),
      maxDurationSeconds: config.get<number>('maxDurationSeconds', 600), // 10 minutes default
      maxCostUsd: config.get<number>('maxCostUsd', 5.0), // $5 safety cap
    };
  }

  public static isLocalMcpServerEnabled(): boolean {
    const config = vscode.workspace.getConfiguration(this.SECTION);
    return config.get<boolean>('enableLocalMcpServer', true);
  }
}
