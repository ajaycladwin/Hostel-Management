import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import DashboardLayout from './layouts/DashboardLayout';
import ProtectedRoute from './components/ProtectedRoute';

// Pages
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Residents from './pages/Residents';
import Rooms from './pages/Rooms';
import Maintenance from './pages/Maintenance';
import Billing from './pages/Billing';
import Payment from './pages/Payment';
import PaymentReceipt from './pages/PaymentReceipt';
import Expenses from './pages/Expenses';
import Reports from './pages/Reports';
import Backups from './pages/Backups';
import Notifications from './pages/Notifications';
import MyNotifications from './pages/MyNotifications';
import Profile from './pages/Profile';
import NotFound from './pages/NotFound';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public Route */}
        <Route path="/login" element={<Login />} />
        
        {/* Protected Routes inside DashboardLayout */}
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<DashboardLayout />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="maintenance" element={<Maintenance />} />
            <Route path="billing" element={<Billing />} />
            <Route path="payment/:id" element={<Payment />} />
            <Route path="payment/:id/receipt/:paymentId" element={<PaymentReceipt />} />
            <Route path="profile" element={<Profile />} />
            <Route path="my-notifications" element={<MyNotifications />} />

            {/* Admin only routes */}
            <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
              <Route path="expenses" element={<Expenses />} />
              <Route path="backups" element={<Backups />} />
              <Route path="notifications" element={<Notifications />} />
            </Route>

            {/* Admin and Staff only routes */}
            <Route element={<ProtectedRoute allowedRoles={['admin', 'staff']} />}>
              <Route path="residents" element={<Residents />} />
              <Route path="rooms" element={<Rooms />} />
              <Route path="reports" element={<Reports />} />
            </Route>
          </Route>
        </Route>
        
        {/* Catch all 404 */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
