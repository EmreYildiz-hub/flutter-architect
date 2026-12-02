/** Features and Generators sections. */
import type { ArchitectureConfig } from '../../core/config/architectureConfig';
import { DEFAULT_MODEL_FIELDS } from '../../core/naming/fields';
import { checkName, featureNames } from '../../core/naming/naming';
import { featureClassNames, type FeatureParts, type FeatureState, type PageKind } from '../../generators/feature/featureSpec';
import type { WidgetKind } from '../../generators/standalone';
import type { MessageKey } from '../../localization/en';
import {
  GENERATOR_TABS,
  type GenerationResult,
  type GeneratorPreview,
  type GeneratorRequest,
  type GeneratorTab,
  type HostMessage,
  type Lifecycle,
  type ProjectClass,
} from '../protocol';
import {
  initialAccepted,
  renderConflicts,
  renderFiles,
  renderManualSteps,
  renderPackages,
  renderResult,
  renderSnippets,
  type ReviewState,
} from './changes';
import { button, checkbox, h, loadPersisted, persist, post, runtime, t } from './runtime';

type Owner = 'features' | 'generators' | 'templates';
type Phase = 'form' | 'review' | 'result';

interface FeatureForm {
  feature: string;
  state: FeatureState | 'default';
  fields: string;
  model: boolean;
  data: boolean;
  pages: PageKind[];
  widget: boolean;
  register: boolean;
  routes: boolean;
}

interface GeneratorForm {
  className: string;
  lifecycle: Lifecycle;
  routePath: string;
  client: 'dio' | 'http';
  storage: 'shared_preferences' | 'secure_storage' | 'both';
  target: string;
  name: string;
  fields: string;
  widgetKind: WidgetKind;
  pageKind: PageKind | 'empty';
  createModel: boolean;
  register: boolean;
}

interface GenState extends ReviewState {
  tab: GeneratorTab;
  phase: Record<Owner, Phase>;
  owner: Owner;
  featureForm: FeatureForm;
  genForm: GeneratorForm;
  request: GeneratorRequest | undefined;
  preview: GeneratorPreview | undefined;
  loading: boolean;
  result: GenerationResult | undefined;
  undoneKept: number | undefined;
  classes: { projectId: string; list: readonly ProjectClass[] } | undefined;
}

const persisted = loadPersisted<{ generators: Partial<GenState> }>().generators ?? {};
const gen: GenState = {
  tab: GENERATOR_TABS.includes(persisted.tab as GeneratorTab) ? (persisted.tab as GeneratorTab) : 'cubit',
  phase: { features: 'form', generators: 'form', templates: 'form' },
  owner: 'features',
  featureForm: {
    feature: '',
    state: 'default',
    fields: DEFAULT_MODEL_FIELDS,
    model: true,
    data: true,
    pages: ['list', 'detail'],
    widget: true,
    register: true,
    routes: true,
    ...(persisted.featureForm ?? {}),
  },
  genForm: {
    className: '',
    lifecycle: 'lazySingleton',
    routePath: '',
    client: 'dio',
    storage: 'shared_preferences',
    target: '',
    name: '',
    fields: DEFAULT_MODEL_FIELDS,
    widgetKind: 'stateless',
    pageKind: 'list',
    createModel: true,
    register: true,
    ...(persisted.genForm ?? {}),
  },
  request: undefined,
  preview: undefined,
  loading: false,
  accepted: [],
  installPackages: true,
  showAllFiles: false,
  result: undefined,
  undoneKept: undefined,
  classes: undefined,
};

function save(): void {
  persist({ generators: { tab: gen.tab, featureForm: gen.featureForm, genForm: gen.genForm } });
}

function update(patch: Partial<GenState>): void {
  Object.assign(gen, patch);
  save();
  runtime.rerender();
}

/** Updates form values without re-rendering (keeps focus while typing). */
function quiet<K extends 'featureForm' | 'genForm'>(key: K, patch: Partial<GenState[K]>): void {
  Object.assign(gen[key], patch);
  save();
}

export function selectGeneratorTab(tab: GeneratorTab): void {
  gen.tab = tab;
  gen.phase.generators = 'form';
  save();
}

