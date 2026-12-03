import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SearchOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Card, DatePicker, Input, Select, Space, Table, Tag, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { fetchProducts, fetchSearch } from './ccdApi';

interface Filters {
  keyword: string;
  product?: string;
  result?: string;
  defectCode: string;
  range: [Dayjs, Dayjs] | null;
}
const EMPTY: Filters = { keyword: '', defectCode: '', range: null };

export default function CycleResultPage() {
  const { t } = useI18n();
  const [form, setForm] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const { data: products = [] } = useQuery({ queryKey: ['ccd-products'], queryFn: fetchProducts });

  const { data, isFetching, error } = useQuery({
    queryKey: ['ccd-search', applied, page, pageSize],
    queryFn: () =>
      fetchSearch({
        keyword: applied.keyword.trim(),
        product: applied.product,
        result: applied.result,
        defectCode: applied.defectCode.trim(),
        from: applied.range?.[0].format('YYYY-MM-DD'),
        to: applied.range?.[1].format('YYYY-MM-DD'),
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
  });

  const doSearch = () => { setPage(1); setApplied(form); };
  const doReset = () => { setForm(EMPTY); setApplied(EMPTY); setPage(1); };
  const set = (patch: Partial<Filters>) => setForm((f) => ({ ...f, ...patch }));
  const fmt = (n: number) => n.toLocaleString();

  return (
    <div>
      <Typography.Title level={3}>{t('search.title')}</Typography.Title>

      <Card size="small" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Input
            allowClear
            style={{ width: 260 }}
            placeholder={t('search.keywordPh')}
            prefix={<SearchOutlined />}
            value={form.keyword}
            onChange={(e) => set({ keyword: e.target.value })}
            onPressEnter={doSearch}
          />
          <Select
            allowClear
            placeholder={t('search.product')}
            style={{ width: 150 }}
            value={form.product}
            onChange={(v) => set({ product: v })}
            options={products.map((p) => ({ value: p }))}
          />
          <Select
            allowClear
            placeholder={t('search.result')}
            style={{ width: 120 }}
            value={form.result}
            onChange={(v) => set({ result: v })}
            options={[{ value: 'PASS' }, { value: 'FAIL' }]}
          />
          <Input
            allowClear
            style={{ width: 150 }}
            placeholder={t('search.defectPh')}
            value={form.defectCode}
            onChange={(e) => set({ defectCode: e.target.value })}
            onPressEnter={doSearch}
          />
          <DatePicker.RangePicker
            format="DD/MM/YYYY"
            value={form.range}
            onChange={(v) => set({ range: v && v[0] && v[1] ? [v[0], v[1]] : null })}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={doSearch}>{t('search.btnSearch')}</Button>
          <Button icon={<ReloadOutlined />} onClick={doReset}>{t('search.btnReset')}</Button>
        </Space>
      </Card>

      {error && <Typography.Text type="danger">{t('search.error')}</Typography.Text>}

      <Card title={t('search.found', { n: fmt(data?.total ?? 0) })}>
        <Table
          rowKey="Id"
          loading={isFetching}
          dataSource={data?.items ?? []}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page,
            pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [20, 50, 100, 200],
            showTotal: (n) => t('search.rowsTotal', { n: fmt(n) }),
            onChange: (p, ps) => { setPage(p); setPageSize(ps); },
          }}
          columns={[
            { title: 'Id', dataIndex: 'Id', width: 80 },
            { title: t('search.colTime'), dataIndex: 'UpdatedAt', render: (v: string | null) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm:ss') : '') },
            { title: t('search.colProduct'), dataIndex: 'Product' },
            { title: 'SN', dataIndex: 'SN' },
            { title: 'SN1', dataIndex: 'SN1' },
            { title: 'SN2', dataIndex: 'SN2' },
            { title: 'SN3', dataIndex: 'SN3' },
            {
              title: t('search.colResult'),
              dataIndex: 'Result',
              render: (v: string | null) => (v ? <Tag color={v.toUpperCase() === 'PASS' ? 'green' : 'red'}>{v}</Tag> : null),
            },
            { title: t('search.colDefect'), dataIndex: 'DefectCode' },
          ]}
        />
      </Card>
    </div>
  );
}