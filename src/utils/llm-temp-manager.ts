import type { App } from 'obsidian';

export class LlmTempManager {
  private app: App;
  private baseDir: string;
  private ttlMs: number;

  constructor(app: App, pluginId: string, vaultId: string, ttlMs: number = 7 * 24 * 60 * 60 * 1000) {
    this.app = app;
    const safePluginId = pluginId || 'obsidian-pdf-metadata';
    const configDir = (this.app.vault as typeof this.app.vault & { configDir?: string }).configDir || '.obsidian';
    this.baseDir = `${configDir}/plugins/${safePluginId}/llm-temp/${vaultId}`;
    this.ttlMs = ttlMs;
  }

  async writeJson(fileName: string, payload: unknown): Promise<void> {
    await this.ensureDirectoryExists(this.baseDir);
    await this.app.vault.adapter.write(
      `${this.baseDir}/${fileName}`,
      JSON.stringify(payload, null, 2)
    );
  }

  async writeDataUrl(fileName: string, dataUrl: string): Promise<void> {
    const matched = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!matched) {
      throw new Error('无效的 data URL，无法写入调试文件');
    }

    await this.ensureDirectoryExists(this.baseDir);
    const adapter = this.app.vault.adapter as {
      writeBinary?: (path: string, data: ArrayBuffer) => Promise<void>;
    };

    if (typeof adapter.writeBinary !== 'function') {
      throw new Error('当前 Vault adapter 不支持二进制写入');
    }

    const bytes = this.decodeBase64(matched[2]);
    const binary = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    await adapter.writeBinary(`${this.baseDir}/${fileName}`, binary);
  }

  async cleanupExpired(): Promise<number> {
    const exists = await this.app.vault.adapter.exists(this.baseDir);
    if (!exists) return 0;

    const listing = await this.app.vault.adapter.list(this.baseDir);
    const now = Date.now();
    let removed = 0;

    for (const filePath of listing.files) {
      const stat = await this.app.vault.adapter.stat(filePath);
      if (!stat) continue;
      if (now - stat.mtime <= this.ttlMs) continue;
      await this.app.vault.adapter.remove(filePath);
      removed += 1;
    }

    return removed;
  }

  private async ensureDirectoryExists(dirPath: string): Promise<void> {
    const normalized = dirPath.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!normalized) return;

    const segments = normalized.split('/').filter(Boolean);
    let current = '';

    for (const segment of segments) {
      current = current ? `${current}/${segment}` : segment;
      const exists = await this.app.vault.adapter.exists(current);
      if (!exists) {
        await this.app.vault.createFolder(current);
      }
    }
  }

  private decodeBase64(base64: string): Uint8Array {
    if (typeof Buffer !== 'undefined') {
      return Uint8Array.from(Buffer.from(base64, 'base64'));
    }

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
}
