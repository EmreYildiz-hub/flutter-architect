/** Architecture Wizard (Architecture section of the dashboard). */
import {
  CUSTOM_FOLDERS,
  DEFAULT_CHOICES,
  OPTION_KEYS,
  OPTION_VALUES,
  parseChoices,
  type ArchitectureChoices,
  type CustomFolder,
  type OptionKey,
} from '../../core/config/architectureConfig';
import type { MessageKey } from '../../localization/en';
import type { ArchitecturePreview, ArchitectureResult, HostMessage } from '../protocol';
import {
  initialAccepted,
  renderConflicts,
  renderFiles,
  renderPackages,
  renderResult as renderResultCard,
} from './changes';
import { button, checkbox, h, loadPersisted, persist, post, runtime, t } from './runtime';

type Phase = 'intro' | 'steps' | 'summary' | 'result';

interface WizardState {
  phase: Phase;
  step: number;
  projectId: string | undefined;
  choices: ArchitectureChoices;
  preview: ArchitecturePreview | undefined;
  loading: boolean;
  accepted: string[];
  installPackages: boolean;
  showAllFiles: boolean;
  result: ArchitectureResult | undefined;
  undoneKept: number | undefined;
}

const STEPS: readonly OptionKey[] = OPTION_KEYS;

const restored = loadPersisted<{ wizard: Partial<WizardState> }>().wizard;
const wizard: WizardState = {
  phase: restored?.phase === 'steps' ? 'steps' : 'intro',
  step: typeof restored?.step === 'number' ? Math.min(Math.max(restored.step, 0), STEPS.length - 1) : 0,
  projectId: typeof restored?.projectId === 'string' ? restored.projectId : undefined,
  choices: parseChoices(restored?.choices) ?? DEFAULT_CHOICES,
  preview: undefined,
  loading: false,
  accepted: [],
  installPackages: true,
  showAllFiles: false,
  result: undefined,
  undoneKept: undefined,
};

function save(): void {
  persist({ wizard: { phase: wizard.phase, step: wizard.step, projectId: wizard.projectId, choices: wizard.choices } });
}

function update(patch: Partial<WizardState>): void {
  Object.assign(wizard, patch);
  save();
  runtime.rerender();
}

function activeProject() {
  const state = runtime.state;
  return state?.projects.find((p) => p.id === state.activeProjectId);
}

/** Re-seeds the wizard when the user switches to another project. */
function syncProject(): void {
  const project = activeProject();
  if (!project || project.id === wizard.projectId) {
    return;
  }
  Object.assign(wizard, {
    projectId: project.id,
    choices: project.config ? parseChoices(project.config) ?? DEFAULT_CHOICES : DEFAULT_CHOICES,
    phase: 'intro',
    step: 0,
    preview: undefined,
    result: undefined,
    undoneKept: undefined,
  });
  save();
}

function optionLabel(key: OptionKey, value: string): string {
  return t(`option.${key}.${value}` as MessageKey);
}

function requestPreview(): void {
  if (!wizard.projectId) {
    return;
  }
  update({ phase: 'summary', loading: true, preview: undefined, showAllFiles: false });
  post({ type: 'wizard/preview', projectId: wizard.projectId, choices: wizard.choices });
}

export function handleWizardMessage(message: HostMessage): boolean {
  switch (message.type) {
    case 'wizard/preview':
      if (message.preview.projectId === wizard.projectId) {
        update({
          preview: message.preview,
          loading: false,
          accepted: initialAccepted(message.preview.changes),
        });
      }
      return true;
    case 'wizard/result':
      update({ phase: 'result', result: message.result, loading: false, undoneKept: undefined });
      return true;
    case 'wizard/undone':
      update({ undoneKept: message.keptFiles.length, loading: false });
      return true;
    case 'wizard/error':
    case 'wizard/idle':
      update({ loading: false });
      return true;
    default:
      return false;
  }
}

// ------------------------------------------------------------------ intro

