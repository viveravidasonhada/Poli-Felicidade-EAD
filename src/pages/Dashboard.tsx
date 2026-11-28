import { useState, useEffect } from 'react';
import { User } from '../App';
import { Link, useNavigate } from 'react-router-dom';
import {
  Play,
  Sparkles,
  Star,
  Compass,
  ShoppingBag,
  Eye,
  LayoutDashboard,
  Clock,
  Receipt,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import ExperienceCard, { ExperienceCardData } from '../components/ExperienceCard';
import CertificateModal from '../components/CertificateModal';
import { apiFetch } from '../lib/api';

interface DashboardProps {
  user: User;
  isPreviewMode?: boolean;
}

export default function Dashboard({ user, isPreviewMode }: DashboardProps) {
  const [allExperiences, setAllExperiences] = useState<ExperienceCardData[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'in_progress' | 'completed' | 'meditation'>('all');
  const [sectionView, setSectionView] = useState<'experiences' | 'history'>('experiences');
  const [historyData, setHistoryData] = useState<{ grants: any[]; orders: any[] }>({ grants: [], orders: [] });
  const [loading, setLoading] = useState(true);
  const [enrollingId, setEnrollingId] = useState<number | null>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [selectedCertificate, setSelectedCertificate] = useState<{
    open: boolean;
    title: string;
    code: string;
  }>({ open: false, title: '', code: '' });

  const navigate = useNavigate();
  const isPrivileged = user.role === 'admin' || user.role === 'teacher';
  const showPreviewNotice = isPreviewMode || isPrivileged;

  useEffect(() => {
    fetchDashboardData();
  }, [user.id]);

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      const [expData, userRes, histRes] = await Promise.all([
        apiFetch<ExperienceCardData[]>('/api/me/experiences').catch(() => []),
        apiFetch<any>('/api/auth/me').catch(() => null),
        apiFetch<{ grants: any[]; orders: any[] }>('/api/me/access-history').catch(() => ({ grants: [], orders: [] })),
      ]);

      if (Array.isArray(expData)) {
        setAllExperiences(expData);
      }

      if (userRes) {
        setUserProfile(userRes.profile || userRes);
      }

      if (histRes) {
        setHistoryData({
          grants: Array.isArray(histRes.grants) ? histRes.grants : [],
          orders: Array.isArray(histRes.orders) ? histRes.orders : [],
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar seu painel.' });
    } finally {
      setLoading(false);
    }
  };

  const ownedExperiences = allExperiences.filter(
    (e) => e.is_enrolled || (e.access_mode !== 'free' && e.has_access)
  );
  const availableFreeExperiences = allExperiences.filter(
    (e) => e.access_mode === 'free' && !e.is_enrolled
  );

  const filteredOwned = ownedExperiences.filter((e) => {
    if (activeTab === 'in_progress') {
      return (e.progress_percentage || 0) > 0 && (e.progress_percentage || 0) < 100;
    }
    if (activeTab === 'completed') {
      return (e.progress_percentage || 0) === 100;
    }
    if (activeTab === 'meditation') {
      return e.type === 'library';
    }
    return true;
  });

  const handleContinue = (exp: ExperienceCardData) => {
    navigate(`/course/${exp.id}`);
  };

  const handleStartFreeExperience = async (exp: ExperienceCardData) => {
    setEnrollingId(exp.id);
    setFeedback(null);
    try {
      await apiFetch('/api/experiences/free-enroll', {
        method: 'POST',
        body: JSON.stringify({ experienceId: exp.id }),
      });
      setFeedback({ type: 'success', message: `Acesso gratuito iniciado em "${exp.title}".` });
      navigate(`/course/${exp.id}`);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Não foi possível iniciar esta experiência.' });
    } finally {
      setEnrollingId(null);
    }
  };

  const userXP = userProfile?.xp ?? user.xp ?? 0;
  const userLevel = Math.floor(userXP / 100) + 1;
  const currentLevelProgress = userXP % 100;

  const continueExperience =
    ownedExperiences.find((e) => (e.progress_percentage || 0) < 100) || ownedExperiences[0];

  const statusLabels: Record<string, string> = {
    active: 'Ativo',
    revoked: 'Revogado',
    expired: 'Expirado',
    paused: 'Pausado',
    paid: 'Pago',
    pending: 'Pendente',
    refunded: 'Estornado',
    cancelled: 'Cancelado',
  };

  const originLabels: Record<string, string> = {
    purchase: 'Compra',
    free_tier: 'Acesso Gratuito',
    manual_grant: 'Concessão Manual',
    legacy_enrollment: 'Matrícula Legada',
    subscription: 'Assinatura',
  };

  return (
    <div className="space-y-8 pb-20">
      {/* Explicit Preview Notice Banner for Admin / Teacher */}
      {showPreviewNotice && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-amber-950">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-700 shrink-0 mt-0.5 sm:mt-0">
              <Eye size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs uppercase tracking-wider text-amber-800 font-display">
                  Modo de Pré-visualização da Área da Aluna
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-200/70 text-amber-900 rounded-full">
                  {user.role === 'admin' ? 'Administrador' : 'Professor(a)'}
                </span>
              </div>
              <p className="text-xs text-amber-900/80 mt-0.5">
                Você está visualizando a interface da estudante. Gestão pedagógica, comercial, ofertas e relatórios são administrados no Painel de Gestão.
              </p>
            </div>
          </div>
          <Link
            to="/manage"
            className="px-4 py-2.5 bg-brand-secondary text-white rounded-xl text-xs font-bold font-display hover:bg-brand-secondary/90 transition-all shadow-sm flex items-center gap-2 shrink-0 self-stretch sm:self-auto justify-center"
          >
            <LayoutDashboard size={14} />
            <span>Voltar ao Painel de Gestão</span>
          </Link>
        </div>
      )}

      {feedback && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="p-1 rounded-lg hover:bg-black/5">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Welcome & Stats Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <header className="lg:col-span-8 flex flex-col md:flex-row items-start md:items-center justify-between bg-white border border-slate-200/90 rounded-[36px] p-6 md:p-10 shadow-sm relative overflow-hidden">
          <div className="relative z-10 flex-1 space-y-4">
            <div className="flex items-center gap-3 text-xs font-bold text-brand-secondary uppercase tracking-widest font-display">
              <span>Área da Aluna</span>
              <span aria-hidden="true">·</span>
              <span className="text-brand-primary">Membro Ativo</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 font-display">
              Olá, {user?.name?.split(' ')[0] || 'Aluna'}!
            </h1>

            <p className="text-slate-500 text-base max-w-md font-sans">
              Bem-vinda ao seu santuário de desenvolvimento. Reserve alguns minutos para a sua prática de hoje.
            </p>

            <div className="flex flex-wrap gap-3 pt-4">
              <Link
                to="/vitrine"
                className="px-6 py-3 bg-brand-primary text-white rounded-2xl font-bold text-xs shadow-lg shadow-brand-primary/15 flex items-center gap-2 hover:bg-brand-primary/90 transition-all font-display"
              >
                <ShoppingBag size={16} />
                Explorar Catálogo Completo
              </Link>
            </div>
          </div>

          <div className="hidden md:block relative z-10 w-44 h-44 ml-6 shrink-0">
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="w-full h-full rounded-[32px] overflow-hidden border-4 border-white shadow-xl bg-slate-100"
            >
              <img
                src="/poli_writing.png"
                alt="Poli Felicidade"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </motion.div>
            <div className="absolute -bottom-2 -right-2 w-10 h-10 bg-brand-secondary rounded-2xl border-2 border-white flex items-center justify-center shadow-lg text-white">
              <Sparkles size={18} />
            </div>
          </div>
        </header>

        {/* Gamification & XP Bento Card */}
        <div className="lg:col-span-4 bg-gradient-to-br from-[#003B40] via-[#004D53] to-[#002D32] text-white rounded-[36px] p-8 shadow-xl relative overflow-hidden flex flex-col justify-between border border-teal-500/20">
          <div className="relative z-10">
            <div className="flex items-center justify-between mb-4">
              <span className="text-brand-accent/80 text-[10px] font-bold uppercase tracking-widest">
                Nível & Consciência
              </span>
              <div className="flex items-center gap-1 text-yellow-400 tabular-nums">
                <Star size={16} className="fill-yellow-400" />
                <span className="text-xs font-bold">Nível {userLevel}</span>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-4xl font-bold font-display">{userXP}</span>
                  <span className="text-xs font-bold text-brand-accent uppercase">XP Conquistados</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-white/60 tabular-nums">
                  <span>Próximo Nível: {userLevel + 1}</span>
                  <span>{currentLevelProgress}%</span>
                </div>
                <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${currentLevelProgress}%` }}
                    className="h-full bg-gradient-to-r from-brand-primary to-brand-accent rounded-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 tabular-nums">
                <div className="p-3 bg-white/5 rounded-2xl border border-white/10 text-center">
                  <span className="block text-xl font-bold font-display">{ownedExperiences.length}</span>
                  <span className="text-[9px] font-bold uppercase text-white/50 tracking-wider">Jornadas Ativas</span>
                </div>
                <div className="p-3 bg-white/5 rounded-2xl border border-white/10 text-center">
                  <span className="block text-xl font-bold font-display">
                    {ownedExperiences.reduce((sum, e) => sum + (e.completed_contents || 0), 0)}
                  </span>
                  <span className="text-[9px] font-bold uppercase text-white/50 tracking-wider">Práticas Feitas</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Dashboard Navigation Toggle */}
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
        <button
          onClick={() => setSectionView('experiences')}
          className={`px-5 py-2.5 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap ${
            sectionView === 'experiences'
              ? 'bg-brand-secondary text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Minhas Experiências ({ownedExperiences.length})
        </button>
        <button
          onClick={() => setSectionView('history')}
          className={`px-5 py-2.5 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap flex items-center gap-1.5 ${
            sectionView === 'history'
              ? 'bg-brand-secondary text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Receipt size={14} /> Histórico de Acessos & Pedidos
        </button>
      </div>

      {sectionView === 'experiences' ? (
        <>
          {/* Continue Learning Banner */}
          {continueExperience && (
            <div className="bg-gradient-to-r from-amber-50 via-rose-50 to-orange-50 rounded-[36px] p-6 sm:p-8 border border-amber-200/60 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-brand-primary font-display">
                  Continuar de Onde Parou
                </span>
                <h3 className="text-xl sm:text-2xl font-bold text-slate-900 font-display">
                  {continueExperience.title}
                </h3>
                <p className="text-slate-600 text-xs sm:text-sm tabular-nums">
                  Progresso atual: <strong>{continueExperience.progress_percentage || 0}% concluído</strong>
                </p>
              </div>

              <button
                onClick={() => handleContinue(continueExperience)}
                className="px-8 py-4 bg-brand-secondary text-white rounded-2xl font-bold text-sm hover:bg-brand-secondary/90 transition-all shadow-lg shadow-brand-secondary/20 flex items-center gap-2 font-display shrink-0"
              >
                <Play size={16} fill="white" />
                <span>Retomar Agora</span>
              </button>
            </div>
          )}

          {/* Active / Enrolled Experiences Section */}
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
              <div>
                <h2 className="text-2xl font-bold text-slate-900 font-display">
                  Minhas Experiências Ativas
                </h2>
                <p className="text-slate-500 text-xs mt-1">
                  Jornadas liberadas por matrícula, compra ou concessão da escola.
                </p>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                {[
                  { id: 'all', label: 'Todas' },
                  { id: 'in_progress', label: 'Em Andamento' },
                  { id: 'completed', label: 'Concluídas' },
                  { id: 'meditation', label: 'Meditações' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all font-display whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'bg-brand-secondary text-white shadow-sm'
                        : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-80 bg-white rounded-[36px] border border-slate-200 animate-pulse" />
                ))}
              </div>
            ) : filteredOwned.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {filteredOwned.map((exp) => (
                  <ExperienceCard
                    key={exp.id}
                    experience={{ ...exp, is_enrolled: true }}
                    onExplore={handleContinue}
                    onContinue={handleContinue}
                  />
                ))}
              </div>
            ) : (
              <div className="py-16 text-center bg-white rounded-[36px] border border-slate-200 p-8 space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-teal-50 text-brand-secondary flex items-center justify-center mx-auto">
                  <Compass size={28} />
                </div>
                <h3 className="text-xl font-bold text-slate-900 font-display">
                  Nenhuma experiência ativa nesta categoria
                </h3>
                <p className="text-slate-500 text-xs max-w-sm mx-auto">
                  Explore o catálogo completo ou comece uma das experiências gratuitas disponíveis abaixo.
                </p>
                <Link
                  to="/vitrine"
                  className="inline-block px-6 py-2.5 bg-brand-primary text-white font-bold text-xs rounded-xl shadow-sm"
                >
                  Explorar Catálogo
                </Link>
              </div>
            )}
          </section>

          {/* Free Available Experiences Section */}
          {!loading && availableFreeExperiences.length > 0 && (
            <section className="space-y-6 pt-4">
              <div className="pb-2 border-b border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 font-display">
                  Experiências Gratuitas Disponíveis
                </h2>
                <p className="text-slate-500 text-xs mt-1">
                  Conteúdos abertos e gratuitos que você pode iniciar imediatamente com 1 clique.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {availableFreeExperiences.map((exp) => (
                  <div
                    key={exp.id}
                    className="bg-white rounded-[32px] border border-slate-200 p-6 flex flex-col justify-between gap-4 shadow-sm"
                  >
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider font-display">
                        Acesso Gratuito · {exp.total_contents || 0} conteúdos
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 font-display">{exp.title}</h3>
                      <p className="text-xs text-slate-500 line-clamp-2">{exp.description}</p>
                    </div>
                    <button
                      onClick={() => handleStartFreeExperience(exp)}
                      disabled={enrollingId === exp.id}
                      className="w-full py-3 px-5 rounded-2xl bg-brand-primary text-white font-bold text-xs hover:bg-brand-primary/90 transition-all font-display disabled:opacity-50"
                    >
                      {enrollingId === exp.id ? 'Liberando acesso...' : 'Iniciar Gratuitamente'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        /* Access History & Orders View */
        <div className="space-y-8">
          {/* Grants History */}
          <section className="bg-white rounded-[36px] border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 font-display">Meus Direitos de Acesso</h2>
              <p className="text-xs text-slate-500">
                Histórico completo de acessos ativos, expirados e revogados vinculados à sua conta.
              </p>
            </div>

            {historyData.grants.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Nenhum direito de acesso registrado até o momento.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {historyData.grants.map((grant: any) => (
                  <div key={grant.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-bold text-sm text-slate-900 font-display">
                        {grant.experience_title || `Experiência #${grant.experience_id}`}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
                        <span>Origem: {originLabels[grant.origin_type] || grant.origin_type}</span>
                        {grant.origin_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Pedido #{grant.origin_id}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          Validade:{' '}
                          {grant.valid_until
                            ? new Date(grant.valid_until).toLocaleDateString('pt-BR')
                            : 'Vitalício'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase ${
                          grant.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : grant.status === 'revoked'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {statusLabels[grant.status] || grant.status}
                      </span>
                      {grant.status === 'active' && (
                        <button
                          onClick={() => navigate(`/course/${grant.experience_id}`)}
                          className="px-4 py-2 rounded-xl bg-brand-secondary text-white text-xs font-bold font-display"
                        >
                          Acessar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Orders History */}
          <section className="bg-white rounded-[36px] border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 font-display">Meus Pedidos Comerciais</h2>
              <p className="text-xs text-slate-500">
                Comprovantes com os valores, ofertas e experiências registradas no momento de cada compra.
              </p>
            </div>

            {historyData.orders.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Você ainda não realizou pedidos pagos.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {historyData.orders.map((order: any) => (
                  <div key={order.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 tabular-nums">
                    <div className="space-y-1">
                      <div className="font-bold text-sm text-slate-900 font-display">
                        Pedido #{order.id} · {order.offer_title_snapshot || order.product_title_snapshot || 'Oferta Comercial'}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                        <span>{new Date(order.created_at).toLocaleDateString('pt-BR')}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {order.installments_chosen ? `${order.installments_chosen}x` : 'À vista'}
                        </span>
                        {order.coupon_code && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Cupom: {order.coupon_code}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="font-bold text-sm text-slate-900 font-display">
                          R$ {Number(order.total_amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase ${
                          order.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : order.status === 'refunded'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {statusLabels[order.status] || order.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Certificate Modal */}
      <CertificateModal
        isOpen={selectedCertificate.open}
        onClose={() => setSelectedCertificate({ open: false, title: '', code: '' })}
        studentName={user?.name || 'Aluna'}
        experienceTitle={selectedCertificate.title}
        certificateCode={selectedCertificate.code}
      />
    </div>
  );
}
