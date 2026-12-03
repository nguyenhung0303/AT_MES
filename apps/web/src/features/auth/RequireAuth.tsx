import { Navigate, Outlet } from 'react-router-dom';
import { getToken } from '../../auth';

export default function RequireAuth() {
  return getToken() ? <Outlet /> : <Navigate to="/login" replace />;
}