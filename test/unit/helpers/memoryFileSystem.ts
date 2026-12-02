import type { FileSystemPort } from '../../../src/core/filesystem/fileSystemPort';

/** In-memory FileSystemPort for tests. Can be told to fail on a given path. */
export class MemoryFileSystem implements FileSystemPort {
  readonly files = new Map<string, string>();
  readonly directories = new Set<string>();
  failOnWrite: string | undefined;

  constructor(files: Record<string, string> = {}, directories: string[] = []) {
    for (const [path, content] of Object.entries(files)) {
      this.files.set(path, content);
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) {
        this.directories.add(parts.slice(0, i).join('/'));
      }
    }
    directories.forEach((d) => this.directories.add(d));
  }

  async readText(path: string): Promise<string | undefined> {
    return this.files.get(path);
  }

  async writeText(path: string, content: string): Promise<void> {
    if (path === this.failOnWrite) {
      throw new Error(`disk full: ${path}`);
    }
    this.files.set(path, content);
  }

  async stat(path: string): Promise<'file' | 'directory' | undefined> {
    if (this.files.has(path)) {
      return 'file';
    }
    return this.directories.has(path) ? 'directory' : undefined;
  }

  async createDirectory(path: string): Promise<void> {
    this.directories.add(path);
  }

  async delete(path: string): Promise<void> {
    if (this.files.delete(path)) {
      return;
    }
    const hasChildren = [...this.files.keys(), ...this.directories].some((p) => p.startsWith(`${path}/`));
    if (hasChildren) {
      throw new Error('ENOTEMPTY');
    }
    this.directories.delete(path);
  }
}
