import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import CustomerView from "./CustomerView";
import StaffDashboard from "./StaffDashboard";
import AuthPage from "./AuthPage";
import AdminPage from "./AdminPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/r/:slug/t/:token" element={<CustomerView />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/staff" element={<StaffDashboard />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
