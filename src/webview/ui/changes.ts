/** Shared review components: file list, existing-file approvals, packages and results. */
import type { PackageStatus } from '../../core/package_manager/packageRequirements';
import type { GenerationResult, ManualStepId, PreviewChange } from '../protocol';
import { button, checkbox, h, runtime, t } from './runtime';

export interface ReviewState {
  accepted: string[];
  installPackages: boolean;
  showAllFiles: boolean;
}

export type ReviewUpdate = (patch: Partial<ReviewState>) => void;

const COLLAPSED_FILE_COUNT = 12;

/** Existing files that are pre-selected: untouched templates and intended updates. */
export function initialAccepted(changes: readonly PreviewChange[]): string[] {
  return changes.filter((c) => c.templateFile || c.intendedModification).map((c) => c.path);
}

function statusBadge(change: PreviewChange): HTMLElement {
  const cls = change.status === 'create' ? 'badge--ok' : change.status === 'blocked' ? 'badge--error' : 'badge--muted';
  return h('span', { class: `badge ${cls}`, text: t(`wizard.status.${change.status}`) });
}

export function renderConflicts(
  changes: readonly PreviewChange[],
  review: ReviewState,
  update: ReviewUpdate,
  onDiff: (path: string) => void,
): HTMLElement | null {
  const conflicts = changes.filter((c) => c.status === 'conflict');
  if (conflicts.length === 0) {
    return null;
  }
  return h('section', { class: 'card' }, [
    h('h2', { text: t('wizard.conflicts.title') }),
    h('p', { class: 'muted', text: t('wizard.conflicts.note') }),
    h(
      'ul',
      { class: 'plain-list' },
      conflicts.map((change) => {
        const id = `conflict-${change.path.replace(/[^a-z0-9]/gi, '-')}`;
        return h('li', { class: 'file-row' }, [
          checkbox(id, review.accepted.includes(change.path), (checked) =>
            update({
              accepted: checked ? [...review.accepted, change.path] : review.accepted.filter((p) => p !== change.path),
            }),
          ),
          h('label', { attrs: { for: id } }, [h('code', { text: change.path })]),
          change.templateFile ? h('span', { class: 'badge badge--muted', text: t('wizard.conflicts.template') }) : null,
          change.intendedModification
            ? h('span', { class: 'badge badge--muted', text: t('generator.conflicts.update') })
            : null,
          h('button', { class: 'link', text: t('wizard.viewDiff'), attrs: { type: 'button' }, onClick: () => onDiff(change.path) }),
        ]);
      }),
    ),
  ]);
}

export function renderFiles(
  changes: readonly PreviewChange[],
  review: ReviewState,
  update: ReviewUpdate,
  onView: (path: string) => void,
): HTMLElement {
  const count = (status: PreviewChange['status']) => changes.filter((c) => c.status === status).length;
  const visible = changes.filter((c) => c.status !== 'conflict');
  const shown = review.showAllFiles ? visible : visible.slice(0, COLLAPSED_FILE_COUNT);
  return h('section', { class: 'card' }, [
    h('h2', { text: t('wizard.files.title') }),
    h('p', {
      class: 'muted',
      text: t('wizard.files.counts', { create: count('create'), conflict: count('conflict'), unchanged: count('unchanged') }),
    }),
    count('blocked') > 0 ? h('p', { class: 'alert', text: t('wizard.blockedNote') }) : null,
    h(
      'ul',
      { class: 'plain-list files' },
      shown.map((change) =>
        h('li', { class: 'file-row' }, [
          h('code', { text: `${change.path}${change.kind === 'directory' ? '/' : ''}` }),
          statusBadge(change),
          change.kind === 'file' && change.status === 'create'
            ? h('button', { class: 'link', text: t('wizard.viewFile'), attrs: { type: 'button' }, onClick: () => onView(change.path) })
            : null,
        ]),
      ),
    ),
    visible.length > shown.length
      ? h('button', {
          class: 'link',
          text: t('wizard.showAll', { count: visible.length }),
          attrs: { type: 'button' },
          onClick: () => update({ showAllFiles: true }),
        })
      : null,
  ]);
}

