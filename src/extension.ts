import * as vscode from 'vscode';
import { AgentHarness } from './agent/harness';
import { SecretStorageManager } from './config/secrets';
import { SettingsManager } from './config/settings';
import { HandoffExporter } from './handoff/handoffExporter';
import { LocalMcpServer } from './mcp/localMcpServer';
import { ModelCatalogManager } from './models/capabilities';
import { OpenRouterClient } from './openrouter/client';
import { ApprovalManager } from './security/approvalManager';
import { SessionManager } from './session/sessionManager';
import { getActiveFileTool, getEditorSelectionTool, listFilesTool, readFileTool, searchWorkspaceTool } from './tools/readingTools';
import { proposeCommandTool, runCommandTool } from './tools/terminalTools';
import { ToolRegistry } from './tools/toolRegistry';
import { applyDiffTool, proposeDiffTool } from './tools/writingTools';
import { SidebarProvider } from './ui/sidebarProvider';

export function activate(context: vscode.ExtensionContext) {
  // 1. Initialize SecretStorage
  const secretManager = SecretStorageManager.init(context.secrets);

  // 2. Initialize SessionManager
  const sessionManager = new SessionManager(context);

  // 3. Initialize OpenRouterClient
  const openRouterClient = new OpenRouterClient(() => secretManager.getApiKey());

  // 4. Initialize ModelCatalogManager
  const modelCatalog = new ModelCatalogManager();

  // Try catalog sync if API key exists
  secretManager.getApiKey().then((key) => {
    if (key) {
      openRouterClient
        .fetchModelsCatalog()
        .then((models) => modelCatalog.updateCatalog(models))
        .catch(() => {
          // Fallback catalog remains active
        });
    }
  });

  // 5. Initialize ToolRegistry
  const toolRegistry = new ToolRegistry();
  toolRegistry.registerTool(listFilesTool);
  toolRegistry.registerTool(readFileTool);
  toolRegistry.registerTool(searchWorkspaceTool);
  toolRegistry.registerTool(getActiveFileTool);
  toolRegistry.registerTool(getEditorSelectionTool);
  toolRegistry.registerTool(proposeDiffTool);
  toolRegistry.registerTool(applyDiffTool);
  toolRegistry.registerTool(proposeCommandTool);
  toolRegistry.registerTool(runCommandTool);

  // 6. Initialize ApprovalManager
  const approvalManager = new ApprovalManager();

  // 7. Initialize AgentHarness
  const agentHarness = new AgentHarness(openRouterClient, sessionManager, toolRegistry, modelCatalog, approvalManager);

  // 8. Register Sidebar Provider
  const sidebarProvider = new SidebarProvider(
    context.extensionUri,
    sessionManager,
    openRouterClient,
    modelCatalog,
    toolRegistry,
    approvalManager,
    agentHarness
  );

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewType, sidebarProvider)
  );

  // 9. Register Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('modelRelay.openPanel', () => {
      vscode.commands.executeCommand('modelRelay.sidePanel.focus');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('modelRelay.setApiKey', async () => {
      const inputKey = await vscode.window.showInputBox({
        prompt: 'Informe sua chave de API OpenRouter',
        password: true,
        ignoreFocusOut: true,
        placeHolder: 'sk-or-v1-...',
      });
      if (inputKey !== undefined) {
        await secretManager.setApiKey(inputKey);
        vscode.window.showInformationMessage('Chave de API OpenRouter salva com sucesso no SecretStorage!');
        sidebarProvider.postStateUpdate();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('modelRelay.clearApiKey', async () => {
      await secretManager.clearApiKey();
      vscode.window.showInformationMessage('Chave de API OpenRouter removida.');
      sidebarProvider.postStateUpdate();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('modelRelay.exportHandoff', () => {
      const active = sessionManager.getActiveSession();
      if (!active) {
        vscode.window.showWarningMessage('Nenhuma sessão ativa para exportar handoff.');
        return;
      }
      try {
        const { mdPath, jsonPath } = HandoffExporter.exportHandoff(active);
        vscode.window.showInformationMessage(`Handoff exportado:\n- Markdown: ${mdPath}\n- JSON: ${jsonPath}`);
      } catch (err: any) {
        vscode.window.showErrorMessage(`Erro ao exportar handoff: ${err.message}`);
      }
    })
  );

  // 10. Start Local MCP Server if enabled
  if (SettingsManager.isLocalMcpServerEnabled()) {
    const mcpServer = new LocalMcpServer(() => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    mcpServer.startStdioServer();
  }
}

export function deactivate() {}
