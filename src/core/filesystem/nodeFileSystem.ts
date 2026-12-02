import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { assertSafeRelativePath } from '../validation/pathValidation';
import type { FileSystemPort } from './fileSystemPort';

/** FileSystemPort over node:fs, rooted at a directory. */
export class NodeFileSystem implements FileSystemPort {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolve(relativePath: string): string {
    assertSafeRelativePath(relativePath);
    const absolute = path.resolve(this.root, ...relativePath.split('/'));
    const relative = path.relative(this.root, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Path escapes the project root: ${relativePath}`);
    }
    return absolute;
  }

  async readText(relativePath: string): Promise<string | undefined> {
    try {
      return await fsp.readFile(this.resolve(relativePath), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw error;
    }
  }

  async writeText(relativePath: string, content: string): Promise<void> {
    await fsp.writeFile(this.resolve(relativePath), content, 'utf8');
  }

  async stat(relativePath: string): Promise<'file' | 'directory' | undefined> {
    try {
      const stats = await fsp.stat(this.resolve(relativePath));
      return stats.isDirectory() ? 'directory' : 'file';
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw error;
    }
  }

  async createDirectory(relativePath: string): Promise<void> {
    await fsp.mkdir(this.resolve(relativePath));
  }

  async delete(relativePath: string): Promise<void> {
    const target = this.resolve(relativePath);
    const stats = await fsp.stat(target);
    if (stats.isDirectory()) {
      await fsp.rmdir(target);
    } else {
      await fsp.unlink(target);
    }
  }
}
