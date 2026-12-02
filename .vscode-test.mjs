import { defineConfig } from '@vscode/test-cli';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default defineConfig({
  files: 'out/test/integration/**/*.test.js',
  workspaceFolder: './test/fixtures/flutter_app',
  version: 'stable',
  // VS Code's IPC socket path must stay under ~103 characters, so the user data
  // directory lives in the OS temp folder instead of deep inside the project.
  launchArgs: ['--user-data-dir', join(tmpdir(), 'flutter-architect-test-data'), '--disable-extensions'],
  mocha: {
    ui: 'bdd',
    timeout: 20000,
  },
});
