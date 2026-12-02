/**
 * Minimal file system abstraction. Paths are always relative to a project root
 * and "/"-separated; adapters resolve them for the platform.
 */
export interface FileSystemPort {
  /** Returns the file content, or undefined when the file does not exist. */
  readText(relativePath: string): Promise<string | undefined>;
  writeText(relativePath: string, content: string): Promise<void>;
  /** 'file' | 'directory' | undefined (missing). */
  stat(relativePath: string): Promise<'file' | 'directory' | undefined>;
  createDirectory(relativePath: string): Promise<void>;
  /** Deletes a file or an empty directory. */
  delete(relativePath: string): Promise<void>;
}
