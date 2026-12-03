import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { User } from '../App';
import {
  LayoutDashboard,
  Sparkles,
  Tag,
  Users,
  Layers,
  Settings,
  ShoppingBag,
  ShoppingCart,
  CreditCard,
  ShieldCheck,
  MessageSquare,
  Zap,
  TrendingUp,
  Terminal,
} from 'lucide-react';
import AdminOverview from '../components/admin/AdminOverview';
import AdminExperiences from '../components/admin/AdminExperiences';
import AdminOffers from '../components/admin/AdminOffers';
import AdminContentLibrary from '../components/admin/AdminContentLibrary';
import AdminProducts from '../components/admin/AdminProducts';
import AdminOrders from '../components/admin/AdminOrders';
import AdminPayments from '../components/admin/AdminPayments';
import AdminAccessGrants from '../components/admin/AdminAccessGrants';
import AdminCoupons from '../components/admin/AdminCoupons';
import AdminUsers from '../components/admin/AdminUsers';
import AdminSettingsRede from '../components/admin/AdminSettingsRede';
import AdminReports from '../components/admin/AdminReports';
import AdminAuditLogs from '../components/admin/AdminAuditLogs';
import AdminQA from '../components/admin/AdminQA';

export type TopAdminTab =
  | 'overview'
  | 'experiences'
  | 'offers_hub'
  | 'payments'
  | 'students_access'
  | 'contents_hub'
  | 'settings_hub';

type OffersSubTab = 'offers' | 'products' | 'orders' | 'coupons';
type StudentsSubTab = 'users' | 'access-grants';
type ContentsSubTab = 'contents' | 'qa';
type SettingsSubTab = 'settings-rede' | 'reports' | 'audit';

