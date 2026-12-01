import { useQuery } from '@tanstack/react-query';
import { Alert, Drawer, Segmented, Space, Statistic, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { fetchDetail } from './ccdApi';

interface Props {
  date: string | null; // YYYY-MM-DD, null = đóng
  initialShift?: number;
  product?: string;
  onClose: () => void;
}

export default function DayDetailDrawer({ date, initialShift, product, onClose }: Props) {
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
      title={date ? `Chi tiết ngày ${dayjs(date).format('DD/MM/YYYY')}` : ''}
    >
      <Space style={{ marginBottom: 16 }} wrap>
        <Segmented
          value={shift}
          onChange={(v) => setShift(Number(v))}
          options={[
            { label: 'Cả ngày', value: 0 },
            { label: 'Ca 1', value: 1 },
            { label: 'Ca 2', value: 2 },
            { label: 'Ca 3', value: 3 },
          ]}
        />
        <Segmented value={result} onChange={(v) => setResult(String(v))} options={['ALL', 'PASS', 'FAIL']} />
      </Space>

      <Space size={32} style={{ marginBottom: 16 }}>
        <Statistic title="Tổng" value={data.length} />
        <Statistic title="PASS" value={pass} />
        <Statistic title="FAIL" value={data.length - pass} />
        <Statistic title="Yield" value={data.length ? (pass / data.length) * 100 : 0} precision={2} suffix="%" />
      </Space>

      {error && <Alert type="error" showIcon title={(error as Error).message} style={{ marginBottom: 12 }} />}
      {data.length >= 2000 && (
        <Alert type="warning" showIcon title="Chỉ hiển thị 2000 dòng mới nhất, hãy lọc theo ca hoặc kết quả." style={{ marginBottom: 12 }} />
      )}

      <Table
        size="small"
        rowKey="Id"
        loading={isLoading}
        dataSource={data}
        pagination={{ pageSize: 15 }}
        columns={[
          { title: 'Id', dataIndex: 'Id', width: 70 },
          { title: 'Giờ', dataIndex: 'UpdatedAt', render: (v: string | null) => (v ? dayjs(v).format('HH:mm:ss') : '') },
          { title: 'Ca', dataIndex: 'Shift', width: 60 },
          { title: 'Sản phẩm', dataIndex: 'Product' },
          { title: 'SN', dataIndex: 'SN' },
          {
            title: 'Kết quả',
            dataIndex: 'Result',
            render: (v: string | null) => (v ? <Tag color={v.toUpperCase() === 'PASS' ? 'green' : 'red'}>{v}</Tag> : null),
          },
          { title: 'Mã lỗi', dataIndex: 'DefectCode' },
        ]}
      />
    </Drawer>
  );
}