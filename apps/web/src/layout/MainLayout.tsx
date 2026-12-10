import {
  DashboardOutlined, FolderOpenOutlined, GlobalOutlined, LogoutOutlined,
  SearchOutlined, SettingOutlined, UserOutlined,
} from '@ant-design/icons';
import { Avatar, Breadcrumb, Dropdown, Layout, Menu, Select, Space, Typography } from 'antd';
import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { clearSession, getUser, isAdmin } from '../auth';
import { LANG_LABEL, type Lang } from '../i18n/translations';
import { useI18n } from '../i18n/useI18n';
import { SafetyOutlined } from '@ant-design/icons'; 


const { Sider, Header, Content } = Layout;

export default function MainLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { t, lang, setLang } = useI18n();
  const user = getUser() ?? '';

 const items = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: t('menu.dashboard') },
  { key: '/ccd/results', icon: <SearchOutlined />, label: t('menu.search') },
  { key: '/files', icon: <FolderOpenOutlined />, label: t('menu.files') },
  ...(isAdmin() ? [{ key: '/admin', icon: <SafetyOutlined />, label: 'Quản trị dữ liệu' }] : []),
  { key: '/settings', icon: <SettingOutlined />, label: t('menu.settings') },
];

  const selectedKey = pathname.startsWith('/ccd/stats') ? '/dashboard' : pathname;
  const current = items.find((i) => i.key === selectedKey);

  const logout = () => { clearSession(); window.location.href = '/login'; };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        width={230}
        style={{ position: 'sticky', top: 0, height: '100vh', overflow: 'auto' }}
      >
        <div style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, borderBottom: '1px solid rgba(255,255,255,.08)' }}>
          {!collapsed && <span style={{ color: '#fff', fontWeight: 700, fontSize: 17, letterSpacing: 0.5 }}>{t('app.title')}</span>}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          items={items}
          selectedKeys={[selectedKey]}
          onClick={({ key }) => navigate(key)}
          style={{ borderInlineEnd: 0, marginTop: 8 }}
        />
      </Sider>

      <Layout>
        <Header
          style={{
            position: 'sticky', top: 0, zIndex: 10, padding: '0 24px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            borderBottom: '1px solid #e5e7eb', boxShadow: '0 1px 2px rgba(0,0,0,.03)',
          }}
        >
          <Typography.Text type="secondary">{t('app.subtitle')}</Typography.Text>
          <Space size={16}>
            <Select
              variant="borderless"
              value={lang}
              onChange={(v: Lang) => setLang(v)}
              suffixIcon={<GlobalOutlined />}
              style={{ width: 130 }}
              options={(Object.keys(LANG_LABEL) as Lang[]).map((l) => ({ value: l, label: LANG_LABEL[l] }))}
            />
            <Dropdown
              menu={{
                items: [{ key: 'logout', icon: <LogoutOutlined />, label: t('login.logout'), onClick: logout }],
              }}
              trigger={['click']}
            >
              <Space style={{ cursor: 'pointer' }}>
                <Avatar style={{ background: '#1d4ed8' }} icon={<UserOutlined />} />
                <Typography.Text strong>{user}</Typography.Text>
              </Space>
            </Dropdown>
          </Space>
        </Header>

        <Content style={{ padding: 16 }}>
  <Breadcrumb
    style={{ marginBottom: 12 }}
    items={[{ title: t('app.title') }, { title: current?.label ?? '' }]}
  />
  <Outlet />
</Content>
      </Layout>
    </Layout>
  );
}