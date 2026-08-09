import { PendingApproval, SecurityPolicy } from '../types';

export class ApprovalManager {
  private pendingApprovals: Map<string, PendingApproval> = new Map();
  private approvalResolvers: Map<string, (approved: boolean) => void> = new Map();

  public requiresApproval(policy: SecurityPolicy, toolCategory: 'read' | 'write' | 'terminal'): boolean {
    if (policy.mode === 'consultation') {
      if (toolCategory === 'write' || toolCategory === 'terminal') {
        throw new Error('Modo Consulta ativo: Operações de escrita e terminal estão desabilitadas.');
      }
      return false;
    }

    if (toolCategory === 'read') {
      return !policy.autoRead;
    }
    if (toolCategory === 'write') {
      return policy.requireApprovalForWrite;
    }
    if (toolCategory === 'terminal') {
      return policy.requireApprovalForTerminal;
    }
    return true;
  }

  public createApprovalRequest(details: {
    id?: string;
    type: 'write' | 'terminal';
    toolName: string;
    actionDescription: string;
    affectedFiles: string[];
    diffContent?: string;
    commandLine?: string;
    rationale: string;
    expectedImpact: string;
  }): Promise<boolean> {
    const id = details.id || `appr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const pending: PendingApproval = {
      ...details,
      id,
    };

    this.pendingApprovals.set(id, pending);

    return new Promise<boolean>((resolve) => {
      this.approvalResolvers.set(id, resolve);
    });
  }

  public getPendingApproval(id: string): PendingApproval | undefined {
    return this.pendingApprovals.get(id);
  }

  public getAllPendingApprovals(): PendingApproval[] {
    return Array.from(this.pendingApprovals.values());
  }

  public resolveApproval(id: string, approved: boolean): void {
    const resolver = this.approvalResolvers.get(id);
    if (resolver) {
      resolver(approved);
      this.approvalResolvers.delete(id);
    }
    this.pendingApprovals.delete(id);
  }

  public cancelAll(): void {
    for (const [id, resolver] of this.approvalResolvers.entries()) {
      resolver(false);
    }
    this.approvalResolvers.clear();
    this.pendingApprovals.clear();
  }
}
