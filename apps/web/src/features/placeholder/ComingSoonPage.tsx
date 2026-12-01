import { Card, Empty } from 'antd';

export default function ComingSoonPage({ title }: { title: string }) {
  return (
    <Card title={title}>
      <Empty description="Chưa có dữ liệu, sẽ bổ sung sau" />
    </Card>
  );
}