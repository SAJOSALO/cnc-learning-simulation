import { es, type TranslationDict } from './es';

export type LocaleCode = 'es';

export const i18n: Record<LocaleCode, TranslationDict> = {
  es,
};

export function useStrings(locale: LocaleCode = 'es'): TranslationDict {
  return i18n[locale];
}

export { es };
