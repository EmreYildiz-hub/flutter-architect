import { spawn } from 'node:child_process';

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly cwd: string;
  readonly signal?: AbortSignal;
  readonly onOutput?: (chunk: string) => void;
}

/**
 * Runs a command without a shell where possible. On Windows, `.bat`/`.cmd`
 * launchers (flutter.bat) require a shell; arguments are then quoted.
 */
export function runProcess(command: string, args: readonly string[], options: RunOptions): Promise<ProcessResult> {
  const needsShell = process.platform === 'win32' && /\.(bat|cmd)$/i.test(command);
  const finalArgs = needsShell ? args.map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)) : [...args];
  const finalCommand = needsShell && /\s/.test(command) ? `"${command}"` : command;

  return new Promise((resolve, reject) => {
    const child = spawn(finalCommand, finalArgs, {
      cwd: options.cwd,
      shell: needsShell,
      windowsHide: true,
      ...(options.signal && { signal: options.signal }),
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      options.onOutput?.(chunk);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
      options.onOutput?.(chunk);
    });
    child.on('error', reject);
    child.on('close', (exitCode) => resolve({ exitCode, stdout, stderr }));
  });
}
