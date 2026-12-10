import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { DeleteOutlined, EditOutlined, ReloadOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons';
import {
  Alert, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tabs, Tag, Typography, message,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { apiFetch, isAdmin } from '../../auth';
import { API_BASE } from '../../config';
import { fetchProducts } from '../vision/ccdApi';

const API = `${API_BASE}/admin`;

interface Rec {
  Id: number; Product: string | null; SN: string | null; SN1: string | null; SN2: string | null; SN3: string | null;
  Result: string | null; DefectCode: string | null; UpdatedAt: string; WorkDate: string; Shift: number;
}
interface Filters {
  product?: string; result?: string; shift?: number; defectCode: string; keyword: string;
  range: [Dayjs, Dayjs] | null;
}
const EMPTY: Filters = { defectCode: '', keyword: '', range: null };

const json = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || 'Thao tác thất bại');
  return body as T;
}

export default function AdminPage() {
  if (!isAdmin()) return <Navigate to="/dashboard" replace />;

  const qc = useQueryClient();
  const [form, setForm] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [editing, setEditing] = useState<Rec | null>(null);
  const [delLimit, setDelLimit] = useState<number | null>(null);
  const [newestFirst, setNewestFirst] = useState(true);
  const [editForm] = Form.useForm();

  const { data: products = [] } = useQuery({ queryKey: ['ccd-products'], queryFn: fetchProducts });

  const filterParams = (f: Filters) => {
    const qs = new URLSearchParams();
    if (f.product) qs.set('product', f.product);
    if (f.result) qs.set('result', f.result);
    if (f.shift) qs.set('shift', String(f.shift));
    if (f.defectCode.trim()) qs.set('defectCode', f.defectCode.trim());
    if (f.keyword.trim()) qs.set('keyword', f.keyword.trim());
    if (f.range) {
      qs.set('from', f.range[0].format('YYYY-MM-DD'));
      qs.set('to', f.range[1].format('YYYY-MM-DD'));
    }
    return qs;
  };

  const { data, isFetching, error } = useQuery({
    queryKey: ['admin-records', applied, page, pageSize],
    queryFn: () => {
      const qs = filterParams(applied);
      qs.set('page', String(page));
      qs.set('pageSize', String(pageSize));
      return call<{ total: number; items: Rec[] }>(`${API}/records?${qs}`);
    },
    placeholderData: keepPreviousData,
  });

  const { data: audit = [] } = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => call<{ id: string; username: string; action: string; detail: string; createdAt: string }[]>(`${API}/audit`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin-records'] });
    qc.invalidateQueries({ queryKey: ['admin-audit'] });
    qc.invalidateQueries({ queryKey: ['ccd-stats'] });
    qc.invalidateQueries({ queryKey: ['ccd-grid'] });
  };

  const doSearch = () => { setPage(1); setApplied(form); };
  const set = (patch: Partial<Filters>) => setForm((f) => ({ ...f, ...patch }));

  const openEdit = (r: Rec) => {
    setEditing(r);
    editForm.setFieldsValue({
      Product: r.Product, SN: r.SN, SN1: r.SN1, SN2: r.SN2, SN3: r.SN3,
      Result: r.Result, DefectCode: r.DefectCode, UpdatedAt: dayjs(r.UpdatedAt),
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const v = await editForm.validateFields();
    try {
      await call(`${API}/records/${editing.Id}`, {
        method: 'PATCH',
        ...json({ ...v, UpdatedAt: (v.UpdatedAt as Dayjs).format('YYYY-MM-DD HH:mm:ss') }),
      });
      message.success('Đã cập nhật');
      setEditing(null);
      refresh();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  const removeOne = async (id: number) => {
    try {
      await call(`${API}/records/${id}`, { method: 'DELETE' });
      message.success('Đã xóa');
      refresh();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  // xóa hàng loạt theo bộ lọc đang áp dụng: đếm trước, xác nhận rồi mới xóa
  const bulkDelete = async () => {
    if (!applied.range) return message.warning('Hãy chọn khoảng ngày và bấm Tìm kiếm trước khi xóa hàng loạt');
    const filter = Object.fromEntries(filterParams(applied));
    const limit = delLimit ?? undefined;
    try {
      const { count, total } = await call<{ count: number; total?: number }>(`${API}/records/delete-by-filter`, {
        method: 'POST', ...json({ filter, dryRun: true, limit, newestFirst }),
      });
      if (!count) return message.info('Không có dòng nào khớp bộ lọc');
      Modal.confirm({
        title: `Xóa vĩnh viễn ${count.toLocaleString()} dòng${total && total !== count ? ` (trong ${total.toLocaleString()} dòng khớp)` : ''}?`,
        icon: <WarningOutlined />,
        okText: 'Xóa',
        okButtonProps: { danger: true },
        cancelText: 'Hủy',
        content: `Khoảng ${applied.range![0].format('DD/MM/YYYY')} đến ${applied.range![1].format('DD/MM/YYYY')}` +
          `${applied.product ? `, sản phẩm ${applied.product}` : ', tất cả sản phẩm'}` +
          `${applied.result ? `, kết quả ${applied.result}` : ''}` +
          `${applied.shift ? `, ca ${applied.shift}` : ''}` +
          `${limit ? `, ${newestFirst ? 'mới nhất' : 'cũ nhất'} trước` : ''}. Không thể hoàn tác.`,
        onOk: async () => {
          const r = await call<{ deleted: number }>(`${API}/records/delete-by-filter`, {
            method: 'POST', ...json({ filter, dryRun: false, limit, newestFirst }),
          });
          message.success(`Đã xóa ${r.deleted} dòng`);
          refresh();
        },
      });
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <div>
      <Typography.Title level={3}>Quản trị dữ liệu CCD</Typography.Title>
      <Alert
        type="warning" showIcon style={{ marginBottom: 16 }}
        title="Mọi thay đổi ảnh hưởng trực tiếp đến dữ liệu thống kê và được ghi nhật ký. Xóa là vĩnh viễn, hãy backup trước."
      />

      <Tabs
        items={[
          {
            key: 'data',
            label: 'Dữ liệu',
            children: (
              <>
                <Card size="small" style={{ marginBottom: 16 }}>
                  <Space wrap>
                    <Select allowClear placeholder="Sản phẩm" style={{ width: 220 }} showSearch value={form.product}
                      onChange={(v) => set({ product: v })} options={products.map((p) => ({ value: p }))} />
                    <DatePicker.RangePicker format="DD/MM/YYYY" value={form.range}
                      onChange={(v) => set({ range: v && v[0] && v[1] ? [v[0], v[1]] : null })} />
                    <Select allowClear placeholder="Ca" style={{ width: 110 }} value={form.shift}
                      onChange={(v) => set({ shift: v })} options={[{ value: 1, label: 'Ca 1' }, { value: 2, label: 'Ca 2' }]} />
                    <Select allowClear placeholder="Kết quả" style={{ width: 120 }} value={form.result}
                      onChange={(v) => set({ result: v })} options={[{ value: 'PASS' }, { value: 'FAIL' }]} />
                    <Input allowClear placeholder="Mã lỗi" style={{ width: 130 }} value={form.defectCode}
                      onChange={(e) => set({ defectCode: e.target.value })} onPressEnter={doSearch} />
                    <Input allowClear placeholder="SN" style={{ width: 170 }} value={form.keyword}
                      onChange={(e) => set({ keyword: e.target.value })} onPressEnter={doSearch} />
                    <Button type="primary" icon={<SearchOutlined />} onClick={doSearch}>Tìm kiếm</Button>
                    <Button icon={<ReloadOutlined />} onClick={() => { setForm(EMPTY); setApplied(EMPTY); setPage(1); }}>Xóa lọc</Button>
                    <InputNumber min={1} placeholder="Số lượng xóa" value={delLimit} onChange={setDelLimit} style={{ width: 130 }} />
                    <Select value={newestFirst ? 'new' : 'old'} onChange={(v) => setNewestFirst(v === 'new')} style={{ width: 140 }}
                      options={[{ value: 'new', label: 'Mới nhất trước' }, { value: 'old', label: 'Cũ nhất trước' }]} />
                    <Button danger icon={<DeleteOutlined />} onClick={bulkDelete}>Xóa kết quả lọc</Button>
                  </Space>
                </Card>

                {error && <Typography.Text type="danger">{(error as Error).message}</Typography.Text>}

                <Card title={`Tìm thấy: ${(data?.total ?? 0).toLocaleString()} dòng`}>
                  <Table<Rec>
                    rowKey="Id" size="small" loading={isFetching} dataSource={data?.items ?? []}
                    scroll={{ x: 'max-content' }}
                    pagination={{
                      current: page, pageSize, total: data?.total ?? 0, showSizeChanger: true,
                      pageSizeOptions: [20, 50, 100, 200],
                      onChange: (p, ps) => { setPage(p); setPageSize(ps); },
                    }}
                    columns={[
                      { title: 'Id', dataIndex: 'Id', width: 80 },
                      { title: 'Thời gian', dataIndex: 'UpdatedAt' },
                      { title: 'Ngày LV', dataIndex: 'WorkDate' },
                      { title: 'Ca', dataIndex: 'Shift', width: 60 },
                      { title: 'Sản phẩm', dataIndex: 'Product' },
                      { title: 'SN', dataIndex: 'SN' },
                      {
                        title: 'Kết quả', dataIndex: 'Result',
                        render: (v: string | null) => (v ? <Tag color={v.toUpperCase() === 'PASS' ? 'green' : 'red'}>{v}</Tag> : null),
                      },
                      { title: 'Mã lỗi', dataIndex: 'DefectCode' },
                      {
                        title: '', width: 120, fixed: 'right',
                        render: (_, r) => (
                          <Space>
                            <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} />
                            <Popconfirm title="Xóa dòng này?" okText="Xóa" cancelText="Hủy" onConfirm={() => removeOne(r.Id)}>
                              <Button size="small" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                          </Space>
                        ),
                      },
                    ]}
                  />
                </Card>
              </>
            ),
          },
          {
            key: 'audit',
            label: 'Nhật ký thao tác',
            children: (
              <Table
                rowKey="id" size="small" dataSource={audit} pagination={{ pageSize: 15 }}
                columns={[
                  { title: 'Thời gian', dataIndex: 'createdAt', width: 170, render: (v: string) => dayjs(v).format('DD/MM/YYYY HH:mm:ss') },
                  { title: 'Người thực hiện', dataIndex: 'username', width: 150 },
                  { title: 'Hành động', dataIndex: 'action', width: 160 },
                  { title: 'Chi tiết', dataIndex: 'detail', ellipsis: true },
                ]}
              />
            ),
          },
        ]}
      />

      <Modal
        open={!!editing} title={`Sửa dòng #${editing?.Id}`} okText="Lưu" cancelText="Hủy"
        onOk={saveEdit} onCancel={() => setEditing(null)} destroyOnHidden
      >
        <Form form={editForm} layout="vertical">
          <Form.Item name="Product" label="Sản phẩm" rules={[{ required: true }]}><Input maxLength={100} /></Form.Item>
          <Form.Item name="Result" label="Kết quả" rules={[{ required: true }]}>
            <Select options={[{ value: 'PASS' }, { value: 'FAIL' }]} />
          </Form.Item>
          <Form.Item name="DefectCode" label="Mã lỗi (để trống nếu PASS)"><Input maxLength={50} /></Form.Item>
          <Form.Item name="SN" label="SN"><Input maxLength={100} /></Form.Item>
          <Space>
            <Form.Item name="SN1" label="SN1"><Input maxLength={100} /></Form.Item>
            <Form.Item name="SN2" label="SN2"><Input maxLength={100} /></Form.Item>
            <Form.Item name="SN3" label="SN3"><Input maxLength={100} /></Form.Item>
          </Space>
          <Form.Item name="UpdatedAt" label="Thời gian" rules={[{ required: true }]}>
            <DatePicker showTime format="DD/MM/YYYY HH:mm:ss" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}