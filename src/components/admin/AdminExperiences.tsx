import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Layers,
  Eye,
  Trash2,
  CheckCircle2,
  Search,
  X,
  ArrowRight,
  BookOpen,
  Settings,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
  Lock,
  Sparkles,
  Tag,
  Info,
  CreditCard,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ExperienceBuilder from './ExperienceBuilder';
import ExperienceCommercialTab from './ExperienceCommercialTab';
import { apiFetch } from '../../lib/api';
import {
  ExperienceType,
  ExperienceAccessMode,
  ExperienceStatus,
  ProductStatus,
  OfferStatus,
  InstallmentPolicy,
  CommercialPaymentMethod,
  ContentType,
} from '../../types/ecosystem';

const formatTypeLabel: Record<string, string> = {
  course: 'Curso',
  journey: 'Jornada',
  immersion: 'Imersão',
  mentorship: 'Mentoria',
  retreat: 'Retiro',
  training: 'Treinamento',
  program: 'Programa',
  library: 'Biblioteca / Acervo',
};

const typeColors: Record<string, string> = {
  course: 'bg-blue-50 text-blue-700 border-blue-200',
  journey: 'bg-rose-50 text-rose-700 border-rose-200',
  immersion: 'bg-purple-50 text-purple-700 border-purple-200',
  mentorship: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  retreat: 'bg-amber-50 text-amber-700 border-amber-200',
  training: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  program: 'bg-teal-50 text-teal-700 border-teal-200',
  library: 'bg-slate-50 text-slate-700 border-slate-200',
};

const accessModeLabels: Record<ExperienceAccessMode, string> = {
  free: 'Gratuita',
  paid: 'Paga (Comercial)',
  restricted: 'Restrita (Concessão)',
};

interface InitialModuleDraft {
  title: string;
  description: string;
  contents: Array<{
    title: string;
    content_type: ContentType;
    media_url: string;
    text_body: string;
    is_free_preview: boolean;
  }>;
}