export default function Management({ user }: { user: User }) {
  const isAdmin = user.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  const resolveInitialTopTab = (): TopAdminTab => {
    const raw = (searchParams.get('tab') || '').trim().toLowerCase();
    if (raw === 'payments' && isAdmin) return 'payments';
    if (raw === 'experiences') return 'experiences';
    if (raw === 'offers' || raw === 'offers_hub' || raw === 'products' || raw === 'orders' || raw === 'coupons') {
      return 'offers_hub';
    }
    if (raw === 'students_access' || raw === 'users' || raw === 'access-grants') return 'students_access';
    if (raw === 'contents_hub' || raw === 'contents' || raw === 'qa') return 'contents_hub';
    if (raw === 'settings_hub' || raw === 'settings-rede' || raw === 'reports' || raw === 'audit') {
      return 'settings_hub';
    }
    return 'overview';
  };

  const [activeTopTab, setActiveTopTab] = useState<TopAdminTab>(resolveInitialTopTab);
  const [offersSubTab, setOffersSubTab] = useState<OffersSubTab>(() => {
    const raw = (searchParams.get('tab') || '').trim().toLowerCase();
    if (raw === 'products' || raw === 'orders' || raw === 'coupons') return raw;
    return 'offers';
  });
  const [studentsSubTab, setStudentsSubTab] = useState<StudentsSubTab>(() => {
    const raw = (searchParams.get('tab') || '').trim().toLowerCase();
    return raw === 'access-grants' ? 'access-grants' : 'users';
  });
  const [contentsSubTab, setContentsSubTab] = useState<ContentsSubTab>(() => {
    const raw = (searchParams.get('tab') || '').trim().toLowerCase();
    return raw === 'qa' ? 'qa' : 'contents';
  });
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>(() => {
    const raw = (searchParams.get('tab') || '').trim().toLowerCase();
    if (raw === 'reports' || raw === 'audit') return raw;
    return 'settings-rede';
  });

  useEffect(() => {
    const raw = (searchParams.get('tab') || '').trim().toLowerCase();
    if (raw === 'payments' && !isAdmin && activeTopTab === 'payments') {
      setActiveTopTab('overview');
    }
  }, [isAdmin, searchParams, activeTopTab]);

  const selectTopTab = (tab: TopAdminTab) => {
    if (tab === 'payments' && !isAdmin) return;
    setActiveTopTab(tab);
    const next = new URLSearchParams(searchParams);
    if (tab === 'overview') {
      next.delete('tab');
    } else {
      next.set('tab', tab);
    }
    setSearchParams(next, { replace: true });
  };

  const topTabs: Array<{ id: TopAdminTab; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
    { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
    { id: 'experiences', label: 'Experiências', icon: Sparkles },
    { id: 'offers_hub', label: 'Ofertas', icon: Tag },
    ...(isAdmin ? [{ id: 'payments' as TopAdminTab, label: 'Pagamentos', icon: CreditCard }] : []),
    { id: 'students_access', label: 'Alunas e acessos', icon: Users },
    { id: 'contents_hub', label: 'Conteúdos', icon: Layers },
    { id: 'settings_hub', label: 'Configurações', icon: Settings },
  ];

  const handleNavigateTab = (target: string) => {
    switch (target) {
      case 'overview':
        selectTopTab('overview');
        break;
      case 'experiences':
        selectTopTab('experiences');
        break;
      case 'offers':
        selectTopTab('offers_hub');
        setOffersSubTab('offers');
        break;
      case 'products':
        selectTopTab('offers_hub');
        setOffersSubTab('products');
        break;
      case 'orders':
        selectTopTab('offers_hub');
        setOffersSubTab('orders');
        break;
      case 'payments':
        if (isAdmin) {
          selectTopTab('payments');
        }
        break;
      case 'coupons':
        selectTopTab('offers_hub');
        setOffersSubTab('coupons');
        break;
      case 'users':
        selectTopTab('students_access');
        setStudentsSubTab('users');
        break;
      case 'access-grants':
        selectTopTab('students_access');
        setStudentsSubTab('access-grants');
        break;
      case 'contents':
        selectTopTab('contents_hub');
        setContentsSubTab('contents');
        break;
      case 'qa':
        selectTopTab('contents_hub');
        setContentsSubTab('qa');
        break;
      case 'settings-rede':
        selectTopTab('settings_hub');
        setSettingsSubTab('settings-rede');
        break;
      case 'reports':
        selectTopTab('settings_hub');
        setSettingsSubTab('reports');
        break;
      case 'audit':
        selectTopTab('settings_hub');
        setSettingsSubTab('audit');
        break;
      default:
        selectTopTab('overview');
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Welcome Card */}
      <header className="bg-white p-8 rounded-[40px] border border-slate-200/90 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <span className="text-[11px] font-bold text-brand-secondary uppercase tracking-widest font-display block mb-1">
            Central Operacional da Escola
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 font-display">
            Painel de Gestão PoliFelicidade
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
            Arquitetura desacoplada entre experiências pedagógicas, produtos comerciais, ofertas e direitos de acesso.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-4 py-3 bg-slate-50 rounded-2xl border border-slate-100 text-right hidden sm:block">
            <div className="text-xs font-bold text-slate-800 font-display">{user.name}</div>
            <div className="text-[10px] uppercase font-bold text-brand-secondary tracking-wider">
              {user.role === 'admin' ? 'Administração' : 'Equipe Pedagógica'}
            </div>
          </div>
        </div>
      </header>

      {/* Primary Admin Navigation */}
      <div className="space-y-4">
        <nav aria-label="Navegação administrativa" className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-[28px] border border-slate-200/90 shadow-xs">
          {topTabs.map(tab => {
            const isActive = activeTopTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTopTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold text-xs transition-all font-display ${
                  isActive
                    ? 'bg-brand-secondary text-white shadow-md shadow-brand-secondary/15'
                    : 'text-slate-600 hover:text-brand-secondary hover:bg-slate-50'
                }`}
              >
                <Icon size={15} className={isActive ? 'text-white' : 'text-slate-400'} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sub-navigation when inside Ofertas / Alunas e acessos / Conteúdos / Configurações */}
        {activeTopTab === 'offers_hub' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'offers', label: 'Ofertas', icon: Tag },
              { id: 'products', label: 'Produtos', icon: ShoppingBag },
              { id: 'orders', label: 'Pedidos', icon: ShoppingCart },
              { id: 'coupons', label: 'Cupons', icon: Tag },
            ].map(sub => {
              const Icon = sub.icon;
              const isActive = offersSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setOffersSubTab(sub.id as OffersSubTab)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold font-display transition-all ${
                    isActive
                      ? 'bg-brand-primary text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <Icon size={13} />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeTopTab === 'students_access' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'users', label: 'Alunas & Perfis', icon: Users },
              { id: 'access-grants', label: 'Direitos de Acesso', icon: ShieldCheck },
            ].map(sub => {
              const Icon = sub.icon;
              const isActive = studentsSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setStudentsSubTab(sub.id as StudentsSubTab)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold font-display transition-all ${
                    isActive
                      ? 'bg-brand-primary text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <Icon size={13} />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeTopTab === 'contents_hub' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'contents', label: 'Acervo de Conteúdos', icon: Layers },
              { id: 'qa', label: 'Dúvidas & Q&A', icon: MessageSquare },
            ].map(sub => {
              const Icon = sub.icon;
              const isActive = contentsSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setContentsSubTab(sub.id as ContentsSubTab)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold font-display transition-all ${
                    isActive
                      ? 'bg-brand-primary text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <Icon size={13} />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeTopTab === 'settings_hub' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
            {[
              { id: 'settings-rede', label: 'Integração Rede', icon: Zap },
              { id: 'reports', label: 'Relatórios', icon: TrendingUp },
              { id: 'audit', label: 'Auditoria', icon: Terminal },
            ].map(sub => {
              const Icon = sub.icon;
              const isActive = settingsSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSettingsSubTab(sub.id as SettingsSubTab)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold font-display transition-all ${
                    isActive
                      ? 'bg-brand-primary text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <Icon size={13} />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Dynamic Tab Body */}
      <main className="min-h-[500px]">
        {activeTopTab === 'overview' && <AdminOverview onNavigateTab={handleNavigateTab} />}
        {activeTopTab === 'experiences' && <AdminExperiences />}
        {activeTopTab === 'offers_hub' && (
          <>
            {offersSubTab === 'offers' && <AdminOffers />}
            {offersSubTab === 'products' && <AdminProducts />}
            {offersSubTab === 'orders' && <AdminOrders />}
            {offersSubTab === 'coupons' && <AdminCoupons />}
          </>
        )}
        {activeTopTab === 'payments' && isAdmin && <AdminPayments />}
        {activeTopTab === 'students_access' && (
          <>
            {studentsSubTab === 'users' && <AdminUsers />}
            {studentsSubTab === 'access-grants' && <AdminAccessGrants />}
          </>
        )}
        {activeTopTab === 'contents_hub' && (
          <>
            {contentsSubTab === 'contents' && <AdminContentLibrary />}
            {contentsSubTab === 'qa' && <AdminQA />}
          </>
        )}
        {activeTopTab === 'settings_hub' && (
          <>
            {settingsSubTab === 'settings-rede' && <AdminSettingsRede />}
            {settingsSubTab === 'reports' && <AdminReports />}
            {settingsSubTab === 'audit' && <AdminAuditLogs />}
          </>
        )}
      </main>
    </div>
  );
}
