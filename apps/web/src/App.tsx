import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import MainLayout from './layout/MainLayout';
import DashboardPage from './features/dashboard/DashboardPage';
import CcdStatsPage from './features/vision/CcdStatsPage';
import CycleResultPage from './features/vision/CycleResultPage';
import VisionConfigPage from './features/vision-config/VisionConfigPage';
import FilesPage from './features/files/FilesPage';
import SettingsPage from './features/settings/SettingsPage';
import LoginPage from './features/auth/LoginPage';
import RequireAdmin from './features/auth/RequireAdmin';
import RequireAuth from './features/auth/RequireAuth';
import AdminPage from './features/admin/AdminPage';
import AdminSettingsPage from './features/admin/AdminSettingsPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<MainLayout />}>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/ccd/stats" element={<CcdStatsPage />} />
            <Route path="/ccd/results" element={<CycleResultPage />} />
            <Route path="/files" element={<FilesPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route element={<RequireAdmin />}>
              <Route path="/admin" element={<Navigate to="/admin/data" replace />} /> 
              <Route path="/vision-config" element={<Navigate to="/admin/vision-config" replace />} />
              <Route path="/config.html" element={<Navigate to="/admin/vision-config" replace />} />
              <Route path="/admin/vision-config" element={<VisionConfigPage />} />
              <Route path="/admin/data" element={<AdminPage />} />
              <Route path="/admin/settings" element={<AdminSettingsPage />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
