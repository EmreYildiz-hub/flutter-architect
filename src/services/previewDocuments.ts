import * as vscode from 'vscode';

export const PREVIEW_SCHEME = 'flutter-architect-preview';

/** Read-only virtual documents that hold generated content for diff previews. */
export class PreviewDocumentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly documents = new Map<string, string>();
  private readonly changeEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changeEmitter.event;

  /** Stores content and returns the URI that shows it. */
  set(relativePath: string, content: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: PREVIEW_SCHEME, path: `/${relativePath}` });
    this.documents.set(uri.toString(), content);
    this.changeEmitter.fire(uri);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.documents.get(uri.toString()) ?? '';
  }

  dispose(): void {
    this.documents.clear();
    this.changeEmitter.dispose();
  }
}
