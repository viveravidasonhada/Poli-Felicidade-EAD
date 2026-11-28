/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Marketplace from './pages/Marketplace';
import Checkout from './pages/Checkout';
import CoursePlayer from './pages/CoursePlayer';
import Management from './pages/Management';
import { AuthProvider, useAuth } from './context/AuthContext';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'teacher' | 'student';
  xp?: number;
  last_login?: string;
  avatar_url?: string;
}

function LoginRouteGate({ onLogin }: { onLogin: () => void }) {
  const { user, isPasswordRecovery } = useAuth();
  const location = useLocation();
  const isResetUrl = new URLSearchParams(location.search).get('mode') === 'reset';

  if (isPasswordRecovery || isResetUrl || !user) {
    return <Login onLogin={onLogin} />;
  }

  return <Navigate to={user.role === 'admin' || user.role === 'teacher' ? '/manage' : '/'} replace />;
}

function AppRoutes() {
  const { user, logout, refreshUser } = useAuth();

  const handleLogin = () => {
    refreshUser();
  };

  const handleLogout = () => {
    logout();
  };

  return (
    <Router>
      <Routes>
        {/* Public Showcase / Catalog */}
        <Route path="/vitrine" element={<Marketplace />} />

        {/* Checkout */}
        <Route path="/checkout/offer/:offerId" element={<Checkout user={user} onLogin={handleLogin} />} />
        <Route path="/checkout/experience/:experienceId" element={<Checkout user={user} onLogin={handleLogin} />} />
        <Route path="/checkout/:courseId" element={<Checkout user={user} onLogin={handleLogin} />} />

        {/* Login / Free Registration / Password Recovery */}
        <Route path="/login" element={<LoginRouteGate onLogin={handleLogin} />} />

        {/* Main Application Area wrapped in Layout */}
        <Route element={<Layout user={user} onLogout={handleLogout} />}>
          {/* Default Route: Admin/Teacher goes to /manage, Student goes to / (Dashboard), Public goes to /vitrine */}
          <Route
            path="/"
            element={
              !user ? (
                <Marketplace />
              ) : user.role === 'admin' || user.role === 'teacher' ? (
                <Navigate to="/manage" replace />
              ) : (
                <Dashboard user={user} />
              )
            }
          />

          {/* Explicit Preview of Student Dashboard for Admins / Teachers */}
          <Route
            path="/aluna-preview"
            element={
              user ? (
                <Dashboard user={user} isPreviewMode={user.role === 'admin' || user.role === 'teacher'} />
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route path="/preview-aluna" element={<Navigate to="/aluna-preview" replace />} />

          <Route path="/course/:id" element={<CoursePlayer user={user} />} />
          <Route path="/experiences/:id" element={<CoursePlayer user={user} />} />

          <Route
            path="/manage"
            element={
              user && (user.role === 'admin' || user.role === 'teacher') ? (
                <Management user={user} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
        </Route>

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
