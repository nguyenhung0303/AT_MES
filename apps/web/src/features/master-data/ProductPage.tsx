import { PlusOutlined } from '@ant-design/icons';
import { Button, Card, Table, Tag } from 'antd';

const data = [
  { key: 1, code: 'H1', name: 'Bo mạch H1', unit: 'PCS', active: true },
  { key: 2, code: 'H2', name: 'Bo mạch H2', unit: 'PCS', active: true },
];

export default function ProductPage() {
  return (
    <Card title="Sản phẩm" extra={<Button type="primary" icon={<PlusOutlined />}>Thêm sản phẩm</Button>}>
      <Table
        dataSource={data}
        columns={[
          { title: 'Mã', dataIndex: 'code' },
          { title: 'Tên', dataIndex: 'name' },
          { title: 'ĐVT', dataIndex: 'unit' },
          {
            title: 'Trạng thái',
            dataIndex: 'active',
            render: (v: boolean) => <Tag color={v ? 'green' : 'default'}>{v ? 'Hoạt động' : 'Ngừng'}</Tag>,
          },
        ]}
      />
    </Card>
  );
}