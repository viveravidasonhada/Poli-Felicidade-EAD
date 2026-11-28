import React, { useState, useEffect } from 'react';
import {
  Plus,
  Edit,
  Tag,
  ShoppingCart,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  X,
  Save,
  Calendar,
  CreditCard,
  QrCode,
  Layers,
  PauseCircle,
  PlayCircle,
  Archive,
  Clock,
  Lock,
  Search,
  Info,
  ShoppingBag,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';
import {
  Offer,
  OfferStatus,
  InstallmentPolicy,
  CommercialPaymentMethod,
} from '../../types/ecosystem';

const statusLabels: Record<OfferStatus, string> = {
  draft: 'Rascunho',
  active: 'Ativa',
  paused: 'Pausada',
  archived: 'Arquivada',
};

const statusClasses: Record<OfferStatus, string> = {
  draft: 'bg-amber-50 text-amber-800 border-amber-200',
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  paused: 'bg-slate-100 text-slate-700 border-slate-200',
  archived: 'bg-rose-50 text-rose-700 border-rose-200',
};

const productStatusLabels: Record<string, string> = {
  draft: 'Rascunho',
  active: 'Ativo',
  paused: 'Pausado',
  archived: 'Arquivado',
};

export default function AdminOffers() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [experiences, setExperiences] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [experienceFilter, setExperienceFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Create / Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<Offer | null>(null);
  const [createTargetMode, setCreateTargetMode] = useState<'experience' | 'product'>('experience');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  // Orders Snapshot Modal
  const [ordersModalOffer, setOrdersModalOffer] = useState<Offer | null>(null);
  const [linkedOrders, setLinkedOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const [form, setForm] = useState({
    product_id: '',
    experience_id: '',
    product_title: '',
    title: '',
    description: '',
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
    status: 'active' as OfferStatus,
    is_default: false,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [offersData, prodsData, expsData] = await Promise.all([
        apiFetch<Offer[]>('/api/admin/offers'),
        apiFetch<any[]>('/api/admin/products?includeInactive=true'),
        apiFetch<any[]>('/api/admin/experiences'),
      ]);
      setOffers(Array.isArray(offersData) ? offersData : []);
      setProducts(Array.isArray(prodsData) ? prodsData : []);
      setExperiences(Array.isArray(expsData) ? expsData : []);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar ofertas comerciais.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 5000);
  };

  const commercializableExperiences = experiences.filter(
    e => e.status !== 'archived' && (e.access_mode || (e.access_level === 'restricted' ? 'restricted' : 'paid')) !== 'restricted'
  );

  const handleOpenCreate = () => {
    setEditingOffer(null);
    setModalError('');
    const firstActiveProd = products.find(p => p.status === 'active' || p.is_active) || products[0];
    const firstPaidNoOffer =
      commercializableExperiences.find(e => e.access_mode === 'paid' && !e.has_active_offer) ||
      commercializableExperiences[0];

    const defaultMode: 'experience' | 'product' = firstPaidNoOffer ? 'experience' : 'product';
    setCreateTargetMode(defaultMode);

    setForm({
      product_id: firstActiveProd ? String(firstActiveProd.id) : '',
      experience_id: firstPaidNoOffer ? String(firstPaidNoOffer.id) : '',
      product_title: '',
      title: firstPaidNoOffer ? `Oferta Principal — ${firstPaidNoOffer.title}` : '',
      description: '',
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
      status: 'active',
      is_default: true,
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (offer: Offer) => {
    setEditingOffer(offer);
    setCreateTargetMode('product');
    setModalError('');
    setForm({
      product_id: String(offer.product_id),
      experience_id: '',
      product_title: '',
      title: offer.title,
      description: offer.description || '',
      price: Number(offer.price || 0),
      promotional_price: offer.promotional_price !== null && offer.promotional_price !== undefined ? Number(offer.promotional_price) : '',
      allow_cash_payment: offer.allow_cash_payment !== false,
      max_installments: Number(offer.max_installments || 12),
      installment_policy: offer.installment_policy || 'no_interest',
      accepted_payment_methods: Array.isArray(offer.accepted_payment_methods) && offer.accepted_payment_methods.length > 0
        ? offer.accepted_payment_methods
        : ['credit_card', 'pix'],
      is_indefinite: offer.is_indefinite !== false,
      starts_at: offer.starts_at ? offer.starts_at.slice(0, 16) : '',
      ends_at: offer.ends_at ? offer.ends_at.slice(0, 16) : '',
      access_duration_days: offer.access_duration_days ?? '',
      access_starts_at: offer.access_starts_at ? offer.access_starts_at.slice(0, 16) : '',
      status: offer.status || 'draft',
      is_default: Boolean(offer.is_default),
    });
    setIsModalOpen(true);
  };

  const toggleMethod = (method: CommercialPaymentMethod) => {
    setForm(prev => {
      const exists = prev.accepted_payment_methods.includes(method);
      const next = exists
        ? prev.accepted_payment_methods.filter(m => m !== method)
        : [...prev.accepted_payment_methods, method];
      const nextMaxInstallments = !next.includes('credit_card') ? 1 : prev.max_installments;
      return { ...prev, accepted_payment_methods: next, max_installments: nextMaxInstallments };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (!editingOffer && createTargetMode === 'experience') {
      if (!form.experience_id) {
        setModalError('Selecione a experiência que receberá esta oferta.');
        return;
      }
    } else if (!form.product_id) {
      setModalError('Selecione o produto pai desta oferta.');
      return;
    }
    if (!form.title.trim()) {
      setModalError('Informe o nome da oferta comercial.');
      return;
    }
    if (form.accepted_payment_methods.length === 0) {
      setModalError('Selecione ao menos um meio de pagamento aceito.');
      return;
    }

    setSaving(true);
    try {
      const basePayload: Record<string, any> = {
        title: form.title.trim(),
        description: form.description.trim(),
        price: Number(form.price),
        promotional_price: form.promotional_price === '' ? null : Number(form.promotional_price),
        allow_cash_payment: form.allow_cash_payment,
        max_installments: form.accepted_payment_methods.includes('credit_card') ? Number(form.max_installments) : 1,
        installment_policy: form.installment_policy,
        accepted_payment_methods: form.accepted_payment_methods,
        is_indefinite: form.is_indefinite,
        starts_at: !form.is_indefinite && form.starts_at ? new Date(form.starts_at).toISOString() : null,
        ends_at: !form.is_indefinite && form.ends_at ? new Date(form.ends_at).toISOString() : null,
        access_duration_days: form.access_duration_days === '' ? null : Number(form.access_duration_days),
        access_starts_at: form.access_starts_at ? new Date(form.access_starts_at).toISOString() : null,
        status: form.status,
        is_default: form.is_default,
      };

      if (editingOffer) {
        await apiFetch(`/api/admin/offers/${editingOffer.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...basePayload, product_id: Number(form.product_id) }),
        });
        showBanner('success', `Oferta "${form.title.trim()}" atualizada. Pedidos anteriores preservam seus snapshots comerciais.`);
      } else if (createTargetMode === 'experience') {
        await apiFetch('/api/admin/offers', {
          method: 'POST',
          body: JSON.stringify({
            ...basePayload,
            experience_id: Number(form.experience_id),
            product_title: form.product_title.trim() || undefined,
          }),
        });
        showBanner('success', `Oferta "${form.title.trim()}" criada e vinculada à experiência selecionada.`);
      } else {
        await apiFetch('/api/admin/offers', {
          method: 'POST',
          body: JSON.stringify({ ...basePayload, product_id: Number(form.product_id) }),
        });
        showBanner('success', `Oferta "${form.title.trim()}" criada com sucesso.`);
      }

      setIsModalOpen(false);
      await loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Não foi possível salvar a oferta.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangeStatus = async (offer: Offer, nextStatus: OfferStatus) => {
    try {
      await apiFetch(`/api/admin/offers/${offer.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showBanner('success', `Status da oferta "${offer.title}" alterado para ${statusLabels[nextStatus]}.`);
      await loadData();
    } catch (err: any) {
      showBanner('error', err?.message || 'Não foi possível alterar o status da oferta.');
    }
  };

  const handleViewOrders = async (offer: Offer) => {
    setOrdersModalOffer(offer);
    setLoadingOrders(true);
    setLinkedOrders([]);
    try {
      const data = await apiFetch<any[]>(`/api/admin/offers/${offer.id}/orders`);
      setLinkedOrders(Array.isArray(data) ? data : []);
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao carregar pedidos vinculados à oferta.');
    } finally {
      setLoadingOrders(false);
    }
  };

  const filteredOffers = offers.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (experienceFilter !== 'all') {
      const expId = Number(experienceFilter);
      const linked = Array.isArray(o.experiences) ? o.experiences.map((e: any) => Number(e.id)) : [];
      if (!linked.includes(expId)) return false;
    }
    if (search.trim()) {
      const term = search.toLowerCase();
      const matchTitle = o.title.toLowerCase().includes(term);
      const matchProd = (o.product_title || '').toLowerCase().includes(term);
      const matchExp = (o.experiences || []).some((e: any) => (e.title || '').toLowerCase().includes(term));
      if (!matchTitle && !matchProd && !matchExp) return false;
    }
    return true;
  });

  const selectedProductObj = products.find(p => String(p.id) === String(form.product_id));
  const selectedProdStatus = selectedProductObj?.status || (selectedProductObj?.is_active ? 'active' : 'paused');
  const paidWithoutOfferCount = experiences.filter(e => e.access_mode === 'paid' && !e.has_active_offer).length;

  return (
    <div className="space-y-6">
      {/* Inline Feedback Banner */}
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
            <div className="flex items-center gap-2.5">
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
      <div className="bg-white p-6 sm:p-8 rounded-[32px] border border-slate-200/90 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1">
          <span className="text-[10px] font-bold text-brand-secondary uppercase tracking-widest font-display">
            Camada Comercial & Precificação
          </span>
          <h3 className="text-2xl font-bold text-slate-900 font-display">
            Ofertas Comerciais
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Gerencie preços, condições de pagamento e vigência das experiências comercializadas. Alterações preservam pedidos anteriores.
          </p>
        </div>

        <button
          onClick={handleOpenCreate}
          className="px-6 py-3 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display shrink-0"
        >
          <Plus size={16} /> Nova Oferta
        </button>
      </div>

      {/* Attention notice when paid experiences have no active offer */}
      {paidWithoutOfferCount > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-start sm:items-center gap-2.5">
            <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span className="font-medium">
              Existem <strong className="tabular-nums">{paidWithoutOfferCount}</strong> experiência(s) paga(s) ainda sem oferta comercial ativa. Clique em <strong>Nova Oferta</strong> para configurar diretamente para qualquer experiência existente.
            </span>
          </div>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-bold font-display shrink-0"
          >
            Configurar Oferta
          </button>
        </div>
      )}

      {/* Search & Filters Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white p-4 rounded-[28px] border border-slate-200/80">
        <div className="flex-1 relative">
          <Search size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por título da oferta, produto ou experiência..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:border-brand-primary"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={experienceFilter}
            onChange={e => setExperienceFilter(e.target.value)}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none font-display max-w-[240px]"
          >
            <option value="all">Todas as Experiências</option>
            {experiences.map(exp => (
              <option key={exp.id} value={exp.id}>{exp.title}</option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none font-display"
          >
            <option value="all">Todos os Status</option>
            <option value="active">Ativas</option>
            <option value="draft">Rascunhos</option>
            <option value="paused">Pausadas</option>
            <option value="archived">Arquivadas</option>
          </select>
        </div>
      </div>

      {/* Offers List */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-56 bg-white rounded-[32px] border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : filteredOffers.length === 0 ? (
        <div className="p-16 text-center bg-white rounded-[32px] border border-slate-200 space-y-3">
          <Tag size={32} className="mx-auto text-slate-300" />
          <h4 className="text-lg font-bold text-slate-900 font-display">Nenhuma oferta encontrada</h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Crie uma oferta vinculada a um produto comercial para disponibilizá-la no checkout com regras próprias.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredOffers.map(offer => {
            const effectivePrice = offer.promotional_price !== null && offer.promotional_price !== undefined
              ? Number(offer.promotional_price)
              : Number(offer.price);
            const hasPromo = offer.promotional_price !== null && offer.promotional_price !== undefined && Number(offer.promotional_price) < Number(offer.price);
            const linkedExps = offer.experiences && offer.experiences.length > 0
              ? offer.experiences
              : experiences.filter(e => {
                  const prod = products.find(p => Number(p.id) === Number(offer.product_id));
                  return prod?.experience_ids?.includes(Number(e.id));
                });

            return (
              <div
                key={offer.id}
                className="bg-white rounded-[32px] border border-slate-200/90 p-6 shadow-sm flex flex-col justify-between space-y-5"
              >
                <div className="space-y-4">
                  {/* Top Bar */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500 font-display">
                        <span className={`px-2.5 py-0.5 rounded-lg border text-[10px] uppercase tracking-wider ${statusClasses[offer.status]}`}>
                          {statusLabels[offer.status]}
                        </span>
                        {offer.status === 'active' && offer.is_currently_valid === false && (
                          <span className="px-2 py-0.5 rounded-lg border bg-amber-50 text-amber-800 border-amber-200 text-[10px] uppercase tracking-wider">
                            Fora da vigência
                          </span>
                        )}
                        {offer.is_default && (
                          <span className="text-brand-secondary uppercase tracking-wider text-[10px]">
                            · Oferta Principal
                          </span>
                        )}
                      </div>
                      <h4 className="text-lg font-bold text-slate-900 font-display leading-snug">
                        {offer.title}
                      </h4>
                      <p className="text-xs text-slate-500 font-medium">
                        Produto: <span className="font-bold text-slate-700">{offer.product_title || `Produto #${offer.product_id}`}</span>
                        {offer.product_status && (
                          <span className="text-slate-400"> · {productStatusLabels[offer.product_status] || offer.product_status}</span>
                        )}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      {hasPromo && (
                        <div className="text-xs text-slate-400 line-through tabular-nums">
                          R$ {Number(offer.price).toFixed(2)}
                        </div>
                      )}
                      <div className="text-2xl font-bold text-slate-900 font-display tabular-nums">
                        R$ {effectivePrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-medium tabular-nums">
                        {offer.allow_cash_payment ? 'À vista ou ' : 'Parcelado '}
                        até {offer.max_installments}x {offer.installment_policy === 'no_interest' ? 'sem juros' : 'padrão'}
                      </div>
                    </div>
                  </div>

                  {/* Conditions Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-100 text-xs">
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-display">
                        Meios de Pagamento
                      </div>
                      <div className="flex items-center gap-3 font-semibold text-slate-700">
                        {offer.accepted_payment_methods?.includes('credit_card') && (
                          <span className="inline-flex items-center gap-1">
                            <CreditCard size={13} className="text-brand-secondary" /> Cartão
                          </span>
                        )}
                        {offer.accepted_payment_methods?.includes('pix') && (
                          <span className="inline-flex items-center gap-1">
                            <QrCode size={13} className="text-brand-primary" /> PIX
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-display">
                        Vigência & Acesso
                      </div>
                      <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                        <Calendar size={13} className="text-slate-400 shrink-0" />
                        <span>
                          {offer.is_indefinite
                            ? 'Prazo indeterminado'
                            : `${offer.starts_at ? new Date(offer.starts_at).toLocaleDateString('pt-BR') : 'Imediato'} – ${offer.ends_at ? new Date(offer.ends_at).toLocaleDateString('pt-BR') : 'Sem fim'}`}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1 tabular-nums">
                        <Clock size={11} />
                        {offer.access_duration_days ? `Acesso por ${offer.access_duration_days} dias` : 'Acesso vitalício'}
                      </div>
                    </div>
                  </div>

                  {/* Linked Experiences */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-display flex items-center gap-1.5">
                      <Layers size={12} /> Experiências Concedidas ({linkedExps.length})
                    </div>
                    <div className="text-xs font-medium text-slate-700 leading-relaxed">
                      {linkedExps.length > 0
                        ? linkedExps.map((e: any) => e.title).join(' · ')
                        : 'Nenhuma experiência vinculada ao produto'}
                    </div>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleViewOrders(offer)}
                    className="text-xs font-bold text-slate-600 hover:text-brand-secondary flex items-center gap-1.5 font-display tabular-nums"
                  >
                    <ShoppingCart size={14} className="text-brand-primary" />
                    <span>{offer.orders_count || 0} pedido(s) · Ver snapshots</span>
                  </button>

                  <div className="flex items-center gap-2">
                    {offer.status !== 'active' && offer.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(offer, 'active')}
                        className="px-3 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-xl text-xs font-bold font-display flex items-center gap-1"
                        title="Ativar oferta"
                      >
                        <PlayCircle size={13} /> Ativar
                      </button>
                    )}
                    {offer.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(offer, 'paused')}
                        className="px-3 py-1.5 bg-amber-50 text-amber-800 hover:bg-amber-100 rounded-xl text-xs font-bold font-display flex items-center gap-1"
                        title="Pausar oferta"
                      >
                        <PauseCircle size={13} /> Pausar
                      </button>
                    )}
                    {offer.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(offer, 'archived')}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                        title="Arquivar oferta"
                      >
                        <Archive size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(offer)}
                      className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold font-display flex items-center gap-1"
                    >
                      <Edit size={13} /> Editar
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Offer Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8 max-h-[92vh] flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 font-display">
                    {editingOffer ? 'Editar Oferta Comercial' : 'Nova Oferta Comercial'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Alterações afetam apenas novas compras. Pedidos existentes mantêm snapshot próprio.
                  </p>
                </div>
                <button onClick={() => setIsModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-6 space-y-5 overflow-y-auto flex-1">
                {modalError && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2 font-semibold">
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{modalError}</span>
                  </div>
                )}

                {!editingOffer && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setCreateTargetMode('experience')}
                      className={`p-3.5 rounded-2xl border text-left text-xs font-bold font-display flex items-center gap-2 transition-all ${
                        createTargetMode === 'experience'
                          ? 'bg-brand-primary/5 border-brand-primary text-brand-secondary'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <Layers size={15} className="text-brand-primary shrink-0" />
                      Vincular a Experiência Existente
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateTargetMode('product')}
                      className={`p-3.5 rounded-2xl border text-left text-xs font-bold font-display flex items-center gap-2 transition-all ${
                        createTargetMode === 'product'
                          ? 'bg-brand-primary/5 border-brand-primary text-brand-secondary'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <ShoppingBag size={15} className="text-brand-secondary shrink-0" />
                      Vincular a Produto Existente
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {!editingOffer && createTargetMode === 'experience' ? (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Experiência Educacional
                      </label>
                      <select
                        required
                        value={form.experience_id}
                        onChange={e => {
                          const nextExp = experiences.find(ex => String(ex.id) === e.target.value);
                          setForm(prev => ({
                            ...prev,
                            experience_id: e.target.value,
                            title: prev.title || (nextExp ? `Oferta Principal — ${nextExp.title}` : ''),
                          }));
                        }}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-sm font-medium"
                      >
                        <option value="">Selecione uma experiência...</option>
                        {commercializableExperiences.map(exp => (
                          <option key={exp.id} value={exp.id}>
                            {exp.title} {!exp.has_active_offer && exp.access_mode === 'paid' ? '(Sem oferta ativa)' : ''}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Se a experiência ainda não tiver produto comercial vinculado, um produto será criado automaticamente.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Produto Comercial
                      </label>
                      <select
                        required
                        disabled={Boolean(editingOffer)}
                        value={form.product_id}
                        onChange={e => setForm({ ...form, product_id: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-sm font-medium disabled:opacity-60"
                      >
                        <option value="">Selecione um produto...</option>
                        {products.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.title} ({productStatusLabels[p.status || (p.is_active ? 'active' : 'paused')]})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Status da Oferta
                    </label>
                    <select
                      value={form.status}
                      onChange={e => setForm({ ...form, status: e.target.value as OfferStatus })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-sm font-medium"
                    >
                      <option value="draft">Rascunho</option>
                      <option value="active">Ativa (Disponível no checkout)</option>
                      <option value="paused">Pausada</option>
                      <option value="archived">Arquivada</option>
                    </select>
                    {(editingOffer || createTargetMode === 'product') && form.status === 'active' && selectedProdStatus !== 'active' && (
                      <p className="text-[11px] text-amber-700 mt-1 font-medium">
                        Atenção: o produto pai está "{productStatusLabels[selectedProdStatus] || selectedProdStatus}". Ative o produto para publicar esta oferta.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Título da Oferta
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Condição Especial Turma Fundadora"
                    value={form.title}
                    onChange={e => setForm({ ...form, title: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-sm font-medium"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Preço Cheio (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={form.price}
                      onChange={e => setForm({ ...form, price: Number(e.target.value) })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-sm font-medium tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Preço Promocional (Opcional)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Ex: 397.00"
                      value={form.promotional_price}
                      onChange={e => setForm({ ...form, promotional_price: e.target.value })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-sm font-medium tabular-nums"
                    />
                  </div>
                </div>

                {/* Payment conditions */}
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 font-display">
                    Condições de Pagamento
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Máximo de Parcelas
                      </label>
                      <select
                        value={form.max_installments}
                        onChange={e => setForm({ ...form, max_installments: Number(e.target.value) })}
                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium tabular-nums"
                      >
                        {Array.from({ length: 12 }, (_, idx) => idx + 1).map(n => (
                          <option key={n} value={n}>{n}x no cartão</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Política de Parcelamento
                      </label>
                      <select
                        value={form.installment_policy}
                        onChange={e => setForm({ ...form, installment_policy: e.target.value as InstallmentPolicy })}
                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium"
                      >
                        <option value="no_interest">Sem juros para a aluna</option>
                        <option value="gateway_standard">Padrão do gateway</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-6">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.accepted_payment_methods.includes('credit_card')}
                        onChange={() => toggleMethod('credit_card')}
                        className="w-4 h-4 rounded text-brand-primary"
                      />
                      Aceitar Cartão de Crédito
                    </label>

                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.accepted_payment_methods.includes('pix')}
                        onChange={() => toggleMethod('pix')}
                        className="w-4 h-4 rounded text-brand-primary"
                      />
                      Aceitar PIX
                    </label>

                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.allow_cash_payment}
                        onChange={e => setForm({ ...form, allow_cash_payment: e.target.checked })}
                        className="w-4 h-4 rounded text-brand-primary"
                      />
                      Permitir pagamento à vista (1x)
                    </label>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 flex items-center gap-2 text-[11px] text-slate-500">
                    <Info size={14} className="text-slate-400 shrink-0" />
                    <span>
                      <strong>Boleto bancário:</strong> indisponível na integração atual do gateway e.Rede (suporte ativo para Cartão de Crédito e PIX).
                    </span>
                  </div>
                </div>

                {/* Validity & Entitlement Window */}
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 font-display">
                      Vigência da Oferta & Janela de Acesso
                    </span>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.is_indefinite}
                        onChange={e => setForm({ ...form, is_indefinite: e.target.checked })}
                        className="w-4 h-4 rounded text-brand-primary"
                      />
                      Oferta por prazo indeterminado
                    </label>
                  </div>

                  {!form.is_indefinite && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                          Início da Oferta
                        </label>
                        <input
                          type="datetime-local"
                          value={form.starts_at}
                          onChange={e => setForm({ ...form, starts_at: e.target.value })}
                          className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                          Término da Oferta
                        </label>
                        <input
                          type="datetime-local"
                          value={form.ends_at}
                          onChange={e => setForm({ ...form, ends_at: e.target.value })}
                          className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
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
                        value={form.access_duration_days}
                        onChange={e => setForm({ ...form, access_duration_days: e.target.value })}
                        className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                        Início do Acesso da Aluna (Opcional)
                      </label>
                      <input
                        type="datetime-local"
                        value={form.access_starts_at}
                        onChange={e => setForm({ ...form, access_starts_at: e.target.value })}
                        className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={form.is_default}
                      onChange={e => setForm({ ...form, is_default: e.target.checked })}
                      className="w-4 h-4 rounded text-brand-primary"
                    />
                    Definir como oferta principal do produto na vitrine
                  </label>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-500 hover:bg-slate-100 font-display"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20 flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save size={15} /> {saving ? 'Salvando...' : editingOffer ? 'Salvar Alterações' : 'Criar Oferta'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Linked Orders & Snapshot Modal */}
      <AnimatePresence>
        {ordersModalOffer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8 max-h-[85vh] flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 font-display">
                    Pedidos Vinculados · {ordersModalOffer.title}
                  </h3>
                  <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                    <Lock size={12} className="text-brand-secondary" />
                    Histórico imutável preservado por snapshot comercial no momento da compra.
                  </p>
                </div>
                <button onClick={() => setOrdersModalOffer(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 overflow-y-auto flex-1 space-y-3">
                {loadingOrders ? (
                  <div className="py-12 text-center text-xs text-slate-400">Carregando pedidos...</div>
                ) : linkedOrders.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Nenhum pedido registrado para esta oferta até o momento.
                  </div>
                ) : (
                  linkedOrders.map((ord: any) => (
                    <div key={ord.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 font-display tabular-nums">
                          Pedido #{ord.id} · {ord.user?.name || `Usuária #${ord.user_id}`}
                        </span>
                        <span className="font-bold text-brand-secondary uppercase text-[10px]">
                          {ord.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600">
                        <div>Snapshot Produto: <strong className="text-slate-800">{ord.product_title_snapshot || '—'}</strong></div>
                        <div>Snapshot Oferta: <strong className="text-slate-800">{ord.offer_title_snapshot || '—'}</strong></div>
                        <div className="tabular-nums">Total Pago: <strong className="text-slate-900">R$ {Number(ord.total_amount).toFixed(2)}</strong></div>
                        <div>Data: {new Date(ord.created_at).toLocaleString('pt-BR')}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-5 border-t border-slate-100 flex justify-end bg-slate-50">
                <button
                  onClick={() => setOrdersModalOffer(null)}
                  className="px-5 py-2 bg-slate-200 text-slate-700 rounded-xl text-xs font-bold font-display"
                >
                  Fechar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
