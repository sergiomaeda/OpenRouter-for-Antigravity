import * as vscode from 'vscode';

const SECRET_KEY = 'modelRelay.openRouterApiKey';

export class SecretStorageManager {
  private static instance: SecretStorageManager;
  private secretStorage: vscode.SecretStorage;
  private _onApiKeyChanged = new vscode.EventEmitter<string | undefined>();
  public readonly onApiKeyChanged = this._onApiKeyChanged.event;

  private constructor(secretStorage: vscode.SecretStorage) {
    this.secretStorage = secretStorage;
    this.secretStorage.onDidChange((e) => {
      if (e.key === SECRET_KEY) {
        this.getApiKey().then((key) => this._onApiKeyChanged.fire(key));
      }
    });
  }

  public static init(secretStorage: vscode.SecretStorage): SecretStorageManager {
    if (!SecretStorageManager.instance) {
      SecretStorageManager.instance = new SecretStorageManager(secretStorage);
    }
    return SecretStorageManager.instance;
  }

  public static getInstance(): SecretStorageManager {
    if (!SecretStorageManager.instance) {
      throw new Error('SecretStorageManager not initialized. Call init first.');
    }
    return SecretStorageManager.instance;
  }

  public async getApiKey(): Promise<string | undefined> {
    return await this.secretStorage.get(SECRET_KEY);
  }

  public async setApiKey(apiKey: string): Promise<void> {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      await this.clearApiKey();
      return;
    }
    await this.secretStorage.store(SECRET_KEY, trimmed);
    this._onApiKeyChanged.fire(trimmed);
  }

  public async clearApiKey(): Promise<void> {
    await this.secretStorage.delete(SECRET_KEY);
    this._onApiKeyChanged.fire(undefined);
  }

  public async hasApiKey(): Promise<boolean> {
    const key = await this.getApiKey();
    return !!key && key.length > 0;
  }
}