export default function AdminExperiences() {
  const navigate = useNavigate();
  const [experiences, setExperiences] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Experience Builder Selection
  const [builderExperienceId, setBuilderExperienceId] = useState<number | null>(null);

  // Edit / Integrated Creation Modal
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [editingExperience, setEditingExperience] = useState<any | null>(null);
  const [editTab, setEditTab] = useState<'pedagogical' | 'commercial'>('pedagogical');
  const [editingModules, setEditingModules] = useState<any[]>([]);
  const [loadingEditingModules, setLoadingEditingModules] = useState(false);
  const [saveError, setSaveError] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [showInitialModules, setShowInitialModules] = useState(false);
  const [initialModules, setInitialModules] = useState<InitialModuleDraft[]>([]);

  const [form, setForm] = useState({
    title: '',
    slug: '',
    description: '',
    type: 'journey' as ExperienceType,
    access_mode: 'paid' as ExperienceAccessMode,
    status: 'draft' as ExperienceStatus,
    thumbnail_url: '/poli_writing.png',
    instructor_name: 'Poli Felicidade',
    duration: '4 Semanas',
  });

  const [commercialForm, setCommercialForm] = useState({
    mode: 'new_product' as 'new_product' | 'existing_product',
    existing_product_id: '',
    product_title: '',
    product_status: 'active' as ProductStatus,
    offer_title: '',
    offer_status: 'active' as OfferStatus,
    price: 497,
    promotional_price: '' as string | number,
    allow_cash_payment: true,
    max_installments: 12,
    installment_policy: 'no_interest' as InstallmentPolicy,
    accepted_payment_methods: ['credit_card', 'pix'] as CommercialPaymentMethod[],
    is_indefinite: true,
    starts_at: '',
    ends_at: '',
    access_duration_days: '' as string | number,
    access_starts_at: '',
    extra_experience_ids: [] as number[],
  });

  const loadExperiences = async () => {
    setLoading(true);
    try {
      const [expData, prodData] = await Promise.all([
        apiFetch<any[]>('/api/admin/experiences'),
        apiFetch<any[]>('/api/admin/products?includeInactive=true').catch(() => []),
      ]);
      setExperiences(Array.isArray(expData) ? expData : []);
      setProducts(Array.isArray(prodData) ? prodData : []);
    } catch {
      setExperiences([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExperiences();
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 5000);
  };

  const handleCreateNew = () => {
    setEditingExperience(null);
    setSaveError('');
    setIsSaving(false);
    setShowInitialModules(false);
    setInitialModules([]);
    setForm({
      title: '',
      slug: '',
      description: '',
      type: 'journey',
      access_mode: 'paid',
      status: 'draft',
      thumbnail_url: '/poli_writing.png',
      instructor_name: 'Poli Felicidade',
      duration: '4 Semanas',
    });
    setCommercialForm({
      mode: 'new_product',
      existing_product_id: products[0] ? String(products[0].id) : '',
      product_title: '',
      product_status: 'active',
      offer_title: '',
      offer_status: 'active',
      price: 497,
      promotional_price: '',
      allow_cash_payment: true,
      max_installments: 12,
      installment_policy: 'no_interest',
      accepted_payment_methods: ['credit_card', 'pix'],
      is_indefinite: true,
      starts_at: '',
      ends_at: '',
      access_duration_days: '',
      access_starts_at: '',
      extra_experience_ids: [],
    });
    setIsDetailsModalOpen(true);
  };

  const handleEditDetails = (exp: any, initialTab: 'pedagogical' | 'commercial' = 'pedagogical') => {
    setEditingExperience(exp);
    setEditTab(initialTab);
    setSaveError('');
    setIsSaving(false);
    const derivedMode: ExperienceAccessMode = exp.access_mode
      || (exp.access_level === 'free_registered' || exp.access_level === 'public'
        ? 'free'
        : exp.access_level === 'restricted'
        ? 'restricted'
        : 'paid');

    setForm({
      title: exp.title,
      slug: exp.slug,
      description: exp.description || '',
      type: exp.type || 'journey',
      access_mode: derivedMode,
      status: exp.status || 'draft',
      thumbnail_url: exp.thumbnail_url || exp.cover_url || '/poli_writing.png',
      instructor_name: exp.instructor_name || 'Poli Felicidade',
      duration: exp.duration || '4 Semanas',
    });

    setEditingModules(Array.isArray(exp.modules) ? exp.modules : []);
    setLoadingEditingModules(true);
    apiFetch<any>(`/api/admin/experiences/${exp.id}`)
      .then(full => {
        if (full && Array.isArray(full.modules)) {
          setEditingModules(full.modules);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingEditingModules(false));

    setIsDetailsModalOpen(true);
  };

  const toggleCommercialMethod = (method: CommercialPaymentMethod) => {
    setCommercialForm(prev => {
      const exists = prev.accepted_payment_methods.includes(method);
      const nextMethods = exists
        ? prev.accepted_payment_methods.filter(m => m !== method)
        : [...prev.accepted_payment_methods, method];
      return {
        ...prev,
        accepted_payment_methods: nextMethods,
        max_installments: !nextMethods.includes('credit_card') ? 1 : prev.max_installments,
      };
    });
  };

  const toggleExtraExperience = (expId: number) => {
    setCommercialForm(prev => {
      const exists = prev.extra_experience_ids.includes(expId);
      return {
        ...prev,
        extra_experience_ids: exists
          ? prev.extra_experience_ids.filter(id => id !== expId)
          : [...prev.extra_experience_ids, expId],
      };
    });
  };

  const addInitialModule = () => {
    setInitialModules(prev => [
      ...prev,
      {
        title: `Módulo ${String(prev.length + 1).padStart(2, '0')}`,
        description: '',
        contents: [],
      },
    ]);
  };

  const addContentToInitialModule = (modIdx: number) => {
    setInitialModules(prev =>
      prev.map((m, idx) =>
        idx === modIdx
          ? {
              ...m,
              contents: [
                ...m.contents,
                {
                  title: '',
                  content_type: 'video',
                  media_url: '',
                  text_body: '',
                  is_free_preview: false,
                },
              ],
            }
          : m
      )
    );
  };

  const submitSave = async (openBuilderAfter: boolean) => {
    setSaveError('');
    const cleanTitle = form.title.trim();
    if (!cleanTitle) {
      setSaveError('Informe o título da experiência.');
      return;
    }

    if (!editingExperience && form.access_mode === 'paid') {
      if (commercialForm.mode === 'existing_product' && !commercialForm.existing_product_id) {
        setSaveError('Selecione um produto comercial existente para vincular esta experiência.');
        return;
      }
      if (commercialForm.accepted_payment_methods.length === 0) {
        setSaveError('Selecione pelo menos uma forma de pagamento aceita na oferta.');
        return;
      }
      if (Number(commercialForm.price) <= 0) {
        setSaveError('Para experiências pagas, o preço base da oferta deve ser maior que zero.');
        return;
      }
    }

    setIsSaving(true);
    try {
      if (editingExperience) {
        const accessLevel =
          form.access_mode === 'free'
            ? 'free_registered'
            : form.access_mode === 'restricted'
            ? 'restricted'
            : 'paid';

        const saved = await apiFetch<any>(`/api/admin/experiences/${editingExperience.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: cleanTitle,
            slug: form.slug || undefined,
            description: form.description,
            type: form.type,
            access_mode: form.access_mode,
            access_level: accessLevel,
            status: form.status,
            thumbnail_url: form.thumbnail_url,
            cover_url: form.thumbnail_url,
            instructor_name: form.instructor_name,
            duration: form.duration,
          }),
        });

        setEditingExperience((prev: any) => (prev ? { ...prev, ...saved, access_mode: form.access_mode } : saved));
        setExperiences(prev => prev.map(item => (item.id === saved.id ? { ...item, ...saved } : item)));
        showBanner('success', `Informações pedagógicas de "${saved.title}" atualizadas com sucesso.`);
        loadExperiences();
        if (!openBuilderAfter) {
          setIsDetailsModalOpen(false);
        }
      } else {
        const cleanedModules = initialModules
          .filter(m => m.title.trim())
          .map(m => ({
            title: m.title.trim(),
            description: m.description.trim(),
            contents: m.contents
              .filter(c => c.title.trim())
              .map(c => ({
                title: c.title.trim(),
                content_type: c.content_type,
                media_url: c.media_url.trim(),
                text_body: c.text_body.trim(),
                is_free_preview: c.is_free_preview,
              })),
          }));

        const payload: any = {
          title: cleanTitle,
          slug: form.slug || undefined,
          description: form.description.trim(),
          type: form.type,
          access_mode: form.access_mode,
          status: form.status,
          thumbnail_url: form.thumbnail_url.trim() || '/poli_writing.png',
          instructor_name: form.instructor_name.trim() || 'Poli Felicidade',
          duration: form.duration.trim() || '4 Semanas',
          initial_modules: cleanedModules.length > 0 ? cleanedModules : undefined,
        };

        if (form.access_mode === 'paid') {
          payload.commercial = {
            mode: commercialForm.mode,
            existing_product_id:
              commercialForm.mode === 'existing_product' ? Number(commercialForm.existing_product_id) : undefined,
            product_title: commercialForm.product_title.trim() || cleanTitle,
            product_status: commercialForm.product_status,
            offer_title: commercialForm.offer_title.trim() || undefined,
            offer_status: commercialForm.offer_status,
            price: Number(commercialForm.price),
            promotional_price:
              commercialForm.promotional_price === '' ? null : Number(commercialForm.promotional_price),
            allow_cash_payment: commercialForm.allow_cash_payment,
            max_installments: Number(commercialForm.max_installments),
            installment_policy: commercialForm.installment_policy,
            accepted_payment_methods: commercialForm.accepted_payment_methods,
            is_indefinite: commercialForm.is_indefinite,
            starts_at:
              !commercialForm.is_indefinite && commercialForm.starts_at
                ? new Date(commercialForm.starts_at).toISOString()
                : null,
            ends_at:
              !commercialForm.is_indefinite && commercialForm.ends_at
                ? new Date(commercialForm.ends_at).toISOString()
                : null,
            access_duration_days:
              commercialForm.access_duration_days === '' ? null : Number(commercialForm.access_duration_days),
            access_starts_at: commercialForm.access_starts_at
              ? new Date(commercialForm.access_starts_at).toISOString()
              : null,
            extra_experience_ids: commercialForm.extra_experience_ids,
          };
        }

        const result = await apiFetch<any>('/api/admin/experiences/integrated', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        const createdExp = result.experience || result;
        setIsDetailsModalOpen(false);
        await loadExperiences();

        if (form.access_mode === 'paid') {
          showBanner(
            'success',
            `Experiência "${createdExp?.title || cleanTitle}" criada com produto "${result.product?.title || ''}" e oferta "${result.offer?.title || ''}".`
          );
        } else {
          showBanner(
            'success',
            `Experiência "${createdExp?.title || cleanTitle}" (${accessModeLabels[form.access_mode]}) criada sem vínculo comercial.`
          );
        }

        if (openBuilderAfter && createdExp?.id) {
          setBuilderExperienceId(createdExp.id);
        }
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Erro ao salvar a experiência.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (exp: any) => {
    const newStatus = exp.status === 'published' ? 'draft' : 'published';
    try {
      await apiFetch(`/api/admin/experiences/${exp.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      await loadExperiences();
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao alterar status da experiência.');
    }
  };

  const handlePreview = (expId: number) => {
    navigate(`/course/${expId}`);
  };

  const syncAccessModeForCommercial = async (): Promise<boolean> => {
    if (!editingExperience) return false;
    try {
      const accessLevel =
        form.access_mode === 'free'
          ? 'free_registered'
          : form.access_mode === 'restricted'
          ? 'restricted'
          : 'paid';
      const saved = await apiFetch<any>(`/api/admin/experiences/${editingExperience.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: form.title.trim() || editingExperience.title,
          description: form.description,
          type: form.type,
          access_mode: form.access_mode,
          access_level: accessLevel,
          status: form.status,
          thumbnail_url: form.thumbnail_url,
          cover_url: form.thumbnail_url,
          instructor_name: form.instructor_name,
          duration: form.duration,
        }),
      });
      setEditingExperience((prev: any) => (prev ? { ...prev, ...saved, access_mode: form.access_mode } : saved));
      return true;
    } catch (err: any) {
      setSaveError(err?.message || 'Não foi possível atualizar o modo de acesso da experiência.');
      return false;
    }
  };

  if (builderExperienceId !== null) {
    return (
      <ExperienceBuilder
        experienceId={builderExperienceId}
        onBack={() => {
          setBuilderExperienceId(null);
          loadExperiences();
        }}
        onPreview={handlePreview}
        onOpenCommercial={(expId) => {
          setBuilderExperienceId(null);
          const target = experiences.find(e => Number(e.id) === Number(expId));
          if (target) {
            handleEditDetails(target, 'commercial');
          } else {
            apiFetch<any>(`/api/admin/experiences/${expId}`).then(fetched => {
              if (fetched) handleEditDetails(fetched, 'commercial');
            }).catch(() => {});
          }
        }}
      />
    );
  }

  const filteredExperiences = experiences.filter(e => {
    if (filterType !== 'all' && e.type !== filterType) return false;
    if (filterStatus !== 'all' && e.status !== filterStatus) return false;
    if (search) {
      const term = search.toLowerCase();
      return e.title.toLowerCase().includes(term) || (e.description && e.description.toLowerCase().includes(term));
    }
    return true;
  });

  const eligibleExtraExperiences = experiences.filter(e => e.status !== 'archived');

  return (
    <div className="space-y-6">
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`p-4 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-700">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="bg-white p-6 sm:p-8 rounded-[36px] border border-slate-200/90 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1">
          <span className="text-[10px] font-bold text-brand-secondary uppercase tracking-widest font-display">
            Autoria & Currículo
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display">
            Experiências Educacionais
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Gerencie o conteúdo pedagógico e configure, quando necessário, produtos e ofertas comerciais integradas.
          </p>
        </div>

        <button
          onClick={handleCreateNew}
          className="px-6 py-3.5 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display shrink-0"
        >
          <Plus size={16} /> Nova Experiência
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-[28px] border border-slate-200/80">
        <div className="flex-1 relative">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por título ou descrição..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-11 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none font-medium focus:border-brand-primary"
          />
        </div>

        <div className="flex items-center gap-3">
          <select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none font-display"
          >
            <option value="all">Todos os Formatos</option>
            {Object.keys(formatTypeLabel).map(k => (
              <option key={k} value={k}>{formatTypeLabel[k]}</option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none font-display"
          >
            <option value="all">Todos os Status</option>
            <option value="published">Publicadas</option>
            <option value="draft">Rascunhos</option>
            <option value="archived">Arquivadas</option>
          </select>
        </div>
      </div>

      {/* Experiences Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-64 bg-white rounded-[32px] border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : filteredExperiences.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredExperiences.map(exp => {
            const isPublished = exp.status === 'published';
            const mode: ExperienceAccessMode =
              exp.access_mode ||
              (exp.access_level === 'free_registered' || exp.access_level === 'public'
                ? 'free'
                : exp.access_level === 'restricted'
                ? 'restricted'
                : 'paid');

            return (
              <div
                key={exp.id}
                className="bg-white rounded-[32px] border border-slate-200/90 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col justify-between group"
              >
                <div>
                  <div className="h-44 bg-slate-100 relative overflow-hidden">
                    <img
                      src={exp.thumbnail_url || '/poli_writing.png'}
                      alt={exp.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute top-3 left-3">
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-xl border shadow-xs ${typeColors[exp.type] || 'bg-white text-slate-700'}`}>
                        {formatTypeLabel[exp.type] || exp.type}
                      </span>
                    </div>
                    <div className="absolute top-3 right-3">
                      <button
                        onClick={() => handleToggleStatus(exp)}
                        className={`text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-xl border shadow-xs transition-all ${
                          isPublished
                            ? 'bg-emerald-600 text-white border-emerald-500 hover:bg-emerald-700'
                            : 'bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-200'
                        }`}
                        title="Clique para alternar publicação"
                      >
                        {isPublished ? 'Publicada' : exp.status === 'archived' ? 'Arquivada' : 'Rascunho'}
                      </button>
                    </div>
                  </div>

                  <div className="p-6 space-y-3">
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider font-display">
                      {accessModeLabels[mode]}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 font-display line-clamp-2 leading-snug">
                      {exp.title}
                    </h3>
                    <p className="text-xs text-slate-500 line-clamp-2 font-medium">
                      {exp.description || 'Sem descrição pedagógica.'}
                    </p>

                    <div className="flex items-center gap-4 pt-2 text-xs font-semibold text-slate-500 border-t border-slate-100 tabular-nums">
                      <span className="flex items-center gap-1.5">
                        <Layers size={14} className="text-brand-secondary" />
                        {exp.modules_count || exp.modules?.length || 0} módulos
                      </span>
                      <span>·</span>
                      <span className="flex items-center gap-1.5">
                        <BookOpen size={14} className="text-brand-primary" />
                        {exp.contents_count || 0} conteúdos
                      </span>
                    </div>

                    {/* Commercial Status Strip (derived from products + offers, never stored on experiences) */}
                    {mode === 'paid' ? (
                      exp.has_active_offer && exp.default_offer ? (
                        <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 font-display">
                              Oferta Ativa · {exp.offers_count || 1} {(exp.offers_count || 1) === 1 ? 'oferta' : 'ofertas'}
                            </div>
                            <div className="flex items-baseline gap-1.5 tabular-nums">
                              <span className="text-sm font-bold text-slate-900 font-display">
                                R$ {Number(exp.default_offer.promotional_price ?? exp.default_offer.price ?? 0).toFixed(2)}
                              </span>
                              {exp.default_offer.promotional_price !== null &&
                                exp.default_offer.promotional_price !== undefined &&
                                Number(exp.default_offer.promotional_price) < Number(exp.default_offer.price) && (
                                  <span className="text-[11px] text-slate-400 line-through">
                                    R$ {Number(exp.default_offer.price).toFixed(2)}
                                  </span>
                                )}
                              <span className="text-[11px] text-slate-500 font-medium">
                                · até {exp.default_offer.max_installments || 12}x
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleEditDetails(exp, 'commercial')}
                            className="px-2.5 py-1.5 bg-white border border-emerald-200 hover:bg-emerald-100/60 text-emerald-800 rounded-xl text-[11px] font-bold font-display shrink-0"
                          >
                            Editar Preço
                          </button>
                        </div>
                      ) : (
                        <div className="p-3 bg-amber-50/90 border border-amber-200 rounded-2xl flex items-center justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <AlertCircle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                            <span className="text-[11px] font-semibold text-amber-900 leading-snug">
                              Configure uma oferta para comercializar esta experiência
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleEditDetails(exp, 'commercial')}
                            className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-bold font-display shrink-0"
                          >
                            Configurar
                          </button>
                        </div>
                      )
                    ) : mode === 'free' ? (
                      <div className="px-3 py-2 bg-teal-50/60 border border-teal-200/70 rounded-2xl text-[11px] font-semibold text-teal-800 flex items-center gap-1.5">
                        <Sparkles size={13} className="text-brand-secondary shrink-0" />
                        <span>Gratuita · Sem oferta paga necessária</span>
                      </div>
                    ) : (
                      <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-[11px] font-semibold text-slate-600 flex items-center gap-1.5">
                        <Lock size={13} className="text-slate-500 shrink-0" />
                        <span>Restrita · Sem checkout público</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handlePreview(exp.id)}
                      className="p-2 text-slate-400 hover:text-brand-secondary hover:bg-white rounded-xl transition-all"
                      title="Pré-visualizar no Player"
                    >
                      <Eye size={16} />
                    </button>
                    <button
                      onClick={() => handleEditDetails(exp, 'pedagogical')}
                      className="p-2 text-slate-400 hover:text-brand-secondary hover:bg-white rounded-xl transition-all"
                      title="Editar Experiência (Pedagógico & Comercial)"
                    >
                      <Settings size={16} />
                    </button>
                    <button
                      onClick={() => handleEditDetails(exp, 'commercial')}
                      className="p-2 text-slate-400 hover:text-brand-primary hover:bg-white rounded-xl transition-all"
                      title="Comercialização & Preço"
                    >
                      <Tag size={16} />
                    </button>
                  </div>

                  <button
                    onClick={() => setBuilderExperienceId(exp.id)}
                    className="px-4 py-2 bg-brand-secondary text-white rounded-xl font-bold text-xs font-display flex items-center gap-1.5 hover:bg-brand-secondary/90 transition-all shadow-xs"
                  >
                    <Layers size={14} />
                    <span>Construir Grade</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-16 text-center bg-white rounded-[36px] border border-slate-200 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-teal-50 text-brand-secondary flex items-center justify-center mx-auto">
            <BookOpen size={32} />
          </div>
          <h3 className="text-xl font-bold text-slate-900 font-display">Nenhuma experiência encontrada</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto font-medium">
            Nenhuma experiência corresponde aos filtros atuais. Crie uma nova experiência para começar a construir a grade pedagógica.
          </p>
          <button
            onClick={handleCreateNew}
            className="px-6 py-3 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider inline-flex items-center gap-2 shadow-md shadow-brand-primary/20 font-display"
          >
            <Plus size={16} /> Criar Experiência
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: WIZARD INTEGRADO DE CRIAÇÃO / EDIÇÃO PEDAGÓGICA                  */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isDetailsModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden my-8 max-h-[92vh] flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 bg-slate-50 shrink-0 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold text-slate-900 font-display truncate">
                      {editingExperience ? `Editar Experiência — ${editingExperience.title}` : 'Nova Experiência Educacional'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {editingExperience
                        ? 'Gerencie separadamente os dados pedagógicos da experiência e suas condições comerciais (produto e ofertas).'
                        : 'Configure a experiência pedagógica, estrutura inicial opcional e, se paga, sua oferta comercial.'}
                    </p>
                  </div>
                  <button onClick={() => setIsDetailsModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full shrink-0">
                    <X size={18} />
                  </button>
                </div>

                {/* 2-Tab Navigation when editing an existing experience */}
                {editingExperience && (
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-200/70 rounded-2xl">
                    <button
                      type="button"
                      onClick={() => setEditTab('pedagogical')}
                      className={`py-2.5 px-4 rounded-xl text-xs font-bold font-display flex items-center justify-center gap-2 transition-all ${
                        editTab === 'pedagogical'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <BookOpen size={14} className="text-brand-secondary" />
                      <span>1. Informações Pedagógicas</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditTab('commercial')}
                      className={`py-2.5 px-4 rounded-xl text-xs font-bold font-display flex items-center justify-center gap-2 transition-all ${
                        editTab === 'commercial'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Tag size={14} className="text-brand-primary" />
                      <span>2. Comercialização</span>
                      {form.access_mode === 'paid' && !editingExperience.has_active_offer && (
                        <span className="w-2 h-2 rounded-full bg-amber-500" title="Oferta pendente de configuração" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="p-6 space-y-6 overflow-y-auto flex-1">
                {saveError && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2.5 font-medium">
                    <AlertCircle size={16} className="shrink-0 text-rose-600" />
                    <span>{saveError}</span>
                  </div>
                )}

                {/* ABA 2 — COMERCIALIZAÇÃO (only when editing existing experience) */}
                {editingExperience && editTab === 'commercial' ? (
                  <ExperienceCommercialTab
                    experienceId={editingExperience.id}
                    experienceTitle={form.title.trim() || editingExperience.title}
                    currentAccessMode={form.access_mode}
                    savedAccessMode={
                      editingExperience.access_mode ||
                      (editingExperience.access_level === 'free_registered' || editingExperience.access_level === 'public'
                        ? 'free'
                        : editingExperience.access_level === 'restricted'
                        ? 'restricted'
                        : 'paid')
                    }
                    onSyncAccessModeBeforeSave={syncAccessModeForCommercial}
                    onCommercialChanged={() => {
                      loadExperiences();
                      apiFetch<any>(`/api/admin/experiences/${editingExperience.id}`)
                        .then(updated => {
                          if (updated) setEditingExperience(updated);
                        })
                        .catch(() => {});
                    }}
                    onSwitchToPedagogical={() => setEditTab('pedagogical')}
                  />
                ) : (
                  <>
                {/* 1. Pedagogical Info */}
                <div className="space-y-4">
                  <div className="text-xs font-bold text-brand-secondary uppercase tracking-widest font-display">
                    {editingExperience ? 'Informações Pedagógicas' : '1. Dados Pedagógicos'}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Título da Experiência
                      </label>
                      <input
                        type="text"
                        required
                        value={form.title}
                        onChange={e => setForm({ ...form, title: e.target.value })}
                        placeholder="Ex: Jornada Florescer da Alma"
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Formato Pedagógico
                      </label>
                      <select
                        value={form.type}
                        onChange={e => setForm({ ...form, type: e.target.value as ExperienceType })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                      >
                        {Object.keys(formatTypeLabel).map(k => (
                          <option key={k} value={k}>{formatTypeLabel[k]}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Descrição Transformacional
                    </label>
                    <textarea
                      rows={3}
                      value={form.description}
                      onChange={e => setForm({ ...form, description: e.target.value })}
                      placeholder="Descreva o propósito da jornada e os resultados que a aluna irá vivenciar..."
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Modo de Acesso
                      </label>
                      <select
                        value={form.access_mode}
                        onChange={e => setForm({ ...form, access_mode: e.target.value as ExperienceAccessMode })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      >
                        <option value="free">Gratuita</option>
                        <option value="paid">Paga (Comercial)</option>
                        <option value="restricted">Restrita (Concessão manual)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Status de Publicação
                      </label>
                      <select
                        value={form.status}
                        onChange={e => setForm({ ...form, status: e.target.value as ExperienceStatus })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      >
                        <option value="draft">Rascunho</option>
                        <option value="published">Publicada</option>
                        <option value="archived">Arquivada</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Duração Estimada
                      </label>
                      <input
                        type="text"
                        value={form.duration}
                        onChange={e => setForm({ ...form, duration: e.target.value })}
                        placeholder="Ex: 4 Semanas"
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        URL da Imagem de Capa
                      </label>
                      <input
                        type="text"
                        value={form.thumbnail_url}
                        onChange={e => setForm({ ...form, thumbnail_url: e.target.value })}
                        placeholder="/poli_writing.png"
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Facilitadora / Instrutora
                      </label>
                      <input
                        type="text"
                        value={form.instructor_name}
                        onChange={e => setForm({ ...form, instructor_name: e.target.value })}
                        placeholder="Poli Felicidade"
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                  </div>

                  {/* Módulos e conteúdos resumo (quando editando experiência existente) */}
                  {editingExperience && (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900 font-display flex items-center gap-1.5">
                            <Layers size={14} className="text-brand-secondary" />
                            Módulos e Conteúdos ({editingModules.length} módulo{editingModules.length === 1 ? '' : 's'})
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Estruture a grade curricular, aulas e materiais desta experiência.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const id = editingExperience.id;
                            setIsDetailsModalOpen(false);
                            setBuilderExperienceId(id);
                          }}
                          className="px-3.5 py-2 bg-brand-secondary text-white hover:bg-brand-secondary/90 rounded-xl text-xs font-bold font-display flex items-center gap-1.5"
                        >
                          <Layers size={13} /> Gerenciar Módulos e Conteúdos <ArrowRight size={12} />
                        </button>
                      </div>

                      {loadingEditingModules ? (
                        <div className="text-xs text-slate-400 py-2">Carregando estrutura de módulos...</div>
                      ) : editingModules.length === 0 ? (
                        <div className="text-xs text-slate-500 py-2">
                          Nenhum módulo cadastrado ainda. Abra o construtor acima para adicionar módulos e conteúdos.
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                          {editingModules.map((mod: any, idx: number) => (
                            <div
                              key={mod.id || idx}
                              className="px-3 py-2 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between text-xs"
                            >
                              <span className="font-semibold text-slate-800 truncate">
                                {idx + 1}. {mod.title}
                              </span>
                              <span className="text-[11px] text-slate-500 font-medium tabular-nums shrink-0 ml-2">
                                {Array.isArray(mod.lessons) ? mod.lessons.length : 0} conteúdo(s)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Optional Initial Modules (only on creation) */}
                {!editingExperience && (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowInitialModules(!showInitialModules)}
                      className="w-full p-4 bg-slate-50 flex items-center justify-between text-xs font-bold text-slate-700 font-display"
                    >
                      <span>2. Módulos & Conteúdos Iniciais (Opcional · {initialModules.length})</span>
                      {showInitialModules ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {showInitialModules && (
                      <div className="p-4 space-y-4 bg-white">
                        {initialModules.map((mod, modIdx) => (
                          <div key={modIdx} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                type="text"
                                placeholder="Título do módulo"
                                value={mod.title}
                                onChange={e =>
                                  setInitialModules(prev =>
                                    prev.map((m, i) => (i === modIdx ? { ...m, title: e.target.value } : m))
                                  )
                                }
                                className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => setInitialModules(prev => prev.filter((_, i) => i !== modIdx))}
                                className="p-2 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>

                            {mod.contents.map((c, cIdx) => (
                              <div key={cIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pl-3 border-l-2 border-brand-primary/30">
                                <input
                                  type="text"
                                  placeholder="Título da aula/conteúdo"
                                  value={c.title}
                                  onChange={e =>
                                    setInitialModules(prev =>
                                      prev.map((m, i) =>
                                        i === modIdx
                                          ? {
                                              ...m,
                                              contents: m.contents.map((ct, ci) =>
                                                ci === cIdx ? { ...ct, title: e.target.value } : ct
                                              ),
                                            }
                                          : m
                                      )
                                    )
                                  }
                                  className="sm:col-span-5 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                                />
                                <select
                                  value={c.content_type}
                                  onChange={e =>
                                    setInitialModules(prev =>
                                      prev.map((m, i) =>
                                        i === modIdx
                                          ? {
                                              ...m,
                                              contents: m.contents.map((ct, ci) =>
                                                ci === cIdx ? { ...ct, content_type: e.target.value as ContentType } : ct
                                              ),
                                            }
                                          : m
                                      )
                                    )
                                  }
                                  className="sm:col-span-3 px-2 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                                >
                                  <option value="video">Vídeo</option>
                                  <option value="audio">Áudio</option>
                                  <option value="meditation">Meditação</option>
                                  <option value="practice">Prática</option>
                                  <option value="text">Texto</option>
                                  <option value="pdf">PDF</option>
                                </select>
                                <label className="sm:col-span-3 flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={c.is_free_preview}
                                    onChange={e =>
                                      setInitialModules(prev =>
                                        prev.map((m, i) =>
                                          i === modIdx
                                            ? {
                                                ...m,
                                                contents: m.contents.map((ct, ci) =>
                                                  ci === cIdx ? { ...ct, is_free_preview: e.target.checked } : ct
                                                ),
                                              }
                                            : m
                                        )
                                      )
                                    }
                                  />
                                  Degustação
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInitialModules(prev =>
                                      prev.map((m, i) =>
                                        i === modIdx
                                          ? { ...m, contents: m.contents.filter((_, ci) => ci !== cIdx) }
                                          : m
                                      )
                                    )
                                  }
                                  className="sm:col-span-1 text-slate-400 hover:text-rose-600"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ))}

                            <button
                              type="button"
                              onClick={() => addContentToInitialModule(modIdx)}
                              className="text-xs font-bold text-brand-secondary hover:underline flex items-center gap-1"
                            >
                              <Plus size={13} /> Adicionar conteúdo inicial neste módulo
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={addInitialModule}
                          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold font-display flex items-center gap-1.5"
                        >
                          <Plus size={14} /> Adicionar Módulo Inicial
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. Commercial Configuration (only when creating) */}
                {!editingExperience && (
                  <div className="space-y-4">
                    <div className="text-xs font-bold text-brand-secondary uppercase tracking-widest font-display">
                      3. Configuração Comercial
                    </div>

                    {form.access_mode !== 'paid' ? (
                      <div className="p-4 bg-teal-50/70 border border-teal-200 rounded-2xl text-xs text-teal-900 flex items-start gap-3">
                        {form.access_mode === 'free' ? (
                          <Sparkles size={18} className="text-brand-secondary shrink-0 mt-0.5" />
                        ) : (
                          <Lock size={18} className="text-brand-secondary shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold font-display">
                            {form.access_mode === 'free'
                              ? 'Experiência Gratuita — Sem Produto Comercial'
                              : 'Experiência Restrita — Sem Produto Comercial'}
                          </div>
                          <p className="mt-0.5 opacity-90">
                            {form.access_mode === 'free'
                              ? 'Nenhum produto ou oferta comercial será criado. Alunas cadastradas acessam gratuitamente.'
                              : 'Nenhum produto ou oferta comercial será criado. O acesso é liberado exclusivamente via Direitos de Acesso manuais.'}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-5 bg-slate-50 border border-slate-200 rounded-3xl space-y-5">
                        {/* New product vs Existing product */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => setCommercialForm({ ...commercialForm, mode: 'new_product' })}
                            className={`p-3.5 rounded-2xl border text-left text-xs font-bold font-display flex items-center gap-2 transition-all ${
                              commercialForm.mode === 'new_product'
                                ? 'bg-white border-brand-primary text-brand-secondary shadow-xs'
                                : 'bg-transparent border-slate-200 text-slate-500'
                            }`}
                          >
                            <ShoppingBag size={16} className="text-brand-primary" />
                            Criar Novo Produto + Oferta Principal
                          </button>

                          <button
                            type="button"
                            onClick={() => setCommercialForm({ ...commercialForm, mode: 'existing_product' })}
                            className={`p-3.5 rounded-2xl border text-left text-xs font-bold font-display flex items-center gap-2 transition-all ${
                              commercialForm.mode === 'existing_product'
                                ? 'bg-white border-brand-primary text-brand-secondary shadow-xs'
                                : 'bg-transparent border-slate-200 text-slate-500'
                            }`}
                          >
                            <Layers size={16} className="text-brand-secondary" />
                            Vincular a Produto Existente + Nova Oferta
                          </button>
                        </div>

                        {commercialForm.mode === 'new_product' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                                Nome do Produto Comercial
                              </label>
                              <input
                                type="text"
                                placeholder={form.title || 'Ex: Pacote Completo Florescer'}
                                value={commercialForm.product_title}
                                onChange={e => setCommercialForm({ ...commercialForm, product_title: e.target.value })}
                                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                                Status do Produto
                              </label>
                              <select
                                value={commercialForm.product_status}
                                onChange={e => setCommercialForm({ ...commercialForm, product_status: e.target.value as ProductStatus })}
                                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                              >
                                <option value="active">Ativo</option>
                                <option value="draft">Rascunho</option>
                                <option value="paused">Pausado</option>
                              </select>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Selecione o Produto Comercial Existente
                            </label>
                            <select
                              value={commercialForm.existing_product_id}
                              onChange={e => setCommercialForm({ ...commercialForm, existing_product_id: e.target.value })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                            >
                              <option value="">Selecione...</option>
                              {products.map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.title} ({p.status || (p.is_active ? 'active' : 'paused')})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {/* Extra bundled experiences */}
                        {eligibleExtraExperiences.length > 0 && (
                          <div className="space-y-2">
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest font-display">
                              Experiências Adicionais no Combo / Produto (Opcional)
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto p-1">
                              {eligibleExtraExperiences.map(exp => {
                                const selected = commercialForm.extra_experience_ids.includes(exp.id);
                                return (
                                  <label
                                    key={exp.id}
                                    className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 cursor-pointer ${
                                      selected ? 'bg-brand-primary/10 border-brand-primary font-bold text-brand-secondary' : 'bg-white border-slate-200 text-slate-600'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selected}
                                      onChange={() => toggleExtraExperience(exp.id)}
                                      className="rounded text-brand-primary"
                                    />
                                    <span className="truncate">{exp.title}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Offer Details */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Nome da Oferta
                            </label>
                            <input
                              type="text"
                              placeholder="Ex: Oferta Principal / Turma Atual"
                              value={commercialForm.offer_title}
                              onChange={e => setCommercialForm({ ...commercialForm, offer_title: e.target.value })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Status da Oferta
                            </label>
                            <select
                              value={commercialForm.offer_status}
                              onChange={e => setCommercialForm({ ...commercialForm, offer_status: e.target.value as OfferStatus })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                            >
                              <option value="active">Ativa</option>
                              <option value="draft">Rascunho</option>
                              <option value="paused">Pausada</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Preço Base (R$)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="1"
                              value={commercialForm.price}
                              onChange={e => setCommercialForm({ ...commercialForm, price: Number(e.target.value) })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Preço Promocional (R$ · Opcional)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="Vazio = sem promoção"
                              value={commercialForm.promotional_price}
                              onChange={e => setCommercialForm({ ...commercialForm, promotional_price: e.target.value })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium tabular-nums"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Máximo de Parcelas
                            </label>
                            <select
                              value={commercialForm.max_installments}
                              onChange={e => setCommercialForm({ ...commercialForm, max_installments: Number(e.target.value) })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium tabular-nums"
                            >
                              {Array.from({ length: 12 }, (_, i) => i + 1).map(n => (
                                <option key={n} value={n}>{n}x no cartão</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Política de Parcelamento
                            </label>
                            <select
                              value={commercialForm.installment_policy}
                              onChange={e => setCommercialForm({ ...commercialForm, installment_policy: e.target.value as InstallmentPolicy })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                            >
                              <option value="no_interest">Sem juros</option>
                              <option value="gateway_standard">Padrão do gateway</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-5 text-xs font-bold text-slate-700">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={commercialForm.accepted_payment_methods.includes('credit_card')}
                              onChange={() => toggleCommercialMethod('credit_card')}
                              className="rounded text-brand-primary"
                            />
                            Cartão de Crédito
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={commercialForm.accepted_payment_methods.includes('pix')}
                              onChange={() => toggleCommercialMethod('pix')}
                              className="rounded text-brand-primary"
                            />
                            PIX
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={commercialForm.allow_cash_payment}
                              onChange={e => setCommercialForm({ ...commercialForm, allow_cash_payment: e.target.checked })}
                              className="rounded text-brand-primary"
                            />
                            Permitir pagamento à vista (1x)
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={commercialForm.is_indefinite}
                              onChange={e => setCommercialForm({ ...commercialForm, is_indefinite: e.target.checked })}
                              className="rounded text-brand-primary"
                            />
                            Vigência indeterminada
                          </label>
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-slate-500 bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80">
                          <Info size={14} className="text-slate-400 shrink-0" />
                          <span>
                            <strong>Boleto bancário:</strong> indisponível na integração atual do gateway e.Rede (suporte ativo para Cartão de Crédito e PIX).
                          </span>
                        </div>

                        {!commercialForm.is_indefinite && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                                Início da Oferta
                              </label>
                              <input
                                type="datetime-local"
                                value={commercialForm.starts_at}
                                onChange={e => setCommercialForm({ ...commercialForm, starts_at: e.target.value })}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                                Término da Oferta
                              </label>
                              <input
                                type="datetime-local"
                                value={commercialForm.ends_at}
                                onChange={e => setCommercialForm({ ...commercialForm, ends_at: e.target.value })}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                              />
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Duração do Acesso (Dias — vazio = vitalício)
                            </label>
                            <input
                              type="number"
                              min="1"
                              placeholder="Ex: 365"
                              value={commercialForm.access_duration_days}
                              onChange={e => setCommercialForm({ ...commercialForm, access_duration_days: e.target.value })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                              Início Programado do Acesso (Opcional)
                            </label>
                            <input
                              type="datetime-local"
                              value={commercialForm.access_starts_at}
                              onChange={e => setCommercialForm({ ...commercialForm, access_starts_at: e.target.value })}
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                  </>
                )}
              </div>

              <div className="p-6 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
                {editingExperience && editTab === 'pedagogical' ? (
                  <button
                    type="button"
                    onClick={() => setEditTab('commercial')}
                    className="px-4 py-2.5 bg-white border border-slate-200 hover:border-brand-primary text-brand-secondary rounded-xl font-bold text-xs font-display flex items-center gap-1.5"
                  >
                    <CreditCard size={14} className="text-brand-primary" />
                    Ir para Comercialização & Preço
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => { setIsDetailsModalOpen(false); setSaveError(''); }}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-500 hover:bg-slate-100 font-display disabled:opacity-50"
                  >
                    {editingExperience && editTab === 'commercial' ? 'Fechar' : 'Cancelar'}
                  </button>

                  {editingExperience ? (
                    editTab === 'pedagogical' && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => submitSave(false)}
                        className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20 flex items-center gap-2 disabled:opacity-50"
                      >
                        {isSaving ? 'Salvando...' : 'Salvar Informações Pedagógicas'}
                      </button>
                    )
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => submitSave(false)}
                        className="px-5 py-2.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl font-bold text-xs font-display disabled:opacity-50"
                      >
                        Criar Experiência
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => submitSave(true)}
                        className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20 flex items-center gap-2 disabled:opacity-50"
                      >
                        {isSaving ? 'Criando...' : 'Criar & Abrir Construtor Completo'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
