import * as vscode from 'vscode';
import { createTranslator, resolveLocale, type Locale, type Translate } from '../localization/i18n';
import {
  DEFAULT_SETTINGS,
  isLanguageSetting,
  SETTINGS_SECTION,
  type ExtensionSettings,
  type SettingUpdate,
} from './settingsModel';

export function readSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration(SETTINGS_SECTION);
  const language = config.get<unknown>('language');
  const showStatusBarItem = config.get<unknown>('showStatusBarItem');
  return {
    language: isLanguageSetting(language) ? language : DEFAULT_SETTINGS.language,
    showStatusBarItem:
      typeof showStatusBarItem === 'boolean' ? showStatusBarItem : DEFAULT_SETTINGS.showStatusBarItem,
  };
}

export function currentLocale(): Locale {
  return resolveLocale(readSettings().language, vscode.env.language);
}

/** Translator bound to the locale that is active right now. */
export function translator(): Translate {
  return createTranslator(currentLocale());
}

export async function updateSetting(update: SettingUpdate): Promise<void> {
  await vscode.workspace
    .getConfiguration(SETTINGS_SECTION)
    .update(update.key, update.value, vscode.ConfigurationTarget.Global);
}

export function affectsExtensionSettings(event: vscode.ConfigurationChangeEvent): boolean {
  return event.affectsConfiguration(SETTINGS_SECTION);
}
