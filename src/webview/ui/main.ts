/**
 * Dashboard UI (runs inside the webview, browser context).
 * The DOM is built with createElement/textContent only, so values read from
 * user projects (names, paths) can never inject markup.
 */
import { CommandIds, type CommandId } from '../../commands/commandIds';
import type { Capability } from '../../core/features/featureCatalog';
import { isSectionId, SECTION_IDS, type SectionId } from '../../core/features/sections';
import { PACKAGE_CATEGORIES } from '../../core/flutter/packageCatalog';
import type { ProjectSummary } from '../../core/flutter/projectSummary';
import type { LanguageSetting } from '../../localization/i18n';
import type { HostMessage } from '../protocol';
import { badge, button, h, loadPersisted, persist, post, runtime, t } from './runtime';
import { handleAnalysisMessage, renderAnalysis } from './analysis';
import { handleGeneratorMessage, renderFeatures, renderGenerators, selectGeneratorTab } from './generators';
import { handleTemplatesMessage, renderTemplates } from './templates';
import { handleWizardMessage, renderArchitecture } from './wizard';

const app = document.getElementById('app') as HTMLElement;

let section: SectionId = restoreSection();

const OVERVIEW_ACTIONS: readonly CommandId[] = [
  CommandIds.initializeArchitecture,
  CommandIds.createFeature,
  CommandIds.analyzeProject,
  CommandIds.openSettings,
];

function restoreSection(): SectionId {
  const saved = loadPersisted<{ section: unknown }>().section;
  return isSectionId(saved) ? saved : 'overview';
}

function setSection(next: SectionId): void {
  section = next;
  persist({ section });
  render();
  document.getElementById('content')?.focus();
}

function capabilityCard(capability: Capability): HTMLElement {
  const planned = capability.status === 'planned';
  return h('article', { class: `card capability${planned ? ' capability--planned' : ''}` }, [
    h('div', { class: 'card__header' }, [h('h3', { text: t(capability.titleKey) }), badge(capability)]),
    h('p', { class: 'muted', text: t(capability.descriptionKey) }),
    h('div', { class: 'card__actions' }, [
      button(
        t(capability.titleKey),
        () => post({ type: 'runCommand', command: capability.command }),
        'secondary',
        planned,
      ),
    ]),
  ]);
}

function capabilitiesFor(target: SectionId): Capability[] {
  return (runtime.state?.capabilities ?? []).filter((c) => c.section === target);
}

// ---------------------------------------------------------------- sections

function renderOverview(): Node[] {
  const current = runtime.state;
  if (!current) {
    return [];
  }
  if (current.projects.length === 0) {
    if (current.loading) {
      return [h('p', { class: 'muted', text: t('common.loading'), attrs: { role: 'status' } })];
    }
    return [
      h('section', { class: 'card empty' }, [
        h('h2', { text: t('overview.noProject.title') }),
        h('p', { class: 'muted', text: t('overview.noProject.body') }),
        h('div', { class: 'card__actions card__actions--center' }, [
          button(t('wizard.newProject'), () => post({ type: 'createFlutterProject' })),
          button(t('overview.refresh'), () => post({ type: 'refresh' }), 'secondary'),
        ]),
      ]),
    ];
  }

  const active = current.projects.find((p) => p.id === current.activeProjectId) ?? current.projects[0];
  const nodes: Node[] = [];
  if (current.projects.length > 1) {
    nodes.push(projectPicker(current.projects, active?.id));
  }
  if (active) {
    nodes.push(projectCard(active));
    if (active.stack) {
      nodes.push(stackCard(active));
    }
  }

  const actions = OVERVIEW_ACTIONS.map((id) => current.capabilities.find((c) => c.command === id)).filter(
    (c): c is Capability => c !== undefined,
  );
  nodes.push(
    h('h2', { class: 'section-heading', text: t('overview.quickActions') }),
    h('div', { class: 'grid' }, actions.map(capabilityCard)),
  );
  return nodes;
}

function projectPicker(projects: readonly ProjectSummary[], activeId: string | undefined): HTMLElement {
  const select = h(
    'select',
    {
      class: 'select',
      attrs: { id: 'project-picker' },
      onChange: (event) => post({ type: 'selectProject', projectId: (event.target as HTMLSelectElement).value }),
    },
    projects.map((p) => {
      const option = h('option', { text: `${p.name} — ${p.label}`, attrs: { value: p.id } });
      option.selected = p.id === activeId;
      return option;
    }),
  );
  return h('div', { class: 'field' }, [
    h('label', { text: t('overview.selectProject'), attrs: { for: 'project-picker' } }),
    select,
  ]);
}

