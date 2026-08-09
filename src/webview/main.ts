declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

interface SessionState {
  id: string;
  title: string;
  currentModelId: string;
  currentEffort: 'economic' | 'normal' | 'deep';
  messages: any[];
  attachments: any[];
  metrics: {
    totalTokens: number;
    estimatedCostUsd: number;
    stepCount: number;
  };
}

let activeSession: SessionState | null = null;
let allSessions: Array<{ id: string; title: string }> = [];
let enabledModels: Array<{ id: string; name: string; supportsEffort: boolean }> = [];
let pendingApprovals: any[] = [];
let isRunning = false;
let speechRecognition: any = null;
let isRecordingAudio = false;

function initWebview() {
  setupEventListeners();
  setupModalListeners();
  setupPlusContextListeners();
  setupMicListener();
  setupDragAndDrop();
  vscode.postMessage({ type: 'webviewReady' });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initWebview);
} else {
  initWebview();
}

function setupEventListeners() {
  const newSessionBtn = document.getElementById('newSessionBtn');
  newSessionBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'createSession' });
  });

  const apiKeyBtn = document.getElementById('apiKeyBtn');
  apiKeyBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'setApiKey' });
  });

  const deleteSessionBtn = document.getElementById('deleteSessionBtn');
  deleteSessionBtn?.addEventListener('click', () => {
    if (!activeSession) return;
    vscode.postMessage({ type: 'deleteSession', sessionId: activeSession.id });
  });

  const sessionSelect = document.getElementById('sessionSelect') as HTMLSelectElement;
  sessionSelect?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    vscode.postMessage({ type: 'switchSession', sessionId: val });
  });

  const attachActiveBtn = document.getElementById('attachActiveBtn');
  attachActiveBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'attachActiveFile' });
  });

  const attachSelectionBtn = document.getElementById('attachSelectionBtn');
  attachSelectionBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'attachSelection' });
  });

  const promptInput = document.getElementById('promptInput') as HTMLTextAreaElement;
  promptInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      sendPrompt();
    }
  });

  const sendBtn = document.getElementById('sendBtn');
  sendBtn?.addEventListener('click', () => {
    sendPrompt();
  });

  const stopBtn = document.getElementById('stopBtn');
  stopBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'stopExecution' });
  });

  const modelSelect = document.getElementById('modelSelect') as HTMLSelectElement;
  modelSelect?.addEventListener('change', (e) => {
    const modelId = (e.target as HTMLSelectElement).value;
    if (modelId === '__MANAGE_MODELS__') {
      openModelsModal();
      if (activeSession) {
        modelSelect.value = activeSession.currentModelId;
      }
      return;
    }

    const effortSelect = document.getElementById('effortSelect') as HTMLSelectElement;
    const effort = (effortSelect?.value || 'normal') as any;
    if (activeSession) {
      activeSession.currentModelId = modelId;
      vscode.postMessage({ type: 'updateModelAndEffort', modelId, effort });
      updateEffortNotice(modelId);
    }
  });

  const effortSelect = document.getElementById('effortSelect') as HTMLSelectElement;
  effortSelect?.addEventListener('change', (e) => {
    const effort = (e.target as HTMLSelectElement).value as any;
    const modelSelect = document.getElementById('modelSelect') as HTMLSelectElement;
    const modelId = modelSelect?.value || activeSession?.currentModelId;
    if (activeSession && modelId) {
      activeSession.currentEffort = effort;
      vscode.postMessage({ type: 'updateModelAndEffort', modelId, effort });
    }
  });
}

function setupModalListeners() {
  const modal = document.getElementById('modelsModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const doneModalBtn = document.getElementById('doneModalBtn');
  const addModelBtn = document.getElementById('addModelBtn');
  const newModelInput = document.getElementById('newModelInput') as HTMLInputElement;
  const openVscodeSettingsBtn = document.getElementById('openVscodeSettingsBtn');
  const modalApiKeyBtn = document.getElementById('modalApiKeyBtn');

  closeModalBtn?.addEventListener('click', () => closeModelsModal());
  doneModalBtn?.addEventListener('click', () => closeModelsModal());

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModelsModal();
  });

  addModelBtn?.addEventListener('click', () => handleAddNewModel());
  newModelInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddNewModel();
    }
  });

  modalApiKeyBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'setApiKey' });
  });

  openVscodeSettingsBtn?.addEventListener('click', () => {
    vscode.postMessage({ type: 'openSettings' });
  });
}

