import { useQuery } from '@tanstack/react-query';
import { ArrowRightOutlined, DatabaseOutlined, DesktopOutlined, CheckCircleOutlined, PauseCircleOutlined } from '@ant-design/icons';
import { Alert, Badge, Card, Col, Empty, Row, Skeleton, Statistic, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../auth';
import { API_BASE } from '../../config';
import { useI18n } from '../../i18n/useI18n';

interface MachineTable {
  schema: string;
  table: string;
  rows: number;
  columns: string[];
  lastUpdated: string | null;
}

const API = `${API_BASE}/machines`;
const PAGE_OF_TABLE: Record<string, string> = { CCD: '/ccd/stats' };
const ACTIVE_MINUTES = 10; // có dữ liệu trong 10 phút gần nhất = đang hoạt động
const MAX_COLS = 6;

function isActive(tb: MachineTable) {
  return !!tb.lastUpdated && dayjs().diff(dayjs(tb.lastUpdated), 'minute') < ACTIVE_MINUTES;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { t } = useI18n();

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['machines'],
    queryFn: async (): Promise<MachineTable[]> => {
      const res = await apiFetch(API);
      if (!res.ok) throw new Error(t('dash.error'));
      return res.json();
    },
    refetchInterval: 10000,
  });

  const online = data.filter(isActive).length;
  const metrics = [
    { title: t('dash.rows'), value: data.reduce((n, tb) => n + Number(tb.rows), 0), icon: <DatabaseOutlined /> },
    { title: t('dash.online'), value: online, icon: <CheckCircleOutlined /> },
    { title: t('dash.idle'), value: data.length - online, icon: <PauseCircleOutlined /> },
  ];

  return (
    <div className="mes-dashboard">
      <Typography.Title level={3} style={{ margin: '0 0 4px' }}>{t('dash.title')}</Typography.Title>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 20 }}>{t('dash.desc')}</Typography.Paragraph>

      {!isLoading && !error && data.length > 0 && (
        <div className="mes-metrics">
          {metrics.map(item => (
            <div key={item.title}>
              {item.icon}
              <Statistic title={item.title} value={item.value} />
            </div>
          ))}
        </div>
      )}

      {error && <Alert type="error" showIcon title={(error as Error).message} style={{ marginBottom: 16 }} />}

      {isLoading ? (
        <Skeleton active />
      ) : data.length === 0 ? (
        <Empty description={t('dash.empty')} />
      ) : (
        <Row gutter={[20, 20]}>
          {data.map((tb) => {
            const page = PAGE_OF_TABLE[tb.table];
            const active = isActive(tb);
            const shown = tb.columns.slice(0, MAX_COLS);
            const more = tb.columns.length - shown.length;
            return (
              <Col xs={24} md={12} xl={8} key={`${tb.schema}.${tb.table}`}>
                <Card
                  hoverable={!!page}
                  onClick={() => page && navigate(page)}
                  className="mes-machine"
                  role={page ? 'link' : undefined}
                  tabIndex={page ? 0 : undefined}
                  onKeyDown={e => { if (page && e.key === 'Enter') navigate(page); }}
                  title={
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <DesktopOutlined className="mes-device" />
                      <strong>{tb.table}</strong>
                    </span>
                  }
                  extra={
                    <Badge status={active ? 'success' : 'default'} text={active ? t('dash.online') : t('dash.idle')} />
                  }
                >
                  <Row gutter={16}>
                    <Col span={11}>
                      <Statistic title={t('dash.rows')} value={tb.rows} />
                    </Col>
                    <Col span={13}>
                      <Statistic
                        title={t('dash.lastUpdated')}
                        value={tb.lastUpdated ? dayjs(tb.lastUpdated).format('DD/MM HH:mm:ss') : 'N/A'}
                        styles={{ content: { fontSize: 18 } }}
                      />
                    </Col>
                  </Row>

                

                  <div style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {shown.map((c) => <Tag key={c} bordered={false}>{c}</Tag>)}
                    {more > 0 && <Tag bordered={false}>+{more}</Tag>}
                  </div>

                  <div style={{ marginTop: 16, color: page ? '#1d4ed8' : '#94a3b8', fontSize: 13 }}>
                    {page ? <>{t('dash.hasPage')} <ArrowRightOutlined /></> : t('dash.noPage')}
                  </div>
                </Card>
              </Col>
            );
          })}
        </Row>
      )}
    </div>
  );
}
