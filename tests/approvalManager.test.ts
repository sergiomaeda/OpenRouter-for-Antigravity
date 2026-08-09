import { ApprovalManager } from '../src/security/approvalManager';
import { isCommandDangerous } from '../src/tools/terminalTools';
import { SecurityPolicy } from '../src/types';

describe('ApprovalManager & Safety Blocklist Unit Tests', () => {
  let approvalManager: ApprovalManager;

  beforeEach(() => {
    approvalManager = new ApprovalManager();
  });

  test('should detect dangerous terminal commands', () => {
    expect(isCommandDangerous('rm -rf /').dangerous).toBe(true);
    expect(isCommandDangerous('del /s /q C:\\Windows').dangerous).toBe(true);
    expect(isCommandDangerous('format C:').dangerous).toBe(true);
    expect(isCommandDangerous('npm test').dangerous).toBe(false);
    expect(isCommandDangerous('git status').dangerous).toBe(false);
  });

  test('should enforce consultation mode restrictions', () => {
    const policy: SecurityPolicy = {
      mode: 'consultation',
      autoRead: false,
      requireApprovalForWrite: true,
      requireApprovalForTerminal: true,
    };

    expect(() => approvalManager.requiresApproval(policy, 'write')).toThrow();
    expect(() => approvalManager.requiresApproval(policy, 'terminal')).toThrow();
  });

  test('should create and resolve pending approval request', async () => {
    const reqPromise = approvalManager.createApprovalRequest({
      type: 'write',
      toolName: 'propose_diff',
      actionDescription: 'Edit src/app.ts',
      affectedFiles: ['src/app.ts'],
      rationale: 'Fix bug',
      expectedImpact: 'Bug resolved',
    });

    const pendingList = approvalManager.getAllPendingApprovals();
    expect(pendingList.length).toBe(1);

    const pendingId = pendingList[0].id;
    approvalManager.resolveApproval(pendingId, true);

    const approved = await reqPromise;
    expect(approved).toBe(true);
    expect(approvalManager.getAllPendingApprovals().length).toBe(0);
  });

  test('should preserve pre-existing id when creating approval request', async () => {
    const customId = 'appr-custom-12345';
    const reqPromise = approvalManager.createApprovalRequest({
      id: customId,
      type: 'terminal',
      toolName: 'propose_command',
      actionDescription: 'Run build',
      affectedFiles: [],
      rationale: 'Testing build',
      expectedImpact: 'Build output',
    });

    const pendingList = approvalManager.getAllPendingApprovals();
    expect(pendingList.length).toBe(1);
    expect(pendingList[0].id).toBe(customId);

    approvalManager.resolveApproval(customId, true);

    const approved = await reqPromise;
    expect(approved).toBe(true);
    expect(approvalManager.getAllPendingApprovals().length).toBe(0);
  });
});
