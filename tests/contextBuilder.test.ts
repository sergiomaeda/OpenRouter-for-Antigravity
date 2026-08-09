import { ContextBuilder } from '../src/context/contextBuilder';
import { Session } from '../src/types';

describe('ContextBuilder Unit Tests', () => {
  const dummySession: Session = {
    id: 'test-session-1',
    title: 'Test Task',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    currentModelId: 'anthropic/claude-3.5-sonnet',
    currentEffort: 'normal',
    objective: 'Implement feature X',
    summary: {
      goal: 'Implement feature X',
      summary: 'Initial analysis completed',
      decisions: ['Decision A: Use Modular Architecture'],
      hypotheses: ['Hypothesis B: File format is JSON'],
      relevantFiles: ['src/index.ts'],
      appliedDiffs: [{ filePath: 'src/index.ts', summary: 'Added initial export' }],
      testResults: [{ command: 'npm test', success: true, outputSnippet: 'All tests passed' }],
      pendingItems: ['Write documentation'],
    },
    messages: [
      { id: 'm1', role: 'user', content: 'Hello agent', timestamp: Date.now() },
      { id: 'm2', role: 'assistant', content: 'Hello user, how can I help?', timestamp: Date.now() },
    ],
    attachments: [],
    metrics: {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      stepCount: 1,
      commandCount: 1,
      filesEditedCount: 1,
    },
  };

  test('should estimate tokens accurately', () => {
    const text = 'Hello world, this is a test prompt for token estimation.';
    const tokens = ContextBuilder.estimateTokens(text);
    expect(tokens).toBeGreaterThan(0);
    expect(tokens).toBeLessThan(text.length);
  });

  test('should build context with system prompt and structured summary', () => {
    const payload = ContextBuilder.buildContext(dummySession, 'Next step prompt', [], 32000);
    expect(payload.systemPrompt).toContain('RESUMO ESTRUTURADO DA SESSÃO');
    expect(payload.systemPrompt).toContain('Decision A: Use Modular Architecture');
    expect(payload.includedFiles).toContain('src/index.ts');
    expect(payload.messages.length).toBeGreaterThan(0);
  });

  test('should handle truncation when token limit is very small', () => {
    const payload = ContextBuilder.buildContext(dummySession, 'Long prompt '.repeat(100), [], 20);
    expect(payload.truncated).toBe(true);
  });
});
