import { useQuery } from '@tanstack/react-query';
import { Alert, Drawer, Segmented, Space, Statistic, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { fetchDetail } from './ccdApi';

interface Props {
  date: string | null; // YYYY-MM-DD, null = đóng
  initialShift?: number;
  product?: string;
  onClose: () => void;
}

export default function DayDetailDrawer({ date, initialShift, product, onClose }: Props) {
  const { t } = useI18n();
  const [shift, setShift] = useState<number>(initialShift ?? 0);
  const [result, setResult] = useState<string>('ALL');

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['ccd-detail', date, shift, product, result],
    queryFn: () => fetchDetail(date!, shift || undefined, product, result === 'ALL' ? undefined : result),
    enabled: !!date,
  });

  const pass = data.filter((r) => r.Result?.toUpperCase() === 'PASS').length;

  return (
    <Drawer
      open={!!date}
      onClose={onClose}
      width={760}
      destroyOnHidden
      title={date ? t('drawer.title', { d: dayjs(date).format('DD/MM/YYYY') }) : ''}
    >
      <Space style={{ marginBottom: 16 }} wrap>
        <Segmented
          value={shift}
          onChange={(v) => setShift(Number(v))}
          options={[
            { label: t('drawer.allDay'), value: 0 },
            { label: t('stats.shift1'), value: 1 },
            { label: t('stats.shift2'), value: 2 },
          ]}
        />
        <Segmented value={result} onChange={(v) => setResult(String(v))} options={['ALL', 'PASS', 'FAIL']} />
      </Space>

      <Space size={32} style={{ marginBottom: 16 }}>
        <Statistic title={t('stats.total')} value={data.length} />
        <Statistic title="PASS" value={pass} />
        <Statistic title="FAIL" value={data.length - pass} />
        <Statistic title="Yield" value={data.length ? (pass / data.length) * 100 : 0} precision={2} suffix="%" />
      </Space>

      {error && <Alert type="error" showIcon title={t('drawer.error')} style={{ marginBottom: 12 }} />}
      {data.length >= 2000 && (
        <Alert type="warning" showIcon title={t('drawer.limit')} style={{ marginBottom: 12 }} />
      )}

      <Table
        size="small"
        rowKey="Id"
        loading={isLoading}
        dataSource={data}
        pagination={{ pageSize: 15 }}
        columns={[
          { title: 'Id', dataIndex: 'Id', width: 70 },
          { title: t('drawer.colTime'), dataIndex: 'UpdatedAt', render: (v: string | null) => (v ? dayjs(v).format('HH:mm:ss') : '') },
          { title: t('drawer.colShift'), dataIndex: 'Shift', width: 60 },
          { title: t('stats.product'), dataIndex: 'Product' },
          { title: 'SN', dataIndex: 'SN' },
          {
            title: t('drawer.colResult'),
            dataIndex: 'Result',
            render: (v: string | null) => (v ? <Tag color={v.toUpperCase() === 'PASS' ? 'green' : 'red'}>{v}</Tag> : null),
          },
          { title: t('drawer.colDefect'), dataIndex: 'DefectCode' },
        ]}
      />
    </Drawer>
  );
}