export function renderPackages(packages: readonly PackageStatus[], review: ReviewState, update: ReviewUpdate): HTMLElement {
  const missing = packages.filter((p) => !p.installed);
  return h('section', { class: 'card' }, [
    h('h2', { text: t('wizard.packages.title') }),
    packages.length === 0
      ? h('p', { class: 'muted', text: t('wizard.packages.none') })
      : h(
          'div',
          { class: 'chips' },
          packages.map((p) =>
            h('code', {
              class: `chip${p.installed ? ' chip--muted' : ''}`,
              text: `${p.name}${p.dev ? ' (dev)' : ''}`,
              attrs: p.installed ? { title: t('wizard.packages.installed') } : {},
            }),
          ),
        ),
    missing.length > 0
      ? h('div', { class: 'field field--inline spaced' }, [
          checkbox('install-packages', review.installPackages, (checked) => update({ installPackages: checked })),
          h('label', { attrs: { for: 'install-packages' } }, [
            h('span', { text: t('wizard.packages.install') }),
            h('span', { class: 'muted block', text: t('wizard.packages.note') }),
          ]),
        ])
      : null,
  ]);
}

export function renderManualSteps(steps: readonly ManualStepId[]): HTMLElement | null {
  const relevant = steps.filter((s) => s !== 'runBuildRunner');
  if (relevant.length === 0) {
    return null;
  }
  return h('div', { class: 'notes' }, relevant.map((s) => h('p', { class: 'note', text: t(`generator.manual.${s}`) })));
}

export function renderSnippets(snippets: readonly string[]): HTMLElement | null {
  if (snippets.length === 0) {
    return null;
  }
  return h('section', { class: 'card' }, [
    h('h2', { text: t('generator.snippets.title') }),
    h('p', { class: 'muted', text: t('generator.snippets.note') }),
    h('pre', { class: 'snippet', text: snippets.join('\n') }),
  ]);
}

export interface ResultActions {
  readonly loading: boolean;
  readonly undoneKept: number | undefined;
  readonly onUndo: () => void;
  readonly onBuildRunner: () => void;
  readonly onDone: () => void;
}

export function renderResult(title: string, result: GenerationResult, actions: ResultActions): HTMLElement {
  const packages = result.packages;
  const lines: (HTMLElement | null)[] = [
    h('p', { text: t('wizard.result.written', { count: result.written.length }) }),
    h('p', { class: 'muted', text: t('wizard.result.skipped', { count: result.skipped.length }) }),
    h('p', {
      class: result.formatted === 'failed' ? 'alert' : 'muted',
      text: t(
        result.formatted === 'formatted'
          ? 'wizard.result.formatted'
          : result.formatted === 'failed'
            ? 'wizard.result.formatFailed'
            : 'wizard.result.formatSkipped',
      ),
    }),
  ];
  if (packages.state === 'installed') {
    lines.push(h('p', { text: t('wizard.result.packagesInstalled', { packages: packages.added.join(', ') }) }));
  } else if (packages.state === 'not_requested') {
    lines.push(h('p', { class: 'note', text: t('wizard.result.packagesNotRequested', { packages: packages.added.join(', ') }) }));
  } else if (packages.state === 'failed') {
    lines.push(h('pre', { class: 'alert', text: t('wizard.result.packagesFailed', { message: packages.message ?? '' }) }));
  }
  if (result.codeGeneration) {
    lines.push(h('p', { class: 'note', text: t('wizard.result.codeGeneration') }));
  }
  lines.push(renderManualSteps(result.manualSteps), renderSnippets(result.snippets));
  if (actions.undoneKept !== undefined) {
    lines.push(h('p', { class: 'note', text: t('wizard.undone') }));
    if (actions.undoneKept > 0) {
      lines.push(h('p', { class: 'alert', text: t('wizard.undoneKept', { count: actions.undoneKept }) }));
    }
  }
  const canUndo = runtime.state?.canUndo === true && actions.undoneKept === undefined;
  return h('section', { class: 'card' }, [
    h('h2', { text: title }),
    ...lines,
    h('div', { class: 'card__actions' }, [
      result.codeGeneration && packages.state !== 'failed' ? button(t('wizard.buildRunner'), actions.onBuildRunner) : null,
      canUndo ? button(t('wizard.undo'), actions.onUndo, 'secondary', actions.loading) : null,
      button(t('wizard.done'), actions.onDone, 'secondary'),
    ]),
  ]);
}
