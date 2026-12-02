/** Templates section: project templates, creating them from built-in generators, import/export. */
import { templateVariables, VARIABLE_NAMES } from '../../templates/templateEngine';
import { TEMPLATE_SOURCES, type HostMessage, type TemplateInfo, type TemplateSource } from '../protocol';
import { renderFlow, requestPreview } from './generators';
import { button, h, post, runtime, t } from './runtime';

const state: {
  list: { projectId: string; templates: readonly TemplateInfo[] } | undefined;
  form: { name: string; description: string; source: TemplateSource };
  using: { id: string; name: string } | undefined;
} = { list: undefined, form: { name: '', description: '', source: 'feature' }, using: undefined };

export function handleTemplatesMessage(message: HostMessage): boolean {
  if (message.type === 'templates/list') {
    state.list = { projectId: message.projectId, templates: message.templates };
    runtime.rerender();
    return true;
  }
  return false;
}

function input(id: string, value: string, placeholder: string, onInput: (v: string) => void): HTMLInputElement {
  const el = h('input', { class: 'input', attrs: { id, type: 'text', placeholder } });
  el.value = value;
  el.addEventListener('input', () => onInput(el.value));
  return el;
}

function templateCard(projectId: string, template: TemplateInfo): HTMLElement {
  const using = state.using?.id === template.id;
  return h('article', { class: 'card' }, [
    h('div', { class: 'card__header' }, [
      h('h3', { text: template.name }),
      h('span', { class: 'badge badge--muted', text: t('templates.fileCount', { count: template.files }) }),
    ]),
    template.description ? h('p', { class: 'muted', text: template.description }) : null,
    h('code', { class: 'block', text: `.flutter_architect/templates/${template.id}/` }),
    using
      ? h('div', { class: 'field spaced' }, [
          h('label', { text: t('templates.useName'), attrs: { for: `use-${template.id}` } }),
          input(`use-${template.id}`, state.using?.name ?? '', 'order items', (v) => {
            if (state.using) {
              state.using.name = v;
            }
          }),
        ])
      : null,
    h('div', { class: 'card__actions' }, [
      using
        ? button(t('generator.preview'), () => requestPreview('templates', { kind: 'template', templateId: template.id, name: state.using?.name ?? '' }))
        : button(t('templates.use'), () => {
            state.using = { id: template.id, name: '' };
            runtime.rerender();
          }),
      button(t('templates.edit'), () => post({ type: 'templates/reveal', projectId, id: template.id }), 'secondary'),
      button(t('templates.export'), () => post({ type: 'templates/export', projectId, id: template.id }), 'secondary'),
      button(t('templates.delete'), () => post({ type: 'templates/delete', projectId, id: template.id }), 'secondary'),
    ]),
  ]);
}

function variablesCard(): HTMLElement {
  const example = templateVariables('order items', 'my_app');
  return h('section', { class: 'card' }, [
    h('h2', { text: t('templates.variables') }),
    h('p', { class: 'muted', text: t('templates.variablesNote') }),
    h(
      'dl',
      { class: 'facts' },
      VARIABLE_NAMES.flatMap((name) => [h('dt', {}, [h('code', { text: `{{${name}}}` })]), h('dd', { text: example[name] ?? '' })]),
    ),
  ]);
}

export function renderTemplates(): Node[] {
  const project = runtime.state?.projects.find((p) => p.id === runtime.state?.activeProjectId);
  if (!project) {
    return [h('section', { class: 'card empty' }, [h('p', { class: 'muted', text: t('wizard.noProject') })])];
  }
  const flow = renderFlow('templates');
  if (flow) {
    return flow;
  }
  if (state.list?.projectId !== project.id) {
    state.list = { projectId: project.id, templates: [] };
    post({ type: 'templates/list', projectId: project.id });
  }
  const templates = state.list?.templates ?? [];
  const f = state.form;
  const sourceSelect = h(
    'select',
    { class: 'select', attrs: { id: 'template-source' }, onChange: (e) => (f.source = (e.target as HTMLSelectElement).value as TemplateSource) },
    TEMPLATE_SOURCES.map((s) => {
      const option = h('option', { text: t(`templates.source.${s}`), attrs: { value: s } });
      option.selected = s === f.source;
      return option;
    }),
  );
  return [
    h('p', { class: 'note', text: t('templates.intro') }),
    h('section', { class: 'card' }, [
      h('h2', { text: t('templates.create') }),
      project.config
        ? h('div', {}, [
            h('div', { class: 'field' }, [h('label', { text: t('templates.name'), attrs: { for: 'template-name' } }), input('template-name', f.name, 'Team feature', (v) => (f.name = v))]),
            h('div', { class: 'field' }, [
              h('label', { text: t('templates.description'), attrs: { for: 'template-description' } }),
              input('template-description', f.description, '', (v) => (f.description = v)),
            ]),
            h('div', { class: 'field' }, [h('label', { text: t('templates.source'), attrs: { for: 'template-source' } }), sourceSelect]),
            h('p', { class: 'muted', text: t('templates.createNote') }),
          ])
        : h('p', { class: 'muted', text: t('generator.noConfig') }),
      h('div', { class: 'card__actions' }, [
        project.config
          ? button(t('templates.createButton'), () => {
              if (f.name.trim()) {
                post({ type: 'templates/create', projectId: project.id, name: f.name, description: f.description, source: f.source });
              }
            })
          : null,
        button(t('templates.import'), () => post({ type: 'templates/import', projectId: project.id }), 'secondary'),
      ]),
    ]),
    h('h2', { class: 'section-heading', text: t('templates.list', { count: templates.length }) }),
    templates.length ? h('div', { class: 'grid grid--wide' }, templates.map((tpl) => templateCard(project.id, tpl))) : h('p', { class: 'muted', text: t('templates.none') }),
    variablesCard(),
  ];
}