function definition(term: string, value: string): Node[] {
  return [h('dt', { text: term }), h('dd', { text: value })];
}

function projectCard(project: ProjectSummary): HTMLElement {
  const notSpecified = t('overview.notSpecified');
  return h('section', { class: 'card project' }, [
    h('div', { class: 'card__header' }, [
      h('h2', { text: project.name }),
      h('span', {
        class: `badge ${project.hasArchitectureConfig ? 'badge--ok' : 'badge--muted'}`,
        text: t(project.hasArchitectureConfig ? 'overview.configured' : 'overview.notConfigured'),
        attrs: { title: t('overview.architectureConfig') },
      }),
    ]),
    project.error ? h('p', { class: 'alert', text: t('overview.parseError', { message: project.error }) }) : null,
    h('dl', { class: 'facts' }, [
      ...definition(t('overview.path'), project.label),
      ...definition(t('overview.version'), project.version ?? notSpecified),
      ...definition(t('overview.dartSdk'), project.dartSdk ?? notSpecified),
      ...definition(t('overview.dependencies'), String(project.dependencyCount)),
    ]),
  ]);
}

function stackCard(project: ProjectSummary): HTMLElement {
  const stack = project.stack;
  return h('section', { class: 'card' }, [
    h('h2', { text: t('overview.detectedStack') }),
    h(
      'div',
      { class: 'stack' },
      PACKAGE_CATEGORIES.map((category) => {
        const packages = stack?.[category] ?? [];
        return h('div', { class: 'stack__row' }, [
          h('span', { class: 'stack__label', text: t(`category.${category}`) }),
          h(
            'span',
            { class: 'chips' },
            packages.length
              ? packages.map((name) => h('code', { class: 'chip', text: name }))
              : [h('span', { class: 'muted', text: t('overview.noneDetected') })],
          ),
        ]);
      }),
    ),
  ]);
}

function renderCapabilitySection(target: SectionId): Node[] {
  const capabilities = capabilitiesFor(target);
  const planned = capabilities.length === 0 || capabilities.some((c) => c.status === 'planned');
  const nodes: Node[] = [];
  if (planned) {
    nodes.push(h('p', { class: 'note', text: t('section.plannedNote') }));
  }
  if (capabilities.length) {
    nodes.push(h('div', { class: 'grid' }, capabilities.map(capabilityCard)));
  }
  return nodes;
}

function renderSettings(): Node[] {
  const settings = runtime.state?.settings;
  if (!settings) {
    return [];
  }
  const languages: readonly LanguageSetting[] = ['auto', 'en', 'tr'];
  const languageSelect = h(
    'select',
    {
      class: 'select',
      attrs: { id: 'setting-language' },
      onChange: (event) => {
        const value = (event.target as HTMLSelectElement).value;
        if (value === 'auto' || value === 'en' || value === 'tr') {
          post({ type: 'updateSetting', update: { key: 'language', value } });
        }
      },
    },
    languages.map((lang) => {
      const option = h('option', { text: t(`settings.language.${lang}`), attrs: { value: lang } });
      option.selected = settings.language === lang;
      return option;
    }),
  );

  const statusToggle = h('input', {
    attrs: { type: 'checkbox', id: 'setting-status-bar' },
    onChange: (event) =>
      post({
        type: 'updateSetting',
        update: { key: 'showStatusBarItem', value: (event.target as HTMLInputElement).checked },
      }),
  });
  statusToggle.checked = settings.showStatusBarItem;

  return [
    h('section', { class: 'card' }, [
      h('div', { class: 'field' }, [
        h('label', { text: t('settings.language.label'), attrs: { for: 'setting-language' } }),
        languageSelect,
        h('p', { class: 'muted', text: t('settings.language.description') }),
      ]),
      h('div', { class: 'field field--inline' }, [
        statusToggle,
        h('label', { attrs: { for: 'setting-status-bar' } }, [
          h('strong', { text: t('settings.statusBar.label') }),
          h('span', { class: 'muted block', text: t('settings.statusBar.description') }),
        ]),
      ]),
      h('div', { class: 'card__actions' }, [
        button(t('settings.openVsCodeSettings'), () => post({ type: 'openVsCodeSettings' }), 'secondary'),
      ]),
    ]),
    h('section', { class: 'card' }, [
      h('h2', { text: t('settings.projectConfig.title') }),
      h('p', { class: 'muted', text: t('settings.projectConfig.body') }),
    ]),
  ];
}

