import { mkdir, readFile, writeFile, access, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { config } from '../config';

/** 对象存储抽象。本地用文件系统；生产换 MinIO/S3（@aws-sdk/client-s3）实现同接口。 */
export interface Storage {
  put(key: string, data: Buffer | Uint8Array, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  exists(key: string): Promise<boolean>;
  /** 删除对象（不存在视为成功，不抛错） */
  delete(key: string): Promise<void>;
}

/** 内存存储：仅测试/无持久化需求时用（重启即失）。 */
export class MemoryStorage implements Storage {
  private store = new Map<string, Buffer>();
  async put(key: string, data: Buffer | Uint8Array) {
    this.store.set(key, Buffer.from(data));
  }
  async get(key: string) {
    return this.store.get(key) ?? null;
  }
  async exists(key: string) {
    return this.store.has(key);
  }
  async delete(key: string) {
    this.store.delete(key);
  }
}

/** 文件系统存储：落盘到 baseDir/<key>（key 含 '/' 自动建子目录）。本地优先持久化。 */
export class FilesystemStorage implements Storage {
  constructor(private baseDir: string) {}
  private full(key: string) {
    // key 由服务端生成（sources/<pid>/<id> 等），不含用户输入，无穿越风险
    return join(this.baseDir, key);
  }
  async put(key: string, data: Buffer | Uint8Array) {
    const p = this.full(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, Buffer.from(data));
  }
  async get(key: string) {
    try {
      return await readFile(this.full(key));
    } catch {
      return null;
    }
  }
  async exists(key: string) {
    try {
      await access(this.full(key));
      return true;
    } catch {
      return false;
    }
  }
  async delete(key: string) {
    try {
      await unlink(this.full(key));
    } catch {
      /* 不存在即视为已删除 */
    }
  }
}

/** 默认走文件系统持久化（目录见 config.filesDir）。 */
export const storage: Storage = new FilesystemStorage(config.filesDir);
