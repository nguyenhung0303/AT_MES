import { ArrowRightOutlined, GlobalOutlined, LockOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input, Select, Typography } from 'antd';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { getToken, login } from '../../auth';
import { useI18n } from '../../i18n/useI18n';

import { LANG_LABEL, type Lang } from '../../i18n/translations';

export default function LoginPage() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (getToken()) return <Navigate to="/dashboard" replace />;

  const onFinish = async (v: { username: string; password: string }) => {
    setLoading(true);
    setError('');
    try {
      await login(v.username.trim(), v.password);
      navigate('/dashboard', { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mes-login">
      <div className="mes-art">
        <div className="mes-wordmark"><img src="/logo.png" alt="Fii" />{t('app.title')}</div>
        <img className="mes-factory" src="/production.svg" alt="" />
        <div className="mes-caption">
          <h1>{t('app.subtitle')}</h1>
          <p>{t('login.slogan')}</p>
        </div>
      </div>
      <section className="mes-access">
        <Select
          className="mes-lang" value={lang} prefix={<GlobalOutlined />}
          onChange={(v: Lang) => setLang(v)}
          options={(Object.keys(LANG_LABEL) as Lang[]).map(l => ({ value: l, label: LANG_LABEL[l] }))}
        />
        <div className="mes-form">
          <Typography.Title level={2} style={{ marginBottom: 4 }}>{t('login.welcome')}</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 28 }}>{t('login.hint')}</Typography.Paragraph>

          {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}

          <Form layout="vertical" onFinish={onFinish} autoComplete="off" size="large">
            <Form.Item name="username" label={t('login.username')} rules={[{ required: true, message: t('login.required') }]}>
              <Input prefix={<UserOutlined />} autoFocus />
            </Form.Item>
            <Form.Item name="password" label={t('login.password')} rules={[{ required: true, message: t('login.required') }]}>
              <Input.Password prefix={<LockOutlined />} />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={loading} icon={<ArrowRightOutlined />} iconPlacement="end">
              {t('login.submit')}
            </Button>
          </Form>
        </div>
      </section>
    </main>
  );
}