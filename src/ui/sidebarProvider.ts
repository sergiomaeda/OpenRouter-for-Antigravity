import * as path from 'path';
import * as vscode from 'vscode';
import { AgentHarness } from '../agent/harness';
import { SecretStorageManager } from '../config/secrets';
import { SettingsManager } from '../config/settings';
import { HandoffExporter } from '../handoff/handoffExporter';
import { ModelCatalogManager } from '../models/capabilities';
import { OpenRouterClient } from '../openrouter/client';
import { ApprovalManager } from '../security/approvalManager';
import { SessionManager } from '../session/sessionManager';
import { ToolRegistry } from '../tools/toolRegistry';
import { AttachmentItem, ChatMessage, EffortLevel } from '../types';

export class SidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'modelRelay.sidePanel';
  private _view?: vscode.WebviewView;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private sessionManager: SessionManager,
    private openRouterClient: OpenRouterClient,
    private modelCatalog: ModelCatalogManager,
    private toolRegistry: ToolRegistry,
    private approvalManager: ApprovalManager,
    private agentHarness: AgentHarness
  ) {}

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.file(path.join(this.extensionUri.fsPath, 'dist')),
        vscode.Uri.file(path.join(this.extensionUri.fsPath, 'media')),
      ],
    };

    webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case 'webviewReady':
          this.postStateUpdate();
          break;
        case 'createSession': {
          const defaultModel = SettingsManager.getDefaultModel();
          const session = this.sessionManager.createSession('Nova Tarefa', defaultModel);
          this.postStateUpdate();
          break;
        }
        case 'switchSession':
          this.sessionManager.setActiveSessionId(data.sessionId);
          this.postStateUpdate();
          break;
        case 'deleteSession': {
          if (data.sessionId) {
            const session = this.sessionManager.getSession(data.sessionId);
            if (session) {
              const msgCount = session.messages?.length || 0;
              let shouldDelete = true;
              if (msgCount > 0) {
                const answer = await vscode.window.showWarningMessage(
                  `Tem certeza que deseja apagar "${session.title || 'esta conversa'}"?`,
                  'Apagar',
                  'Cancelar'
                );
                shouldDelete = answer === 'Apagar';
              }
              if (shouldDelete) {
                this.sessionManager.deleteSession(data.sessionId);
                this.postStateUpdate();
              }
            }
          }
          break;
        }
        case 'updateModelAndEffort':
          if (data.modelId) {
            const active = this.sessionManager.getActiveSession();
            if (active) {
              this.sessionManager.updateSessionModelAndEffort(active.id, data.modelId, data.effort || 'normal');
              this.postStateUpdate();
            }
          }
          break;
        case 'attachActiveFile': {
          const editor = vscode.window.activeTextEditor;
          if (editor) {
            const active = this.sessionManager.getActiveSession();
            if (active) {
              const relPath = vscode.workspace.asRelativePath(editor.document.fileName);
              const att: AttachmentItem = {
                id: `att-${Date.now()}`,
                type: 'file',
                filePath: relPath,
                content: editor.document.getText(),
              };
              active.attachments.push(att);
              this.postStateUpdate();
            }
          } else {
            vscode.window.showWarningMessage('Nenhum arquivo ativo no editor.');
          }
          break;
        }
        case 'attachSelection': {
          const editor = vscode.window.activeTextEditor;
          if (editor && !editor.selection.isEmpty) {
            const active = this.sessionManager.getActiveSession();
            if (active) {
              const relPath = vscode.workspace.asRelativePath(editor.document.fileName);
              const sel = editor.selection;
              const att: AttachmentItem = {
                id: `att-${Date.now()}`,
                type: 'selection',
                filePath: relPath,
                content: editor.document.getText(sel),
                startLine: sel.start.line + 1,
                endLine: sel.end.line + 1,
              };
              active.attachments.push(att);
              this.postStateUpdate();
            }
          } else {
            vscode.window.showWarningMessage('Nenhuma seleção de texto ativa no editor.');
          }
          break;
        }
        case 'removeAttachment': {
          const active = this.sessionManager.getActiveSession();
          if (active && data.attachmentId) {
            active.attachments = active.attachments.filter((a) => a.id !== data.attachmentId);
            this.postStateUpdate();
          }
          break;
        }
        case 'attachFileFromDialog': {
          const files = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: true,
            openLabel: 'Anexar ao Contexto',
            filters: {
              'Todos os Arquivos': ['*'],
              'Imagens / Mídia': ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'],
              'Código / Texto': ['ts', 'js', 'json', 'py', 'html', 'css', 'md', 'txt']
            }
          });
          if (files && files.length > 0) {
            const active = this.sessionManager.getActiveSession();
            if (active) {
              for (const fileUri of files) {
                const relPath = vscode.workspace.asRelativePath(fileUri);
                let content = '';
                try {
                  const doc = await vscode.workspace.openTextDocument(fileUri);
                  content = doc.getText();
                } catch {
                  content = '[Arquivo binário / imagem]';
                }
                const att: AttachmentItem = {
                  id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                  type: 'file',
                  filePath: relPath,
                  content,
                };
                active.attachments.push(att);
              }
              this.postStateUpdate();
            }
          }
          break;
        }
        case 'attachPathsFromDrop': {
          if (data.paths && Array.isArray(data.paths)) {
            let active = this.sessionManager.getActiveSession();
            if (!active) {
              const defaultModel = SettingsManager.getDefaultModel();
              active = this.sessionManager.createSession('Nova Tarefa', defaultModel);
            }

            for (const rawPath of data.paths) {
              const uri = this.resolveUriFromPathOrUri(rawPath);
              if (!uri) continue;

              try {
                let stat: vscode.FileStat | undefined;
                try {
                  stat = await vscode.workspace.fs.stat(uri);
                } catch {
                  try {
                    const altUri = vscode.Uri.file(uri.fsPath);
                    stat = await vscode.workspace.fs.stat(altUri);
                  } catch {}
                }

                if (!stat) {
                  vscode.window.showWarningMessage(`Arquivo ou pasta não encontrado: ${rawPath}`);
                  continue;
                }

                const relPath = vscode.workspace.asRelativePath(uri);

                if (active.attachments.some((a) => a.filePath === relPath || a.filePath === uri.fsPath)) {
                  continue;
                }

                if (stat.type === vscode.FileType.Directory) {
                  const folderContent = await this.readFolderContent(uri);
                  const att: AttachmentItem = {
                    id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                    type: 'folder',
                    filePath: relPath || uri.fsPath,
                    content: folderContent,
                  };
                  active.attachments.push(att);
                } else {
                  let content = '';
                  try {
                    const doc = await vscode.workspace.openTextDocument(uri);
                    content = doc.getText();
                  } catch {
                    content = '[Arquivo binário / imagem]';
                  }
                  const att: AttachmentItem = {
                    id: `att-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                    type: 'file',
                    filePath: relPath || uri.fsPath,
                    content,
                  };
                  active.attachments.push(att);
                }
              } catch (err: any) {
                vscode.window.showErrorMessage(`Não foi possível processar item arrastado: ${err.message}`);
              }
            }
            this.postStateUpdate();
          }
          break;
        }
        case 'resolveApproval':
          if (data.approvalId) {
            this.approvalManager.resolveApproval(data.approvalId, data.approved);
            this.postStateUpdate();
          }
          break;
        case 'stopExecution':
          this.agentHarness.cancelExecution();
          this.postStateUpdate();
          break;
        case 'sendPrompt':
          await this.handleSendPrompt(data.prompt, data.modelId, data.effort);
          break;
        case 'addModel':
          if (data.modelId) {
            await SettingsManager.addEnabledModel(data.modelId);
            this.postStateUpdate();
          }
          break;
        case 'removeModel':
          if (data.modelId) {
            await SettingsManager.removeEnabledModel(data.modelId);
            this.postStateUpdate();
          }
          break;
        case 'openSettings':
          vscode.commands.executeCommand('workbench.action.openSettings', 'modelRelay.enabledModels');
          break;
        case 'setApiKey':
          vscode.commands.executeCommand('modelRelay.setApiKey');
          break;
      }
    });
  }

  private async handleSendPrompt(prompt: string, modelId: string, effort: EffortLevel): Promise<void> {
    let session = this.sessionManager.getActiveSession();
    if (!session) {
      session = this.sessionManager.createSession('Nova Tarefa', modelId || SettingsManager.getDefaultModel(), effort);
    }

    const hasKey = await SecretStorageManager.getInstance().hasApiKey();
    if (!hasKey) {
      const sysMsg: ChatMessage = {
        id: `sys-err-${Date.now()}`,
        role: 'system',
        content: '⚠️ Chave de API OpenRouter não configurada. Clique no botão de engrenagem ⚙️ (no topo) para salvar sua chave.',
        timestamp: Date.now(),
      };
      this.sessionManager.addMessage(session.id, sysMsg);
      this.postStateUpdate();

      vscode.window
        .showErrorMessage('Chave de API OpenRouter não configurada.', 'Configurar Chave')
        .then((choice) => {
          if (choice === 'Configurar Chave') {
            vscode.commands.executeCommand('modelRelay.setApiKey');
          }
        });
      return;
    }

    const targetModel = modelId || session.currentModelId;
    const targetEffort = effort || session.currentEffort;

    const securityPolicy = SettingsManager.getSecurityPolicy();
    const safetyLimits = SettingsManager.getSafetyLimits();

    this.postStateUpdate();

    try {
      await this.agentHarness.runTask(
        {
          sessionId: session.id,
          prompt,
          modelId: targetModel,
          effort: targetEffort,
        },
        securityPolicy,
        safetyLimits,
        {
          onMessageAdded: () => {
            this.postStateUpdate();
          },
          onMetricsUpdated: () => {
            this.postStateUpdate();
          },
          onApprovalRequired: async (pending) => {
            const promise = this.approvalManager.createApprovalRequest(pending);
            this.postStateUpdate();
            return promise;
          },
          onExecutionComplete: (walkthroughMd) => {
            // Auto export handoff upon completion
            try {
              HandoffExporter.exportHandoff(session!);
            } catch {
              // optional workspace check
            }
            this.postStateUpdate();
            vscode.window.showInformationMessage('Execução do agente concluída! Walkthrough e Handoff gerados.');
          },
          onError: (err) => {
            const active = this.sessionManager.getActiveSession();
            if (active) {
              const errSysMsg: ChatMessage = {
                id: `sys-err-${Date.now()}`,
                role: 'system',
                content: `❌ Erro na chamada ao OpenRouter: ${err.message}`,
                timestamp: Date.now(),
              };
              this.sessionManager.addMessage(active.id, errSysMsg);
            }
            vscode.window.showErrorMessage(`Erro na execução do agente: ${err.message}`);
            this.postStateUpdate();
          },
        }
      );
    } catch (err: any) {
      vscode.window.showErrorMessage(`Falha ao iniciar agente: ${err.message}`);
    } finally {
      this.postStateUpdate();
    }
  }

  public postStateUpdate(): void {
    if (!this._view) return;

    const activeSession = this.sessionManager.getActiveSession();
    const allSessions = this.sessionManager.getAllSessions();
    const enabledModelIds = SettingsManager.getEnabledModels();
    const availableModels = this.modelCatalog.getAvailableModels(enabledModelIds);
    const pendingApprovals = this.approvalManager.getAllPendingApprovals();
    const isRunning = this.agentHarness.isExecuting();

    this._view.webview.postMessage({
      type: 'stateUpdate',
      session: activeSession,
      allSessions: allSessions.map((s) => ({ id: s.id, title: s.title })),
      enabledModels: availableModels,
      pendingApprovals,
      isRunning,
    });
  }

  private _getHtmlForWebview(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.extensionUri.fsPath, 'dist', 'webview.js')));
    const styleUri = webview.asWebviewUri(vscode.Uri.file(path.join(this.extensionUri.fsPath, 'dist', 'style.css')));

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styleUri}">
  <title>Model Relay</title>
</head>
<body>
  <div id="app">
    <!-- Header estilo Antigravity / Roo Code -->
    <div class="header">
      <div class="session-dropdown-wrapper">
        <select id="sessionSelect" class="session-selector"></select>
      </div>
      <button id="deleteSessionBtn" class="btn-icon btn-icon-only btn-delete-session" title="Apagar esta conversa">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path fill-rule="evenodd" clip-rule="evenodd" d="M10 3h3v1h-1v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4H3V3h3V2a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1zM9 2H7v1h2V2zM5 4v9a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V4H5z"/>
        </svg>
      </button>
      <button id="newSessionBtn" class="btn-icon" title="Nova Tarefa">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2z"/>
        </svg>
        <span>Nova</span>
      </button>
      <button id="apiKeyBtn" class="btn-icon btn-icon-only" title="Configurar Chave API OpenRouter (modelRelay.setApiKey)">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
          <path fill-rule="evenodd" clip-rule="evenodd" d="M8.835 1.488c-.183-.585-.987-.585-1.17 0l-.25.8a1.5 1.5 0 0 1-1.428 1.038l-.837-.08a1.5 1.5 0 0 0-1.127.818l-.42.727a1.5 1.5 0 0 0 .3 1.838l.617.575a1.5 1.5 0 0 1 0 2.22l-.617.575a1.5 1.5 0 0 0-.3 1.838l.42.727a1.5 1.5 0 0 0 1.127.818l.837-.08a1.5 1.5 0 0 1 1.428 1.038l.25.8c.183.585.987.585 1.17 0l.25-.8a1.5 1.5 0 0 1 1.428-1.038l.837.08a1.5 1.5 0 0 0 1.127-.818l.42-.727a1.5 1.5 0 0 0-.3-1.838l-.617-.575a1.5 1.5 0 0 1 0-2.22l.617-.575a1.5 1.5 0 0 0 .3-1.838l-.42-.727a1.5 1.5 0 0 0-1.127-.818l-.837.08A1.5 1.5 0 0 1 9.085 2.288l-.25-.8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>
        </svg>
      </button>
    </div>

    <!-- Área de conversa / Chat Messages -->
    <div id="chatContainer" class="chat-container"></div>

    <!-- Card de Entrada Flutuante (Estilo Antigravity Foto 2) -->
    <div class="prompt-card">
      <div id="attachmentsPreview" class="attachments-preview"></div>
      
      <textarea id="promptInput" class="prompt-textarea" rows="3" placeholder="Descreva a tarefa para o agente... (Ctrl+Enter para enviar)"></textarea>
      
      <div id="effortNotice" class="effort-notice"></div>

      <!-- Rodapé em Duas Linhas (Estilo Antigravity Foto 2) -->
      <div class="prompt-card-footer">
        <!-- Linha Superior: Seletor de Modelo (Amplo e Limpo) e Nível de Esforço -->
        <div class="footer-row-top">
          <div class="footer-top-left">
            <!-- Seletor de Modelo estilo Antigravity -->
            <div class="model-select-wrapper">
              <select id="modelSelect" class="model-select" title="Selecione o Modelo OpenRouter"></select>
              <svg class="select-chevron" width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                <path d="M4.5 6L8 9.5 11.5 6z"/>
              </svg>
            </div>
          </div>

          <div class="footer-top-right">
            <!-- Seletor de Esforço compacto -->
            <select id="effortSelect" class="effort-select" title="Nível de Esforço">
              <option value="economic">⚡ Econômico</option>
              <option value="normal" selected>⚙️ Normal</option>
              <option value="deep">🧠 Profundo</option>
            </select>
          </div>
        </div>

        <!-- Linha Inferior: Adicionar Contexto (+), Tokens, Microfone e Enviar -->
        <div class="footer-row-bottom">
          <div class="footer-bottom-left">
            <!-- Botão + Add Context (Estilo Antigravity) -->
            <div class="context-button-wrapper">
              <button id="plusContextBtn" class="btn-plus-context" title="Adicionar Contexto (Mídia, Arquivos, Seleção)">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2z"/>
                </svg>
                <span class="btn-plus-label">Contexto</span>
              </button>

              <!-- Menu Popover Add Context -->
              <div id="addContextPopover" class="add-context-popover" style="display: none;">
                <div class="popover-title">Adicionar Contexto</div>
                <button id="popoverMediaBtn" class="popover-item">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M.002 3a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2V3zm1 9v1a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9l-3.777-3.777a.5.5 0 0 0-.707 0L8.002 8.736 5.856 6.59a.5.5 0 0 0-.707 0L1.002 11.442zM15 3a1 1 0 0 0-1-1h-12a1 1 0 0 0-1 1v7.086l3.5-3.5a1.5 1.5 0 0 1 2.122 0l2.146 2.147 2.515-2.515a1.5 1.5 0 0 1 2.122 0L15 8.914V3zM5.5 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/>
                  </svg>
                  <span>🖼️ Mídia / Arquivo...</span>
                </button>
                <button id="popoverActiveFileBtn" class="popover-item">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M14 4.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2h5.5L14 4.5zm-3 0.5H4v9h8V5h-1z"/>
                  </svg>
                  <span>📄 Arquivo Ativo</span>
                </button>
                <button id="popoverSelectionBtn" class="popover-item">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M4 1.5A1.5 1.5 0 0 0 2.5 3v10A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V3A1.5 1.5 0 0 0 12 1.5H4z"/>
                  </svg>
                  <span>✂️ Seleção de Código</span>
                </button>
              </div>
            </div>
          </div>

          <div class="footer-bottom-right">
            <div id="tokensMetrics" class="tokens-badge" title="Tokens acumulados e custo estimado">0 tok</div>

            <!-- Botão de Microfone -->
            <button id="micBtn" class="btn-mic-round" title="Gravar voz pelo microfone">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 12a3 3 0 0 0 3-3V4a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z"/>
                <path d="M5 9a.5.5 0 0 1 .5.5 2.5 2.5 0 0 0 5 0 .5.5 0 0 1 1 0 3.5 3.5 0 0 1-3 3.465V14.5h1.5a.5.5 0 0 1 0 1h-4a.5.5 0 0 1 0-1H7v-1.535A3.5 3.5 0 0 1 4 9.5a.5.5 0 0 1 .5-.5z"/>
              </svg>
            </button>

            <!-- Botão Enviar com Seta para Direita -->
            <button id="sendBtn" class="btn-send-round" title="Enviar Tarefa (Ctrl+Enter)">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="3" y1="8" x2="13" y2="8"></line>
                <polyline points="9 4 13 8 9 12"></polyline>
              </svg>
            </button>

            <button id="stopBtn" class="btn-stop-round" style="display: none;" title="Parar Execução">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                <path d="M3 3.5A1.5 1.5 0 0 1 4.5 2h7A1.5 1.5 0 0 1 13 3.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 10.5v-7z"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Modal Interativo de Gerenciamento de Modelos (Add / Remove Models) -->
  <div id="modelsModal" class="modal-backdrop" style="display: none;">
    <div class="modal-card">
      <div class="modal-header">
        <h3>⚙️ Gerenciar Modelos OpenRouter</h3>
        <button id="closeModalBtn" class="btn-close">&times;</button>
      </div>

      <div class="modal-body">
        <p class="modal-desc">Adicione ou remova IDs de modelos do OpenRouter para personalizar o seletor do Model Relay.</p>

        <div class="add-model-row">
          <input type="text" id="newModelInput" class="modal-input" placeholder="Ex: qwen/qwen-2.5-coder-32b-instruct" />
          <button id="addModelBtn" class="btn-add-model">+ Adicionar</button>
        </div>

        <div class="models-list-container">
          <h4>Modelos Ativos:</h4>
          <ul id="enabledModelsList" class="models-list"></ul>
        </div>
      </div>

      <div class="modal-footer">
        <button id="modalApiKeyBtn" class="btn-secondary">⚙️ Chave API OpenRouter</button>
        <button id="openVscodeSettingsBtn" class="btn-secondary">Settings.json</button>
        <button id="doneModalBtn" class="btn-primary">Concluído</button>
      </div>
    </div>
  </div>

  <script src="${scriptUri}"></script>
</body>
</html>`;
  }

  private async readFolderContent(folderUri: vscode.Uri, maxFiles = 30): Promise<string> {
    const relFolderPath = vscode.workspace.asRelativePath(folderUri);
    let result = `=== CONTEÚDO DA PASTA ANEXADA: ${relFolderPath} ===\n\n`;
    const filesFound: { relPath: string; content: string }[] = [];
    const ignoreFolders = new Set(['node_modules', '.git', '.vscode', 'dist', 'build', 'out', '.next', '.cache', 'coverage']);

    const scanDir = async (dirUri: vscode.Uri) => {
      if (filesFound.length >= maxFiles) return;
      try {
        const entries = await vscode.workspace.fs.readDirectory(dirUri);
        for (const [name, type] of entries) {
          if (filesFound.length >= maxFiles) break;
          if (ignoreFolders.has(name) || name.startsWith('.')) continue;

          const childUri = vscode.Uri.joinPath(dirUri, name);
          if (type === vscode.FileType.Directory) {
            await scanDir(childUri);
          } else if (type === vscode.FileType.File) {
            const fileRel = vscode.workspace.asRelativePath(childUri);
            try {
              const doc = await vscode.workspace.openTextDocument(childUri);
              const text = doc.getText();
              const truncatedText = text.length > 20000 ? text.slice(0, 20000) + '\n... [conteúdo truncado]' : text;
              filesFound.push({ relPath: fileRel, content: truncatedText });
            } catch {
              filesFound.push({ relPath: fileRel, content: '[Arquivo binário / não texto]' });
            }
          }
        }
      } catch {
        // Ignore errors reading subdirectories
      }
    };

    await scanDir(folderUri);

    result += `Estrutura / Arquivos Indexados (${filesFound.length} arquivos):\n`;
    for (const f of filesFound) {
      result += `- ${f.relPath}\n`;
    }
    result += '\n--- Conteúdo dos Arquivos ---\n';
    for (const f of filesFound) {
      result += `\nArquivo: ${f.relPath}\n\`\`\`\n${f.content}\n\`\`\`\n`;
    }
    result += '=======================================\n';
    return result;
  }

  private resolveUriFromPathOrUri(rawPath: string): vscode.Uri | undefined {
    if (!rawPath || typeof rawPath !== 'string') return undefined;

    let trimmed = rawPath.trim();
    if (!trimmed) return undefined;

    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      trimmed = trimmed.slice(1, -1).trim();
    }

    if (/^[a-z\-]+:\/\//i.test(trimmed)) {
      try {
        const parsed = vscode.Uri.parse(trimmed);
        if (parsed && parsed.fsPath) {
          return parsed;
        }
      } catch {}
    }

    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {}

    if (/^[a-z\-]+:\/\//i.test(decoded)) {
      try {
        const parsed = vscode.Uri.parse(decoded);
        if (parsed && parsed.fsPath) {
          return parsed;
        }
      } catch {}
    }

    if (/^\/[a-zA-Z]:/.test(decoded)) {
      decoded = decoded.substring(1);
    }

    if (path.isAbsolute(decoded)) {
      return vscode.Uri.file(decoded);
    }

    const wsFolder = vscode.workspace.workspaceFolders?.[0];
    if (wsFolder) {
      return vscode.Uri.joinPath(wsFolder.uri, decoded);
    }

    return vscode.Uri.file(decoded);
  }
}