function setupPlusContextListeners() {
  const plusBtn = document.getElementById('plusContextBtn');
  const popover = document.getElementById('addContextPopover');
  const mediaBtn = document.getElementById('popoverMediaBtn');
  const activeFileBtn = document.getElementById('popoverActiveFileBtn');
  const selectionBtn = document.getElementById('popoverSelectionBtn');

  plusBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (popover) {
      const isVisible = popover.style.display === 'flex';
      popover.style.display = isVisible ? 'none' : 'flex';
    }
  });

  document.addEventListener('click', (e) => {
    if (popover && popover.style.display === 'flex') {
      const target = e.target as Node;
      if (!popover.contains(target) && !plusBtn?.contains(target)) {
        popover.style.display = 'none';
      }
    }
  });

  mediaBtn?.addEventListener('click', () => {
    if (popover) popover.style.display = 'none';
    vscode.postMessage({ type: 'attachFileFromDialog' });
  });

  activeFileBtn?.addEventListener('click', () => {
    if (popover) popover.style.display = 'none';
    vscode.postMessage({ type: 'attachActiveFile' });
  });

  selectionBtn?.addEventListener('click', () => {
    if (popover) popover.style.display = 'none';
    vscode.postMessage({ type: 'attachSelection' });
  });
}

function setupMicListener() {
  const micBtn = document.getElementById('micBtn');
  const promptInput = document.getElementById('promptInput') as HTMLTextAreaElement;
  if (!micBtn) return;

  const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  if (!SpeechRecognitionClass) {
    micBtn.addEventListener('click', () => {
      alert('Reconhecimento de voz por microfone não é suportado nesta janela de ambiente.');
    });
    return;
  }

  speechRecognition = new SpeechRecognitionClass();
  speechRecognition.continuous = true;
  speechRecognition.interimResults = true;
  speechRecognition.lang = 'pt-BR';

  let initialText = '';

  speechRecognition.onstart = () => {
    isRecordingAudio = true;
    micBtn.classList.add('recording');
    initialText = promptInput?.value || '';
  };

  speechRecognition.onresult = (event: any) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    if (promptInput) {
      promptInput.value = initialText ? `${initialText} ${transcript}` : transcript;
    }
  };

  speechRecognition.onerror = () => {
    stopAudioRecording();
  };

  speechRecognition.onend = () => {
    stopAudioRecording();
  };

  micBtn.addEventListener('click', () => {
    if (isRecordingAudio) {
      speechRecognition.stop();
    } else {
      try {
        speechRecognition.start();
      } catch {
        stopAudioRecording();
      }
    }
  });
}

function stopAudioRecording() {
  const micBtn = document.getElementById('micBtn');
  isRecordingAudio = false;
  micBtn?.classList.remove('recording');
}

function openModelsModal() {
  const modal = document.getElementById('modelsModal');
  if (modal) {
    modal.style.display = 'flex';
    renderModalModelsList();
  }
}

function closeModelsModal() {
  const modal = document.getElementById('modelsModal');
  if (modal) {
    modal.style.display = 'none';
  }
}

function handleAddNewModel() {
  const newModelInput = document.getElementById('newModelInput') as HTMLInputElement;
  const modelId = newModelInput?.value.trim();
  if (modelId) {
    vscode.postMessage({ type: 'addModel', modelId });
    newModelInput.value = '';
  }
}

function sendPrompt() {
  const promptInput = document.getElementById('promptInput') as HTMLTextAreaElement;
  const text = promptInput?.value || '';
  if (!text.trim() || isRunning) return;

  const modelSelect = document.getElementById('modelSelect') as HTMLSelectElement;
  const effortSelect = document.getElementById('effortSelect') as HTMLSelectElement;

  vscode.postMessage({
    type: 'sendPrompt',
    prompt: text.trim(),
    modelId: modelSelect?.value || activeSession?.currentModelId,
    effort: effortSelect?.value || activeSession?.currentEffort || 'normal',
  });

  promptInput.value = '';
}