function renderIntro(): Node[] {
  const project = activeProject();
  if (!project) {
    return [
      h('section', { class: 'card empty' }, [
        h('p', { class: 'muted', text: t('wizard.noProject') }),
        button(t('wizard.newProject'), () => post({ type: 'createFlutterProject' })),
      ]),
    ];
  }
  return [
    h('section', { class: 'card' }, [
      h('div', { class: 'card__header' }, [
        h('h2', { text: project.name }),
        h('span', {
          class: `badge ${project.hasArchitectureConfig ? 'badge--ok' : 'badge--muted'}`,
          text: t(project.hasArchitectureConfig ? 'overview.configured' : 'overview.notConfigured'),
        }),
      ]),
      h('p', { class: 'muted', text: project.label }),
      h('p', { text: t(project.config ? 'wizard.configured' : 'wizard.intro') }),
      h('div', { class: 'card__actions' }, [
        button(t(project.config ? 'wizard.edit' : 'wizard.start'), () => update({ phase: 'steps', step: 0 })),
        button(t('wizard.newProject'), () => post({ type: 'createFlutterProject' }), 'secondary'),
      ]),
    ]),
  ];
}

// ------------------------------------------------------------------ steps

function renderStepper(): HTMLElement {
  return h(
    'ol',
    { class: 'stepper', attrs: { 'aria-label': t('wizard.step', { current: wizard.step + 1, total: STEPS.length }) } },
    STEPS.map((key, index) => {
      const item = h('li', { class: `stepper__item${index === wizard.step ? ' stepper__item--active' : ''}${index < wizard.step ? ' stepper__item--done' : ''}` }, [
        h('button', {
          class: 'stepper__button',
          text: t(`option.${key}.title` as MessageKey),
          attrs: { type: 'button' },
          onClick: () => update({ step: index }),
        }),
      ]);
      if (index === wizard.step) {
        item.setAttribute('aria-current', 'step');
      }
      return item;
    }),
  );
}

function renderOptions(key: OptionKey): HTMLElement {
  const name = `option-${key}`;
  return h(
    'div',
    { class: 'options', attrs: { role: 'radiogroup', 'aria-label': t(`option.${key}.title` as MessageKey) } },
    OPTION_VALUES[key].map((value) => {
      const id = `${name}-${value}`;
      const input = h('input', {
        attrs: { type: 'radio', name, id, value },
        onChange: () => update({ choices: { ...wizard.choices, [key]: value } }),
      });
      input.checked = wizard.choices[key] === value;
      return h('label', { class: `option${input.checked ? ' option--selected' : ''}`, attrs: { for: id } }, [
        input,
        h('span', { class: 'option__text' }, [
          h('strong', { text: optionLabel(key, value) }),
          h('span', { class: 'muted block', text: t(`option.${key}.${value}.description` as MessageKey) }),
        ]),
      ]);
    }),
  );
}

function renderCustomFolders(): HTMLElement {
  const toggle = (folder: CustomFolder, checked: boolean) => {
    const set = new Set(wizard.choices.customFolders);
    if (checked) {
      set.add(folder);
    } else {
      set.delete(folder);
    }
    update({ choices: { ...wizard.choices, customFolders: CUSTOM_FOLDERS.filter((f) => set.has(f)) } });
  };
  return h('fieldset', { class: 'folders' }, [
    h('legend', { text: t('option.customFolders.title') }),
    ...CUSTOM_FOLDERS.map((folder) => {
      const id = `folder-${folder.replace('/', '-')}`;
      return h('div', { class: 'field field--inline' }, [
        checkbox(id, wizard.choices.customFolders.includes(folder), (checked) => toggle(folder, checked)),
        h('label', { attrs: { for: id } }, [h('code', { text: `lib/${folder}/` })]),
      ]);
    }),
  ]);
}

function renderSteps(): Node[] {
  const key = STEPS[wizard.step] ?? 'architecture';
  const last = wizard.step === STEPS.length - 1;
  return [
    renderStepper(),
    h('section', { class: 'card' }, [
      h('p', { class: 'muted', text: t('wizard.step', { current: wizard.step + 1, total: STEPS.length }) }),
      h('h2', { text: t(`option.${key}.title` as MessageKey) }),
      renderOptions(key),
      key === 'architecture' && wizard.choices.architecture === 'custom' ? renderCustomFolders() : null,
      h('div', { class: 'card__actions card__actions--split' }, [
        button(
          wizard.step === 0 ? t('wizard.cancel') : t('wizard.back'),
          () => update(wizard.step === 0 ? { phase: 'intro' } : { step: wizard.step - 1 }),
          'secondary',
        ),
        button(last ? t('wizard.summary') : t('wizard.next'), () =>
          last ? requestPreview() : update({ step: wizard.step + 1 }),
        ),
      ]),
    ]),
  ];
}

// ------------------------------------------------------------------ summary

function openDiff(path: string): void {
  if (wizard.projectId) {
    post({ type: 'wizard/diff', projectId: wizard.projectId, choices: wizard.choices, path });
  }
}

