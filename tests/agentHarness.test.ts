import { AgentHarness } from '../src/agent/harness';
import { ModelCatalogManager } from '../src/models/capabilities';
import { ToolRegistry } from '../src/tools/toolRegistry';

describe('AgentHarness Unit Tests', () => {
  let mockClient: any;
  let mockSessionManager: any;
  let mockApprovalManager: any;
  let toolRegistry: ToolRegistry;
  let modelCatalog: ModelCatalogManager;
  let harness: AgentHarness;

  beforeEach(() => {
    mockClient = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Investigação concluída.',
        toolCalls: [],
        usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
      }),
    };

    mockSessionManager = {
      getActiveSession: jest.fn().mockReturnValue({
        id: 'sess-123',
        title: 'Task 123',
        currentModelId: 'anthropic/claude-3.5-sonnet',
        currentEffort: 'normal',
        objective: 'Task 123',
        summary: {
          goal: 'Task 123',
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
        metrics: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0, stepCount: 0, commandCount: 0, filesEditedCount: 0 },
      }),
      updateSessionModelAndEffort: jest.fn(),
      addMessage: jest.fn(),
      incrementStep: jest.fn(),
      updateMetrics: jest.fn(),
      updateStructuredSummary: jest.fn(),
    };

    mockApprovalManager = {
      requiresApproval: jest.fn().mockReturnValue(false),
      createApprovalRequest: jest.fn().mockResolvedValue(true),
      cancelAll: jest.fn(),
    };

    toolRegistry = new ToolRegistry();
    modelCatalog = new ModelCatalogManager();

    harness = new AgentHarness(
      mockClient,
      mockSessionManager,
      toolRegistry,
      modelCatalog,
      mockApprovalManager
    );
  });

  test('should run task loop and complete when no tool calls are returned', async () => {
    let completed = false;
    let walkthrough = '';

    await harness.runTask(
      {
        sessionId: 'sess-123',
        prompt: 'Analisar projeto',
        modelId: 'anthropic/claude-3.5-sonnet',
        effort: 'normal',
      },
      { mode: 'supervised', autoRead: true, requireApprovalForWrite: true, requireApprovalForTerminal: true },
      { maxStepsPerRun: 10, maxCommandsPerRun: 5, maxFilesEditedPerRun: 5, maxEstimatedTokens: 32000, maxDurationSeconds: 60, maxCostUsd: 1.0 },
      {
        onExecutionComplete: (md) => {
          completed = true;
          walkthrough = md;
        },
      }
    );

    expect(completed).toBe(true);
    expect(walkthrough).toContain('Relatório de Execução');
    expect(mockClient.createChatCompletion).toHaveBeenCalledTimes(1);
  });
});
