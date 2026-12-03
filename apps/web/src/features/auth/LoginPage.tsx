import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input, Typography } from 'antd';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { getToken, login } from '../../auth';
import { useI18n } from '../../i18n/useI18n';

export default function LoginPage() {
  const { t } = useI18n();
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
    <div style={{ minHeight: '100vh', display: 'flex' }}>
      <div
        style={{
          flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 64px',
          color: '#fff', background: 'linear-gradient(135deg, rgba(15,23,42,.85), rgba(29,78,216,.7)), url(/bglg.jpg) center / cover no-repeat',
        }}
      >
        <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: 1 }}>{t('app.title')}</div>
        <div style={{ fontSize: 18, opacity: 0.85, marginTop: 12, maxWidth: 420 }}>{t('login.slogan')}</div>
      </div>

      <div style={{ width: 480, display: 'grid', placeItems: 'center', background: '#fff', padding: 32 }}>
        <div style={{ width: '100%', maxWidth: 360 }}>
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
            <Button type="primary" htmlType="submit" block loading={loading}>
              {t('login.submit')}
            </Button>
          </Form>
        </div>
      </div>
    </div>
  );
}