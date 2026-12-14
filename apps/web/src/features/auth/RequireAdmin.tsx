import { Navigate, Outlet } from 'react-router-dom';
import { isAdmin } from '../../auth';

export default function RequireAdmin() {
  return isAdmin() ? <Outlet /> : <Navigate to="/dashboard" replace />;
}
