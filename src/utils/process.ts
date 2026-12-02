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
    child.on('close', (exitCode) => {
      // cmd.exe reports a missing .bat/.cmd as a normal failure; surface it like spawn's ENOENT
      // so callers can show "Flutter SDK not found" on Windows too.
      if (needsShell && exitCode !== 0 && isWindowsCommandNotFound(stderr)) {
        reject(Object.assign(new Error(`${command} not found`), { code: 'ENOENT' }));
        return;
      }
      resolve({ exitCode, stdout, stderr });
    });
  });
}

/** cmd.exe's "is not recognized as an internal or external command" message (English, French, German, Turkish). */
export function isWindowsCommandNotFound(stderr: string): boolean {
  return /is not recognized as an internal or external command|n'est pas reconnu en tant que commande|wird nicht als interner oder externer Befehl|iç ya da dış komut/i.test(stderr);
}
