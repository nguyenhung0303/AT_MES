import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BellOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Empty, List, notification, Popover, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { getUser } from '../auth';
import { useI18n } from '../i18n/useI18n';
import { request } from '../features/vision-config/configApi';

type Revision = { version: number; by: string; kind?: string; at: string; savedAt?: string };
type Catalog = { models: { model: string; history: Revision[] }[] };

function recentChanges({ models }: Catalog) {
  return models.flatMap(({ model, history }) => history
    .filter(r => r.kind === 'config' || r.kind === 'AutoRun' || r.kind === 'restore')
    .map(r => ({ ...r, model, key: JSON.stringify([model, r.version]) })))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.version - a.version)
    .slice(0, 20);
}

function readKeys(key: string): string[] {
  try {
    const keys = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(keys) ? keys.slice(0, 20) : [];
  } catch { return []; }
}

type Props = { admin: boolean; qualityCount: number; children: ReactNode };

export default function NotificationBell({ admin, qualityCount, children }: Props) {
  const { lang, t } = useI18n();
  const user = getUser();
  const storageKey = 'mes.changes.read.' + user;
  const [read, setRead] = useState(() => readKeys(storageKey));
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('quality');
  const [toast, holder] = notification.useNotification();
  const previous = useRef<Set<string> | null>(null);
  const changes = useQuery({
    queryKey: ['model-library', user],
    queryFn: () => request<Catalog>('models'),
    select: recentChanges,
    enabled: admin,
    refetchInterval: 30000,
    retry: 1,
  });

  const s = (vi: string, en: string, zh: string) => lang === 'vi' ? vi : lang === 'zh' ? zh : en;
  const title = s('Chỉnh sửa chương trình', 'Program changes', '程序修改');
  const restore = s('Khôi phục', 'Restore', '恢复');
  const rows = admin ? changes.data : undefined;
  const unread = rows?.filter(row => !read.includes(row.key)).length ?? 0;
  const viewing = open && tab === 'changes' && admin;

  useEffect(() => {
    if (!rows) return;
    const prior = previous.current;
    previous.current = new Set(rows.map(row => row.key));
    if (!prior || viewing) return;
    const added = rows.filter(row => !prior.has(row.key));
    if (!added.length) return;
    const first = added[0];
    toast.info({
      key: 'program-changes',
      message: title + (added.length > 1 ? ' (' + added.length + ')' : ''),
      description: [first.by, first.kind === 'restore' ? restore : first.kind === 'config' ? 'Config' : 'AutoRun',
        first.model, 'V' + first.version].join(' · '),
      duration: 8,
    });
  }, [rows, viewing, title, restore, toast]);

  const markRead = () => {
    if (!viewing || !rows || !unread) return;
    const keys = rows.map(row => row.key);
    setRead(keys);
    try { localStorage.setItem(storageKey, JSON.stringify(keys)); } catch { /* Keep session state. */ }
  };
  const qualityTitle = t('alerts.title') + ' · ' + t('alerts.currentDay');
  const history = (
    <List
      size="small"
      loading={changes.isLoading}
      style={{ maxHeight: '55vh', overflowY: 'auto' }}
      dataSource={rows}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={changes.isError
        ? t('alerts.loadError') : s('Chưa có chỉnh sửa', 'No edits yet', '暂无修改')} /> }}
      renderItem={row => (
        <List.Item style={{ background: read.includes(row.key) ? undefined : 'rgba(22,119,255,0.06)', padding: '9px 10px' }}>
          <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography.Text strong>{row.model}</Typography.Text> · V{row.version}
            <div style={{ marginTop: 4 }}>
              <Tag color={row.kind === 'restore' ? 'orange' : row.kind === 'config' ? 'blue' : 'purple'}>
                {row.kind === 'restore' ? restore : row.kind === 'config' ? 'Config' : 'AutoRun'}
              </Tag>
              {row.by || 'VISION'} · <Typography.Text type="secondary">{dayjs(row.savedAt || row.at).format('DD/MM/YYYY HH:mm:ss')}</Typography.Text>
            </div>
          </div>
        </List.Item>
      )}
    />
  );

  return (
    <>
      {holder}
      <Popover
        trigger="click"
        placement="bottomRight"
        open={open}
        onOpenChange={next => {
          if (!next) markRead();
          else setTab(admin && unread ? 'changes' : 'quality');
          setOpen(next);
        }}
        title={admin ? s('Thông báo', 'Notifications', '通知') : qualityTitle}
        content={admin ? (
          <Tabs
            style={{ width: 'min(435px, 85vw)' }}
            activeKey={tab}
            onChange={next => { markRead(); setTab(next); }}
            items={[
              { key: 'quality', label: t('alerts.title') + ' (' + qualityCount + ')', children },
              { key: 'changes', label: title + (unread ? ' (' + unread + ')' : ''), children: history },
            ]}
          />
        ) : children}
      >
        <Badge count={qualityCount + unread} overflowCount={99}>
          <Button type="text" aria-label={admin ? s('Thông báo', 'Notifications', '通知') : t('alerts.bellLabel')} icon={<BellOutlined />} />
        </Badge>
      </Popover>
    </>
  );
}
