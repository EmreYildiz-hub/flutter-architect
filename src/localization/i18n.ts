import { en, type MessageKey, type Messages } from './en';
import { tr } from './tr';

export const SUPPORTED_LOCALES = ['en', 'tr'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export type LanguageSetting = 'auto' | Locale;

const CATALOGS: Readonly<Record<Locale, Messages>> = { en, tr };

export type TranslationParams = Readonly<Record<string, string | number>>;
export type Translate = (key: MessageKey, params?: TranslationParams) => string;

/**
 * Resolves the UI locale from the user's setting and VS Code's display language
 * (e.g. "tr", "en-us", "pt-br"). Unsupported languages fall back to English.
 */
export function resolveLocale(setting: unknown, displayLanguage: string): Locale {
  if (setting === 'en' || setting === 'tr') {
    return setting;
  }
  const base = displayLanguage.toLowerCase().split(/[-_]/)[0];
  return base === 'tr' ? 'tr' : 'en';
}

export function getMessages(locale: Locale): Messages {
  return CATALOGS[locale];
}

export function format(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

export function createTranslator(locale: Locale): Translate {
  const messages = CATALOGS[locale];
  return (key, params) => format(messages[key], params);
}
