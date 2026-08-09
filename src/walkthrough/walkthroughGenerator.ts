import { Session, WalkthroughData } from '../types';

export class WalkthroughGenerator {
  public static generateWalkthroughMarkdown(session: Session, walkthroughData?: Partial<WalkthroughData>): string {
    const goal = session.objective || session.summary.goal || 'Tarefa sem objetivo declarado';
    const model = session.currentModelId;
    const effort = session.currentEffort;

    const filesConsulted = session.summary.relevantFiles;
    const appliedDiffs = session.summary.appliedDiffs;
    const testResults = session.summary.testResults;
    const pendingItems = session.summary.pendingItems;

    let markdown = `# Relatório de Execução - Walkthrough

**Objetivo:** ${goal}  
**Modelo Utilizado:** \`${model}\`  
**Nível de Esforço:** \`${effort}\`  
**Data:** ${new Date(session.updatedAt).toLocaleString()}  

---

## 1. Resumo da Investigação
${session.summary.summary || walkthroughData?.investigationSummary || 'Investigação concluída com base na inspeção dos arquivos do workspace.'}

---

## 2. Arquivos Consultados
${filesConsulted.length > 0 ? filesConsulted.map((f) => `- \`${f}\``).join('\n') : '*Nenhum arquivo lido especificamente.*'}

---

## 3. Alterações Propostas e Aplicadas
${
  appliedDiffs.length > 0
    ? appliedDiffs.map((d) => `### Arquivo: \`${d.filePath}\`\n${d.summary}`).join('\n\n')
    : '*Nenhuma alteração de código foi aplicada nesta execução.*'
}

---

## 4. Comandos e Testes Executados (Evidências)
${
  testResults.length > 0
    ? testResults
        .map(
          (t) =>
            `#### Comando: \`${t.command}\`
**Status:** ${t.success ? '✅ SUCESSO (Exit Code 0)' : '❌ FALHA'}  
**Trecho de Saída:**
\`\`\`
${t.outputSnippet}
\`\`\``
        )
        .join('\n\n')
    : '*Nenhum comando de teste ou terminal foi executado.*'
}

---

## 5. Métricas e Tokens
- **Tokens de Entrada (Prompt):** ${session.metrics.promptTokens.toLocaleString()}
- **Tokens de Saída (Completion):** ${session.metrics.completionTokens.toLocaleString()}
- **Total de Tokens:** ${session.metrics.totalTokens.toLocaleString()}
- **Custo Estimado:** $${session.metrics.estimatedCostUsd.toFixed(4)} USD
- **Etapas Executadas:** ${session.metrics.stepCount}

---

## 6. Pendências, Riscos e Limitações
${pendingItems.length > 0 ? pendingItems.map((p) => `- ${p}`).join('\n') : '- Nenhuma pendência não resolvida registrada.'}
`;

    return markdown;
  }
}
