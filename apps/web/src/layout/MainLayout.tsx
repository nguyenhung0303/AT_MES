import {
  BellOutlined, DashboardOutlined, FolderOpenOutlined, GlobalOutlined, LogoutOutlined,
  SearchOutlined, SettingOutlined, UserOutlined, ControlOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Avatar, Badge, Breadcrumb, Button, Dropdown, Empty, Layout, List, Menu, notification, Popover, Select, Space, Spin, Typography } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { clearSession, getUser, apiFetch } from '../auth';
import { API_BASE } from '../config';
import { LANG_LABEL, type Lang } from '../i18n/translations';
import { useI18n } from '../i18n/useI18n';
import { SafetyOutlined } from '@ant-design/icons'; 
import { fetchLastUpdated, fetchStats } from '../features/vision/ccdApi';


const { Sider, Header, Content } = Layout;

export default function MainLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { t, lang, setLang } = useI18n();
  const user = getUser() ?? '';
  const access = useQuery({
    queryKey: ['admin-access', user],
    queryFn: async () => {
      const result = await apiFetch(API_BASE + '/vision-config/access');
      if (!result.ok) throw new Error('Could not check permissions');
      return (await result.json()).admin === true;
    },
    retry: 1,
    gcTime: 0,
    refetchInterval: 60000,
  });
  const admin = access.data === true && !access.isError;
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(dayjs()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const minutesToday = now.hour() * 60 + now.minute();
  const workDate = (minutesToday < 450 ? now.subtract(1, 'day') : now).format('YYYY-MM-DD');
  const { data: dailyStats, isLoading: loadingStats, error: statsError } = useQuery({
    queryKey: ['quality-alert-stats', workDate],
    queryFn: () => fetchStats(workDate, workDate, undefined, 'day'),
    refetchInterval: 30000,
  });
  const { data: lastUpdated, isLoading: loadingLastUpdated, error: lastUpdatedError } = useQuery({
    queryKey: ['ccd-last-updated'],
    queryFn: fetchLastUpdated,
    refetchInterval: 30000,
  });
  const alerts = useMemo(
    () =>
      (dailyStats?.byProduct ?? []).flatMap((row) => {
        const last = lastUpdated?.[row.product];
        if (!last || !row.total || now.diff(dayjs(last), 'minute') >= 60) return [];
        const yieldRate = (row.pass / row.total) * 100;
        if (yieldRate >= 85) return [];
        return [{ key: `${workDate}:${row.product}`, product: row.product, pass: row.pass, total: row.total, yieldRate }];
      }),
    [dailyStats?.byProduct, lastUpdated, workDate, now],
  );
  const [notificationApi, notificationContextHolder] = notification.useNotification();
  const previousAlerts = useRef<Set<string> | null>(null);

  useEffect(() => {
    const currentKeys = new Set(alerts.map((alert) => alert.key));
    const newlyAlerted = alerts.filter((alert) => !previousAlerts.current?.has(alert.key));
    previousAlerts.current = currentKeys;
    if (!newlyAlerted.length) return;

    const items = newlyAlerted
      .slice(0, 5)
      .map((alert) => `${alert.product}: ${alert.yieldRate.toFixed(2)}%`)
      .join(', ');
    const more = newlyAlerted.length > 5 ? ` ${t('alerts.more', { count: newlyAlerted.length - 5 })}` : '';
    notificationApi.warning({
      message: t('alerts.toastTitle'),
      description: t('alerts.toastBody', { items: `${items}${more}` }),
      duration: 8,
    });
  }, [alerts, notificationApi, t]);

 const items = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: t('menu.dashboard') },
  { key: '/ccd/results', icon: <SearchOutlined />, label: t('menu.search') },
  { key: '/files', icon: <FolderOpenOutlined />, label: t('menu.files') },
  ...(admin
    ? [{
        key: '/admin',
        icon: <SafetyOutlined />,
        label: t('menu.admin'),
        children: [
          { key: '/admin/data', label: t('admin.data') },
          { key: '/admin/vision-config', icon: <ControlOutlined />, label: t('menu.config') },
          { key: '/admin/settings', label: t('admin.settings') },
        ],
      }]
    : []),
  { key: '/settings', icon: <SettingOutlined />, label: t('menu.settings') },
];

  const selectedKey = pathname.startsWith('/ccd/stats')
    ? '/dashboard'
    : pathname === '/admin'
      ? '/admin/data'
      : pathname;
  const currentLabel = pathname === '/admin/vision-config'
    ? t('menu.config')
    : pathname.startsWith('/admin/settings')
    ? t('admin.settings')
    : pathname.startsWith('/admin')
      ? t('admin.data')
      : items.find((i) => i.key === selectedKey)?.label;

  const logout = () => { clearSession(); window.location.href = '/login'; };
  const alertContent = statsError || lastUpdatedError ? (
    <Typography.Text type="danger">{t('alerts.loadError')}</Typography.Text>
  ) : loadingStats || loadingLastUpdated ? (
    <Spin size="small" />
  ) : alerts.length ? (
    <List
      size="small"
      dataSource={alerts}
      renderItem={(alert) => (
        <List.Item extra={<Typography.Text type="danger">{alert.yieldRate.toFixed(2)}%</Typography.Text>}>
          <div>
            <Typography.Text strong>{alert.product}</Typography.Text>
            <br />
            <Typography.Text type="secondary">
              {t('alerts.yield')}: {alert.pass}/{alert.total}
            </Typography.Text>
          </div>
        </List.Item>
      )}
    />
  ) : (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('alerts.empty')} />
  );

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        className="mes-sidebar"
        theme="light"
        breakpoint="lg"
        collapsedWidth={58}
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        width={230}
        style={{ position: 'sticky', top: 0, height: '100vh', overflow: 'auto' }}
      >
        <div className="mes-brand">
          <img src="/logo.png" alt="Fii" />
          <span>{t('app.title')}</span>
        </div>
        <Menu
          theme="light"
          mode="inline"
          items={items}
          selectedKeys={[selectedKey]}
          defaultOpenKeys={pathname.startsWith('/admin') || pathname === '/vision-config' || pathname === '/config.html' ? ['/admin'] : []}
          onClick={({ key }) => navigate(key)}
          style={{ borderInlineEnd: 0, padding: collapsed ? 4 : 12 }}
        />
      </Sider>

      <Layout>
        <Header className="mes-topbar">
          {notificationContextHolder}
          <Typography.Text className="mes-subtitle">{t('app.subtitle')}</Typography.Text>
          <Space size={16}>
            <Popover
              title={`${t('alerts.title')} - ${t('alerts.currentDay')}`}
              content={alertContent}
              trigger="click"
              placement="bottomRight"
            >
              <Badge count={alerts.length} overflowCount={99}>
                <Button type="text" aria-label={t('alerts.bellLabel')} icon={<BellOutlined />} />
              </Badge>
            </Popover>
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
                <Typography.Text className="mes-user" strong>{user}</Typography.Text>
              </Space>
            </Dropdown>
          </Space>
        </Header>

        <Content className="mes-content">
  <Breadcrumb
    style={{ marginBottom: 20 }}
    items={[{ title: t('app.title') }, ...(pathname.startsWith('/admin/') ? [{title:t('menu.admin')}] : []), { title: currentLabel ?? '' }]}
  />
  <Outlet context={{ admin, pending: access.isPending }} />
</Content>
      </Layout>
    </Layout>
  );
}
