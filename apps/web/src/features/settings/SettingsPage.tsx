import { GlobalOutlined } from '@ant-design/icons';
import { Card, Radio, Typography, message } from 'antd';
import { useI18n } from '../../i18n/useI18n';
import { LANG_LABEL, type Lang } from '../../i18n/translations';

export default function SettingsPage() {
  const { lang, setLang, t } = useI18n();

  return (
    <div>
      <Typography.Title level={3}>{t('settings.title')}</Typography.Title>

      <Card
        title={<span><GlobalOutlined /> {t('settings.language')}</span>}
        style={{ maxWidth: 560 }}
      >
        <Typography.Paragraph type="secondary">{t('settings.languageDesc')}</Typography.Paragraph>
        <Radio.Group
          value={lang}
          onChange={(e) => {
            setLang(e.target.value as Lang);
            message.success(LANG_LABEL[e.target.value as Lang]);
          }}
          optionType="button"
          buttonStyle="solid"
          options={(Object.keys(LANG_LABEL) as Lang[]).map((l) => ({ value: l, label: LANG_LABEL[l] }))}
        />
      </Card>
    </div>
  );
}