function activeProject() {
  const state = runtime.state;
  return state?.projects.find((p) => p.id === state.activeProjectId);
}

function config(): ArchitectureConfig | undefined {
  return activeProject()?.config;
}

function defaultState(c: ArchitectureConfig): FeatureState {
  return c.stateManagement === 'both' ? 'cubit' : c.stateManagement;
}

function supportsRoutes(c: ArchitectureConfig): boolean {
  return c.routing === 'go_router' || c.routing === 'auto_route' || c.routing === 'navigator_1';
}

function tabTitle(tab: GeneratorTab): string {
  switch (tab) {
    case 'dependency':
      return t('capability.registerDependency.title');
    case 'routing':
      return t('capability.generateRouting.title');
    case 'network':
    case 'storage':
      return t(`generator.tab.${tab}`);
    default:
      return t(`capability.create${tab.charAt(0).toUpperCase()}${tab.slice(1)}.title` as MessageKey);
  }
}

function tabDescription(tab: GeneratorTab): string {
  switch (tab) {
    case 'dependency':
      return t('capability.registerDependency.description');
    case 'routing':
      return t('capability.generateRouting.description');
    case 'network':
    case 'storage':
      return t(`generator.tab.${tab}.description`);
    default:
      return t(`capability.create${tab.charAt(0).toUpperCase()}${tab.slice(1)}.description` as MessageKey);
  }
}

/** Requests the class list for pickers once per project. */
function ensureClasses(): readonly ProjectClass[] {
  const projectId = activeProject()?.id;
  if (projectId && gen.classes?.projectId !== projectId) {
    gen.classes = { projectId, list: [] };
    post({ type: 'generator/classes', projectId });
  }
  return gen.classes?.list ?? [];
}

function classDatalist(id: string, pagesOnly: boolean): HTMLElement {
  return h(
    'datalist',
    { attrs: { id } },
    ensureClasses()
      .filter((c) => !pagesOnly || c.page)
      .map((c) => h('option', { attrs: { value: c.name, label: c.path } })),
  );
}

function usesRegistration(c: ArchitectureConfig): boolean {
  return c.dependencyInjection === 'get_it' || c.dependencyInjection === 'get_it_injectable';
}

export function handleGeneratorMessage(message: HostMessage): boolean {
  switch (message.type) {
    case 'generator/preview':
      update({ preview: message.preview, loading: false, accepted: initialAccepted(message.preview.changes) });
      return true;
    case 'generator/classes':
      update({ classes: { projectId: message.projectId, list: message.classes } });
      return true;
    case 'generator/result':
      gen.phase[gen.owner] = 'result';
      update({ result: message.result, loading: false, undoneKept: undefined });
      return true;
    case 'wizard/undone':
      if (gen.result) {
        update({ undoneKept: message.keptFiles.length, loading: false });
      }
      return false;
    case 'wizard/error':
    case 'wizard/idle':
      update({ loading: false });
      return false;
    default:
      return false;
  }
}

// ------------------------------------------------------------------ helpers

function field(label: string, id: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('div', { class: 'field' }, [
    h('label', { text: label, attrs: { for: id } }),
    control,
    hint ? h('p', { class: 'muted', text: hint }) : null,
  ]);
}

