/** Shared runtime of the dashboard webview: VS Code API, state, i18n and DOM helpers. */
import type { Capability } from '../../core/features/featureCatalog';
import type { SectionId } from '../../core/features/sections';
import type { MessageKey } from '../../localization/en';
import type { DashboardState, WebviewMessage } from '../protocol';

interface VsCodeApi {
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const api = acquireVsCodeApi();

export const runtime: {
  state: DashboardState | undefined;
  rerender: () => void;
  navigate: (section: SectionId) => void;
} = {
  state: undefined,
  rerender: () => undefined,
  navigate: () => undefined,
};

export function post(message: WebviewMessage): void {
  api.postMessage(message);
}

/** Persisted UI state survives hiding the panel and window reloads. */
export function loadPersisted<T extends object>(): Partial<T> {
  const saved = api.getState();
  return typeof saved === 'object' && saved !== null ? (saved as Partial<T>) : {};
}

export function persist(patch: object): void {
  api.setState({ ...loadPersisted<object>(), ...patch });
}

export function t(key: MessageKey, params?: Readonly<Record<string, string | number>>): string {
  const template = runtime.state?.messages[key] ?? key;
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

export type Child = Node | string | false | null | undefined;

export interface Props {
  readonly class?: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly onClick?: () => void;
  readonly onChange?: (event: Event) => void;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (props.class) {
    element.className = props.class;
  }
  if (props.text !== undefined) {
    element.textContent = props.text;
  }
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    element.setAttribute(name, value);
  }
  if (props.onClick) {
    element.addEventListener('click', props.onClick);
  }
  if (props.onChange) {
    element.addEventListener('change', props.onChange);
  }
  for (const child of children) {
    if (child === false || child === null || child === undefined) {
      continue;
    }
    element.append(child);
  }
  return element;
}

export function button(
  label: string,
  onClick: () => void,
  variant: 'primary' | 'secondary' = 'primary',
  disabled = false,
): HTMLButtonElement {
  const el = h('button', { class: `btn btn--${variant}`, text: label, attrs: { type: 'button' }, onClick });
  el.disabled = disabled;
  return el;
}

export function badge(capability: Capability): HTMLElement {
  const available = capability.status === 'available';
  return h('span', {
    class: `badge ${available ? 'badge--ok' : 'badge--planned'}`,
    text: t(available ? 'badge.available' : 'badge.planned'),
  });
}

export function checkbox(id: string, checked: boolean, onChange: (checked: boolean) => void): HTMLInputElement {
  const input = h('input', {
    attrs: { type: 'checkbox', id },
    onChange: (event) => onChange((event.target as HTMLInputElement).checked),
  });
  input.checked = checked;
  return input;
}
