import * as vscode from 'vscode';
import { SettingsManager } from '../config/settings';
import { ChatMessage, ContinuityPackage, EffortLevel, Session, SessionMetrics, StructuredSummary } from '../types';

export class SessionManager {
  private static WORKSPACE_SESSIONS_KEY = 'modelRelay.workspaceSessions';
  private static ACTIVE_SESSION_ID_KEY = 'modelRelay.activeSessionId';

  private sessions: Map<string, Session> = new Map();
  private activeSessionId: string | undefined;

  constructor(private context: vscode.ExtensionContext) {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    const data = this.context.workspaceState.get<Record<string, Session>>(SessionManager.WORKSPACE_SESSIONS_KEY, {});
    for (const [id, session] of Object.entries(data)) {
      this.sessions.set(id, session);
    }
    this.activeSessionId = this.context.workspaceState.get<string>(SessionManager.ACTIVE_SESSION_ID_KEY);
  }

  private async saveToStorage(): Promise<void> {
    const obj: Record<string, Session> = {};
    for (const [id, session] of this.sessions.entries()) {
      obj[id] = session;
    }
    await this.context.workspaceState.update(SessionManager.WORKSPACE_SESSIONS_KEY, obj);
    await this.context.workspaceState.update(SessionManager.ACTIVE_SESSION_ID_KEY, this.activeSessionId);
  }

  public createSession(title: string, defaultModelId: string, defaultEffort: EffortLevel = 'normal'): Session {
    const id = `session-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const session: Session = {
      id,
      title: title || 'Nova Tarefa',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      currentModelId: defaultModelId,
      currentEffort: defaultEffort,
      objective: title || '',
      summary: {
        goal: title || '',
        summary: '',
        decisions: [],
        hypotheses: [],
        relevantFiles: [],
        appliedDiffs: [],
        testResults: [],
        pendingItems: [],
      },
      messages: [],
      attachments: [],
      metrics: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        stepCount: 0,
        commandCount: 0,
        filesEditedCount: 0,
      },
    };
    this.sessions.set(id, session);
    this.activeSessionId = id;
    this.saveToStorage();
    return session;
  }

  public getSession(id: string): Session | undefined {
    return this.sessions.get(id);
  }

  public getAllSessions(): Session[] {
    return Array.from(this.sessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public getActiveSession(): Session | undefined {
    if (this.activeSessionId && this.sessions.has(this.activeSessionId)) {
      return this.sessions.get(this.activeSessionId);
    }
    const all = this.getAllSessions();
    if (all.length > 0) {
      this.activeSessionId = all[0].id;
      return all[0];
    }
    return undefined;
  }

  public setActiveSessionId(id: string): Session | undefined {
    if (this.sessions.has(id)) {
      this.activeSessionId = id;
      this.saveToStorage();
      return this.sessions.get(id);
    }
    return undefined;
  }

  public deleteSession(id: string): void {
    this.sessions.delete(id);
    const remaining = this.getAllSessions();
    if (remaining.length > 0) {
      if (this.activeSessionId === id) {
        this.activeSessionId = remaining[0].id;
      }
    } else {
      const defaultModel = SettingsManager.getDefaultModel();
      const newSession = this.createSession('Nova Tarefa', defaultModel);
      this.activeSessionId = newSession.id;
    }
    this.saveToStorage();
  }

  public updateSessionModelAndEffort(id: string, modelId: string, effort: EffortLevel): void {
    const session = this.sessions.get(id);
    if (!session) return;
    const modelChanged = session.currentModelId !== modelId;
    session.currentModelId = modelId;
    session.currentEffort = effort;
    session.updatedAt = Date.now();

    if (modelChanged) {
      // Record model switch notice in messages
      session.messages.push({
        id: `sys-switch-${Date.now()}`,
        role: 'system',
        content: `Modelo alterado para ${modelId} (Esforço: ${effort}). Pacote de continuidade compacto ativado.`,
        timestamp: Date.now(),
      });
    }

    this.saveToStorage();
  }

  public addMessage(sessionId: string, message: ChatMessage): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.messages.push(message);
    session.updatedAt = Date.now();
    this.saveToStorage();
  }

  public updateStructuredSummary(sessionId: string, partial: Partial<StructuredSummary>): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    if (partial.goal !== undefined) session.summary.goal = partial.goal;
    if (partial.summary !== undefined) session.summary.summary = partial.summary;
    if (partial.decisions) {
      session.summary.decisions = Array.from(new Set([...session.summary.decisions, ...partial.decisions]));
    }
    if (partial.hypotheses) {
      session.summary.hypotheses = Array.from(new Set([...session.summary.hypotheses, ...partial.hypotheses]));
    }
    if (partial.relevantFiles) {
      session.summary.relevantFiles = Array.from(new Set([...session.summary.relevantFiles, ...partial.relevantFiles]));
    }
    if (partial.appliedDiffs) {
      session.summary.appliedDiffs.push(...partial.appliedDiffs);
    }
    if (partial.testResults) {
      session.summary.testResults.push(...partial.testResults);
    }
    if (partial.pendingItems !== undefined) {
      session.summary.pendingItems = partial.pendingItems;
    }

    session.updatedAt = Date.now();
    this.saveToStorage();
  }

  public updateMetrics(sessionId: string, addTokens: { prompt: number; completion: number }, pricing?: { prompt: number; completion: number }): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.metrics.promptTokens += addTokens.prompt;
    session.metrics.completionTokens += addTokens.completion;
    session.metrics.totalTokens += addTokens.prompt + addTokens.completion;

    if (pricing) {
      const promptCost = (addTokens.prompt / 1_000_000) * pricing.prompt;
      const completionCost = (addTokens.completion / 1_000_000) * pricing.completion;
      session.metrics.estimatedCostUsd += promptCost + completionCost;
    }

    session.updatedAt = Date.now();
    this.saveToStorage();
  }

  public incrementStep(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.metrics.stepCount += 1;
    this.saveToStorage();
  }

  public incrementCommand(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.metrics.commandCount += 1;
    this.saveToStorage();
  }

  public incrementFilesEdited(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.metrics.filesEditedCount += 1;
    this.saveToStorage();
  }

  public buildContinuityPackage(sessionId: string): ContinuityPackage {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session ${sessionId} not found`);
    }

    // Filter recent messages (last 6 messages)
    const recentMessages = session.messages.slice(-6);

    return {
      sessionId: session.id,
      objective: session.objective || session.summary.goal,
      structuredSummary: session.summary,
      relevantFiles: session.summary.relevantFiles,
      recentMessages,
      metrics: session.metrics,
    };
  }

  public compactHistory(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session || session.messages.length <= 8) return;

    // Keep first message (initial prompt) and last 6 messages
    const firstMsg = session.messages[0];
    const recentMsgs = session.messages.slice(-6);

    const compactedNotice: ChatMessage = {
      id: `sys-compact-${Date.now()}`,
      role: 'system',
      content: `[Histórico compactado] O histórico anterior foi resumido na sessão. Decisões, diffs, evidências e resultados de testes foram preservados na memória estruturada.`,
      timestamp: Date.now(),
    };

    session.messages = [firstMsg, compactedNotice, ...recentMsgs];
    this.saveToStorage();
  }
}
