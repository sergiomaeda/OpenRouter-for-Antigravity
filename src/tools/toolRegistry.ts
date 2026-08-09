import { OpenRouterToolDeclaration } from '../openrouter/client';
import { ToolResult } from '../types';

export interface ToolContext {
  workspaceRoot?: string;
  activeFilePath?: string;
  activeSelection?: { content: string; startLine: number; endLine: number };
}

export interface AgentTool {
  name: string;
  description: string;
  declaration: OpenRouterToolDeclaration;
  category: 'read' | 'write' | 'terminal';
  execute(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

export class ToolRegistry {
  private tools: Map<string, AgentTool> = new Map();

  public registerTool(tool: AgentTool): void {
    this.tools.set(tool.name, tool);
  }

  public getTool(name: string): AgentTool | undefined {
    return this.tools.get(name);
  }

  public getAllTools(): AgentTool[] {
    return Array.from(this.tools.values());
  }

  public getDeclarations(): OpenRouterToolDeclaration[] {
    return Array.from(this.tools.values()).map((t) => t.declaration);
  }
}