window.addEventListener('message', (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'stateUpdate':
      activeSession = msg.session;
      allSessions = msg.allSessions;
      enabledModels = msg.enabledModels;
      pendingApprovals = msg.pendingApprovals || [];
      isRunning = msg.isRunning;
      renderUI();
      break;
    case 'messageAdded':
      if (activeSession) {
        activeSession.messages.push(msg.message);
        renderMessages();
      }
      break;
    case 'metricsUpdated':
      if (activeSession && msg.metrics) {
        activeSession.metrics = msg.metrics;
        renderMetrics();
      }
      break;
  }
});

function renderUI() {
  renderSessionSelector();
  renderModelAndEffortSelectors();
  renderMessages();
  renderAttachments();
  renderMetrics();
  updateRunningState();
  renderModalModelsList();
}

function renderSessionSelector() {
  const select = document.getElementById('sessionSelect') as HTMLSelectElement;
  if (!select) return;
  select.innerHTML = '';
  for (const s of allSessions) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.title;
    if (activeSession && s.id === activeSession.id) {
      opt.selected = true;
    }
    select.appendChild(opt);
  }
}

function getFriendlyModelName(modelId: string, rawName?: string): string {
  if (rawName && rawName !== modelId) return rawName;
  
  const friendlyNames: Record<string, string> = {
    'anthropic/claude-3.5-sonnet': 'Claude 3.5 Sonnet',
    'anthropic/claude-3-5-sonnet': 'Claude 3.5 Sonnet',
    'anthropic/claude-3.5-haiku': 'Claude 3.5 Haiku',
    'openai/gpt-4o': 'GPT-4o',
    'openai/gpt-4o-mini': 'GPT-4o Mini',
    'google/gemini-3.6-flash': 'Gemini 3.6 Flash',
    'google/gemini-2.5-flash-001': 'Gemini 2.5 Flash',
    'google/gemini-2.0-flash-001': 'Gemini 2.0 Flash',
    'deepseek/deepseek-r1': 'DeepSeek R1',
    'deepseek/deepseek-chat': 'DeepSeek V3'
  };

  if (friendlyNames[modelId]) {
    return friendlyNames[modelId];
  }

  const parts = modelId.split('/');
  const namePart = parts.length > 1 ? parts[1] : modelId;
  return namePart.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function renderModelAndEffortSelectors() {
  const modelSelect = document.getElementById('modelSelect') as HTMLSelectElement;
  if (!modelSelect) return;
  modelSelect.innerHTML = '';

  for (const m of enabledModels) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = getFriendlyModelName(m.id, m.name);
    opt.title = m.id;
    if (activeSession && m.id === activeSession.currentModelId) {
      opt.selected = true;
    }
    modelSelect.appendChild(opt);
  }

  // Adiciona a opção especial para abrir o modal de Add/Remove
  const dividerOpt = document.createElement('option');
  dividerOpt.value = '__MANAGE_MODELS__';
  dividerOpt.textContent = '➕ Add / Remove Models...';
  dividerOpt.style.fontWeight = 'bold';
  modelSelect.appendChild(dividerOpt);

  const effortSelect = document.getElementById('effortSelect') as HTMLSelectElement;
  if (effortSelect && activeSession) {
    effortSelect.value = activeSession.currentEffort || 'normal';
  }

  if (activeSession) {
    updateEffortNotice(activeSession.currentModelId);
  }
}

function renderModalModelsList() {
  const list = document.getElementById('enabledModelsList');
  if (!list) return;
  list.innerHTML = '';

  for (const m of enabledModels) {
    const li = document.createElement('li');
    
    const span = document.createElement('span');
    span.textContent = m.id;

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-remove-model';
    removeBtn.innerHTML = '🗑️';
    removeBtn.title = `Remover ${m.id}`;
    removeBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'removeModel', modelId: m.id });
    });

    li.appendChild(span);
    li.appendChild(removeBtn);
    list.appendChild(li);
  }
}

function updateEffortNotice(modelId: string) {
  const notice = document.getElementById('effortNotice');
  const found = enabledModels.find((m) => m.id === modelId);
  if (found && !found.supportsEffort) {
    if (notice) notice.textContent = 'Este modelo não expõe controle de esforço.';
  } else {
    if (notice) notice.textContent = '';
  }
}

