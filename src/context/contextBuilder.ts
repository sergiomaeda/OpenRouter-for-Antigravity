import { AttachmentItem, ChatMessage, Session } from '../types';

export interface ContextPayload {
  systemPrompt: string;
  messages: ChatMessage[];
  estimatedTokens: number;
  estimatedChars: number;
  includedFiles: string[];
  truncated: boolean;
}

export class ContextBuilder {
  private static CHARS_PER_TOKEN = 3.8;

  public static estimateTokens(text: string): number {
    return Math.ceil(text.length / ContextBuilder.CHARS_PER_TOKEN);
  }

  public static buildContext(
    session: Session,
    newPrompt?: string,
    extraAttachments?: AttachmentItem[],
    maxAllowedTokens: number = 32000
  ): ContextPayload {
    const systemInstructions = `Você é o Model Relay, um agente de código autônomo executando dentro do VS Code.
Seu objetivo é analisar, investigar, propor alterações, executar testes e resolver tarefas de programação de forma precisa e auditável.

REGRAS DE OPERAÇÃO:
1. Nunca invente ou presuma conteúdo de arquivos. Use ferramentas de leitura (read_file, search_workspace) para inspecionar o código real.
2. Quando precisar alterar um arquivo, use a ferramenta \`propose_diff\` indicando o caminho exato e o diff unificado. A alteração só será aplicada após aprovação do usuário.
3. Para validar suas alterações ou diagnosticar erros, proponha comandos de teste ou build usando \`propose_command\`.
4. Mantenha o objetivo da tarefa sempre em foco e registre decisões importantes ou descobertas na sua resposta.
5. Quando a tarefa estiver concluída ou não houver mais etapas pendentes, forneça uma síntese clara dos resultados.`;

    const summaryPart = `=== RESUMO ESTRUTURADO DA SESSÃO ===
Objetivo: ${session.objective || session.summary.goal || 'Não especificado'}
Resumo Atual: ${session.summary.summary || 'Iniciando investigação'}

Decisões Tomadas:
${session.summary.decisions.length > 0 ? session.summary.decisions.map((d) => `- ${d}`).join('\n') : '- Nenhuma decisão registrada ainda.'}

Hipóteses Confirmadas/Refutadas:
${session.summary.hypotheses.length > 0 ? session.summary.hypotheses.map((h) => `- ${h}`).join('\n') : '- Nenhuma hipótese registrada.'}

Arquivos Relevantes Conhecidos:
${session.summary.relevantFiles.length > 0 ? session.summary.relevantFiles.map((f) => `- ${f}`).join('\n') : '- Nenhum arquivo lido ainda.'}

Alterações Aplicadas:
${session.summary.appliedDiffs.length > 0 ? session.summary.appliedDiffs.map((d) => `- [${d.filePath}] ${d.summary}`).join('\n') : '- Nenhuma alteração aplicada ainda.'}

Resultados de Testes e Comandos:
${session.summary.testResults.length > 0 ? session.summary.testResults.map((t) => `- [${t.command}] -> ${t.success ? 'SUCESSO' : 'FALHA'}: ${t.outputSnippet}`).join('\n') : '- Nenhum teste executado ainda.'}

Pendências:
${session.summary.pendingItems.length > 0 ? session.summary.pendingItems.map((p) => `- ${p}`).join('\n') : '- Nenhuma pendência.'}
===================================`;

    const systemPrompt = `${systemInstructions}\n\n${summaryPart}`;

    const includedFiles: string[] = [...session.summary.relevantFiles];

    // Combine attachments
    const allAttachments = [...session.attachments, ...(extraAttachments || [])];
    let attachmentText = '';
    if (allAttachments.length > 0) {
      attachmentText = '\n\n=== ANEXOS SOLICITADOS PELO USUÁRIO ===\n';
      for (const att of allAttachments) {
        includedFiles.push(att.filePath);
        const typeHeader = att.type === 'folder' ? 'Pasta' : att.type === 'selection' ? 'Seleção de Código' : 'Arquivo';
        attachmentText += `\n--- [${typeHeader}] ${att.filePath} ${att.startLine ? `(Linhas ${att.startLine}-${att.endLine})` : ''} ---\n`;
        attachmentText += `${att.content}\n`;
      }
      attachmentText += '=======================================\n';
    }

    const messages: ChatMessage[] = [];

    // Filter last 10 messages from chat history
    const recentHistory = session.messages.slice(-10);
    const knownToolCallIds = new Set<string>();

    for (const msg of recentHistory) {
      if (msg.role === 'system') continue;

      if (msg.role === 'assistant' && msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          if (tc.id) knownToolCallIds.add(tc.id);
        }
        messages.push(msg);
      } else if (msg.role === 'tool') {
        const callId = msg.toolResult?.toolCallId;
        if (callId && knownToolCallIds.has(callId)) {
          messages.push(msg);
        }
      } else {
        messages.push(msg);
      }
    }

    // Append current new user prompt if provided
    if (newPrompt && newPrompt.trim()) {
      const fullUserContent = `${newPrompt.trim()}${attachmentText}`;
      messages.push({
        id: `usr-${Date.now()}`,
        role: 'user',
        content: fullUserContent,
        timestamp: Date.now(),
      });
    }

    // Estimate total characters and tokens
    let totalText = systemPrompt;
    for (const m of messages) {
      totalText += `\n${m.role}: ${m.content}`;
    }

    let estimatedTokens = this.estimateTokens(totalText);
    let truncated = false;

    // Check if token limit exceeded, truncate messages if necessary
    if (estimatedTokens > maxAllowedTokens && messages.length > 2) {
      truncated = true;
      while (messages.length > 2 && estimatedTokens > maxAllowedTokens) {
        messages.splice(0, 1); // remove older message
        totalText = systemPrompt + messages.map((m) => `\n${m.role}: ${m.content}`).join('');
        estimatedTokens = this.estimateTokens(totalText);
      }
    }

    return {
      systemPrompt,
      messages,
      estimatedTokens,
      estimatedChars: totalText.length,
      includedFiles: Array.from(new Set(includedFiles)),
      truncated,
    };
  }
}
