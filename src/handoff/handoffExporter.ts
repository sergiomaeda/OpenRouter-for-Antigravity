import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Session } from '../types';
import { WalkthroughGenerator } from '../walkthrough/walkthroughGenerator';

export class HandoffExporter {
  public static exportHandoff(session: Session, workspaceRoot?: string): { mdPath: string; jsonPath: string } {
    const root = workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      throw new Error('Nenhum workspace aberto para salvar handoff.');
    }

    const handoffDir = path.join(root, '.model-relay', 'handoffs');
    if (!fs.existsSync(handoffDir)) {
      fs.mkdirSync(handoffDir, { recursive: true });
    }

    const mdPath = path.join(handoffDir, `session-${session.id}.md`);
    const jsonPath = path.join(handoffDir, `session-${session.id}.json`);

    // Generate Markdown handoff
    const mdContent = WalkthroughGenerator.generateWalkthroughMarkdown(session);
    fs.writeFileSync(mdPath, mdContent, 'utf-8');

    // Generate JSON handoff
    const jsonContent = {
      sessionId: session.id,
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      objective: session.objective,
      currentModelId: session.currentModelId,
      currentEffort: session.currentEffort,
      structuredSummary: session.summary,
      metrics: session.metrics,
      attachmentsCount: session.attachments.length,
      messagesCount: session.messages.length,
    };
    fs.writeFileSync(jsonPath, JSON.stringify(jsonContent, null, 2), 'utf-8');

    return { mdPath, jsonPath };
  }

  public static listHandoffs(workspaceRoot?: string): Array<{ id: string; mdPath: string; jsonPath: string }> {
    const root = workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) return [];

    const handoffDir = path.join(root, '.model-relay', 'handoffs');
    if (!fs.existsSync(handoffDir)) return [];

    const files = fs.readdirSync(handoffDir);
    const sessions = new Set<string>();

    for (const f of files) {
      if (f.startsWith('session-') && (f.endsWith('.md') || f.endsWith('.json'))) {
        const id = f.replace(/^session-/, '').replace(/\.(md|json)$/, '');
        sessions.add(id);
      }
    }

    return Array.from(sessions).map((id) => ({
      id,
      mdPath: path.join(handoffDir, `session-${id}.md`),
      jsonPath: path.join(handoffDir, `session-${id}.json`),
    }));
  }
}