function renderMessages() {
  const chatContainer = document.getElementById('chatContainer');
  if (!chatContainer) return;
  chatContainer.innerHTML = '';
  if (!activeSession) return;

  for (const msg of activeSession.messages) {
    const div = document.createElement('div');
    div.className = `message ${msg.role}`;

    const meta = document.createElement('div');
    meta.className = 'meta-bar';
    meta.textContent = `${msg.role.toUpperCase()} ${msg.modelId ? `• ${msg.modelId}` : ''}`;
    div.appendChild(meta);

    const body = document.createElement('div');
    body.textContent = msg.content || '';
    div.appendChild(body);

    chatContainer.appendChild(div);
  }

  // Render pending approvals
  for (const appr of pendingApprovals) {
    const card = document.createElement('div');
    card.className = 'approval-card';

    const title = document.createElement('div');
    title.className = 'approval-title';
    title.textContent = `⚠️ Aprovação Necessária: ${appr.actionDescription}`;
    card.appendChild(title);

    const rationale = document.createElement('div');
    rationale.textContent = `Motivo: ${appr.rationale}`;
    card.appendChild(rationale);

    if (appr.diffContent) {
      const prev = document.createElement('div');
      prev.className = 'diff-preview';
      prev.textContent = appr.diffContent.slice(0, 500);
      card.appendChild(prev);
    }

    if (appr.commandLine) {
      const prev = document.createElement('div');
      prev.className = 'cmd-preview';
      prev.textContent = `$ ${appr.commandLine}`;
      card.appendChild(prev);
    }

    const actions = document.createElement('div');
    actions.className = 'approval-actions';

    const approveBtn = document.createElement('button');
    approveBtn.className = 'btn-approve';
    approveBtn.textContent = 'Aprovar';
    approveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      approveBtn.disabled = true;
      rejectBtn.disabled = true;
      approveBtn.textContent = 'Aprovando...';
      vscode.postMessage({ type: 'resolveApproval', approvalId: appr.id, approved: true });
    });

    const rejectBtn = document.createElement('button');
    rejectBtn.className = 'btn-reject';
    rejectBtn.textContent = 'Rejeitar';
    rejectBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      approveBtn.disabled = true;
      rejectBtn.disabled = true;
      rejectBtn.textContent = 'Rejeitando...';
      vscode.postMessage({ type: 'resolveApproval', approvalId: appr.id, approved: false });
    });

    actions.appendChild(approveBtn);
    actions.appendChild(rejectBtn);
    card.appendChild(actions);

    chatContainer.appendChild(card);
  }

  chatContainer.scrollTop = chatContainer.scrollHeight;
}

function renderAttachments() {
  const container = document.getElementById('attachmentsPreview');
  if (!container) return;
  container.innerHTML = '';
  if (!activeSession) return;

  for (const att of activeSession.attachments) {
    const chip = document.createElement('div');
    const isFolder = att.type === 'folder';
    chip.className = `chip ${isFolder ? 'chip-folder' : ''}`;
    const icon = isFolder ? '📁' : att.type === 'selection' ? '📝' : '📄';
    chip.innerHTML = `${icon} ${att.filePath} <span class="chip-remove" data-id="${att.id}">×</span>`;
    container.appendChild(chip);
  }

  const removeBtns = container.querySelectorAll('.chip-remove');
  removeBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).getAttribute('data-id');
      vscode.postMessage({ type: 'removeAttachment', attachmentId: id });
    });
  });
}

