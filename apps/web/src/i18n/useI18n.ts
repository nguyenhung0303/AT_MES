import { createContext, useContext } from 'react';
import type { Lang, TKey } from './translations';

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: TKey, params?: Record<string, string | number>) => string;
}

export const I18nContext = createContext<Ctx>({
  lang: 'vi',
  setLang: () => undefined,
  t: (k) => k,
});

export const useI18n = () => useContext(I18nContext);