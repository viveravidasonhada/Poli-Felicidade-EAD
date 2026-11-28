import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { User } from '../App';
import { LayoutDashboard, Compass, LogOut, Menu, X, Sparkles, Eye, ShieldCheck, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';

interface LayoutProps {
  user: User | null;
  onLogout: () => void;
}

export default function Layout({ user, onLogout }: LayoutProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  if (!user) return <Outlet />;

  const isAdminOrTeacher = user.role === 'admin' || user.role === 'teacher';

  const menuItems = isAdminOrTeacher
    ? [
        { name: 'Painel de Gestão', icon: LayoutDashboard, path: '/manage' },
        { name: 'Catálogo & Vitrine', icon: Compass, path: '/vitrine' },
        { name: 'Área da Aluna (Preview)', icon: Eye, path: '/aluna-preview' },
      ]
    : [
        { name: 'Minhas Jornadas', icon: Sparkles, path: '/' },
        { name: 'Explorar Catálogo', icon: Compass, path: '/vitrine' },
      ];

  const handleLogoutClick = () => {
    onLogout();
    navigate('/login');
  };

  const getRoleBadge = (role: string) => {
    if (role === 'admin') return { label: 'Administrador', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    if (role === 'teacher') return { label: 'Professor(a)', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    return { label: 'Aluna / Membro', bg: 'bg-rose-50 text-brand-secondary border-rose-200' };
  };

  const roleInfo = getRoleBadge(user.role);

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col md:flex-row font-sans text-slate-900">
      {/* Mobile Header */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-brand-primary rounded-xl flex items-center justify-center text-white">
            <Sparkles size={16} />
          </div>
          <span className="font-bold text-lg tracking-tight text-slate-900 font-display">Poli Felicidade</span>
        </div>
        <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="p-2 text-slate-600">
          {isSidebarOpen ? <X /> : <Menu />}
        </button>
      </div>

      {/* Sidebar - Integrated Bento Look */}
      <AnimatePresence>
        {(isSidebarOpen || window.innerWidth >= 768) && (
          <motion.aside
            initial={{ x: -280 }}
            animate={{ x: 0 }}
            exit={{ x: -280 }}
            className={cn(
              "fixed inset-y-0 left-0 z-40 w-72 bg-white border-r border-slate-200/80 transform md:relative md:translate-x-0 transition-transform duration-300 ease-in-out",
              !isSidebarOpen && "hidden md:flex"
            )}
          >
            <div className="flex flex-col h-full w-full justify-between">
              <div>
                <div className="p-6 hidden md:flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 bg-brand-primary rounded-2xl flex items-center justify-center shadow-lg shadow-brand-primary/20">
                    <Sparkles className="text-white w-5 h-5" />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-bold text-lg leading-none text-slate-900 font-display">Poli Felicidade</span>
                    <span className="text-[10px] text-brand-secondary font-bold tracking-widest uppercase mt-1">
                      {isAdminOrTeacher ? 'Central de Gestão' : 'Área da Aluna'}
                    </span>
                  </div>
                </div>

                <div className="px-4 space-y-1.5">
                  {menuItems.map((item) => {
                    const isActive = location.pathname === item.path;
                    return (
                      <Link
                        key={item.name}
                        to={item.path}
                        onClick={() => setIsSidebarOpen(false)}
                        className={cn(
                          "flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-200 font-display text-sm font-semibold",
                          isActive
                            ? "bg-brand-secondary text-white shadow-md shadow-brand-secondary/20"
                            : "text-slate-600 hover:text-brand-secondary hover:bg-slate-50"
                        )}
                      >
                        <item.icon size={18} className={cn(isActive ? "text-white" : "text-slate-400")} />
                        {item.name}
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* User Profile Card Footer */}
              <div className="p-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center gap-3 px-4 py-3 bg-slate-50 rounded-2xl border border-slate-100">
                  <div className="w-10 h-10 bg-rose-100 text-brand-primary rounded-full flex items-center justify-center font-bold border border-rose-200">
                    {user.name.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate font-display">{user.name}</p>
                    <span className={cn("text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border inline-block mt-0.5", roleInfo.bg)}>
                      {roleInfo.label}
                    </span>
                  </div>
                </div>

                <button
                  onClick={handleLogoutClick}
                  className="flex items-center gap-3 w-full px-4 py-2.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-2xl transition-all text-xs font-bold font-display"
                >
                  <LogOut size={16} />
                  <span>Sair da Conta</span>
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 min-h-screen overflow-y-auto">
        <div className="p-6 md:p-10 max-w-7xl mx-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
