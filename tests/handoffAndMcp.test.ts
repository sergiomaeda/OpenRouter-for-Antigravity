import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { HandoffExporter } from '../src/handoff/handoffExporter';
import { Session } from '../src/types';

describe('Handoff & Local MCP Unit Tests', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const dummySession: Session = {
    id: 'handoff-sess-1',
    title: 'Handoff Test Session',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    currentModelId: 'anthropic/claude-3.5-sonnet',
    currentEffort: 'normal',
    objective: 'Test Handoff Generation',
    summary: {
      goal: 'Test Handoff Generation',
      summary: 'Completed test run',
      decisions: ['Approved diff'],
      hypotheses: [],
      relevantFiles: ['test.ts'],
      appliedDiffs: [{ filePath: 'test.ts', summary: 'Added test export' }],
      testResults: [{ command: 'npm run test', success: true, outputSnippet: 'PASS' }],
      pendingItems: [],
    },
    messages: [],
    attachments: [],
    metrics: {
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
      estimatedCostUsd: 0.001,
      stepCount: 1,
      commandCount: 1,
      filesEditedCount: 1,
    },
  };

  test('should export session handoff in Markdown and JSON', () => {
    const { mdPath, jsonPath } = HandoffExporter.exportHandoff(dummySession, tempDir);

    expect(fs.existsSync(mdPath)).toBe(true);
    expect(fs.existsSync(jsonPath)).toBe(true);

    const mdContent = fs.readFileSync(mdPath, 'utf-8');
    expect(mdContent).toContain('Test Handoff Generation');
    expect(mdContent).toContain('Completed test run');

    const jsonContent = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    expect(jsonContent.sessionId).toBe('handoff-sess-1');
    expect(jsonContent.metrics.totalTokens).toBe(150);
  });

  test('should list handoffs in workspace', () => {
    HandoffExporter.exportHandoff(dummySession, tempDir);
    const list = HandoffExporter.listHandoffs(tempDir);
    expect(list.length).toBe(1);
    expect(list[0].id).toBe('handoff-sess-1');
  });
});
