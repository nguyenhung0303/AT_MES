import { useQuery } from '@tanstack/react-query';
import { Button, Card, Col, DatePicker, Empty, Row, Segmented, Space, Statistic, Table, Tag, Typography } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { useMemo, useState } from 'react';
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { EMPTY_STATS, fetchStats, type GroupBy, type Row3 } from './ccdApi';
import DayDetailDrawer from './DayDetailDrawer';

const pct = (p: number, t: number) => (t ? (p / t) * 100 : 0);
const GREEN = '#52c41a';
const RED = '#f5222d';
const yieldColor = (y: number) => (y >= 95 ? 'green' : y >= 90 ? 'orange' : 'red');

export default function CcdStatsPage() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(29, 'day'), dayjs()]);
  const [product, setProduct] = useState<string | undefined>();
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [detail, setDetail] = useState<{ date: string; shift?: number } | null>(null);

  const from = range[0].format('YYYY-MM-DD');
  const to = range[1].format('YYYY-MM-DD');

  // Tổng hợp tất cả sản phẩm (dùng cho bảng chọn sản phẩm)
  const { data: overall, isLoading: loadingAll, error: errAll } = useQuery({
    queryKey: ['ccd-stats', from, to, undefined, 'day'],
    queryFn: () => fetchStats(from, to, undefined, 'day'),
    refetchInterval: 10000,
  });

  // Thống kê riêng 1 sản phẩm (chỉ gọi khi đã chọn)
  const { data: fetched, isLoading, error } = useQuery({
    queryKey: ['ccd-stats', from, to, product, groupBy],
    queryFn: () => fetchStats(from, to, product, groupBy),
    enabled: !!product,
    refetchInterval: 10000,
  });
  const data = fetched ?? EMPTY_STATS;

  const trend = useMemo(
    () => data.trend.map((r) => ({ ...r, yield: +pct(r.pass, r.total).toFixed(2) })),
    [data],
  );

  const shiftSummary = useMemo(
    () =>
      [1, 2].map((s) => {
        const rows = data.byShift.filter((r) => r.shift === s);
        const total = rows.reduce((a, r) => a + r.total, 0);
        const pass = rows.reduce((a, r) => a + r.pass, 0);
        return { name: `Ca ${s}`, pass, fail: total - pass, yield: +pct(pass, total).toFixed(2) };
      }),
    [data],
  );

  const dayShift = useMemo(() => {
    const map = new Map<string, Record<number, Row3>>();
    data.byShift.forEach((r) => {
      const m = map.get(r.workDate) ?? {};
      m[r.shift] = r;
      map.set(r.workDate, m);
    });
    return [...map.entries()].map(([date, s]) => ({ date, s })).reverse();
  }, [data]);

  const pareto = useMemo(() => {
    const sum = data.defects.reduce((a, d) => a + d.count, 0);
    let acc = 0;
    return data.defects.map((d) => {
      acc += d.count;
      return { ...d, cumulative: +pct(acc, sum).toFixed(1) };
    });
  }, [data]);

  const s = data.summary;
  const shiftCell = (date: string, shift: number, r?: Row3) =>
    r ? (
      <a onClick={() => setDetail({ date, shift })}>
        {r.pass}/{r.total} <Tag color={yieldColor(pct(r.pass, r.total))}>{pct(r.pass, r.total).toFixed(1)}%</Tag>
      </a>
    ) : '-';

  const rangePicker = (
    <DatePicker.RangePicker
      value={range}
      allowClear={false}
      format="DD/MM/YYYY"
      onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
    />
  );

  /* ============ Màn 1: chọn sản phẩm ============ */
  if (!product) {
    return (
      <div>
        <Typography.Title level={3}>Thống kê máy CCD</Typography.Title>
        {errAll && <Typography.Text type="danger">{(errAll as Error).message}</Typography.Text>}

        <Card size="small" style={{ margin: '12px 0 16px' }}>
          <Space wrap>{rangePicker}</Space>
        </Card>

        <Card title="Chọn sản phẩm để xem biểu đồ và chi tiết">
          <Table
            rowKey="product"
            loading={loadingAll}
            pagination={false}
            dataSource={overall?.byProduct ?? []}
            locale={{ emptyText: <Empty description="Không có dữ liệu trong khoảng ngày này" /> }}
            onRow={(r) => ({ onClick: () => setProduct(r.product), style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Sản phẩm', dataIndex: 'product', render: (v: string) => <a>{v}</a> },
              { title: 'Tổng', dataIndex: 'total' },
              { title: 'PASS', dataIndex: 'pass' },
              { title: 'FAIL', dataIndex: 'fail' },
              {
                title: 'Yield',
                render: (_, r) => {
                  const y = pct(r.pass, r.total);
                  return <Tag color={yieldColor(y)}>{y.toFixed(2)}%</Tag>;
                },
              },
              { title: '', render: () => <Button type="link" size="small">Xem chi tiết</Button> },
            ]}
          />
        </Card>
      </div>
    );
  }

  /* ============ Màn 2: chi tiết 1 sản phẩm ============ */
  return (
    <div>
      <Space align="center" style={{ marginBottom: 8 }}>
        <Button icon={<ArrowLeftOutlined />} onClick={() => setProduct(undefined)}>Quay lại</Button>
        <Typography.Title level={3} style={{ margin: 0 }}>
          Thống kê máy CCD: sản phẩm {product}
        </Typography.Title>
      </Space>
      <div>
        {error && <Typography.Text type="danger">{(error as Error).message}</Typography.Text>}
        {isLoading && <Typography.Text type="secondary">Đang tải...</Typography.Text>}
      </div>

      <Card size="small" style={{ margin: '12px 0 16px' }}>
        <Space wrap>
          {rangePicker}
          <Segmented
            value={groupBy}
            onChange={(v) => setGroupBy(v as GroupBy)}
            options={[
              { label: 'Theo ngày', value: 'day' },
              { label: 'Theo tuần', value: 'week' },
              { label: 'Theo tháng', value: 'month' },
            ]}
          />
        </Space>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}><Card><Statistic title="Tổng kiểm" value={s.total} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="PASS" value={s.pass} styles={{ content: { color: GREEN } }} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="FAIL" value={s.fail} styles={{ content: { color: RED } }} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="Yield" value={pct(s.pass, s.total)} precision={2} suffix="%" /></Card></Col>
      </Row>

      <Card title="Xu hướng pass/fail và yield" style={{ marginTop: 16 }}>
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={trend}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="bucket" />
            <YAxis yAxisId="left" />
            <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" />
            <Tooltip />
            <Legend />
            <Bar yAxisId="left" dataKey="pass" name="PASS" stackId="a" fill={GREEN} />
            <Bar yAxisId="left" dataKey="fail" name="FAIL" stackId="a" fill={RED} />
            <Line yAxisId="right" type="monotone" dataKey="yield" name="Yield %" stroke="#1677ff" strokeWidth={2} />
          </ComposedChart>
        </ResponsiveContainer>
      </Card>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card title="Theo ca (cộng dồn)">
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={shiftSummary}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis yAxisId="left" />
                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" />
                <Tooltip />
                <Legend />
                <Bar yAxisId="left" dataKey="pass" name="PASS" stackId="a" fill={GREEN} />
                <Bar yAxisId="left" dataKey="fail" name="FAIL" stackId="a" fill={RED} />
                <Line yAxisId="right" type="monotone" dataKey="yield" name="Yield %" stroke="#1677ff" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="Pareto lỗi (DefectCode)">
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={pareto}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="defectCode" />
                <YAxis yAxisId="left" />
                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" />
                <Tooltip />
                <Legend />
                <Bar yAxisId="left" dataKey="count" name="Số lỗi" fill={RED} />
                <Line yAxisId="right" type="monotone" dataKey="cumulative" name="Tích lũy %" stroke="#fa8c16" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>
        </Col>
      </Row>

      <Card title="Chi tiết ngày x ca (bấm vào ngày hoặc ca để xem từng lượt kiểm)" style={{ marginTop: 16 }}>
        <Table
          rowKey="date"
          dataSource={dayShift}
          pagination={{ pageSize: 10 }}
          columns={[
            {
              title: 'Ngày',
              dataIndex: 'date',
              render: (v: string) => <a onClick={() => setDetail({ date: v })}>{dayjs(v).format('DD/MM/YYYY')}</a>,
            },
            { title: 'Ca 1 (7h30-19h30)', render: (_, r) => shiftCell(r.date, 1, r.s[1]) },
            { title: 'Ca 2 (19h30-7h30)', render: (_, r) => shiftCell(r.date, 2, r.s[2]) },
          ]}
        />
      </Card>

      <DayDetailDrawer
        key={`${detail?.date}-${detail?.shift ?? 0}`}
        date={detail?.date ?? null}
        initialShift={detail?.shift}
        product={product}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}