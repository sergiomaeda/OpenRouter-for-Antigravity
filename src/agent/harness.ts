import * as vscode from 'vscode';
import { ApprovalManager } from '../security/approvalManager';
import { ContextBuilder } from '../context/contextBuilder';
import { ModelCatalogManager } from '../models/capabilities';
import { OpenRouterClient, OpenRouterMessage } from '../openrouter/client';
import { SessionManager } from '../session/sessionManager';
import { ToolRegistry } from '../tools/toolRegistry';
import { extractCommandArg, extractContentArg, extractExplanationArg, extractFilePathArg } from '../tools/pathUtils';
import { AgentExecutionOptions, ChatMessage, PendingApproval, SafetyLimits, SecurityPolicy, ToolCall } from '../types';
import { WalkthroughGenerator } from '../walkthrough/walkthroughGenerator';

export interface HarnessEvents {
  onStepStart?: (stepNumber: number) => void;
  onMessageAdded?: (msg: ChatMessage) => void;
  onApprovalRequired?: (approval: PendingApproval) => Promise<boolean>;
  onMetricsUpdated?: () => void;
  onExecutionComplete?: (walkthroughMd: string) => void;
  onError?: (err: Error) => void;
}

export class AgentHarness {
  private isRunning = false;
  private cancelRequested = false;

  constructor(
    private openRouterClient: OpenRouterClient,
    private sessionManager: SessionManager,
    private toolRegistry: ToolRegistry,
    private modelCatalog: ModelCatalogManager,
    private approvalManager: ApprovalManager
  ) {}

  public isExecuting(): boolean {
    return this.isRunning;
  }

  public cancelExecution(): void {
    this.cancelRequested = true;
    this.approvalManager.cancelAll();
  }

  public async runTask(
    options: AgentExecutionOptions,
    securityPolicy: SecurityPolicy,
    safetyLimits: SafetyLimits,
    events: HarnessEvents
  ): Promise<void> {
    if (this.isRunning) {
      throw new Error('Já existe uma execução em andamento nesta sessão.');
    }

    this.isRunning = true;
    this.cancelRequested = false;

    const { sessionId, prompt, modelId, effort, attachments } = options;
    const session = this.sessionManager.getActiveSession();
    if (!session || session.id !== sessionId) {
      this.isRunning = false;
      throw new Error(`Sessão ${sessionId} não encontrada.`);
    }

    // Set model & effort
    this.sessionManager.updateSessionModelAndEffort(sessionId, modelId, effort);
    const capability = this.modelCatalog.getModelCapability(modelId);

    // Add user message to session
    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: Date.now(),
      modelId,
      effort,
    };
    this.sessionManager.addMessage(sessionId, userMsg);
    events.onMessageAdded?.(userMsg);

    // Save attachments if any
    if (attachments && attachments.length > 0) {
      session.attachments.push(...attachments);
    }

    let stepCount = 0;
    let commandsCount = 0;
    let filesEditedCount = 0;
    const startTime = Date.now();
    const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

