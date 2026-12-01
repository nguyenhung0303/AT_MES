import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import MainLayout from './layout/MainLayout';
import DashboardPage from './features/dashboard/DashboardPage';
import WorkOrderPage from './features/work-orders/WorkOrderPage';
import ProductPage from './features/master-data/ProductPage';
import CcdStatsPage from './features/vision/CcdStatsPage.tsx';
import CycleResultPage from './features/vision/CycleResultPage';
import ComingSoonPage from './features/placeholder/ComingSoonPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<MainLayout />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/work-orders" element={<WorkOrderPage />} />
          <Route path="/ccd/stats" element={<CcdStatsPage />} />
          <Route path="/ccd/results" element={<CycleResultPage />} />
          <Route path="/screw" element={<ComingSoonPage title="Máy Screw (bắt vít)" />} />
          <Route path="/check-weight" element={<ComingSoonPage title="Máy Check Weight" />} />
          <Route path="/master-data/products" element={<ProductPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}