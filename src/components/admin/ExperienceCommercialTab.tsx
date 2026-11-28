import React, { useState, useEffect, useCallback } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  Save,
  Tag,
  CreditCard,
  QrCode,
  Calendar,
  Clock,
  Lock,
  Sparkles,
  Info,
  ShoppingBag,
  Layers,
  PlayCircle,
  PauseCircle,
  Edit3,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  ExperienceAccessMode,
  ExperienceCommercialOverview,
  Offer,
  OfferStatus,
  InstallmentPolicy,
  CommercialPaymentMethod,
} from '../../types/ecosystem';

const offerStatusLabels: Record<OfferStatus, string> = {
  draft: 'Rascunho',
  active: 'Ativa',
  paused: 'Pausada',
  archived: 'Arquivada',
};

const offerStatusClasses: Record<OfferStatus, string> = {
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

interface ExperienceCommercialTabProps {
  experienceId: number;
  experienceTitle: string;
  currentAccessMode: ExperienceAccessMode;
  savedAccessMode: ExperienceAccessMode;
  onSyncAccessModeBeforeSave?: () => Promise<boolean>;
  onCommercialChanged: () => void;
  onSwitchToPedagogical: () => void;
}

export default function ExperienceCommercialTab({
  experienceId,
  experienceTitle,
  currentAccessMode,
  savedAccessMode,
  onSyncAccessModeBeforeSave,
  onCommercialChanged,
  onSwitchToPedagogical,
}: ExperienceCommercialTabProps) {
  const [overview, setOverview] = useState<ExperienceCommercialOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // null = creating a new offer; Offer = editing selected existing offer (never duplicates)
  const [selectedOfferId, setSelectedOfferId] = useState<number | 'new'>('new');
  const [productChoice, setProductChoice] = useState<'auto' | 'existing' | 'new'>('auto');

  const [form, setForm] = useState({
    product_id: '',
    product_title: '',
    title: '',
    description: '',
    price: 497 as number | string,
    promotional_price: '' as string | number,
    status: 'active' as OfferStatus,
    accepted_payment_methods: ['credit_card', 'pix'] as CommercialPaymentMethod[],
    allow_cash_payment: true,
    max_installments: 12,
    installment_policy: 'no_interest' as InstallmentPolicy,
    is_indefinite: true,
    starts_at: '',
    ends_at: '',
    access_duration_days: '' as string | number,
    access_starts_at: '',
    is_default: true,
  });

  const populateFormFromOffer = useCallback((offer: Offer) => {
    setSelectedOfferId(offer.id);
    setProductChoice('existing');
    setForm({
      product_id: String(offer.product_id),
      product_title: offer.product_title || '',
      title: offer.title,
      description: offer.description || '',
      price: Number(offer.price || 0),
      promotional_price:
        offer.promotional_price !== null && offer.promotional_price !== undefined
          ? Number(offer.promotional_price)
          : '',
      status: offer.status || 'draft',
      accepted_payment_methods:
        Array.isArray(offer.accepted_payment_methods) && offer.accepted_payment_methods.length > 0
          ? offer.accepted_payment_methods
          : ['credit_card', 'pix'],
      allow_cash_payment: offer.allow_cash_payment !== false,
      max_installments: Number(offer.max_installments || 12),
      installment_policy: offer.installment_policy || 'no_interest',
      is_indefinite: offer.is_indefinite !== false,
      starts_at: offer.starts_at ? offer.starts_at.slice(0, 16) : '',
      ends_at: offer.ends_at ? offer.ends_at.slice(0, 16) : '',
      access_duration_days: offer.access_duration_days ?? '',
      access_starts_at: offer.access_starts_at ? offer.access_starts_at.slice(0, 16) : '',
      is_default: Boolean(offer.is_default),
    });
  }, []);

  const startNewOfferForm = useCallback(
    (data: ExperienceCommercialOverview | null) => {
      setSelectedOfferId('new');
      const linkedProd = data?.linked_products?.[0];
      const existingOffersCount = data?.offers?.length || 0;
      setProductChoice(linkedProd ? 'existing' : 'auto');
      setForm({
        product_id: linkedProd ? String(linkedProd.id) : data?.all_products?.[0] ? String(data.all_products[0].id) : '',
        product_title: experienceTitle,
        title:
          existingOffersCount === 0
            ? `Oferta Principal — ${experienceTitle}`
            : `Nova Oferta — ${experienceTitle}`,
        description: '',
        price: 497,
        promotional_price: '',
        status: 'active',
        accepted_payment_methods: ['credit_card', 'pix'],
        allow_cash_payment: true,
        max_installments: 12,
        installment_policy: 'no_interest',
        is_indefinite: true,
        starts_at: '',
        ends_at: '',
        access_duration_days: '',
        access_starts_at: '',
        is_default: existingOffersCount === 0,
      });
    },
    [experienceTitle]
  );

  const loadCommercialOverview = useCallback(
    async (preferOfferId?: number | 'new') => {
      setLoading(true);
      setError('');
      try {
        const data = await apiFetch<ExperienceCommercialOverview>(
          `/api/admin/experiences/${experienceId}/commercial`
        );
        setOverview(data);

        if (preferOfferId === 'new') {
          startNewOfferForm(data);
        } else if (typeof preferOfferId === 'number') {
          const target = data.offers.find(o => Number(o.id) === preferOfferId);
          if (target) {
            populateFormFromOffer(target);
          } else if (data.offers.length > 0) {
            populateFormFromOffer(data.offers[0]);
          } else {
            startNewOfferForm(data);
          }
        } else if (data.offers.length > 0) {
          const initialOffer = data.offers.find(o => o.is_default) || data.offers[0];
          populateFormFromOffer(initialOffer);
        } else {
          startNewOfferForm(data);
        }
      } catch (err: any) {
        setError(err?.message || 'Erro ao carregar informações comerciais da experiência.');
      } finally {
        setLoading(false);
      }
    },
    [experienceId, populateFormFromOffer, startNewOfferForm]
  );

  useEffect(() => {
    loadCommercialOverview();
  }, [loadCommercialOverview]);

  const togglePaymentMethod = (method: CommercialPaymentMethod) => {
    setForm(prev => {
      const exists = prev.accepted_payment_methods.includes(method);
      const next = exists
        ? prev.accepted_payment_methods.filter(m => m !== method)
        : [...prev.accepted_payment_methods, method];
      const nextInstallments = !next.includes('credit_card') ? 1 : prev.max_installments;
      return {
        ...prev,
        accepted_payment_methods: next,
        max_installments: nextInstallments,
      };
    });
  };

  const handleQuickStatusToggle = async (offer: Offer, nextStatus: OfferStatus) => {
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/api/admin/offers/${offer.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setSuccess(`Status da oferta "${offer.title}" alterado para ${offerStatusLabels[nextStatus]}.`);
      await loadCommercialOverview(offer.id);
      onCommercialChanged();
    } catch (err: any) {
      setError(err?.message || 'Não foi possível alterar o status da oferta.');
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!form.title.trim()) {
      setError('Informe o título da oferta.');
      return;
    }
    if (Number(form.price) <= 0) {
      setError('O preço base da oferta deve ser maior que zero.');
      return;
    }
    if (form.accepted_payment_methods.length === 0) {
      setError('Selecione ao menos uma forma de pagamento aceita (Cartão de Crédito ou PIX).');
      return;
    }
    if (selectedOfferId === 'new' && productChoice === 'existing' && !form.product_id) {
      setError('Selecione um produto comercial existente ou escolha criar/vincular automaticamente.');
      return;
    }

    setSaving(true);
    try {
      // Se o admin alterou o modo de acesso para 'paid' na Aba 1 mas ainda não salvou, sincroniza antes
      if (currentAccessMode === 'paid' && savedAccessMode !== 'paid' && onSyncAccessModeBeforeSave) {
        const synced = await onSyncAccessModeBeforeSave();
        if (!synced) {
          setSaving(false);
          return;
        }
      }

      const effectiveMaxInstallments = form.accepted_payment_methods.includes('credit_card')
        ? Number(form.max_installments)
        : 1;

      const commonPayload = {
        title: form.title.trim(),
        description: form.description.trim(),
        price: Number(form.price),
        promotional_price: form.promotional_price === '' ? null : Number(form.promotional_price),
        allow_cash_payment: form.allow_cash_payment,
        max_installments: effectiveMaxInstallments,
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

      if (selectedOfferId === 'new') {
        const createPayload: Record<string, any> = {
          ...commonPayload,
          create_new_product: productChoice === 'new',
          product_title: form.product_title.trim() || experienceTitle,
          product_id: productChoice === 'existing' ? Number(form.product_id) : undefined,
        };

        const res = await apiFetch<any>(`/api/admin/experiences/${experienceId}/offers`, {
          method: 'POST',
          body: JSON.stringify(createPayload),
        });

        const createdOfferId = res?.offer?.id;
        setSuccess(
          res?.created_new_product
            ? `Produto "${res.product?.title}" e oferta "${res.offer?.title}" criados com sucesso!`
            : `Oferta "${res?.offer?.title || form.title}" criada com sucesso!`
        );
        await loadCommercialOverview(createdOfferId || undefined);
        onCommercialChanged();
      } else {
        await apiFetch(`/api/admin/offers/${selectedOfferId}`, {
          method: 'PUT',
          body: JSON.stringify(commonPayload),
        });
        setSuccess(
          `Oferta "${form.title.trim()}" atualizada com sucesso. Pedidos anteriores preservam seus snapshots comerciais.`
        );
        await loadCommercialOverview(selectedOfferId);
        onCommercialChanged();
      }
    } catch (err: any) {
      setError(err?.message || 'Não foi possível salvar a configuração comercial.');
    } finally {
      setSaving(false);
    }
  };

  if (currentAccessMode === 'free') {
    return (
      <div className="p-6 bg-teal-50/70 border border-teal-200 rounded-3xl space-y-4">
        <div className="flex items-start gap-3">
          <Sparkles size={20} className="text-brand-secondary shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-slate-900 font-display">
              Experiência Gratuita — Sem Produto ou Oferta Paga Necessária
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta experiência está configurada como <strong>Gratuita</strong>. Alunas cadastradas podem acessá-la livremente sem passar por checkout comercial.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSwitchToPedagogical}
          className="px-4 py-2 bg-white border border-teal-200 hover:bg-teal-50 text-brand-secondary rounded-xl text-xs font-bold font-display"
        >
          Alterar modo de acesso na aba Pedagógica
        </button>
      </div>
    );
  }

  if (currentAccessMode === 'restricted') {
    return (
      <div className="p-6 bg-slate-50 border border-slate-200 rounded-3xl space-y-4">
        <div className="flex items-start gap-3">
          <Lock size={20} className="text-brand-secondary shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-slate-900 font-display">
              Experiência Restrita — Checkout Público Bloqueado
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Experiências com acesso <strong>Restrito</strong> nunca exibem checkout público. O acesso das alunas é concedido exclusivamente de forma manual na seção <strong>Direitos de Acesso</strong>.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSwitchToPedagogical}
          className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold font-display"
        >
          Voltar para Informações Pedagógicas
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-12 text-center space-y-3">
        <div className="w-8 h-8 border-2 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs text-slate-500 font-medium">Carregando produtos e ofertas vinculadas...</p>
      </div>
    );
  }

  const offers = overview?.offers || [];
  const linkedProducts = overview?.linked_products || [];
  const allProducts = overview?.all_products || [];
  const hasActiveOffer = Boolean(overview?.has_active_offer);
  const selectedOfferObj =
    selectedOfferId !== 'new' ? offers.find(o => Number(o.id) === Number(selectedOfferId)) : null;

  return (
    <div className="space-y-6">
      {/* Feedback banners */}
      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2.5 font-medium">
          <AlertCircle size={16} className="shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs flex items-center gap-2.5 font-medium">
          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {savedAccessMode !== 'paid' && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl text-xs flex items-start gap-2.5">
          <Info size={16} className="shrink-0 text-amber-600 mt-0.5" />
          <span>
            Você alterou o modo de acesso para <strong>Paga</strong> na aba pedagógica. Ao salvar a oferta abaixo, o modo de acesso também será atualizado automaticamente.
          </span>
        </div>
      )}

      {/* Prominent banner when paid experience has no active offer */}
      {!hasActiveOffer && (
        <div className="p-4 bg-amber-50/90 border border-amber-200 rounded-2xl flex items-start gap-3">
          <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-amber-950 font-display">
              Configure uma oferta para comercializar esta experiência
            </div>
            <p className="text-xs text-amber-800/90">
              {offers.length === 0
                ? 'Esta experiência paga ainda não possui produto comercial nem oferta cadastrada. Defina o preço e as condições abaixo para disponibilizá-la na vitrine e no checkout.'
                : 'Nenhuma das ofertas vinculadas está ativa e dentro da vigência no momento. Ative uma oferta existente ou crie uma nova abaixo.'}
            </p>
          </div>
        </div>
      )}

      {/* Existing Offers List (supports multiple offers cleanly without duplicating) */}
      {offers.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 font-display">
                Ofertas vinculadas a esta experiência ({offers.length})
              </div>
              <p className="text-[11px] text-slate-500">
                Selecione uma oferta para editar suas condições sem criar duplicatas, ou crie uma nova oferta.
              </p>
            </div>
            <button
              type="button"
              onClick={() => startNewOfferForm(overview)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold font-display flex items-center gap-1.5 transition-all shrink-0 ${
                selectedOfferId === 'new'
                  ? 'bg-brand-primary text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <Plus size={14} /> Nova Oferta
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {offers.map(offer => {
              const isSelected = selectedOfferId === offer.id;
              const effectivePrice =
                offer.promotional_price !== null && offer.promotional_price !== undefined
                  ? Number(offer.promotional_price)
                  : Number(offer.price);
              const hasPromo =
                offer.promotional_price !== null &&
                offer.promotional_price !== undefined &&
                Number(offer.promotional_price) < Number(offer.price);

              return (
                <div
                  key={offer.id}
                  onClick={() => populateFormFromOffer(offer)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') populateFormFromOffer(offer);
                  }}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'bg-brand-primary/[0.04] border-brand-primary ring-2 ring-brand-primary/15'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider ${offerStatusClasses[offer.status]}`}
                        >
                          {offerStatusLabels[offer.status]}
                        </span>
                        {offer.status === 'active' && offer.is_currently_valid === false && (
                          <span className="px-2 py-0.5 rounded-lg border bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-bold uppercase">
                            Fora da vigência
                          </span>
                        )}
                        {offer.is_default && (
                          <span className="text-[10px] font-bold text-brand-secondary uppercase tracking-wider">
                            · Principal
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-slate-900 font-display truncate">
                        {offer.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Produto: <span className="font-semibold text-slate-700">{offer.product_title}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {hasPromo && (
                        <div className="text-[10px] text-slate-400 line-through tabular-nums">
                          R$ {Number(offer.price).toFixed(2)}
                        </div>
                      )}
                      <div className="text-base font-bold text-slate-900 font-display tabular-nums">
                        R$ {effectivePrice.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        até {offer.max_installments}x
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                    <span className="text-slate-500 font-medium tabular-nums">
                      {offer.orders_count || 0} pedido(s)
                    </span>
                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                      {offer.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleQuickStatusToggle(offer, 'paused')}
                          className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 font-bold flex items-center gap-1"
                        >
                          <PauseCircle size={12} /> Pausar
                        </button>
                      ) : offer.status !== 'archived' ? (
                        <button
                          type="button"
                          onClick={() => handleQuickStatusToggle(offer, 'active')}
                          className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold flex items-center gap-1"
                        >
                          <PlayCircle size={12} /> Ativar
                        </button>
                      ) : null}
                      <span className="text-brand-secondary font-bold inline-flex items-center gap-1 px-1.5">
                        <Edit3 size={11} /> {isSelected ? 'Editando' : 'Editar'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Commercial Form (Edit Selected Offer OR Create New Offer) */}
      <form
        onSubmit={handleSubmitOffer}
        className="p-5 bg-slate-50/90 border border-slate-200 rounded-3xl space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80">
          <div className="flex items-center gap-2">
            <Tag size={15} className="text-brand-primary" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider font-display">
              {selectedOfferId === 'new'
                ? 'Nova Oferta para esta Experiência'
                : `Editando Oferta #${selectedOfferId}`}
            </h4>
          </div>
          {selectedOfferObj && (
            <span className="text-[11px] text-slate-500 font-medium">
              Produto vinculado: <strong className="text-slate-700">{selectedOfferObj.product_title}</strong> (
              {productStatusLabels[selectedOfferObj.product_status || 'active'] || selectedOfferObj.product_status})
            </span>
          )}
        </div>

        {/* Product Association (only when creating a new offer) */}
        {selectedOfferId === 'new' && (
          <div className="space-y-3">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest font-display">
              Produto Comercial Associado
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setProductChoice('auto')}
                className={`p-3 rounded-2xl border text-left text-xs font-bold font-display transition-all ${
                  productChoice === 'auto'
                    ? 'bg-white border-brand-primary text-brand-secondary shadow-xs'
                    : 'bg-transparent border-slate-200 text-slate-500'
                }`}
              >
                <ShoppingBag size={14} className="text-brand-primary mb-1" />
                {linkedProducts.length > 0 ? 'Reaproveitar produto atual' : 'Criar produto automático'}
              </button>

              {allProducts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setProductChoice('existing')}
                  className={`p-3 rounded-2xl border text-left text-xs font-bold font-display transition-all ${
                    productChoice === 'existing'
                      ? 'bg-white border-brand-primary text-brand-secondary shadow-xs'
                      : 'bg-transparent border-slate-200 text-slate-500'
                  }`}
                >
                  <Layers size={14} className="text-brand-secondary mb-1" />
                  Escolher produto existente
                </button>
              )}

              {linkedProducts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setProductChoice('new')}
                  className={`p-3 rounded-2xl border text-left text-xs font-bold font-display transition-all ${
                    productChoice === 'new'
                      ? 'bg-white border-brand-primary text-brand-secondary shadow-xs'
                      : 'bg-transparent border-slate-200 text-slate-500'
                  }`}
                >
                  <Plus size={14} className="text-brand-primary mb-1" />
                  Criar novo produto separado
                </button>
              )}
            </div>

            {productChoice === 'existing' ? (
              <select
                value={form.product_id}
                onChange={e => setForm({ ...form, product_id: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
              >
                <option value="">Selecione um produto comercial...</option>
                {allProducts.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({productStatusLabels[p.status || (p.is_active ? 'active' : 'paused')]})
                    {linkedProducts.some(lp => Number(lp.id) === Number(p.id)) ? ' · Já vinculado' : ''}
                  </option>
                ))}
              </select>
            ) : productChoice === 'new' || linkedProducts.length === 0 ? (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                  Nome do Produto Comercial
                </label>
                <input
                  type="text"
                  value={form.product_title}
                  onChange={e => setForm({ ...form, product_title: e.target.value })}
                  placeholder={experienceTitle}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                />
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                A oferta será vinculada ao produto <strong className="text-slate-700">{linkedProducts[0].title}</strong> sem criar produtos duplicados.
              </p>
            )}
          </div>
        )}

        {/* Offer Title & Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
              Oferta Associada (Nome)
            </label>
            <input
              type="text"
              required
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              placeholder="Ex: Oferta Principal / Lote Especial"
              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
              Status da Oferta
            </label>
            <select
              value={form.status}
              onChange={e => setForm({ ...form, status: e.target.value as OfferStatus })}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
            >
              <option value="active">Ativa (Disponível no checkout)</option>
              <option value="draft">Rascunho</option>
              <option value="paused">Pausada</option>
              <option value="archived">Arquivada</option>
            </select>
          </div>
        </div>

        {/* Pricing */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
              Preço Base (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={form.price}
              onChange={e => setForm({ ...form, price: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
              Preço Promocional (R$ · Opcional)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Vazio = sem preço promocional"
              value={form.promotional_price}
              onChange={e => setForm({ ...form, promotional_price: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold tabular-nums"
            />
          </div>
        </div>

        {/* Payment Methods & Installments */}
        <div className="p-4 bg-white rounded-2xl border border-slate-200/80 space-y-4">
          <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider font-display">
            Formas de Pagamento & Parcelamento
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label
              className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
                form.accepted_payment_methods.includes('credit_card')
                  ? 'bg-brand-primary/5 border-brand-primary text-brand-secondary'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}
            >
              <input
                type="checkbox"
                checked={form.accepted_payment_methods.includes('credit_card')}
                onChange={() => togglePaymentMethod('credit_card')}
                className="rounded text-brand-primary"
              />
              <CreditCard size={14} className="shrink-0" />
              <span>Cartão de Crédito</span>
            </label>

            <label
              className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
                form.accepted_payment_methods.includes('pix')
                  ? 'bg-brand-primary/5 border-brand-primary text-brand-secondary'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}
            >
              <input
                type="checkbox"
                checked={form.accepted_payment_methods.includes('pix')}
                onChange={() => togglePaymentMethod('pix')}
                className="rounded text-brand-primary"
              />
              <QrCode size={14} className="shrink-0" />
              <span>PIX</span>
            </label>

            <div
              className="p-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-slate-400 text-xs flex flex-col justify-center opacity-80 cursor-not-allowed"
              title="Boleto bancário ainda não é processado pela integração atual do gateway e.Rede"
            >
              <div className="flex items-center gap-1.5 font-bold">
                <input type="checkbox" disabled checked={false} className="rounded opacity-50" />
                <span>Boleto bancário</span>
              </div>
              <span className="text-[10px] leading-tight mt-0.5">
                Indisponível no gateway e.Rede atual
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                Número Máximo de Parcelas
              </label>
              <select
                disabled={!form.accepted_payment_methods.includes('credit_card')}
                value={form.accepted_payment_methods.includes('credit_card') ? form.max_installments : 1}
                onChange={e => setForm({ ...form, max_installments: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold tabular-nums disabled:opacity-60"
              >
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map(n => (
                  <option key={n} value={n}>
                    {n === 1 ? '1x (Somente à vista)' : `Até ${n}x no cartão`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                Política de Parcelamento
              </label>
              <select
                disabled={!form.accepted_payment_methods.includes('credit_card')}
                value={form.installment_policy}
                onChange={e => setForm({ ...form, installment_policy: e.target.value as InstallmentPolicy })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium disabled:opacity-60"
              >
                <option value="no_interest">Sem juros para a aluna</option>
                <option value="gateway_standard">Padrão do gateway</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.allow_cash_payment}
              onChange={e => setForm({ ...form, allow_cash_payment: e.target.checked })}
              className="rounded text-brand-primary"
            />
            Permitir pagamento à vista (1x)
          </label>
        </div>

        {/* Validity & Access Window */}
        <div className="p-4 bg-white rounded-2xl border border-slate-200/80 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider font-display flex items-center gap-1.5">
              <Calendar size={13} className="text-brand-secondary" />
              Vigência da Oferta & Janela de Acesso
            </span>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_indefinite}
                onChange={e => setForm({ ...form, is_indefinite: e.target.checked })}
                className="rounded text-brand-primary"
              />
              Vigência indeterminada
            </label>
          </div>

          {!form.is_indefinite && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                  Início da Vigência
                </label>
                <input
                  type="datetime-local"
                  value={form.starts_at}
                  onChange={e => setForm({ ...form, starts_at: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                  Término da Vigência
                </label>
                <input
                  type="datetime-local"
                  value={form.ends_at}
                  onChange={e => setForm({ ...form, ends_at: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display flex items-center gap-1">
                <Clock size={11} /> Duração do Acesso (Dias — vazio = vitalício)
              </label>
              <input
                type="number"
                min="1"
                placeholder="Ex: 365"
                value={form.access_duration_days}
                onChange={e => setForm({ ...form, access_duration_days: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 font-display">
                Início Programado do Acesso (Opcional)
              </label>
              <input
                type="datetime-local"
                value={form.access_starts_at}
                onChange={e => setForm({ ...form, access_starts_at: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.is_default}
              onChange={e => setForm({ ...form, is_default: e.target.checked })}
              className="rounded text-brand-primary"
            />
            Definir como oferta principal na vitrine e no checkout
          </label>
        </div>

        {/* Footer note & Submit */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Lock size={12} className="text-brand-secondary shrink-0" />
            <span>Alterações valem apenas para futuras compras; pedidos anteriores preservam seus snapshots.</span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20 flex items-center justify-center gap-2 hover:bg-brand-primary/90 transition-all disabled:opacity-50 shrink-0"
          >
            <Save size={15} />
            {saving
              ? 'Salvando...'
              : selectedOfferId === 'new'
              ? 'Criar Oferta'
              : 'Salvar Alterações da Oferta'}
          </button>
        </div>
      </form>
    </div>
  );
}
