import { SessionManager } from '../src/session/sessionManager';

class MockMemento {
  private storage: Map<string, any> = new Map();
  get<T>(key: string, defaultValue?: T): T {
    return (this.storage.has(key) ? this.storage.get(key) : defaultValue) as T;
  }
  update(key: string, value: any): Promise<void> {
    this.storage.set(key, value);
    return Promise.resolve();
  }
}

describe('SessionManager Unit Tests', () => {
  let mockContext: any;
  let sessionManager: SessionManager;

  beforeEach(() => {
    mockContext = {
      workspaceState: new MockMemento(),
      globalState: new MockMemento(),
    };
    sessionManager = new SessionManager(mockContext);
  });

  test('should create session with defaults', () => {
    const session = sessionManager.createSession('Refatorar Módulo X', 'openai/gpt-4o');
    expect(session.id).toBeDefined();
    expect(session.title).toBe('Refatorar Módulo X');
    expect(session.currentModelId).toBe('openai/gpt-4o');
    expect(session.currentEffort).toBe('normal');
  });

  test('should update structured summary', () => {
    const session = sessionManager.createSession('Tarefa 1', 'openai/gpt-4o');
    sessionManager.updateStructuredSummary(session.id, {
      decisions: ['Decisão 1'],
      relevantFiles: ['file1.ts'],
    });

    const active = sessionManager.getActiveSession();
    expect(active?.summary.decisions).toContain('Decisão 1');
    expect(active?.summary.relevantFiles).toContain('file1.ts');
  });

  test('should record model switch notice and build continuity package', () => {
    const session = sessionManager.createSession('Tarefa 2', 'openai/gpt-4o');
    sessionManager.updateSessionModelAndEffort(session.id, 'deepseek/deepseek-r1', 'deep');

    const active = sessionManager.getActiveSession();
    expect(active?.currentModelId).toBe('deepseek/deepseek-r1');
    expect(active?.currentEffort).toBe('deep');

    const lastMsg = active?.messages[active.messages.length - 1];
    expect(lastMsg?.content).toContain('Modelo alterado para deepseek/deepseek-r1');

    const pkg = sessionManager.buildContinuityPackage(session.id);
    expect(pkg.sessionId).toBe(session.id);
    expect(pkg.structuredSummary).toBeDefined();
  });
});