function renderDocumentation(): Node[] {
  const capabilities = runtime.state?.capabilities ?? [];
  return [
    h('section', { class: 'card' }, [
      h('h2', { text: t('docs.gettingStarted.title') }),
      h('p', { text: t('docs.gettingStarted.body') }),
    ]),
    h('section', { class: 'card' }, [
      h('h2', { text: t('docs.commands.title') }),
      h(
        'ul',
        { class: 'command-list' },
        capabilities.map((c) =>
          h('li', {}, [
            h('code', { text: `Flutter Architect: ${t(c.titleKey)}` }),
            c.status === 'planned' ? badge(c) : null,
          ]),
        ),
      ),
    ]),
    h('section', { class: 'card' }, [
      h('h2', { text: t('docs.privacy.title') }),
      h('p', { text: t('docs.privacy.body') }),
      h('div', { class: 'card__actions' }, [
        button(t('docs.openReadme'), () => post({ type: 'openDocument', document: 'readme' }), 'secondary'),
        button(t('docs.openChangelog'), () => post({ type: 'openDocument', document: 'changelog' }), 'secondary'),
      ]),
    ]),
  ];
}

function renderSection(target: SectionId): Node[] {
  switch (target) {
    case 'overview':
      return renderOverview();
    case 'settings':
      return renderSettings();
    case 'documentation':
      return renderDocumentation();
    case 'architecture':
      return renderArchitecture();
    case 'features':
      return renderFeatures();
    case 'generators':
      return renderGenerators();
    case 'analysis':
      return renderAnalysis();
    case 'templates':
      return renderTemplates();
    default:
      return renderCapabilitySection(target);
  }
}

// ---------------------------------------------------------------- layout

function render(): void {
  const state = runtime.state;
  if (!state) {
    return;
  }
  document.documentElement.lang = state.locale;

  const nav = h(
    'nav',
    { class: 'nav', attrs: { 'aria-label': t('app.name') } },
    SECTION_IDS.map((id) => {
      const item = h('button', {
        class: `nav__item${id === section ? ' nav__item--active' : ''}`,
        text: t(`section.${id}.title`),
        attrs: { type: 'button' },
        onClick: () => setSection(id),
      });
      if (id === section) {
        item.setAttribute('aria-current', 'page');
      }
      return item;
    }),
  );

  const sidebar = h('aside', { class: 'sidebar' }, [
    h('div', { class: 'brand' }, [
      h('span', { class: 'brand__name', text: t('app.name') }),
      h('span', { class: 'brand__tagline', text: t('app.tagline') }),
    ]),
    nav,
    h('span', { class: 'version muted', text: state.version ? `v${state.version}` : '' }),
  ]);

  const content = h('main', { class: 'content', attrs: { id: 'content', tabindex: '-1' } }, [
    h('header', { class: 'content__header' }, [
      h('div', {}, [
        h('h1', { text: t(`section.${section}.title`) }),
        h('p', { class: 'muted', text: t(`section.${section}.subtitle`) }),
      ]),
      section === 'overview'
        ? button(t('overview.refresh'), () => post({ type: 'refresh' }), 'secondary', state.loading)
        : null,
    ]),
    state.trusted ? null : h('p', { class: 'alert', text: t('trust.banner') }),
    ...renderSection(section),
  ]);

  app.replaceChildren(sidebar, content);
  app.setAttribute('aria-busy', String(state.loading));
}

runtime.rerender = render;
runtime.navigate = setSection;

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  if (handleTemplatesMessage(message) || handleAnalysisMessage(message) || handleGeneratorMessage(message) || handleWizardMessage(message)) {
    return;
  }
  switch (message.type) {
    case 'state':
      runtime.state = message.state;
      render();
      break;
    case 'navigate':
      if (message.tab) {
        selectGeneratorTab(message.tab);
      }
      if (isSectionId(message.section)) {
        setSection(message.section);
      }
      break;
  }
});

post({ type: 'ready' });
