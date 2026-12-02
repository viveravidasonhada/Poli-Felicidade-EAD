/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Marketplace from './pages/Marketplace';
import Checkout from './pages/Checkout';
import CoursePlayer from './pages/CoursePlayer';
import Management from './pages/Management';
import { AuthProvider, useAuth } from './context/AuthContext';
import { apiFetch } from './lib/api';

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

function PageLoader() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center">
      <div className="w-8 h-8 rounded-full border-2 border-brand-primary border-t-transparent animate-spin" />
    </div>
  );
}

function AppRoutes() {
  const { user, loading: authLoading, logout, refreshUser } = useAuth();
  const [homologationRestricted, setHomologationRestricted] = useState(false);
  const [accessModeLoaded, setAccessModeLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ restricted?: boolean }>('/api/platform/access-mode')
      .then((data) => {
        if (active) {
          setHomologationRestricted(data?.restricted === true);
        }
      })
      .catch(() => {
        // Mantém estado padrão sem relaxar proteção de backend
      })
      .finally(() => {
        if (active) {
          setAccessModeLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = () => {
    refreshUser();
  };

  const handleLogout = () => {
    logout();
  };

  const guardPublicRoute = (element: ReactNode) => {
    if (authLoading || !accessModeLoaded) {
      return <PageLoader />;
    }
    if (homologationRestricted && !user) {
      return <Navigate to="/login" replace />;
    }
    return element;
  };

  return (
    <Router>
      <Routes>
        {/* Public Showcase / Catalog (redireciona para /login se homologação restrita estiver ativa) */}
        <Route path="/vitrine" element={guardPublicRoute(<Marketplace />)} />

        {/* Checkout */}
        <Route path="/checkout/offer/:offerId" element={guardPublicRoute(<Checkout user={user} onLogin={handleLogin} />)} />
        <Route path="/checkout/experience/:experienceId" element={guardPublicRoute(<Checkout user={user} onLogin={handleLogin} />)} />
        <Route path="/checkout/:courseId" element={guardPublicRoute(<Checkout user={user} onLogin={handleLogin} />)} />

        {/* Login / Free Registration / Password Recovery */}
        <Route path="/login" element={<LoginRouteGate onLogin={handleLogin} />} />

        {/* Main Application Area wrapped in Layout */}
        <Route element={<Layout user={user} onLogout={handleLogout} />}>
          {/* Default Route: Admin/Teacher goes to /manage, Student goes to / (Dashboard), Public goes to /vitrine (ou /login em homologação restrita) */}
          <Route
            path="/"
            element={
              authLoading || !accessModeLoaded ? (
                <PageLoader />
              ) : !user ? (
                homologationRestricted ? <Navigate to="/login" replace /> : <Marketplace />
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
              authLoading ? (
                <PageLoader />
              ) : user ? (
                <Dashboard user={user} isPreviewMode={user.role === 'admin' || user.role === 'teacher'} />
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route path="/preview-aluna" element={<Navigate to="/aluna-preview" replace />} />

          <Route path="/course/:id" element={guardPublicRoute(<CoursePlayer user={user} />)} />
          <Route path="/experiences/:id" element={guardPublicRoute(<CoursePlayer user={user} />)} />

          <Route
            path="/manage"
            element={
              authLoading ? (
                <PageLoader />
              ) : user && (user.role === 'admin' || user.role === 'teacher') ? (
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