function textInput(id: string, value: string, placeholder: string, onInput: (value: string) => void, list?: string): HTMLInputElement {
  const input = h('input', { class: 'input', attrs: { id, type: 'text', placeholder, ...(list && { list }) } });
  input.value = value;
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

function textArea(id: string, value: string, onInput: (value: string) => void): HTMLTextAreaElement {
  const area = h('textarea', { class: 'input', attrs: { id, rows: '3', spellcheck: 'false' } });
  area.value = value;
  area.addEventListener('input', () => onInput(area.value));
  return area;
}

function select<T extends string>(id: string, value: T, options: readonly { value: T; label: string }[], onChange: (value: T) => void): HTMLSelectElement {
  const el = h(
    'select',
    { class: 'select', attrs: { id }, onChange: (e) => onChange((e.target as HTMLSelectElement).value as T) },
    options.map((o) => {
      const option = h('option', { text: o.label, attrs: { value: o.value } });
      option.selected = o.value === value;
      return option;
    }),
  );
  return el;
}

function toggle(id: string, label: string, checked: boolean, onChange: (checked: boolean) => void, disabled = false): HTMLElement {
  const box = checkbox(id, checked, onChange);
  box.disabled = disabled;
  return h('div', { class: 'field field--inline' }, [box, h('label', { text: label, attrs: { for: id } })]);
}

function featureDatalist(): HTMLElement {
  return h(
    'datalist',
    { attrs: { id: 'feature-list' } },
    (activeProject()?.features ?? []).map((f) => h('option', { attrs: { value: f } })),
  );
}

function namingPreview(feature: string): string {
  if (!feature.trim() || checkName(feature)) {
    return t('generator.naming.empty');
  }
  const n = featureNames(feature);
  const c = featureClassNames(n);
  return t('generator.naming.preview', {
    folder: `lib/features/${n.feature}/`,
    classes: [c.model.className, c.serviceInterface.className, c.cubit.className, c.listPage.className].join(', '),
  });
}

function noConfig(): Node[] {
  return [
    h('section', { class: 'card empty' }, [
      h('p', { class: 'muted', text: activeProject() ? t('generator.noConfig') : t('wizard.noProject') }),
      activeProject() ? button(t('wizard.start'), () => runtime.navigate('architecture')) : null,
    ]),
  ];
}

/** Review/result screens of a generator run started by `owner`, if one is active. */
export function renderFlow(owner: Owner): Node[] | undefined {
  if (gen.owner !== owner) {
    return undefined;
  }
  if (gen.phase[owner] === 'review') {
    return renderReview(owner);
  }
  if (gen.phase[owner] === 'result') {
    return renderResultFor(owner);
  }
  return undefined;
}

export function requestPreview(owner: Owner, request: GeneratorRequest): void {
  const projectId = activeProject()?.id;
  if (!projectId) {
    return;
  }
  gen.phase[owner] = 'review';
  update({ owner, request, preview: undefined, loading: true, showAllFiles: false });
  post({ type: 'generator/preview', projectId, request });
}

// ------------------------------------------------------------------ review & result

function renderReview(owner: Owner): Node[] {
  const preview = gen.preview;
  const request = gen.request;
  const projectId = activeProject()?.id;
  const back = button(t('wizard.back'), () => {
    gen.phase[owner] = 'form';
    update({});
  }, 'secondary');
  if (gen.loading || !preview || !request || !projectId) {
    return [h('p', { class: 'muted', text: t('wizard.loading'), attrs: { role: 'status' } }), back];
  }
  const diff = (path: string) => post({ type: 'generator/diff', projectId, request, path });
  const blocked = preview.problems.length > 0 || preview.changes.some((c) => c.status === 'blocked');
  const nodes: (Node | null)[] = [
    preview.problems.length
      ? h(
          'div',
          { class: 'notes' },
          preview.problems.map((p) =>
            h('p', {
              class: 'alert',
              text: p === 'invalidFields' ? `${t('generator.problem.invalidFields')} ${preview.details.join(', ')}` : t(`generator.problem.${p}`),
            }),
          ),
        )
      : null,
    preview.featureExists ? h('p', { class: 'note', text: t('generator.featureExists') }) : null,
    renderManualSteps(preview.manualSteps),
    renderSnippets(preview.snippets),
    preview.codeGeneration ? h('p', { class: 'note', text: t('rule.codeGeneration') }) : null,
  ];
  if (preview.problems.length === 0) {
    nodes.push(
      renderConflicts(preview.changes, gen, update, diff),
      renderFiles(preview.changes, gen, update, diff),
      renderPackages(preview.packages, gen, update),
    );
  }
  nodes.push(
    h('div', { class: 'card__actions card__actions--split' }, [
      back,
      button(
        t('generator.create'),
        () => {
          update({ loading: true });
          post({ type: 'generator/apply', projectId, request, acceptedConflicts: gen.accepted, installPackages: gen.installPackages });
        },
        'primary',
        blocked || gen.loading,
      ),
    ]),
  );
  return nodes.filter((n): n is Node => n !== null);
}

function renderResultFor(owner: Owner): Node[] {
  const result = gen.result;
  if (!result) {
    gen.phase[owner] = 'form';
    return [];
  }
  return [
    renderResult(t('generator.result.title'), result, {
      loading: gen.loading,
      undoneKept: gen.undoneKept,
      onUndo: () => {
        update({ loading: true });
        post({ type: 'wizard/undo', projectId: result.projectId });
      },
      onBuildRunner: () => post({ type: 'wizard/buildRunner', projectId: result.projectId }),
      onDone: () => {
        gen.phase[owner] = 'form';
        update({ result: undefined, undoneKept: undefined });
      },
    }),
  ];
}

// ------------------------------------------------------------------ features section

function featureRequest(c: ArchitectureConfig): GeneratorRequest {
  const f = gen.featureForm;
  const parts: FeatureParts = {
    model: f.model,
    data: f.data && c.dataAccess !== 'custom',
    state: true,
    pages: f.pages,
    widget: f.widget,
    registerDependencies: f.register && usesRegistration(c),
    ...(f.routes && supportsRoutes(c) && { registerRoutes: true }),
  };
  return { kind: 'feature', feature: f.feature, state: f.state === 'default' ? defaultState(c) : f.state, fields: f.model ? f.fields : '', parts };
}

function stateOptions(c: ArchitectureConfig): { value: FeatureState | 'default'; label: string }[] {
  return [
    { value: 'default', label: t('generator.state.default', { value: t(`option.stateManagement.${defaultState(c)}` as MessageKey) }) },
    { value: 'cubit', label: 'Cubit' },
    { value: 'bloc', label: 'Bloc' },
    { value: 'none', label: t('option.stateManagement.none') },
  ];
}

export function renderFeatures(): Node[] {
  const c = config();
  if (!c) {
    return noConfig();
  }
  if (gen.owner === 'features' && gen.phase.features === 'review') {
    return renderReview('features');
  }
  if (gen.owner === 'features' && gen.phase.features === 'result') {
    return renderResultFor('features');
  }
  const f = gen.featureForm;
  const naming = h('p', { class: 'muted', attrs: { id: 'feature-naming', 'aria-live': 'polite' }, text: namingPreview(f.feature) });
  const pageToggle = (kind: PageKind) =>
    toggle(`page-${kind}`, t(`generator.page.${kind}`), f.pages.includes(kind), (checked) =>
      update({ featureForm: { ...f, pages: checked ? [...f.pages, kind] : f.pages.filter((p) => p !== kind) } }),
    );
  return [
    h('section', { class: 'card' }, [
      field(
        t('generator.feature.name'),
        'feature-name',
        textInput('feature-name', f.feature, 'products', (value) => {
          quiet('featureForm', { feature: value });
          naming.textContent = namingPreview(value);
        }),
      ),
      naming,
      field(t('option.stateManagement.title'), 'feature-state', select('feature-state', f.state, stateOptions(c), (value) => update({ featureForm: { ...f, state: value } }))),
      toggle('part-model', t('generator.part.model'), f.model, (checked) => update({ featureForm: { ...f, model: checked } })),
      f.model
        ? field(t('generator.fields'), 'feature-fields', textArea('feature-fields', f.fields, (value) => quiet('featureForm', { fields: value })), t('generator.fields.hint'))
        : null,
      toggle(
        'part-data',
        t('generator.part.data', { value: t(`option.dataAccess.${c.dataAccess}` as MessageKey) }),
        f.data && c.dataAccess !== 'custom',
        (checked) => update({ featureForm: { ...f, data: checked } }),
        c.dataAccess === 'custom',
      ),
      h('fieldset', { class: 'folders' }, [h('legend', { text: t('generator.pages') }), pageToggle('list'), pageToggle('detail'), pageToggle('form')]),
      toggle('part-widget', t('generator.part.widget'), f.widget, (checked) => update({ featureForm: { ...f, widget: checked } })),
      usesRegistration(c)
        ? toggle('part-register', t('generator.part.register'), f.register, (checked) => update({ featureForm: { ...f, register: checked } }))
        : null,
      supportsRoutes(c)
        ? toggle('part-routes', t('generator.part.routes'), f.routes, (checked) => update({ featureForm: { ...f, routes: checked } }))
        : null,
      h('div', { class: 'card__actions' }, [button(t('generator.preview'), () => requestPreview('features', featureRequest(c)))]),
    ]),
  ];
}

// ------------------------------------------------------------------ generators section

function generatorRequest(c: ArchitectureConfig): GeneratorRequest {
  const g = gen.genForm;
  const none: FeatureParts = { model: false, data: false, state: false, pages: [], widget: false, registerDependencies: g.register && usesRegistration(c) };
  switch (gen.tab) {
    case 'cubit':
    case 'bloc':
      return { kind: 'feature', feature: g.target, state: gen.tab, fields: '', parts: { ...none, state: true } };
    case 'service':
      return {
        kind: 'feature',
        feature: g.target,
        state: 'none',
        fields: g.createModel ? g.fields : '',
        parts: { ...none, model: g.createModel, data: true },
      };
    case 'model':
      return { kind: 'model', name: g.name, fields: g.fields, target: g.target };
    case 'widget':
      return { kind: 'widget', name: g.name, widgetKind: g.widgetKind, fields: g.widgetKind === 'custom' ? g.fields : '', target: g.target };
    case 'dependency':
      return { kind: 'dependency', className: g.className.trim(), lifecycle: g.lifecycle };
    case 'routing':
      return { kind: 'route', className: g.className.trim(), routePath: g.routePath.trim() };
    case 'network':
      return { kind: 'network', client: g.client };
    case 'storage':
      return { kind: 'storage', storage: g.storage };
    case 'page':
      return g.pageKind === 'empty'
        ? { kind: 'page', name: g.name, target: g.target }
        : {
            kind: 'feature',
            feature: g.target,
            state: defaultState(c),
            fields: g.fields,
            parts: { ...none, pages: [g.pageKind] },
          };
  }
}

function generatorForm(c: ArchitectureConfig): Node[] {
  const g = gen.genForm;
  const target = (optional: boolean) =>
    field(
      t(optional ? 'generator.target.optional' : 'generator.target.feature'),
      'gen-target',
      textInput('gen-target', g.target, optional ? t('generator.target.shared') : 'products', (value) => quiet('genForm', { target: value }), 'feature-list'),
    );
  const name = (placeholder: string) => field(t('generator.name'), 'gen-name', textInput('gen-name', g.name, placeholder, (value) => quiet('genForm', { name: value })));
  const fields = (labelKey: MessageKey, hintKey: MessageKey) =>
    field(t(labelKey), 'gen-fields', textArea('gen-fields', g.fields, (value) => quiet('genForm', { fields: value })), t(hintKey));
  const register = usesRegistration(c)
    ? toggle('gen-register', t('generator.part.register'), g.register, (checked) => update({ genForm: { ...g, register: checked } }))
    : null;

  switch (gen.tab) {
    case 'cubit':
    case 'bloc':
      return [target(false), h('p', { class: 'muted', text: t('generator.state.hint') }), register].filter((n): n is HTMLElement => n !== null);
    case 'service':
      return [
        target(false),
        toggle('gen-create-model', t('generator.service.createModel'), g.createModel, (checked) => update({ genForm: { ...g, createModel: checked } })),
        g.createModel ? fields('generator.fields', 'generator.fields.hint') : null,
        register,
      ].filter((n): n is HTMLElement => n !== null);
    case 'model':
      return [name('ProductImage'), fields('generator.fields', 'generator.fields.hint'), target(true)];
    case 'widget':
      return [
        name('PriceBadge'),
        field(
          t('generator.widget.kind'),
          'gen-widget-kind',
          select('gen-widget-kind', g.widgetKind, (['stateless', 'stateful', 'custom'] as const).map((k) => ({ value: k, label: t(`generator.widget.${k}`) })), (value) =>
            update({ genForm: { ...g, widgetKind: value } }),
          ),
        ),
        g.widgetKind === 'custom' ? fields('generator.widget.props', 'generator.widget.propsHint') : null,
        target(true),
      ].filter((n): n is HTMLElement => n !== null);
    case 'dependency':
      return [
        field(
          t('generator.class'),
          'gen-class',
          textInput('gen-class', g.className, 'ProductService', (value) => quiet('genForm', { className: value }), 'class-list'),
          t('generator.dependency.hint'),
        ),
        classDatalist('class-list', false),
        field(
          t('generator.lifecycle'),
          'gen-lifecycle',
          select('gen-lifecycle', g.lifecycle, (['lazySingleton', 'singleton', 'factory'] as const).map((k) => ({ value: k, label: t(`generator.lifecycle.${k}`) })), (value) =>
            update({ genForm: { ...g, lifecycle: value } }),
          ),
        ),
      ];
    case 'routing':
      return [
        field(t('generator.pageClass'), 'gen-class', textInput('gen-class', g.className, 'ProductsPage', (value) => quiet('genForm', { className: value }), 'page-list')),
        classDatalist('page-list', true),
        field(t('generator.routePath'), 'gen-route-path', textInput('gen-route-path', g.routePath, '/products', (value) => quiet('genForm', { routePath: value })), t('generator.routePath.hint')),
        c.routing === 'none' || c.routing === 'navigator_2' ? h('p', { class: 'note', text: t(`generator.manual.${c.routing === 'none' ? 'routingNone' : 'routingManual'}`) }) : null,
      ].filter((n): n is HTMLElement => n !== null);
    case 'network':
      return [
        h('p', { class: 'muted', text: t('generator.current', { value: t(`option.network.${c.network}`) }) }),
        field(
          t('option.network.title'),
          'gen-client',
          select('gen-client', g.client, (['dio', 'http'] as const).map((k) => ({ value: k, label: t(`option.network.${k}`) })), (value) => update({ genForm: { ...g, client: value } })),
        ),
      ];
    case 'storage':
      return [
        h('p', { class: 'muted', text: t('generator.current', { value: t(`option.storage.${c.storage}`) }) }),
        field(
          t('option.storage.title'),
          'gen-storage',
          select('gen-storage', g.storage, (['shared_preferences', 'secure_storage', 'both'] as const).map((k) => ({ value: k, label: t(`option.storage.${k}`) })), (value) =>
            update({ genForm: { ...g, storage: value } }),
          ),
        ),
      ];
    case 'page':
      return [
        field(
          t('generator.page.kind'),
          'gen-page-kind',
          select('gen-page-kind', g.pageKind, (['list', 'detail', 'form', 'empty'] as const).map((k) => ({ value: k, label: t(`generator.page.${k}`) })), (value) =>
            update({ genForm: { ...g, pageKind: value } }),
          ),
        ),
        target(false),
        g.pageKind === 'empty' ? name('Settings') : fields('generator.fields', 'generator.page.fieldsHint'),
      ];
  }
}

export function renderGenerators(): Node[] {
  const c = config();
  if (!c) {
    return noConfig();
  }
  if (gen.owner === 'generators' && gen.phase.generators === 'review') {
    return renderReview('generators');
  }
  if (gen.owner === 'generators' && gen.phase.generators === 'result') {
    return renderResultFor('generators');
  }
  const tabs = h(
    'div',
    { class: 'tabs', attrs: { role: 'tablist' } },
    GENERATOR_TABS.map((tab) => {
      const el = h('button', {
        class: `tab${tab === gen.tab ? ' tab--active' : ''}`,
        text: tabTitle(tab),
        attrs: { type: 'button', role: 'tab', 'aria-selected': String(tab === gen.tab) },
        onClick: () => update({ tab }),
      });
      return el;
    }),
  );
  const description = tabDescription(gen.tab);
  return [
    tabs,
    h('section', { class: 'card', attrs: { role: 'tabpanel' } }, [
      h('p', { class: 'muted', text: description }),
      featureDatalist(),
      ...generatorForm(c),
      h('div', { class: 'card__actions' }, [button(t('generator.preview'), () => requestPreview('generators', generatorRequest(c)))]),
    ]),
  ];
}
