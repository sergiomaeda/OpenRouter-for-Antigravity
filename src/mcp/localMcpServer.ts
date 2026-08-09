import * as fs from 'fs';
import { HandoffExporter } from '../handoff/handoffExporter';

export class LocalMcpServer {
  private isRunning = false;

  constructor(private workspaceRootProvider: () => string | undefined) {}

  public startStdioServer(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    process.stdin.on('data', (data) => {
      try {
        const lines = data.toString().split('\n');
        for (const line of lines) {
          if (!line.trim()) continue;
          const req = JSON.parse(line);
          this.handleJsonRpcRequest(req);
        }
      } catch (err: any) {
        this.sendError(null, -32700, `Parse error: ${err.message}`);
      }
    });
  }

  private handleJsonRpcRequest(req: any): void {
    const { id, method, params } = req;

    if (method === 'initialize') {
      this.sendResult(id, {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: 'model-relay-mcp-server',
          version: '0.1.0',
        },
      });
      return;
    }

    if (method === 'tools/list') {
      this.sendResult(id, {
        tools: [
          {
            name: 'list_handoffs',
            description: 'Lista todos os handoffs de sessão disponíveis no workspace.',
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'read_handoff',
            description: 'Lê a síntese em Markdown de uma sessão handoff específica pelo ID.',
            inputSchema: {
              type: 'object',
              properties: {
                sessionId: { type: 'string', description: 'ID da sessão handoff' },
              },
              required: ['sessionId'],
            },
          },
        ],
      });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};
      const root = this.workspaceRootProvider();

      if (toolName === 'list_handoffs') {
        const handoffs = HandoffExporter.listHandoffs(root);
        this.sendResult(id, {
          content: [
            {
              type: 'text',
              text: JSON.stringify(handoffs, null, 2),
            },
          ],
        });
        return;
      }

      if (toolName === 'read_handoff') {
        const sessionId = args.sessionId;
        const handoffs = HandoffExporter.listHandoffs(root);
        const item = handoffs.find((h) => h.id === sessionId);
        if (!item || !fs.existsSync(item.mdPath)) {
          this.sendError(id, -32602, `Handoff de sessão não encontrado: ${sessionId}`);
          return;
        }
        const text = fs.readFileSync(item.mdPath, 'utf-8');
        this.sendResult(id, {
          content: [
            {
              type: 'text',
              text,
            },
          ],
        });
        return;
      }

      this.sendError(id, -32601, `Ferramenta MCP desconhecida: ${toolName}`);
      return;
    }

    this.sendError(id, -32601, `Método MCP não suportado: ${method}`);
  }

  private sendResult(id: any, result: any): void {
    const msg = JSON.stringify({ jsonrpc: '2.0', id, result });
    process.stdout.write(msg + '\n');
  }

  private sendError(id: any, code: number, message: string): void {
    const msg = JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });
    process.stdout.write(msg + '\n');
  }
}
