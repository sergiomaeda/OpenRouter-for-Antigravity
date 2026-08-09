export const workspace = {
  workspaceFolders: [
    {
      uri: {
        fsPath: process.cwd(),
      },
    },
  ],
  getConfiguration: () => ({
    get: (key: string, defaultValue: any) => defaultValue,
    update: jest.fn(),
  }),
  asRelativePath: (pathStr: string) => pathStr,
};

export const window = {
  activeTextEditor: undefined,
  showInformationMessage: jest.fn(),
  showWarningMessage: jest.fn(),
  showErrorMessage: jest.fn(),
  showInputBox: jest.fn(),
  registerWebviewViewProvider: jest.fn(),
};

export const commands = {
  registerCommand: jest.fn(),
  executeCommand: jest.fn(),
};

export const Uri = {
  file: (pathStr: string) => ({ fsPath: pathStr, path: pathStr, scheme: 'file' }),
};

export class EventEmitter {
  private listeners: Function[] = [];
  public event = (listener: Function) => {
    this.listeners.push(listener);
    return { dispose: () => {} };
  };
  public fire(data?: any) {
    this.listeners.forEach((l) => l(data));
  }
}

export const ConfigurationTarget = {
  Global: 1,
  Workspace: 2,
  WorkspaceFolder: 3,
};
