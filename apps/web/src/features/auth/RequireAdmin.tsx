import { Spin } from 'antd';
import { Navigate, Outlet, useOutletContext } from 'react-router-dom';

export default function RequireAdmin() {
  const { admin, pending } = useOutletContext<{ admin: boolean; pending: boolean }>();
  if (pending) return <Spin />;
  return admin ? <Outlet /> : <Navigate to="/dashboard" replace />;
}
