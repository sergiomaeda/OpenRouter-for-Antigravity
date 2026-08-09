import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { AgentTool, ToolContext } from './toolRegistry';
import { extractFilePathArg, isPathInWorkspace } from './pathUtils';

export const listFilesTool: AgentTool = {
  name: 'list_files',
  description: 'Lista arquivos do workspace aberto, ignorando dependências e diretórios ocultos.',
  category: 'read',
  declaration: {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List workspace files',
      parameters: {
        type: 'object',
        properties: {
          subDirectory: { type: 'string', description: 'Subdiretório opcional para listar' },
        },
      },
    },
  },
  async execute(args: Record<string, unknown>, ctx: ToolContext) {
    const root = ctx.workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      return { toolCallId: '', name: 'list_files', success: false, output: '', error: 'Nenhum workspace aberto.' };
    }

    const sub = (args.subDirectory || args.dir || args.directory || args.path || args.folder || '') as string;
    const check = isPathInWorkspace(root, sub);

    if (!check.isInside && sub !== '') {
      return { toolCallId: '', name: 'list_files', success: false, output: '', error: 'Acesso fora do workspace negado.' };
    }

    const targetDir = check.isInside ? check.absPath : root;

    try {
      const files: string[] = [];
      const readDirRecursive = (dir: string, base: string) => {
        if (files.length > 500) return; // Cap results
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'out') continue;
          const relPath = path.join(base, entry.name);
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            readDirRecursive(fullPath, relPath);
          } else {
            files.push(relPath.replace(/\\/g, '/'));
          }
        }
      };

      readDirRecursive(targetDir, sub);
      return {
        toolCallId: '',
        name: 'list_files',
        success: true,
        output: files.length > 0 ? files.join('\n') : 'Nenhum arquivo encontrado.',
      };
    } catch (err: any) {
      return { toolCallId: '', name: 'list_files', success: false, output: '', error: err.message };
    }
  },
};

export const readFileTool: AgentTool = {
  name: 'read_file',
  description: 'Lê o conteúdo de um arquivo do workspace. Suporta especificar faixa de linhas (startLine, endLine).',
  category: 'read',
  declaration: {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read contents of a file',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Caminho relativo do arquivo no workspace' },
          startLine: { type: 'number', description: 'Linha inicial (1-indexed, opcional)' },
          endLine: { type: 'number', description: 'Linha final (1-indexed, opcional)' },
        },
        required: ['filePath'],
      },
    },
  },
  async execute(args: Record<string, unknown>, ctx: ToolContext) {
    const root = ctx.workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      return { toolCallId: '', name: 'read_file', success: false, output: '', error: 'Nenhum workspace aberto.' };
    }

    const relPath = extractFilePathArg(args);
    if (!relPath) {
      return { toolCallId: '', name: 'read_file', success: false, output: '', error: 'Caminho do arquivo não especificado.' };
    }

    const check = isPathInWorkspace(root, relPath);

    if (!check.isInside) {
      return { toolCallId: '', name: 'read_file', success: false, output: '', error: 'Acesso negado fora do workspace.' };
    }

    const absPath = check.absPath;

    if (!fs.existsSync(absPath)) {
      return { toolCallId: '', name: 'read_file', success: false, output: '', error: `Arquivo não encontrado: ${relPath}` };
    }

    try {
      const content = fs.readFileSync(absPath, 'utf-8');
      const lines = content.split('\n');

      const startLine = (args.startLine as number) || 1;
      const endLine = (args.endLine as number) || lines.length;

      const sliced = lines.slice(Math.max(0, startLine - 1), endLine).join('\n');
      return {
        toolCallId: '',
        name: 'read_file',
        success: true,
        output: `--- ${relPath} (Linhas ${startLine}-${Math.min(endLine, lines.length)}) ---\n${sliced}`,
      };
    } catch (err: any) {
      return { toolCallId: '', name: 'read_file', success: false, output: '', error: err.message };
    }
  },
};

export const searchWorkspaceTool: AgentTool = {
  name: 'search_workspace',
  description: 'Busca por texto ou padrão de código no workspace.',
  category: 'read',
  declaration: {
    type: 'function',
    function: {
      name: 'search_workspace',
      description: 'Search text pattern in workspace',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Texto a buscar' },
        },
        required: ['query'],
      },
    },
  },
  async execute(args: Record<string, unknown>, ctx: ToolContext) {
    const root = ctx.workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      return { toolCallId: '', name: 'search_workspace', success: false, output: '', error: 'Nenhum workspace aberto.' };
    }

    const query = (args.query as string).toLowerCase();
    const results: string[] = [];

    try {
      const searchDir = (dir: string, base: string) => {
        if (results.length > 50) return;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'out') continue;
          const relPath = path.join(base, entry.name);
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            searchDir(fullPath, relPath);
          } else {
            try {
              const text = fs.readFileSync(fullPath, 'utf-8');
              const lines = text.split('\n');
              lines.forEach((line, idx) => {
                if (line.toLowerCase().includes(query)) {
                  results.push(`${relPath.replace(/\\/g, '/')}:${idx + 1}: ${line.trim()}`);
                }
              });
            } catch {
              // ignore binary files
            }
          }
        }
      };

      searchDir(root, '');
      return {
        toolCallId: '',
        name: 'search_workspace',
        success: true,
        output: results.length > 0 ? results.join('\n') : 'Nenhum resultado encontrado.',
      };
    } catch (err: any) {
      return { toolCallId: '', name: 'search_workspace', success: false, output: '', error: err.message };
    }
  },
};

export const getActiveFileTool: AgentTool = {
  name: 'get_active_file',
  description: 'Obtém o arquivo atualmente ativo no editor do VS Code.',
  category: 'read',
  declaration: {
    type: 'function',
    function: {
      name: 'get_active_file',
      description: 'Get currently focused editor file',
      parameters: { type: 'object', properties: {} },
    },
  },
  async execute(_args: Record<string, unknown>, ctx: ToolContext) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      return { toolCallId: '', name: 'get_active_file', success: false, output: '', error: 'Nenhum arquivo ativo no editor.' };
    }
    const doc = editor.document;
    return {
      toolCallId: '',
      name: 'get_active_file',
      success: true,
      output: `Arquivo ativo: ${doc.fileName}\nLinhas totais: ${doc.lineCount}\nConteúdo:\n${doc.getText()}`,
    };
  },
};

export const getEditorSelectionTool: AgentTool = {
  name: 'get_editor_selection',
  description: 'Obtém a seleção de texto atual no editor do VS Code.',
  category: 'read',
  declaration: {
    type: 'function',
    function: {
      name: 'get_editor_selection',
      description: 'Get text selection from active editor',
      parameters: { type: 'object', properties: {} },
    },
  },
  async execute(_args: Record<string, unknown>, _ctx: ToolContext) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      return { toolCallId: '', name: 'get_editor_selection', success: false, output: '', error: 'Nenhuma seleção ativa no editor.' };
    }
    const sel = editor.selection;
    const text = editor.document.getText(sel);
    return {
      toolCallId: '',
      name: 'get_editor_selection',
      success: true,
      output: `Seleção (Linhas ${sel.start.line + 1}-${sel.end.line + 1}):\n${text}`,
    };
  },
};
