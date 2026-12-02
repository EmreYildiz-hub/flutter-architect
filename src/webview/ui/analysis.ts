/** Project Analysis section: read-only report of the active project. */
import type { AnalysisReport, Finding, FindingKind, Severity } from '../../analyzers/projectAnalyzer';
import { PACKAGE_CATEGORIES } from '../../core/flutter/packageCatalog';
import type { MessageKey } from '../../localization/en';
import type { HostMessage } from '../protocol';
import { button, h, post, runtime, t } from './runtime';

const state: { reports: Map<string, AnalysisReport>; running: string | undefined } = { reports: new Map(), running: undefined };

function activeProjectId(): string | undefined {
  return runtime.state?.activeProjectId;
}

export function handleAnalysisMessage(message: HostMessage): boolean {
  if (message.type === 'analysis/report') {
    state.reports.set(message.projectId, message.report);
    state.running = undefined;
    runtime.rerender();
    return true;
  }
  if (message.type === 'wizard/error' && state.running) {
    state.running = undefined;
    runtime.rerender();
  }
  return false;
}

function run(projectId: string): void {
  state.running = projectId;
  post({ type: 'analysis/run', projectId });
  runtime.rerender();
}

function finding(projectId: string, f: Finding): HTMLElement {
  const location = f.path ? `${f.path}${f.line ? `:${f.line}` : ''}` : undefined;
  return h('li', { class: 'file-row finding' }, [
    h('span', { class: `badge badge--${f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'muted' : 'ok'}`, text: t(`analysis.severity.${f.severity}`) }),
    h('span', { text: t(`analysis.finding.${f.kind}`, { subject: f.subject, other: f.other ?? '' }) }),
    location && f.path && f.path.endsWith('.dart') && !(f.kind === 'missingArchitectureFile')
      ? h('button', {
          class: 'link',
          text: location,
          attrs: { type: 'button' },
          onClick: () => post({ type: 'openFile', projectId, path: f.path as string, ...(f.line !== undefined && { line: f.line }) }),
        })
      : location && f.kind !== 'missingArchitectureFile' && f.path !== f.subject
        ? h('code', { text: location })
        : null,
  ]);
}

const KIND_ORDER: readonly FindingKind[] = [
  'brokenImport',
  'undeclaredPackage',
  'missingArchitectureFile',
  'configMismatch',
  'unusedDependency',
  'duplicateFolder',
  'similarFeature',
  'multipleStateManagement',
  'multipleDependencyInjection',
  'multipleRouting',
  'noArchitectureConfig',
];

function summary(report: AnalysisReport): HTMLElement {
  const count = (s: Severity) => report.findings.filter((f) => f.severity === s).length;
  return h('section', { class: 'card' }, [
    h('div', { class: 'card__header' }, [
      h('h2', { text: report.projectName }),
      h('span', { class: 'chips' }, [
        h('span', { class: 'badge badge--error', text: `${count('error')} ${t('analysis.severity.error')}` }),
        h('span', { class: 'badge badge--muted', text: `${count('warning')} ${t('analysis.severity.warning')}` }),
        h('span', { class: 'badge badge--ok', text: `${count('info')} ${t('analysis.severity.info')}` }),
      ]),
    ]),
    h('dl', { class: 'facts' }, [
      h('dt', { text: t('analysis.layout') }),
      h('dd', { text: t(`analysis.layout.${report.layout}`) }),
      h('dt', { text: t('analysis.files') }),
      h('dd', { text: t('analysis.counts', { lib: report.counts.libFiles, test: report.counts.testFiles }) }),
      h('dt', { text: t('analysis.features') }),
      h('dd', { text: report.features.length ? report.features.join(', ') : t('overview.noneDetected') }),
      ...PACKAGE_CATEGORIES.flatMap((c) => [
        h('dt', { text: t(`category.${c}` as MessageKey) }),
        h('dd', { text: report.stack[c].length ? report.stack[c].join(', ') : '—' }),
      ]),
    ]),
  ]);
}

export function renderAnalysis(): Node[] {
  const projectId = activeProjectId();
  if (!projectId) {
    return [h('section', { class: 'card empty' }, [h('p', { class: 'muted', text: t('wizard.noProject') })])];
  }
  const report = state.reports.get(projectId);
  const running = state.running === projectId;
  const actions = h('div', { class: 'card__actions' }, [
    button(t(report ? 'analysis.rerun' : 'analysis.run'), () => run(projectId), 'primary', running),
    report ? button(t('analysis.export'), () => post({ type: 'analysis/export', projectId }), 'secondary') : null,
  ]);
  const nodes: Node[] = [h('p', { class: 'note', text: t('analysis.readOnly') }), actions];
  if (running) {
    nodes.push(h('p', { class: 'muted', text: t('analysis.running'), attrs: { role: 'status' } }));
  }
  if (!report) {
    return nodes;
  }
  nodes.push(summary(report));
  if (report.findings.length === 0) {
    nodes.push(h('section', { class: 'card' }, [h('p', { text: t('analysis.clean') })]));
    return nodes;
  }
  for (const kind of KIND_ORDER) {
    const group = report.findings.filter((f) => f.kind === kind);
    if (group.length === 0) {
      continue;
    }
    nodes.push(
      h('section', { class: 'card' }, [
        h('h2', { text: `${t(`analysis.group.${kind}`)} (${group.length})` }),
        h('p', { class: 'muted', text: t(`analysis.help.${kind}`) }),
        h('ul', { class: 'plain-list' }, group.map((f) => finding(projectId, f))),
      ]),
    );
  }
  return nodes;
}