function renderChoicesCard(): HTMLElement {
  return h('section', { class: 'card' }, [
    h('h2', { text: t('wizard.summary') }),
    h(
      'dl',
      { class: 'facts' },
      STEPS.flatMap((key, index) => [
        h('dt', { text: t(`option.${key}.title` as MessageKey) }),
        h('dd', {}, [
          h('button', {
            class: 'link',
            text: optionLabel(key, wizard.choices[key]),
            attrs: { type: 'button' },
            onClick: () => update({ phase: 'steps', step: index }),
          }),
        ]),
      ]),
    ),
  ]);
}

function renderNotes(preview: ArchitecturePreview): HTMLElement | null {
  const notes = [
    ...preview.warnings.map((w) => ({ text: t(`wizard.warning.${w}`), error: false })),
    ...preview.rules.map((r) => ({ text: t(`rule.${r.id}` as MessageKey), error: r.severity === 'error' })),
  ];
  if (notes.length === 0) {
    return null;
  }
  return h(
    'div',
    { class: 'notes' },
    notes.map((n) => h('p', { class: n.error ? 'alert' : 'note', text: n.text })),
  );
}

function renderConfigChanges(preview: ArchitecturePreview): HTMLElement | null {
  if (preview.configChanges.length === 0) {
    return null;
  }
  return h('section', { class: 'card' }, [
    h('h2', { text: t('wizard.configChanges.title') }),
    h(
      'ul',
      { class: 'plain-list' },
      preview.configChanges.map((change) =>
        h('li', {
          text: `${t(`option.${change.key}.title` as MessageKey)}: ${optionLabel(change.key, change.from)} → ${optionLabel(change.key, change.to)}`,
        }),
      ),
    ),
    h('p', { class: 'muted', text: t('wizard.configChanges.note') }),
  ]);
}

function renderSummary(): Node[] {
  const preview = wizard.preview;
  if (wizard.loading || !preview) {
    return [renderChoicesCard(), h('p', { class: 'muted', text: t('wizard.loading'), attrs: { role: 'status' } })];
  }
  const blocked = preview.changes.some((c) => c.status === 'blocked');
  const hasErrors = preview.rules.some((r) => r.severity === 'error');
  const projectId = wizard.projectId;
  return [
    renderChoicesCard(),
    renderNotes(preview),
    renderConfigChanges(preview),
    renderConflicts(preview.changes, wizard, update, openDiff),
    renderFiles(preview.changes, wizard, update, openDiff),
    renderPackages(preview.packages, wizard, update),
    h('div', { class: 'card__actions card__actions--split' }, [
      button(t('wizard.back'), () => update({ phase: 'steps', step: STEPS.length - 1 }), 'secondary'),
      h('div', { class: 'card__actions' }, [
        button(
          t('wizard.dryRun'),
          () => projectId && post({ type: 'wizard/dryRun', projectId, choices: wizard.choices }),
          'secondary',
        ),
        button(
          t('wizard.apply'),
          () => {
            if (!projectId) {
              return;
            }
            update({ loading: true });
            post({
              type: 'wizard/apply',
              projectId,
              choices: wizard.choices,
              acceptedConflicts: wizard.accepted,
              installPackages: wizard.installPackages,
            });
          },
          'primary',
          blocked || hasErrors,
        ),
      ]),
    ]),
  ].filter((n): n is HTMLElement => n !== null);
}

// ------------------------------------------------------------------ result

function renderResult(): Node[] {
  const result = wizard.result;
  if (!result) {
    return renderIntro();
  }
  const projectId = result.projectId;
  return [
    renderResultCard(t('wizard.result.title'), result, {
      loading: wizard.loading,
      undoneKept: wizard.undoneKept,
      onUndo: () => {
        update({ loading: true });
        post({ type: 'wizard/undo', projectId });
      },
      onBuildRunner: () => post({ type: 'wizard/buildRunner', projectId }),
      onDone: () => update({ phase: 'intro', result: undefined, undoneKept: undefined }),
    }),
  ];
}

export function renderArchitecture(): Node[] {
  syncProject();
  if (!activeProject() && wizard.phase !== 'result') {
    return renderIntro();
  }
  switch (wizard.phase) {
    case 'intro':
      return renderIntro();
    case 'steps':
      return renderSteps();
    case 'summary':
      return renderSummary();
    case 'result':
      return renderResult();
  }
}
