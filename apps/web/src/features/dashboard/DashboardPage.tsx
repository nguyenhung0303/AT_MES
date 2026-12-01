import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Col, Empty, Row, Skeleton, Statistic, Tag, Typography } from 'antd';
import { DatabaseOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';

interface MachineTable {
  schema: string;
  table: string;
  rows: number;
  columns: string[];
  lastUpdated: string | null;
}

const API = 'http://localhost:3000/api/machines';

// Bảng nào đã có trang riêng thì khai báo ở đây, bảng khác để trống
const PAGE_OF_TABLE: Record<string, string> = {
  CCD: '/ccd/stats',
};

export default function DashboardPage() {
  const navigate = useNavigate();

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['machines'],
    queryFn: async (): Promise<MachineTable[]> => {
      const res = await fetch(API);
      if (!res.ok) throw new Error('Không đọc được danh sách bảng từ CCD_MES');
      return res.json();
    },
    refetchInterval: 10000,
  });

  return (
    <div>
      <Typography.Title level={3}>Tổng quan</Typography.Title>
      <Typography.Paragraph type="secondary">
        Danh sách bảng đọc từ database CCD_MES. Mỗi bảng tương ứng một loại máy.
      </Typography.Paragraph>

      {error && <Alert type="error" showIcon message={(error as Error).message} style={{ marginBottom: 16 }} />}

      {isLoading ? (
        <Skeleton active />
      ) : data.length === 0 ? (
        <Empty description="Database chưa có bảng nào" />
      ) : (
        <Row gutter={[16, 16]}>
          {data.map((t) => {
            const page = PAGE_OF_TABLE[t.table];
            return (
              <Col xs={24} md={12} xl={8} key={`${t.schema}.${t.table}`}>
                <Card
                  hoverable={!!page}
                  onClick={() => page && navigate(page)}
                  title={
                    <span>
                      <DatabaseOutlined /> {t.table}
                    </span>
                  }
                  extra={<Tag color={page ? 'blue' : 'default'}>{page ? 'Có trang thống kê' : 'Chưa có trang'}</Tag>}
                >
                  <Row gutter={16}>
                    <Col span={12}><Statistic title="Số dòng dữ liệu" value={t.rows} /></Col>
                    <Col span={12}>
                      <Statistic
                        title="Cập nhật gần nhất"
                        value={t.lastUpdated ? dayjs(t.lastUpdated).format('DD/MM HH:mm:ss') : 'N/A'}
                        valueStyle={{ fontSize: 16 }}
                      />
                    </Col>
                  </Row>
                  <div style={{ marginTop: 12 }}>
                    {t.columns.map((c) => (
                      <Tag key={c} style={{ marginBottom: 4 }}>{c}</Tag>
                    ))}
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