    try {
      while (this.isRunning && !this.cancelRequested) {
        stepCount++;
        if (stepCount > safetyLimits.maxStepsPerRun) {
          const limitMsg: ChatMessage = {
            id: `sys-limit-${Date.now()}`,
            role: 'system',
            content: `Execução interrompida: Limite máximo de ${safetyLimits.maxStepsPerRun} etapas atingido por segurança.`,
            timestamp: Date.now(),
          };
          this.sessionManager.addMessage(sessionId, limitMsg);
          events.onMessageAdded?.(limitMsg);
          break;
        }

        const elapsedTimeSec = (Date.now() - startTime) / 1000;
        if (elapsedTimeSec > safetyLimits.maxDurationSeconds) {
          const timeoutMsg: ChatMessage = {
            id: `sys-timeout-${Date.now()}`,
            role: 'system',
            content: `Execução interrompida: Limite de tempo (${safetyLimits.maxDurationSeconds}s) excedido.`,
            timestamp: Date.now(),
          };
          this.sessionManager.addMessage(sessionId, timeoutMsg);
          events.onMessageAdded?.(timeoutMsg);
          break;
        }

        events.onStepStart?.(stepCount);
        this.sessionManager.incrementStep(sessionId);

        // Build context payload
        const contextPayload = ContextBuilder.buildContext(
          session,
          undefined,
          undefined,
          safetyLimits.maxEstimatedTokens
        );

        // Format OpenRouter messages with tool_calls and tool_call_id
        const openRouterMessages: OpenRouterMessage[] = [
          { role: 'system', content: contextPayload.systemPrompt },
        ];

        for (const msg of contextPayload.messages) {
          const item: OpenRouterMessage = {
            role: msg.role,
            content: msg.content || '',
          };

          if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
            item.tool_calls = msg.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name,
                arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments),
              },
            }));
          }

          if (msg.role === 'tool') {
            item.tool_call_id = msg.toolResult?.toolCallId || msg.id;
          }

          openRouterMessages.push(item);
        }

        // Get tool declarations if model supports tool calls and not in consultation mode
        const isConsultationMode = securityPolicy.mode === 'consultation' || !capability.supportsTools;
        const toolDeclarations = isConsultationMode ? [] : this.toolRegistry.getDeclarations();

        // Call OpenRouter model
        const response = await this.openRouterClient.createChatCompletion({
          modelId,
          messages: openRouterMessages,
          tools: toolDeclarations,
          effort,
          supportsEffort: capability.supportsEffort,
          supportsTools: capability.supportsTools && !isConsultationMode,
        });

        if (response.usage) {
          this.sessionManager.updateMetrics(
            sessionId,
            { prompt: response.usage.prompt_tokens, completion: response.usage.completion_tokens },
            capability.pricing
          );
          events.onMetricsUpdated?.();
        }

        // Add assistant response
        if (response.content) {
          const astMsg: ChatMessage = {
            id: `ast-${Date.now()}-${stepCount}`,
            role: 'assistant',
            content: response.content,
            timestamp: Date.now(),
            modelId,
            effort,
            toolCalls: response.toolCalls,
          };
          this.sessionManager.addMessage(sessionId, astMsg);
          events.onMessageAdded?.(astMsg);
        }

        // Check tool calls
        if (!response.toolCalls || response.toolCalls.length === 0 || isConsultationMode) {
          // Execution completed organically
          break;
        }

        // Process tool calls
        for (const tc of response.toolCalls) {
          if (this.cancelRequested) break;

          const tool = this.toolRegistry.getTool(tc.name);
          if (!tool) {
            const errResultMsg: ChatMessage = {
              id: `tool-err-${Date.now()}`,
              role: 'tool',
              content: `Erro: Ferramenta '${tc.name}' não está registrada.`,
              timestamp: Date.now(),
            };
            this.sessionManager.addMessage(sessionId, errResultMsg);
            events.onMessageAdded?.(errResultMsg);
            continue;
          }

          // Security check approval
          const needsApproval = this.approvalManager.requiresApproval(securityPolicy, tool.category);
          let approved = true;

          if (needsApproval && events.onApprovalRequired) {
            const relFilePath = extractFilePathArg(tc.arguments);
            const cmdStr = extractCommandArg(tc.arguments);
            const diffStr = extractContentArg(tc.arguments);
            const explanationStr = extractExplanationArg(tc.arguments) || response.content || 'Solicitação de ferramenta do agente';

            const actionDesc =
              tc.name === 'propose_diff' || tc.name === 'apply_diff'
                ? `Alteração de código no arquivo ${relFilePath}`
                : tc.name === 'propose_command' || tc.name === 'run_command'
                ? `Execução de comando terminal: ${cmdStr}`
                : `Execução da ferramenta ${tc.name}`;

            const pendingApproval: PendingApproval = {
              id: `appr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              type: tool.category === 'terminal' ? 'terminal' : 'write',
              toolName: tc.name,
              actionDescription: actionDesc,
              affectedFiles: relFilePath ? [relFilePath] : [],
              diffContent: diffStr,
              commandLine: cmdStr,
              rationale: explanationStr,
              expectedImpact: tool.category === 'terminal' ? 'Execução de comando no terminal' : 'Modificação de código',
            };

            approved = await events.onApprovalRequired(pendingApproval);

            if (approved) {
              const approvedNoticeMsg: ChatMessage = {
                id: `sys-appr-${Date.now()}`,
                role: 'system',
                content: `⏳ Ação aprovada pelo usuário. Executando '${actionDesc}'...`,
                timestamp: Date.now(),
              };
              this.sessionManager.addMessage(sessionId, approvedNoticeMsg);
              events.onMessageAdded?.(approvedNoticeMsg);
            }
          }

          if (!approved) {
            const rejectedMsg: ChatMessage = {
              id: `tool-rej-${Date.now()}`,
              role: 'tool',
              content: `Ação para '${tc.name}' foi rejeitada pelo usuário.`,
              timestamp: Date.now(),
              toolResult: { toolCallId: tc.id, name: tc.name, success: false, output: '', error: 'Rejeitado pelo usuário' },
            };
            this.sessionManager.addMessage(sessionId, rejectedMsg);
            events.onMessageAdded?.(rejectedMsg);
            continue;
          }

          // If tool is propose_diff and approved, run apply_diff directly
          if (tc.name === 'propose_diff') {
            filesEditedCount++;
            this.sessionManager.incrementFilesEdited(sessionId);
            const applyTool = this.toolRegistry.getTool('apply_diff');
            if (applyTool) {
              const targetFilePath = extractFilePathArg(tc.arguments);
              const targetNewContent = extractContentArg(tc.arguments);
              const explanationStr = extractExplanationArg(tc.arguments);
              const res = await applyTool.execute(
                { filePath: targetFilePath, newContent: targetNewContent },
                { workspaceRoot: wsRoot }
              );
              this.sessionManager.updateStructuredSummary(sessionId, {
                appliedDiffs: [
                  {
                    filePath: targetFilePath,
                    summary: explanationStr || 'Alteração aplicada',
                  },
                ],
                relevantFiles: [targetFilePath],
              });

              const resMsg: ChatMessage = {
                id: `tool-res-${Date.now()}`,
                role: 'tool',
                content: res.output || res.error || (res.success ? 'Alteração aplicada com sucesso.' : 'Falha ao aplicar alteração.'),
                timestamp: Date.now(),
                toolResult: { toolCallId: tc.id, name: tc.name, success: res.success, output: res.output, error: res.error },
              };
              this.sessionManager.addMessage(sessionId, resMsg);
              events.onMessageAdded?.(resMsg);
            }
            continue;
          }

          // If tool is propose_command and approved, run run_command tool
          if (tc.name === 'propose_command') {
            commandsCount++;
            if (commandsCount > safetyLimits.maxCommandsPerRun) {
              const limitCmdMsg: ChatMessage = {
                id: `sys-cmdlimit-${Date.now()}`,
                role: 'system',
                content: `Limite máximo de comandos (${safetyLimits.maxCommandsPerRun}) atingido.`,
                timestamp: Date.now(),
              };
              this.sessionManager.addMessage(sessionId, limitCmdMsg);
              events.onMessageAdded?.(limitCmdMsg);
              break;
            }

            this.sessionManager.incrementCommand(sessionId);
            const runCmdTool = this.toolRegistry.getTool('run_command');
            if (runCmdTool) {
              const targetCmd = extractCommandArg(tc.arguments);
              const res = await runCmdTool.execute({ command: targetCmd }, { workspaceRoot: wsRoot });
              this.sessionManager.updateStructuredSummary(sessionId, {
                testResults: [
                  {
                    command: targetCmd,
                    success: res.success,
                    outputSnippet: (res.output || res.error || '').slice(-300),
                  },
                ],
              });

              const resMsg: ChatMessage = {
                id: `tool-res-${Date.now()}`,
                role: 'tool',
                content: res.output || res.error || (res.success ? 'Comando executado com sucesso.' : 'Falha ao executar comando.'),
                timestamp: Date.now(),
                toolResult: { toolCallId: tc.id, name: tc.name, success: res.success, output: res.output, error: res.error },
              };
              this.sessionManager.addMessage(sessionId, resMsg);
              events.onMessageAdded?.(resMsg);
            }
            continue;
          }

          // Normal tool execution
          const result = await tool.execute(tc.arguments, { workspaceRoot: wsRoot });

          if (tool.name === 'read_file' && tc.arguments.filePath) {
            this.sessionManager.updateStructuredSummary(sessionId, {
              relevantFiles: [tc.arguments.filePath as string],
            });
          }

          const toolResMsg: ChatMessage = {
            id: `tool-res-${Date.now()}`,
            role: 'tool',
            content: result.output || result.error || (result.success ? 'Executado.' : 'Falha na execução da ferramenta.'),
            timestamp: Date.now(),
            toolResult: { toolCallId: tc.id, name: tc.name, success: result.success, output: result.output, error: result.error },
          };
          this.sessionManager.addMessage(sessionId, toolResMsg);
          events.onMessageAdded?.(toolResMsg);
        }
      }

      // Generate final walkthrough
      const walkthroughMd = WalkthroughGenerator.generateWalkthroughMarkdown(session);
      events.onExecutionComplete?.(walkthroughMd);
    } catch (err: any) {
      events.onError?.(err);
    } finally {
      this.approvalManager.cancelAll?.();
      this.isRunning = false;
      this.cancelRequested = false;
    }
  }
}
