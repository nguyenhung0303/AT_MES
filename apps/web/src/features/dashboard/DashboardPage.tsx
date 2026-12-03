import { useQuery } from '@tanstack/react-query';
import { ArrowRightOutlined, DatabaseOutlined } from '@ant-design/icons';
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

  return (
    <div>
      <Typography.Title level={3} style={{ marginBottom: 4 }}>{t('dash.title')}</Typography.Title>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 20 }}>{t('dash.desc')}</Typography.Paragraph>

      {error && <Alert type="error" showIcon title={(error as Error).message} style={{ marginBottom: 16 }} />}

      {isLoading ? (
        <Skeleton active />
      ) : data.length === 0 ? (
        <Empty description={t('dash.empty')} />
      ) : (
        <Row gutter={[20, 20]}>
          {data.map((tb) => {
            const page = PAGE_OF_TABLE[tb.table];
            const active = !!tb.lastUpdated && dayjs().diff(dayjs(tb.lastUpdated), 'minute') < ACTIVE_MINUTES;
            const shown = tb.columns.slice(0, MAX_COLS);
            const more = tb.columns.length - shown.length;
            return (
              <Col xs={24} md={12} xl={8} key={`${tb.schema}.${tb.table}`}>
                <Card
                  hoverable={!!page}
                  onClick={() => page && navigate(page)}
                  style={{ height: '100%', borderTop: `3px solid ${active ? '#22c55e' : '#cbd5e1'}` }}
                  title={
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <DatabaseOutlined style={{ color: '#1d4ed8' }} />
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