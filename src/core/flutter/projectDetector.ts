import * as vscode from 'vscode';
import { compareProjects, projectLabel, summarizeProject, type ProjectSummary } from './projectSummary';

/** Folders that may contain pubspec.yaml copies that are not user projects. */
const EXCLUDE_GLOB =
  '{**/build/**,**/.dart_tool/**,**/.symlinks/**,**/ephemeral/**,**/node_modules/**,**/.fvm/**,**/.pub-cache/**}';
const MAX_PUBSPECS = 100;

export const ARCHITECTURE_CONFIG_SEGMENTS = ['.flutter_architect', 'config.json'] as const;

async function isDirectory(uri: vscode.Uri): Promise<boolean> {
  try {
    return (await vscode.workspace.fs.stat(uri)).type === vscode.FileType.Directory;
  } catch {
    return false;
  }
}

async function listFeatures(root: vscode.Uri): Promise<string[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(root, 'lib', 'features'));
    return entries
      .filter(([, type]) => type === vscode.FileType.Directory)
      .map(([name]) => name)
      .sort();
  } catch {
    return [];
  }
}

async function readOptionalText(uri: vscode.Uri): Promise<string | undefined> {
  try {
    return new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(uri));
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
      return undefined;
    }
    throw error;
  }
}

async function readProject(pubspecUri: vscode.Uri, multiRoot: boolean): Promise<ProjectSummary | undefined> {
  const root = vscode.Uri.joinPath(pubspecUri, '..');
  const folder = vscode.workspace.getWorkspaceFolder(pubspecUri);
  const folderName = root.path.split('/').filter(Boolean).pop() ?? root.path;
  const label = folder ? projectLabel(folder.name, folder.uri.path, root.path, multiRoot) : root.fsPath;

  const bytes = await vscode.workspace.fs.readFile(pubspecUri);
  const configContent = await readOptionalText(vscode.Uri.joinPath(root, ...ARCHITECTURE_CONFIG_SEGMENTS));
  return summarizeProject({
    id: root.toString(),
    label,
    folderName,
    pubspecContent: new TextDecoder('utf-8').decode(bytes),
    ...(configContent !== undefined && { configContent }),
    hasLibFolder: await isDirectory(vscode.Uri.joinPath(root, 'lib')),
    features: await listFeatures(root),
  });
}

/** Finds every Flutter project in the open workspace folders. Read-only. */
export async function detectFlutterProjects(
  onReadError: (pubspec: vscode.Uri, error: unknown) => void,
  token?: vscode.CancellationToken,
): Promise<ProjectSummary[]> {
  if (!vscode.workspace.workspaceFolders?.length) {
    return [];
  }
  const multiRoot = vscode.workspace.workspaceFolders.length > 1;
  const pubspecs = await vscode.workspace.findFiles('**/pubspec.yaml', EXCLUDE_GLOB, MAX_PUBSPECS, token);
  const results = await Promise.allSettled(pubspecs.map((uri) => readProject(uri, multiRoot)));
  const projects: ProjectSummary[] = [];
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      onReadError(pubspecs[index] as vscode.Uri, result.reason);
    } else if (result.value) {
      projects.push(result.value);
    }
  });
  return projects.sort(compareProjects);
}
