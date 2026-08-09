import { exec } from 'child_process';
import * as vscode from 'vscode';
import { AgentTool, ToolContext } from './toolRegistry';
import { extractCommandArg, extractExplanationArg } from './pathUtils';

export function isCommandDangerous(cmd: string): { dangerous: boolean; reason?: string } {
  if (!cmd || typeof cmd !== 'string') return { dangerous: false };
  const lower = cmd.trim().toLowerCase();

  const dangerousPatterns = [
    { pattern: /\brm\s+-rf\s+[\/\\]/i, reason: 'Tentativa de remoção destrutiva no sistema de arquivos.' },
    { pattern: /\bdel\s+\/[sfq]/i, reason: 'Comando de exclusão recursiva forçada em lote.' },
    { pattern: /\bformat\s+[a-z]:/i, reason: 'Tentativa de formatação de disco.' },
    { pattern: /\bmkfs\b/i, reason: 'Criação/subscrição de sistema de arquivos.' },
    { pattern: /\bdd\s+if=/i, reason: 'Operação destrutiva de escrita direta em bloco.' },
    { pattern: /\b(curl|wget)\b.*\|\s*(sh|bash|powershell|cmd)/i, reason: 'Execução direta de script remoto via pipe.' },
    { pattern: /\bshutdown\b|\breboot\b/i, reason: 'Comando de desligamento ou reinício do sistema.' },
  ];

  for (const { pattern, reason } of dangerousPatterns) {
    if (pattern.test(lower)) {
      return { dangerous: true, reason };
    }
  }

  return { dangerous: false };
}

export const proposeCommandTool: AgentTool = {
  name: 'propose_command',
  description: 'Propõe um comando de terminal para compilar, testar ou diagnosticar o projeto. Requer aprovação.',
  category: 'terminal',
  declaration: {
    type: 'function',
    function: {
      name: 'propose_command',
      description: 'Propose a terminal command for testing/linting/building',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Linha de comando a executar' },
          explanation: { type: 'string', description: 'Objetivo/justificativa para o comando' },
        },
        required: ['command', 'explanation'],
      },
    },
  },
  async execute(args: Record<string, unknown>, _ctx: ToolContext) {
    const cmd = extractCommandArg(args);
    if (!cmd) {
      return { toolCallId: '', name: 'propose_command', success: false, output: '', error: 'Comando de terminal não especificado.' };
    }

    const check = isCommandDangerous(cmd);
    if (check.dangerous) {
      return {
        toolCallId: '',
        name: 'propose_command',
        success: false,
        output: '',
        error: `Comando bloqueado por segurança: ${check.reason}`,
      };
    }

    const explanation = extractExplanationArg(args);
    return {
      toolCallId: '',
      name: 'propose_command',
      success: true,
      output: JSON.stringify({
        status: 'command_proposed',
        command: cmd,
        explanation,
      }),
    };
  },
};

export const runCommandTool: AgentTool = {
  name: 'run_command',
  description: 'Executa um comando aprovado de terminal no workspace, capturando stdout, stderr, código de saída e tempo.',
  category: 'terminal',
  declaration: {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Execute an approved terminal command',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Comando aprovado' },
        },
        required: ['command'],
      },
    },
  },
  async execute(args: Record<string, unknown>, ctx: ToolContext) {
    const root = ctx.workspaceRoot || (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    if (!root) {
      return { toolCallId: '', name: 'run_command', success: false, output: '', error: 'Nenhum workspace aberto.' };
    }

    const cmd = extractCommandArg(args);
    if (!cmd) {
      return { toolCallId: '', name: 'run_command', success: false, output: '', error: 'Comando de terminal não especificado.' };
    }

    const check = isCommandDangerous(cmd);
    if (check.dangerous) {
      return { toolCallId: '', name: 'run_command', success: false, output: '', error: `Execução negada: ${check.reason}` };
    }

    const startTime = Date.now();

    const runExec = (commandToRun: string): Promise<{ exitCode: number | string; stdout: string; stderr: string }> => {
      return new Promise((resolveExec) => {
        exec(commandToRun, { cwd: root, timeout: 60000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
          const exitCode = err ? (err.code || 1) : 0;
          resolveExec({ exitCode, stdout, stderr });
        });
      });
    };

    let resultExec = await runExec(cmd);

    // Windows fallback: if python3 failed on Windows, retry replacing 'python3' with 'python'
    if (resultExec.exitCode !== 0 && process.platform === 'win32' && /\bpython3\b/i.test(cmd)) {
      const fallbackCmd = cmd.replace(/\bpython3\b/gi, 'python');
      const fallbackResult = await runExec(fallbackCmd);
      if (fallbackResult.exitCode === 0) {
        resultExec = fallbackResult;
      }
    }

    const durationMs = Date.now() - startTime;
    const exitCode = resultExec.exitCode;
    const outputText = `Command: ${cmd}\nExit Code: ${exitCode}\nDuration: ${durationMs}ms\n--- STDOUT ---\n${resultExec.stdout.trim()}\n--- STDERR ---\n${resultExec.stderr.trim()}`;

    return {
      toolCallId: '',
      name: 'run_command',
      success: exitCode === 0,
      output: outputText,
      error: exitCode !== 0 ? `Comando finalizou com código de erro ${exitCode}` : undefined,
    };
  },
};