function setupDragAndDrop() {
  let overlay = document.getElementById('dragDropOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'dragDropOverlay';
    overlay.className = 'drag-drop-overlay';
    overlay.innerHTML = `
      <div class="drag-drop-content">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" y1="3" x2="12" y2="15"></line>
        </svg>
        <span class="drag-drop-msg">Segure <kbd>Shift</kbd> e solte para anexar ao contexto</span>
        <span class="drag-drop-hint">Ou use o botão <strong>+ Contexto</strong> abaixo</span>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  // Toast for feedback messages
  let toast = document.getElementById('dropToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'dropToast';
    toast.className = 'drop-toast';
    document.body.appendChild(toast);
  }

  const showToast = (message: string, isError = false) => {
    if (!toast) return;
    toast.textContent = message;
    toast.className = `drop-toast ${isError ? 'drop-toast-error' : 'drop-toast-success'} drop-toast-visible`;
    setTimeout(() => {
      toast!.classList.remove('drop-toast-visible');
    }, 3500);
  };

  let dragCounter = 0;

  const showOverlay = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter++;
    if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.length > 0) {
      overlay!.classList.add('active');
      // Update message dynamically based on Shift key
      const msgEl = overlay!.querySelector('.drag-drop-msg');
      if (msgEl) {
        if (e.shiftKey) {
          msgEl.innerHTML = '✅ Solte agora para anexar ao contexto';
        } else {
          msgEl.innerHTML = 'Segure <kbd>Shift</kbd> e solte para anexar ao contexto';
        }
      }
    }
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    // Update Shift key hint in real-time
    const msgEl = overlay?.querySelector('.drag-drop-msg');
    if (msgEl && overlay?.classList.contains('active')) {
      if (e.shiftKey) {
        msgEl.innerHTML = '✅ Solte agora para anexar ao contexto';
      } else {
        msgEl.innerHTML = 'Segure <kbd>Shift</kbd> e solte para anexar ao contexto';
      }
    }
  };

  const hideOverlay = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      overlay!.classList.remove('active');
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter = 0;
    overlay!.classList.remove('active');

    const paths: string[] = [];

    if (e.dataTransfer) {
      // 1. Files from OS Explorer / Webview File API
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        for (let i = 0; i < e.dataTransfer.files.length; i++) {
          const file = e.dataTransfer.files[i] as any;
          const p = file.path || file.name;
          if (p && !paths.includes(p)) {
            paths.push(p);
          }
        }
      }

      // 2. DataTransfer items (File handles or paths)
      if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
        for (let i = 0; i < e.dataTransfer.items.length; i++) {
          const item = e.dataTransfer.items[i];
          if (item.kind === 'file') {
            const file = item.getAsFile() as any;
            if (file) {
              const p = file.path || file.name;
              if (p && !paths.includes(p)) {
                paths.push(p);
              }
            }
          }
        }
      }

      // 3. text/uri-list (VS Code File Explorer / Editor Tabs)
      const uriList = e.dataTransfer.getData('text/uri-list');
      if (uriList) {
        const lines = uriList.split(/[\r\n]+/).map((u) => u.trim()).filter(Boolean);
        for (const u of lines) {
          if (!u.startsWith('#') && !paths.includes(u)) {
            paths.push(u);
          }
        }
      }

      // 4. codeeditors / vscode tree explorer data structure
      const codeeditors = e.dataTransfer.getData('codeeditors');
      if (codeeditors) {
        try {
          const parsed = JSON.parse(codeeditors);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              const p = item?.resource?.fsPath || item?.resource?.external || item?.resource?.path;
              if (p && !paths.includes(p)) {
                paths.push(p);
              }
            }
          }
        } catch {}
      }

      // 5. text/plain fallback
      const plainText = e.dataTransfer.getData('text/plain');
      if (plainText) {
        const lines = plainText.split(/[\r\n]+/).map((s) => s.trim()).filter(Boolean);
        for (const u of lines) {
          if (!paths.includes(u) && (u.includes('/') || u.includes('\\') || u.startsWith('file:'))) {
            paths.push(u);
          }
        }
      }
    }

    if (paths.length > 0) {
      vscode.postMessage({
        type: 'attachPathsFromDrop',
        paths,
      });
      showToast(`📎 ${paths.length} arquivo(s) anexado(s) ao contexto`);
    } else {
      // Drop happened but no paths extracted — likely Shift wasn't held
      showToast('⚠️ Segure Shift ao arrastar arquivos para o chat. Ou use o botão + Contexto.', true);
    }
  };

  window.addEventListener('dragenter', showOverlay);
  window.addEventListener('dragover', handleDragOver);
  window.addEventListener('dragleave', hideOverlay);
  window.addEventListener('drop', handleDrop);
}

function renderMetrics() {
  const tokensEl = document.getElementById('tokensMetrics');
  if (tokensEl && activeSession) {
    const tokens = activeSession.metrics.totalTokens || 0;
    tokensEl.textContent = `${tokens.toLocaleString()} tok`;
  }
}

function updateRunningState() {
  const sendBtn = document.getElementById('sendBtn') as HTMLButtonElement;
  const stopBtn = document.getElementById('stopBtn') as HTMLButtonElement;

  if (sendBtn) sendBtn.style.display = isRunning ? 'none' : 'flex';
  if (stopBtn) stopBtn.style.display = isRunning ? 'flex' : 'none';
}
