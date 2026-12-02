import type { ProjectSummary } from './projectSummary';

export type ProjectLoader = () => Promise<ProjectSummary[]>;

interface Subscription {
  dispose(): void;
}

/**
 * Holds the detected Flutter projects and the one the user works on.
 * Free of `vscode` imports so it can be unit tested.
 */
export class ProjectStore {
  private projectList: readonly ProjectSummary[] = [];
  private activeProjectId: string | undefined;
  private loadingState = false;
  private pending: Promise<void> | undefined;
  private queued: Promise<void> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly loader: ProjectLoader,
    preferredActiveId?: string,
  ) {
    this.activeProjectId = preferredActiveId;
  }

  get projects(): readonly ProjectSummary[] {
    return this.projectList;
  }

  get loading(): boolean {
    return this.loadingState;
  }

  get activeId(): string | undefined {
    return this.activeProjectId;
  }

  get active(): ProjectSummary | undefined {
    return this.projectList.find((p) => p.id === this.activeProjectId);
  }

  onDidChange(listener: () => void): Subscription {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  /**
   * Reloads projects. A call made while a load is running queues exactly one
   * follow-up load, so the result always reflects the file system as it was
   * when the call was made; further concurrent calls share that follow-up.
   */
  refresh(): Promise<void> {
    if (this.pending) {
      this.queued ??= this.pending
        .catch(() => undefined)
        .then(() => {
          this.queued = undefined;
          return this.refresh();
        });
      return this.queued;
    }
    this.pending = this.load().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  /** Selects a project; ignores ids that are not detected projects. */
  select(projectId: string): boolean {
    if (!this.projectList.some((p) => p.id === projectId)) {
      return false;
    }
    if (this.activeProjectId !== projectId) {
      this.activeProjectId = projectId;
      this.emit();
    }
    return true;
  }

  private async load(): Promise<void> {
    this.loadingState = true;
    this.emit();
    try {
      this.projectList = await this.loader();
      if (!this.projectList.some((p) => p.id === this.activeProjectId)) {
        this.activeProjectId = this.projectList[0]?.id;
      }
    } finally {
      this.loadingState = false;
      this.emit();
    }
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
