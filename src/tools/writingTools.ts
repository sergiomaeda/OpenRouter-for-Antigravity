import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { AgentTool, ToolContext } from './toolRegistry';
import { extractContentArg, extractExplanationArg, extractFilePathArg, isPathInWorkspace } from './pathUtils';

export const proposeDiffTool: AgentTool = {
  name: 'propose_diff',
  description: 'Propõe uma alteração de código ou criação de arquivo em formato diff/novo conteúdo. Requer aprovação do usuário.',
  category: 'write',
  declaration: {
    type: 'function',
    function: {
      name: 'propose_diff',
      description: 'Propose a code modification or new file write',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho relativo do arquivo no workspace' },
          explanation: { type: 'string', description: 'Justificativa do modelo para a alteração' },
          newContent: { type: 'string', description: 'Conteúdo completo atualizado do arquivo' },
        },
        required: ['filePath', 'newContent', 'explanation'],
      },
    },
  },
  async execute(args: Record<string, unknown>, ctx: ToolContext) {
    const root = ctx.workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      return { toolCallId: '', name: 'propose_diff', success: false, output: '', error: 'Nenhum workspace aberto.' };
    }

    const relPath = extractFilePathArg(args);
    if (!relPath) {
      return { toolCallId: '', name: 'propose_diff', success: false, output: '', error: 'Caminho do arquivo não especificado.' };
    }

    const check = isPathInWorkspace(root, relPath);

    if (!check.isInside) {
      return { toolCallId: '', name: 'propose_diff', success: false, output: '', error: 'Operação fora do workspace negada.' };
    }

    const absPath = check.absPath;
    const explanation = extractExplanationArg(args) || 'Proposta de alteração de código';
    const newContent = extractContentArg(args);
    let oldContent = '';
    if (fs.existsSync(absPath)) {
      oldContent = fs.readFileSync(absPath, 'utf-8');
    }

    return {
      toolCallId: '',
      name: 'propose_diff',
      success: true,
      output: JSON.stringify({
        status: 'proposal_ready',
        filePath: relPath,
        explanation,
        oldContentLength: oldContent.length,
        newContentLength: newContent.length,
      }),
    };
  },
};

export const applyDiffTool: AgentTool = {
  name: 'apply_diff',
  description: 'Aplica fisicamente no disco a alteração em um arquivo do workspace após ter sido aprovada.',
  category: 'write',
  declaration: {
    type: 'function',
    function: {
      name: 'apply_diff',
      description: 'Apply approved changes to disk',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho relativo do arquivo' },
          newContent: { type: 'string', description: 'Conteúdo a escrever' },
        },
        required: ['filePath', 'newContent'],
      },
    },
  },
  async execute(args: Record<string, unknown>, ctx: ToolContext) {
    const root = ctx.workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      return { toolCallId: '', name: 'apply_diff', success: false, output: '', error: 'Nenhum workspace aberto.' };
    }

    const relPath = extractFilePathArg(args);
    if (!relPath) {
      return { toolCallId: '', name: 'apply_diff', success: false, output: '', error: 'Caminho do arquivo não especificado.' };
    }

    const check = isPathInWorkspace(root, relPath);

    if (!check.isInside) {
      return { toolCallId: '', name: 'apply_diff', success: false, output: '', error: 'Operação fora do workspace negada por segurança.' };
    }

    const absPath = check.absPath;

    try {
      const parentDir = path.dirname(absPath);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }

      const contentToWrite = extractContentArg(args);
      fs.writeFileSync(absPath, contentToWrite, 'utf-8');

      // Attempt to open updated file in VS Code editor for instant visual feedback
      try {
        const docUri = vscode.Uri.file(absPath);
        vscode.workspace.openTextDocument(docUri).then((doc) => {
          vscode.window.showTextDocument(doc, { preview: true, preserveFocus: true });
        });
      } catch {
        // ignore editor focus failure
      }

      return {
        toolCallId: '',
        name: 'apply_diff',
        success: true,
        output: `Alteração aplicada com sucesso no arquivo ${relPath}.`,
      };
    } catch (err: any) {
      return { toolCallId: '', name: 'apply_diff', success: false, output: '', error: err.message };
    }
  },
};

