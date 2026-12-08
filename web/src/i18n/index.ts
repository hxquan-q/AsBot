import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import { applyBrandCopy } from '@/brand/i18n';
import botSetup from './locales/bot-setup';

// Each language is a chunk of its own: a page downloads only its language and
// the fallback, and a language switch fetches the new one before it applies.
const locales: Record<string, () => Promise<{ default: object }>> = {
  'en-US': () => import('./locales/en-US'),
  'zh-Hans': () => import('./locales/zh-Hans'),
  'zh-Hant': () => import('./locales/zh-Hant'),
  'ja-JP': () => import('./locales/ja-JP'),
  'th-TH': () => import('./locales/th-TH'),
  'vi-VN': () => import('./locales/vi-VN'),
  'es-ES': () => import('./locales/es-ES'),
  'ru-RU': () => import('./locales/ru-RU'),
};

const localeBackend: BackendModule = {
  type: 'backend',
  callbackApi: false,
  init() {},
  // Codes without a catalog (`zh`, `en-GB`, ...) get none and fall back as before.
  async read(language: string) {
    const load = locales[language];
    if (!load) return {};
    // AsBot: the product name and copy overlay go on top of upstream text.
    return applyBrandCopy(language, {
      ...(await load()).default,
      botSetup: botSetup[language as keyof typeof botSetup],
    });
  },
};

// Awaited at the top level so that modules translating while they load, such
// as the sidebar config, run only once the current language is in.
await i18n
  .use(localeBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: 'zh-Hans',
    debug: process.env.NODE_ENV === 'development',
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'langbot_language',
      caches: ['localStorage'],
    },
  });

export default i18n;
