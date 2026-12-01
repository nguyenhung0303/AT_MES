import { PlusOutlined } from '@ant-design/icons';
import { Button, Card, Progress, Table, Tag } from 'antd';

const data = [
  { key: 1, code: 'WO-0001', product: 'H1', qty: 1000, done: 820, status: 'Đang chạy' },
  { key: 2, code: 'WO-0002', product: 'H2', qty: 800, done: 0, status: 'Chưa bắt đầu' },
  { key: 3, code: 'WO-0003', product: 'H1', qty: 500, done: 500, status: 'Hoàn thành' },
];
const color: Record<string, string> = {
  'Đang chạy': 'blue', 'Chưa bắt đầu': 'default', 'Hoàn thành': 'green',
};

export default function WorkOrderPage() {
  return (
    <Card title="Lệnh sản xuất" extra={<Button type="primary" icon={<PlusOutlined />}>Tạo lệnh</Button>}>
      <Table
        dataSource={data}
        columns={[
          { title: 'Mã lệnh', dataIndex: 'code' },
          { title: 'Sản phẩm', dataIndex: 'product' },
          { title: 'Số lượng', dataIndex: 'qty' },
          { title: 'Tiến độ', render: (_, r) => <Progress percent={Math.round((r.done / r.qty) * 100)} /> },
          { title: 'Trạng thái', dataIndex: 'status', render: (v: string) => <Tag color={color[v]}>{v}</Tag> },
        ]}
      />
    </Card>
  );
}