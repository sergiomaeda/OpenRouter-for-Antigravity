# Model Relay - VS Code Extension

**Model Relay** é uma extensão local para o VS Code / Antigravity que fornece um painel lateral próprio com um agente de código multi-modelo alimentado pela API oficial do **OpenRouter**.

---

## Principais Recursos

- **Agente Multi-Modelo**: Escolha o modelo OpenRouter ideal para cada tarefa (Claude 3.5 Sonnet, GPT-4o, Gemini 2.5 Flash, DeepSeek R1, etc.).
- **Níveis de Esforço Normalizados**: Selecione o nível de esforço (`Econômico`, `Normal`, `Profundo`) com indicação transparente quando o modelo não expõe suporte.
- **Sessão Contínua de Tarefa**: Troque de modelo entre mensagens sem perder objetivo, resumo estruturado, decisões, evidências, arquivos relevantes ou resultados de testes.
- **Controle Rigoroso de Contexto e Custo**: Envia apenas o contexto mínimo necessário para evitar desperdício de tokens. Estimativa de tokens antes do envio.
- **Supervisão e Segurança de Ações**: Nenhuma escrita em arquivo ou comando de terminal é executado sem aprovação prévia no modo supervisionado. Bloqueador de comandos perigosos embutido.
- **Walkthrough Verificável**: Gera relatório de execução em Markdown baseado estritamente em evidências do log.
- **Handoff & MCP Local**: Exporta resumos estruturados da sessão em Markdown/JSON (`.model-relay/handoffs/`) e disponibiliza um servidor MCP local stdio para consulta externa.
- **100% Isolado e Privado**: Usa apenas APIs públicas do VS Code e API oficial OpenRouter. Guarda chaves apenas no `SecretStorage` do VS Code. Sem telemetria.

---

## Requisitos de Instalação

### Instalação por VSIX

1. Clone ou abra o repositório no seu ambiente.
2. Execute o build e empacotamento VSIX:
   ```bash
   npm install
   npm run build
   npm run package
   ```
3. Instale o arquivo `.vsix` gerado no VS Code:
   ```bash
   code --install-extension model-relay-0.1.0.vsix
   ```
4. O ícone do **Model Relay** aparecerá na Activity Bar (Barra Lateral) do VS Code.

---

## Configuração da Chave OpenRouter

A chave de API é armazenada de forma segura usando a API `SecretStorage` do VS Code:

1. Abra a Paleta de Comandos (`Ctrl+Shift+P` ou `Cmd+Shift+P`).
2. Execute o comando: `Model Relay: Set OpenRouter API Key`.
3. Cole sua chave de API do OpenRouter (`sk-or-v1-...`).
4. Para remover a chave, execute: `Model Relay: Clear OpenRouter API Key`.

---

## Configuração de Modelos e Permissões

Acesse as Configurações do VS Code (`Ctrl+,`) e busque por `Model Relay`:

- **Modelos Habilitados (`modelRelay.enabledModels`)**: Lista de IDs de modelo do OpenRouter disponíveis no seletor do painel.
- **Modelo Padrão (`modelRelay.defaultModel`)**: Modelo inicial para novas tarefas.
- **Modo de Permissão (`modelRelay.permissionMode`)**:
  - `consultation`: Modo leitura; desabilita alterações e terminal.
  - `review`: Leitura automática; aprovação obrigatória para escrita e terminal.
  - `supervised` *(Padrão)*: Leitura automática; confirmação explícita para cada alteração e comando.
  - `custom`: Permissões personalizadas.
- **Limites de Segurança (`modelRelay.maxStepsPerRun`, etc.)**: Limites para evitar loops indesejados ou estouro de custos.

---

## Handoffs e MCP Local

Ao concluir uma execução ou executar o comando `Model Relay: Export Session Handoff`, os arquivos de síntese serão gravados na pasta do seu workspace:
- `.model-relay/handoffs/session-{id}.md`
- `.model-relay/handoffs/session-{id}.json`

### Servidor MCP Local

Se a opção `modelRelay.enableLocalMcpServer` estiver ativada, a extensão inicia um servidor MCP (Model Context Protocol) local stdio. Ele expõe as ferramentas:
- `list_handoffs`: Lista todos os handoffs disponíveis no workspace.
- `read_handoff`: Lê o conteúdo em Markdown de uma sessão handoff específica.

---

## Modelo de Ameaça e Limites de Segurança

- **Isolamento de Escrita**: Todas as ferramentas de escrita e diff estão restritas estritamente ao diretório do workspace aberto.
- **Filtro de Comandos Perigosos**: Comandos destrutivos (como `rm -rf /`, `format`, `del /s`, scripts remotos via pipe) são bloqueados automaticamente.
- **Zero Engenharia Reversa**: Não acessa, intercepta ou interfere no chat ou sessões internas do Antigravity.

---

## Desenvolvimento e Testes

```bash
# Compilar projeto
npm run build

# Executar testes unitários e de integração
npm test

# Modo de observação (Watch mode)
npm run watch

# Empacotar VSIX
npm run package
```
