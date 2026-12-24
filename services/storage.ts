import { Language } from '../types';

// Storage can be blocked or full. Saving is a convenience, so failures are ignored.
const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Ignored, see above.
  }
};

const LANGUAGE_KEY = 'opendev.language';
const DRAFTS_KEY = 'opendev.drafts';
const API_KEY_KEY = 'opendev.geminiApiKey';

export type Drafts = Partial<Record<Language, string>>;

export const parseDrafts = (json: string | null): Drafts => {
  try {
    const saved = JSON.parse(json ?? '{}') ?? {};
    return Object.fromEntries(
      Object.values(Language)
        .filter(language => typeof saved[language] === 'string')
        .map(language => [language, saved[language]]),
    );
  } catch {
    return {};
  }
};

export const loadDrafts = () => parseDrafts(read(DRAFTS_KEY));
export const saveDrafts = (drafts: Drafts) => write(DRAFTS_KEY, JSON.stringify(drafts));

export const loadLanguage = (): Language => {
  const saved = read(LANGUAGE_KEY) as Language;
  return Object.values(Language).includes(saved) ? saved : Language.PYTHON;
};
export const saveLanguage = (language: Language) => write(LANGUAGE_KEY, language);

export const loadApiKey = () => read(API_KEY_KEY) ?? '';
export const saveApiKey = (key: string) => write(API_KEY_KEY, key);
