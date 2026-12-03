import { ConfigProvider } from 'antd';
import enUS from 'antd/locale/en_US';
import viVN from 'antd/locale/vi_VN';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/en';
import 'dayjs/locale/vi';
import 'dayjs/locale/zh-cn';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { I18nContext } from './useI18n';
import { messages, type Lang, type TKey } from './translations';

const STORAGE_KEY = 'mes.lang';
const ANTD = { vi: viVN, en: enUS, zh: zhCN };
const DAYJS = { vi: 'vi', en: 'en', zh: 'zh-cn' };

function loadLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'vi' || v === 'en' || v === 'zh') return v;
  } catch { /* bỏ qua */ }
  return 'vi';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(loadLang);
  dayjs.locale(DAYJS[lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(STORAGE_KEY, l); } catch { /* bỏ qua */ }
  }, []);

  const t = useCallback(
    (key: TKey, params?: Record<string, string | number>) => {
      let s = messages[lang][key] ?? messages.vi[key] ?? key;
      if (params) for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, String(v));
      return s;
    },
    [lang],
  );
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

    return (
    <I18nContext.Provider value={value}>
      <ConfigProvider
        locale={ANTD[lang]}
        theme={{
          token: {
            colorPrimary: '#1d4ed8',
            borderRadius: 8,
            colorBgLayout: '#f4f6fa',
            fontSize: 14,
          },
          components: {
            Card: { headerFontSize: 15 },
            Table: { headerBg: '#f8fafc', headerColor: '#475569' },
            Menu: { darkItemBg: '#0f172a', darkSubMenuItemBg: '#0f172a', darkItemSelectedBg: '#1d4ed8' },
            Layout: { siderBg: '#0f172a', headerBg: '#ffffff' },
          },
        }}
      >
        {children}
      </ConfigProvider>
    </I18nContext.Provider>
  );
}
