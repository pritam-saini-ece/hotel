import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import CustomerView from "./CustomerView";
import StaffDashboard from "./StaffDashboard";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/menu?table=1" />} />
        <Route path="/menu" element={<CustomerView />} />
        <Route path="/staff" element={<StaffDashboard />} />
      </Routes>
    </BrowserRouter>
  );
}