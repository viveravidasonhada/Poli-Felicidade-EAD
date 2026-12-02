import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Search, Sparkles, ArrowRight, BookOpen, Headphones, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ExperienceCard, { ExperienceCardData } from '../components/ExperienceCard';
import ExperienceDetailModal from '../components/ExperienceDetailModal';
import { useAuth } from '../context/AuthContext';
import { Offer } from '../types/ecosystem';
import { apiFetch } from '../lib/api';

export default function Marketplace() {
  const [experiences, setExperiences] = useState<ExperienceCardData[]>([]);
  const [filteredExperiences, setFilteredExperiences] = useState<ExperienceCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedExperience, setSelectedExperience] = useState<ExperienceCardData | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (authLoading) return;
    fetchExperiences();
  }, [authLoading, user?.id, user?.role]);

  const fetchExperiences = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const data = await apiFetch<ExperienceCardData[]>('/api/experiences');
      if (Array.isArray(data)) {
        setExperiences(data);
        setFilteredExperiences(data);
      } else {
        setExperiences([]);
        setFilteredExperiences([]);
      }
    } catch (err: any) {
      setExperiences([]);
      setFilteredExperiences([]);
      setErrorBanner(err?.message || 'Erro ao carregar catálogo de experiências.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let result = [...experiences];

    if (selectedCategory !== 'all') {
      if (selectedCategory === 'free') {
        result = result.filter(
          (e) =>
            e.access_mode === 'free' ||
            e.access_level === 'free_registered' ||
            e.access_level === 'public'
        );
      } else {
        result = result.filter((e) => e.type === selectedCategory);
      }
    }

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (e) =>
          e.title.toLowerCase().includes(term) ||
          (e.description && e.description.toLowerCase().includes(term))
      );
    }

    setFilteredExperiences(result);
  }, [selectedCategory, searchTerm, experiences]);

  const handleOpenDetail = (exp: ExperienceCardData) => {
    setSelectedExperience(exp);
    setIsModalOpen(true);
  };

  const handleEnrollOrBuy = async (exp: ExperienceCardData, chosenOffer?: Offer | null) => {
    const accessMode =
      exp.access_mode ||
      (exp.access_level === 'public' || exp.access_level === 'free_registered'
        ? 'free'
        : exp.access_level === 'restricted'
        ? 'restricted'
        : 'paid');

    if (accessMode === 'restricted') {
      setSelectedExperience(exp);
      setIsModalOpen(true);
      return;
    }

    if (accessMode === 'free') {
      if (!user) {
        navigate('/login?tab=register&redirect=' + exp.id);
        return;
      }

      try {
        await apiFetch('/api/experiences/free-enroll', {
          method: 'POST',
          body: JSON.stringify({ experienceId: exp.id }),
        });
        setNotification(`Inscrição gratuita confirmada em "${exp.title}"!`);
        setTimeout(() => {
          navigate(`/course/${exp.id}`);
        }, 900);
      } catch (err: any) {
        setErrorBanner(err?.message || 'Não foi possível concluir a inscrição gratuita.');
      }
      return;
    }

    // Paid experience: route to specific offer checkout if resolved, else experience checkout
    const targetOffer = chosenOffer || exp.default_offer || (exp.offers && exp.offers[0]);
    if (targetOffer?.id) {
      navigate(`/checkout/offer/${targetOffer.id}`);
    } else {
      navigate(`/checkout/experience/${exp.id}`);
    }
  };

  const handleStartExperience = (experienceId: number, lessonId?: number) => {
    navigate(`/course/${experienceId}${lessonId ? `?lessonId=${lessonId}` : ''}`);
  };

  const categories = [
    { id: 'all', label: 'Todos os Formatos' },
    { id: 'journey', label: 'Jornadas' },
    { id: 'library', label: 'Meditações & Áudios' },
    { id: 'immersion', label: 'Imersões' },
    { id: 'mentorship', label: 'Mentorias' },
    { id: 'retreat', label: 'Retiros' },
    { id: 'free', label: 'Acesso Gratuito' },
  ];

  return (
    <div className="bg-[#FAF9F6] min-h-screen text-slate-900 font-sans selection:bg-brand-primary/20">
      {/* Toast Notification */}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-brand-secondary text-white px-6 py-3.5 rounded-2xl shadow-xl font-bold text-sm flex items-center gap-2 border border-teal-400/30"
          >
            <CheckCircle2 size={18} />
            <span>{notification}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Navigation */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-xl border-b border-slate-200/80 px-6 sm:px-12 py-4">
        <div className="container mx-auto flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <div className="w-10 h-10 bg-brand-primary rounded-2xl flex items-center justify-center shadow-lg shadow-brand-primary/20">
              <Sparkles size={20} className="text-white" />
            </div>
            <div>
              <span className="font-bold text-xl tracking-tight text-slate-900 font-display whitespace-nowrap">
                Poli Felicidade
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-4">
            {user ? (
              <div className="flex items-center gap-3">
                <Link
                  to="/"
                  className="px-5 py-2.5 bg-brand-secondary text-white rounded-2xl font-bold text-xs hover:bg-brand-secondary/90 transition-all font-display shadow-sm whitespace-nowrap"
                >
                  Minhas Jornadas
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <Link
                  to="/login"
                  className="px-5 py-2.5 text-slate-600 hover:text-slate-900 font-bold text-xs transition-colors font-display whitespace-nowrap"
                >
                  Entrar
                </Link>
                <Link
                  to="/login?tab=register"
                  className="px-5 py-2.5 bg-brand-primary text-white rounded-2xl font-bold text-xs hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display whitespace-nowrap"
                >
                  Criar Conta Gratuita
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {errorBanner && (
        <div className="container mx-auto px-6 sm:px-12 pt-6">
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle size={16} />
              <span>{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner(null)} className="p-1 rounded-lg hover:bg-black/5">
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Hero Welcome Banner */}
      <section className="relative pt-12 pb-16 px-6 sm:px-12 overflow-hidden">
        <div className="container mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="lg:col-span-7 space-y-6"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-brand-primary font-display">
                Ecossistema de Transformação & Consciência
              </div>

              <h1 className="text-4xl sm:text-6xl font-bold text-slate-900 font-display tracking-tight leading-tight">
                Um espaço sagrado para o seu{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-primary via-[#D88A6E] to-brand-secondary">
                  desenvolvimento real.
                </span>
              </h1>

              <p className="text-slate-600 text-lg sm:text-xl leading-relaxed max-w-xl font-sans">
                Explore jornadas completas, santuário de meditações guiadas, imersões intensivas e práticas para nutrir sua autoestima e seu propósito.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-4">
                <button
                  onClick={() => {
                    const el = document.getElementById('catalogo-section');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-8 py-4 bg-brand-primary text-white rounded-2xl font-bold text-sm hover:bg-brand-primary/90 transition-all shadow-xl shadow-brand-primary/20 flex items-center gap-2 font-display"
                >
                  <span>Explorar Experiências</span>
                  <ArrowRight size={18} />
                </button>

                {!user && (
                  <Link
                    to="/login?tab=register"
                    className="px-8 py-4 bg-white text-brand-secondary border border-slate-200 hover:border-brand-secondary rounded-2xl font-bold text-sm transition-all font-display shadow-sm"
                  >
                    Começar com Conta Gratuita
                  </Link>
                )}
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="lg:col-span-5 relative"
            >
              <div className="relative rounded-[40px] overflow-hidden border-8 border-white shadow-2xl bg-white">
                <img
                  src="/poli_laptop.png"
                  alt="Poli Felicidade"
                  className="w-full h-auto object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="absolute -bottom-4 -left-4 bg-white p-5 rounded-3xl shadow-xl border border-slate-100 flex items-center gap-4">
                <div className="w-12 h-12 bg-teal-50 text-brand-secondary rounded-2xl flex items-center justify-center">
                  <Headphones size={22} />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Acesso Imediato</p>
                  <p className="text-sm font-bold text-slate-900 font-display">Meditações & Aulas Abertas</p>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Catalog & Filter Section */}
      <section id="catalogo-section" className="px-6 sm:px-12 py-12">
        <div className="container mx-auto space-y-8">
          {/* Section Heading + Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-3xl font-bold text-slate-900 font-display">Catálogo de Experiências</h2>
              <p className="text-slate-500 text-sm mt-1">
                Escolha o formato que melhor ressoa com o seu momento de vida.
              </p>
            </div>

            <div className="relative w-full md:w-80">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por tema ou título..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-11 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/30 focus:border-brand-primary transition-all shadow-sm"
              />
            </div>
          </div>

          {/* Category Filter Controls */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-5 py-2.5 rounded-2xl font-bold text-xs whitespace-nowrap transition-all font-display ${
                  selectedCategory === cat.id
                    ? 'bg-brand-secondary text-white shadow-md shadow-brand-secondary/20'
                    : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Experience Grid */}
          {loading || authLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-96 bg-white rounded-[36px] border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : errorBanner && experiences.length === 0 ? (
            <div className="py-16 text-center bg-white rounded-[36px] border border-rose-200 p-10 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <AlertCircle size={28} />
              </div>
              <h3 className="text-xl font-bold text-slate-900 font-display">Não foi possível carregar o catálogo</h3>
              <p className="text-slate-600 text-sm max-w-md mx-auto">{errorBanner}</p>
              <button
                onClick={fetchExperiences}
                className="px-6 py-2.5 bg-brand-primary hover:bg-brand-primary/90 text-white font-bold text-xs rounded-xl transition-all"
              >
                Tentar Novamente
              </button>
            </div>
          ) : filteredExperiences.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 pt-4">
              {filteredExperiences.map((exp) => (
                <ExperienceCard
                  key={exp.id}
                  experience={exp}
                  onExplore={handleOpenDetail}
                  onEnrollOrBuy={handleEnrollOrBuy}
                />
              ))}
            </div>
          ) : (
            <div className="py-20 text-center bg-white rounded-[36px] border border-slate-200 p-12 space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <BookOpen size={28} />
              </div>
              <h3 className="text-xl font-bold text-slate-900 font-display">Nenhuma experiência encontrada</h3>
              <p className="text-slate-500 text-sm max-w-md mx-auto">
                Não encontramos resultados para o filtro selecionado. Experimente buscar por outro termo ou limpar os filtros.
              </p>
              <button
                onClick={() => {
                  setSelectedCategory('all');
                  setSearchTerm('');
                }}
                className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all"
              >
                Ver Todas as Experiências
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-20 px-6 sm:px-12 py-16 bg-white border-t border-slate-200">
        <div className="container mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-brand-primary rounded-xl flex items-center justify-center">
              <Sparkles size={16} className="text-white" />
            </div>
            <span className="font-bold text-lg text-slate-900 font-display">Poli Felicidade</span>
          </div>
          <p className="text-slate-500 text-xs">
            © 2026 Poli Felicidade EAD · Plataforma e Ecossistema Proprietário. Todos os direitos reservados.
          </p>
        </div>
      </footer>

      {/* Experience Detail Modal */}
      <ExperienceDetailModal
        isOpen={isModalOpen}
        experience={selectedExperience}
        onClose={() => setIsModalOpen(false)}
        onEnrollOrBuy={handleEnrollOrBuy}
        onStartExperience={handleStartExperience}
      />
    </div>
  );
}
