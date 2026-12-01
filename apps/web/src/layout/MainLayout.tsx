import {
  DashboardOutlined, DatabaseOutlined, ProfileOutlined, ScanOutlined,
} from '@ant-design/icons';
import { Layout, Menu, Typography } from 'antd';
import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';

const { Sider, Header, Content } = Layout;

const items = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: 'Tổng quan' },
  { key: '/work-orders', icon: <ProfileOutlined />, label: 'Lệnh sản xuất' },
  { key: '/vision/results', icon: <ScanOutlined />, label: 'Kết quả kiểm tra' },
  {
    key: 'master', icon: <DatabaseOutlined />, label: 'Dữ liệu gốc',
    children: [{ key: '/master-data/products', label: 'Sản phẩm' }],
  },
];

export default function MainLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} theme="dark">
        <div style={{ color: '#fff', fontWeight: 700, fontSize: 18, padding: 16, textAlign: 'center' }}>
          {collapsed ? 'MES' : 'AT MES'}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          items={items}
          selectedKeys={[pathname]}
          defaultOpenKeys={['master']}
          onClick={({ key }) => navigate(key)}
        />
      </Sider>
      <Layout>
        <Header style={{ background: '#fff', padding: '0 24px', borderBottom: '1px solid #f0f0f0' }}>
          <Typography.Text strong>Hệ thống quản lý sản xuất</Typography.Text>
        </Header>
        <Content style={{ margin: 16 }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}