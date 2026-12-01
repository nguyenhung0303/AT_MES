import { useQuery } from '@tanstack/react-query';
import { Card, Input, Select, Space, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { fetchResults } from './ccdApi';

export default function CycleResultPage() {
  const [keyword, setKeyword] = useState('');
  const [result, setResult] = useState<string | undefined>();

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['cycle-results'],
    queryFn: () => fetchResults(500),
    refetchInterval: 5000,
  });

  const filtered = data.filter(
    (r) =>
      (!result || r.Result === result) &&
      (!keyword || `${r.Product ?? ''} ${r.SN ?? ''}`.toLowerCase().includes(keyword.toLowerCase())),
  );

  const pass = data.filter((r) => r.Result === 'PASS').length;

  return (
    <div>
      <Typography.Title level={3}>Dữ liệu chi tiết máy CCD</Typography.Title>

      <Space style={{ marginBottom: 16 }} wrap>
        <Card size="small">Tổng: <b>{data.length}</b></Card>
        <Card size="small">PASS: <b>{pass}</b></Card>
        <Card size="small">FAIL: <b>{data.length - pass}</b></Card>
        <Card size="small">Yield: <b>{data.length ? ((pass / data.length) * 100).toFixed(1) : 0}%</b></Card>
      </Space>

      <Space style={{ marginBottom: 16, display: 'flex' }}>
        <Input.Search placeholder="Tìm theo sản phẩm hoặc SN" allowClear
          onChange={(e) => setKeyword(e.target.value)} style={{ width: 280 }} />
        <Select placeholder="Kết quả" allowClear style={{ width: 140 }} onChange={setResult}
          options={[{ value: 'PASS' }, { value: 'FAIL' }]} />
      </Space>

      {error && <Typography.Text type="danger">{(error as Error).message}</Typography.Text>}

      <Table
        rowKey="Id"
        loading={isLoading}
        dataSource={filtered}
        pagination={{ pageSize: 20 }}
        columns={[
          { title: 'Id', dataIndex: 'Id', width: 70 },
          { title: 'Sản phẩm', dataIndex: 'Product' },
          { title: 'SN', dataIndex: 'SN' },
          {
            title: 'Kết quả', dataIndex: 'Result',
            render: (v: string | null) => (v ? <Tag color={v === 'PASS' ? 'green' : 'red'}>{v}</Tag> : null),
          },
          { title: 'Mã lỗi', dataIndex: 'DefectCode' },
          {
            title: 'Thời gian', dataIndex: 'UpdatedAt',
            render: (v: string | null) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm:ss') : ''),
          },
        ]}
      />
    </div>
  );
}