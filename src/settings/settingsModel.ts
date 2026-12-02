import type { LanguageSetting } from '../localization/i18n';

export const SETTINGS_SECTION = 'flutterArchitect';

export interface ExtensionSettings {
  readonly language: LanguageSetting;
  readonly showStatusBarItem: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  language: 'auto',
  showStatusBarItem: true,
};

export type SettingUpdate =
  | { readonly key: 'language'; readonly value: LanguageSetting }
  | { readonly key: 'showStatusBarItem'; readonly value: boolean };

export function isLanguageSetting(value: unknown): value is LanguageSetting {
  return value === 'auto' || value === 'en' || value === 'tr';
}

/** Validates an untrusted setting update (e.g. coming from the webview). */
export function parseSettingUpdate(value: unknown): SettingUpdate | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const { key, value: settingValue } = value as { key?: unknown; value?: unknown };
  if (key === 'language' && isLanguageSetting(settingValue)) {
    return { key, value: settingValue };
  }
  if (key === 'showStatusBarItem' && typeof settingValue === 'boolean') {
    return { key, value: settingValue };
  }
  return undefined;
}
