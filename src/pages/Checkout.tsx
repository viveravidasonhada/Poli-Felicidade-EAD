import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ShieldCheck,
  CreditCard,
  Lock,
  CheckCircle2,
  ArrowRight,
  Sparkles,
  QrCode,
  Copy,
  Check,
  AlertCircle,
  Clock,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { motion } from 'motion/react';
import { User } from '../App';
import { useAuth } from '../context/AuthContext';
import { apiFetch, getStoredAuthToken } from '../lib/api';
import {
  clearSensitiveCardFields,
  createSubmitGuard,
  DEFAULT_FAIL_CLOSED_CAPABILITIES,
  executeProtectedCardSubmit,
  filterEnabledPaymentMethods,
  type CheckoutCardFormData,
  type PaymentCapabilities,
} from '../lib/checkoutCardSecurity';
import { Offer, CommercialPaymentMethod } from '../types/ecosystem';

export default function Checkout({ user, onLogin }: { user: User | null; onLogin: (u: User) => void }) {
  const { courseId, offerId, experienceId } = useParams();
  const navigate = useNavigate();
  const { registerFree } = useAuth();

  const [product, setProduct] = useState<any>(null);
  const [selectedOffer, setSelectedOffer] = useState<Offer | null>(null);
  const [availableOffers, setAvailableOffers] = useState<Offer[]>([]);
  const [includedExperiences, setIncludedExperiences] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [checkingPixStatus, setCheckingPixStatus] = useState(false);
  const [regeneratingPix, setRegeneratingPix] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<CommercialPaymentMethod>('credit_card');
  const [paymentCapabilities, setPaymentCapabilities] = useState<PaymentCapabilities>(
    DEFAULT_FAIL_CLOSED_CAPABILITIES
  );
  const submitGuardRef = useRef(createSubmitGuard());

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<any | null>(null);
  const [couponError, setCouponError] = useState('');

  // Form state for non-logged in users
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
  });

  // Credit card state (nunca pré-preencher dados fictícios de cartão)
  const [cardData, setCardData] = useState<CheckoutCardFormData>({
    cardNumber: '',
    cardHolderName: user?.name || '',
    expirationMonth: '',
    expirationYear: '',
    securityCode: '',
    installments: 1,
  });

  // Pix state (e.Rede v2)
  const [pixResult, setPixResult] = useState<any | null>(null);
  const [pixPollError, setPixPollError] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [copiedPix, setCopiedPix] = useState(false);

  // Success state
  const [successResult, setSuccessResult] = useState<any | null>(null);

  const syncPaymentRulesForOffer = (offer: Offer | null, caps: PaymentCapabilities = paymentCapabilities) => {
    const accepted = filterEnabledPaymentMethods(offer?.accepted_payment_methods, caps);
    setPaymentMethod(prev => (accepted.includes(prev) ? prev : accepted[0]));

    const allowCash = offer?.allow_cash_payment !== false;
    const maxInst = Math.max(1, Number(offer?.max_installments || 12));
    setCardData(prev => {
      const minInst = allowCash ? 1 : Math.min(2, maxInst);
      const nextInst = Math.max(minInst, Math.min(maxInst, prev.installments || minInst));
      return { ...prev, installments: nextInst };
    });
  };

  useEffect(() => {
    let active = true;
    apiFetch<PaymentCapabilities>('/api/checkout/payment-capabilities')
      .then(caps => {
        if (!active || !caps) return;
        setPaymentCapabilities(caps);
        if (!caps.pix) {
          setPaymentMethod('credit_card');
          setPixResult(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setPaymentCapabilities(DEFAULT_FAIL_CLOSED_CAPABILITIES);
        setPaymentMethod('credit_card');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadCheckoutTarget = async () => {
      setLoading(true);
      setLoadError('');
      setCheckoutError('');
      setAppliedCoupon(null);
      setCouponError('');
      setPixResult(null);
      setPixPollError('');
      setPendingOrderId(null);

      try {
        if (offerId) {
          const data = await apiFetch<any>(`/api/offers/${offerId}`);
          if (!active) return;
          setSelectedOffer(data.offer);
          setProduct(data.product);
          setAvailableOffers(Array.isArray(data.available_offers) ? data.available_offers : [data.offer]);
          setIncludedExperiences(Array.isArray(data.experiences) ? data.experiences : []);
          syncPaymentRulesForOffer(data.offer);
        } else if (experienceId) {
          const [expData, offersData] = await Promise.all([
            apiFetch<any>(`/api/experiences/${experienceId}`),
            apiFetch<Offer[]>(`/api/experiences/${experienceId}/offers`).catch(() => []),
          ]);
          if (!active) return;
          const offersList = Array.isArray(offersData) ? offersData : [];
          if (expData?.access_mode === 'restricted') {
            setLoadError('Esta experiência possui acesso restrito e não está disponível para compra em checkout público.');
            setProduct(null);
            setSelectedOffer(null);
          } else if (offersList.length === 0) {
            setLoadError('Esta experiência não possui nenhuma oferta comercial ativa disponível no momento.');
            setProduct(null);
            setSelectedOffer(null);
          } else {
            const def = offersList.find(o => o.is_default) || offersList[0];
            setAvailableOffers(offersList);
            setSelectedOffer(def);
            setIncludedExperiences(Array.isArray(def.experiences) && def.experiences.length > 0 ? def.experiences : [expData]);
            setProduct({
              id: def.product_id,
              title: def.product_title || expData.title,
              description: def.description || expData.description,
              thumbnail_url: expData.thumbnail_url || '/poli_writing.png',
              price: def.promotional_price ?? def.price,
            });
            syncPaymentRulesForOffer(def);
          }
        } else {
          const targetId = courseId || '1';
          try {
            const prodData = await apiFetch<any>(`/api/products/${targetId}`);
            if (!active) return;
            const offersList: Offer[] = Array.isArray(prodData.offers) ? prodData.offers : [];
            const def = prodData.default_offer || offersList.find(o => o.is_default) || offersList[0] || null;
            if (!def) {
              setLoadError('Este produto não possui nenhuma oferta comercial ativa disponível no momento.');
              setProduct(null);
              setSelectedOffer(null);
            } else {
              setProduct(prodData);
              setAvailableOffers(offersList);
              setSelectedOffer(def);
              setIncludedExperiences(Array.isArray(prodData.experiences) ? prodData.experiences : []);
              syncPaymentRulesForOffer(def);
            }
          } catch (prodErr: any) {
            // Se o erro for explicitamente de produto/oferta indisponível ou restrito, não mascarar com fallback
            if (prodErr?.status === 400 || prodErr?.status === 403) {
              setLoadError(prodErr?.message || 'Esta oferta não está disponível para compra no momento.');
              setProduct(null);
              setSelectedOffer(null);
              return;
            }
            // Fallback para ID de experiência
            const [expData, offersData] = await Promise.all([
              apiFetch<any>(`/api/experiences/${targetId}`),
              apiFetch<Offer[]>(`/api/experiences/${targetId}/offers`).catch(() => []),
            ]);
            if (!active) return;
            const offersList = Array.isArray(offersData) ? offersData : [];
            const def = offersList.find(o => o.is_default) || offersList[0] || null;
            if (expData?.access_mode === 'restricted') {
              setLoadError('Esta experiência possui acesso restrito e não está disponível para compra em checkout público.');
              setProduct(null);
              setSelectedOffer(null);
            } else if (!def) {
              setLoadError('Nenhuma oferta comercial ativa encontrada para esta experiência.');
              setProduct(null);
              setSelectedOffer(null);
            } else {
              setAvailableOffers(offersList);
              setSelectedOffer(def);
              setIncludedExperiences(Array.isArray(def.experiences) && def.experiences.length > 0 ? def.experiences : [expData]);
              setProduct({
                id: def.product_id,
                title: def.product_title || expData.title,
                description: def.description || expData.description,
                thumbnail_url: expData.thumbnail_url || '/poli_writing.png',
                price: def.promotional_price ?? def.price,
              });
              syncPaymentRulesForOffer(def);
            }
          }
        }
      } catch (err: any) {
        if (!active) return;
        setLoadError(err?.message || 'Não foi possível carregar os detalhes desta oferta.');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadCheckoutTarget();
    return () => {
      active = false;
    };
  }, [courseId, offerId, experienceId]);

  const handleSelectOffer = (offer: Offer) => {
    setSelectedOffer(offer);
    setAppliedCoupon(null);
    setCouponError('');
    setPixResult(null);
    setPixPollError('');
    setPendingOrderId(null);
    setCheckoutError('');
    if (Array.isArray(offer.experiences) && offer.experiences.length > 0) {
      setIncludedExperiences(offer.experiences);
    }
    syncPaymentRulesForOffer(offer);
  };

  const offerOffersPix = useMemo(() => {
    if (Array.isArray(selectedOffer?.accepted_payment_methods) && selectedOffer!.accepted_payment_methods.length > 0) {
      return selectedOffer!.accepted_payment_methods.includes('pix');
    }
    return true;
  }, [selectedOffer]);

  const acceptedMethods: CommercialPaymentMethod[] = useMemo(() => {
    return filterEnabledPaymentMethods(selectedOffer?.accepted_payment_methods, paymentCapabilities);
  }, [selectedOffer, paymentCapabilities]);

  useEffect(() => {
    if (!acceptedMethods.includes(paymentMethod)) {
      setPaymentMethod(acceptedMethods[0] || 'credit_card');
    }
  }, [acceptedMethods, paymentMethod]);

  const allowCashPayment = selectedOffer?.allow_cash_payment !== false;
  const maxInstallments = Math.max(1, Number(selectedOffer?.max_installments || 12));
  const installmentPolicy = selectedOffer?.installment_policy || 'no_interest';

  const unitPrice = selectedOffer
    ? Number(selectedOffer.promotional_price ?? selectedOffer.price ?? 0)
    : Number(product?.price ?? 0);

  const originalPrice =
    selectedOffer && selectedOffer.promotional_price != null && Number(selectedOffer.promotional_price) < Number(selectedOffer.price)
      ? Number(selectedOffer.price)
      : Number(product?.compare_at_price || unitPrice);

  const finalPrice = appliedCoupon ? Number(appliedCoupon.finalAmount) : unitPrice;
  const discountVal = appliedCoupon ? Number(appliedCoupon.discountAmount) : 0;

  const installmentOptions = useMemo(() => {
    const start = allowCashPayment ? 1 : Math.min(2, maxInstallments);
    const list: number[] = [];
    for (let i = start; i <= maxInstallments; i++) {
      list.push(i);
    }
    if (list.length === 0) list.push(1);
    return list;
  }, [allowCashPayment, maxInstallments]);

  const handleApplyCoupon = async () => {
    if (!couponInput.trim() || (!selectedOffer && !product)) return;
    setValidatingCoupon(true);
    setCouponError('');

    try {
      const data = await apiFetch<any>('/api/checkout/validate-coupon', {
        method: 'POST',
        body: JSON.stringify({
          code: couponInput,
          offerId: selectedOffer?.id,
          productId: product?.id,
        }),
      });

      if (data.valid) {
        setAppliedCoupon(data);
        setPendingOrderId(null);
        setPixResult(null);
        setPixPollError('');
      } else {
        setCouponError(data.message || 'Cupom inválido ou não aplicável');
        setAppliedCoupon(null);
      }
    } catch (err: any) {
      setCouponError(err?.message || 'Erro ao validar cupom.');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleCopyPix = async () => {
    if (!pixResult?.pix_qr_code_text) return;
    try {
      await navigator.clipboard.writeText(pixResult.pix_qr_code_text);
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 3000);
    } catch {
      setPixPollError('Não foi possível copiar automaticamente. Selecione e copie o código manualmente.');
    }
  };

  const applyPixStatusPayload = (data: any) => {
    if (!data) return;
    if (data.status === 'paid' || data.pix_status === 'approved') {
      setSuccessResult(data);
      setPixResult(null);
      setPixPollError('');
      if (user) {
        onLogin(user);
      }
      return;
    }

    setPixPollError('');
    setPixResult((prev: any) => {
      if (!prev) return data;
      return {
        ...prev,
        ...data,
        pix_qr_code: data.pix_qr_code || prev.pix_qr_code,
        pix_qr_code_text: data.pix_qr_code_text || prev.pix_qr_code_text,
        pix_expires_at: data.pix_expires_at || prev.pix_expires_at,
        amount: data.amount ?? prev.amount,
      };
    });
  };

  const handleCheckPixStatus = async (silent = false) => {
    if (!pixResult?.order_id) return;
    if (!silent) {
      setCheckingPixStatus(true);
      setCheckoutError('');
    }
    try {
      const token = getStoredAuthToken();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const data = silent
        ? await apiFetch<any>(`/api/checkout/orders/${pixResult.order_id}/pix-status`, { headers })
        : await apiFetch<any>(`/api/checkout/orders/${pixResult.order_id}/sync-pix`, {
            method: 'POST',
            headers,
          });
      applyPixStatusPayload(data);
    } catch (err: any) {
      const msg =
        err?.message || 'Erro temporário de comunicação com a e.Rede ao consultar o status do PIX.';
      setPixPollError(msg);
      if (!silent) {
        setCheckoutError(msg);
      }
    } finally {
      if (!silent) {
        setCheckingPixStatus(false);
      }
    }
  };

  const handleRegeneratePix = async () => {
    if (!pixResult?.order_id || regeneratingPix) return;
    setRegeneratingPix(true);
    setCheckoutError('');
    setPixPollError('');
    try {
      const token = getStoredAuthToken();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const payData = await apiFetch<any>('/api/checkout/pay', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          orderId: pixResult.order_id,
          paymentMethod: 'pix',
          forceNewQr: true,
          customerData: user
            ? { name: user.name, email: user.email }
            : { name: formData.name, email: formData.email },
        }),
      });
      if (payData.status === 'paid' || payData.pix_status === 'approved') {
        setSuccessResult(payData);
        setPixResult(null);
        if (user) onLogin(user);
      } else {
        setPixResult(payData);
      }
    } catch (err: any) {
      setCheckoutError(err?.message || 'Não foi possível gerar um novo QR Code PIX na Rede.');
    } finally {
      setRegeneratingPix(false);
    }
  };

  // Cronômetro em tempo real para validade do QR Code PIX
  useEffect(() => {
    if (!pixResult?.pix_expires_at || pixResult?.pix_status !== 'pending') return;
    setNowTick(Date.now());
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pixResult?.pix_expires_at, pixResult?.pix_status]);

  // Polling automático de contingência enquanto PIX estiver pendente
  useEffect(() => {
    if (!pixResult?.order_id || pixResult?.pix_status !== 'pending' || successResult) return;
    const pollId = window.setInterval(() => {
      handleCheckPixStatus(true);
    }, 5000);
    return () => window.clearInterval(pollId);
  }, [pixResult?.order_id, pixResult?.pix_status, successResult]);

  // Verificação imediata no limite da expiração local caso liquidação tenha ocorrido no último segundo
  const boundarySyncTriggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pixResult?.order_id || !pixResult?.pix_expires_at || pixResult?.pix_status !== 'pending') return;
    const expiresMs = Date.parse(pixResult.pix_expires_at);
    const key = `${pixResult.order_id}:${pixResult.transaction_id || ''}`;
    if (!Number.isNaN(expiresMs) && nowTick >= expiresMs && boundarySyncTriggeredRef.current !== key) {
      boundarySyncTriggeredRef.current = key;
      handleCheckPixStatus(true);
    }
  }, [nowTick, pixResult?.order_id, pixResult?.pix_expires_at, pixResult?.pix_status, pixResult?.transaction_id]);

  const pixCountdownInfo = useMemo(() => {
    if (!pixResult?.pix_expires_at) return { expired: false, label: '' };
    const expiresMs = Date.parse(pixResult.pix_expires_at);
    if (Number.isNaN(expiresMs)) return { expired: false, label: '' };
    const diffSec = Math.max(0, Math.floor((expiresMs - nowTick) / 1000));
    const hours = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    const label = hours > 0 ? `${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
    return { expired: diffSec <= 0, label };
  }, [pixResult?.pix_expires_at, nowTick]);

  const effectivePixStatus: string = useMemo(() => {
    if (!pixResult) return 'pending';
    const raw = String(pixResult.pix_status || 'pending').toLowerCase();
    if (raw === 'pending' && pixCountdownInfo.expired) return 'expired';
    return raw;
  }, [pixResult, pixCountdownInfo.expired]);

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (processing || submitGuardRef.current.isLocked()) return;

    const submittedMethod: CommercialPaymentMethod =
      paymentMethod === 'pix' && !paymentCapabilities.pix ? 'credit_card' : paymentMethod;
    const cardPayloadSnapshot: CheckoutCardFormData | undefined =
      submittedMethod === 'credit_card' ? { ...cardData } : undefined;

    await executeProtectedCardSubmit({
      guard: submitGuardRef.current,
      isCreditCard: submittedMethod === 'credit_card',
      onClearSensitiveFields: () => {
        setCardData(prev => clearSensitiveCardFields(prev));
      },
      run: async () => {
        setProcessing(true);
        setCheckoutError('');

        try {
          let activeUser = user;
          let activeToken = getStoredAuthToken();

          if (!activeUser) {
            if (!formData.email || !formData.password) {
              throw new Error('Preencha seu nome, e-mail e senha para criar sua conta e prosseguir com a compra.');
            }
            const regResult = await registerFree(
              formData.name || formData.email.split('@')[0],
              formData.email,
              formData.password
            );
            if (regResult.success && regResult.user) {
              activeUser = regResult.user;
              onLogin(regResult.user);
              activeToken = getStoredAuthToken();
            } else if (regResult.needsEmailConfirmation) {
              throw new Error(
                regResult.message ||
                  'Confirme o link enviado para o seu e-mail e faça login para concluir a compra.'
              );
            } else {
              throw new Error(regResult.error || 'Falha no cadastro da aluna');
            }
          }

          if (!activeUser) throw new Error('Usuária não identificada');

          const authHeaders: Record<string, string> = {};
          if (activeToken) {
            authHeaders['Authorization'] = `Bearer ${activeToken}`;
          }

          let targetOrderId = pendingOrderId;
          if (!targetOrderId) {
            const orderData = await apiFetch<any>('/api/checkout/create-order', {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify({
                offerId: selectedOffer?.id,
                productId: product?.id,
                couponCode: appliedCoupon?.coupon?.code || null,
                paymentMethod: submittedMethod,
                installments: submittedMethod === 'pix' ? 1 : cardPayloadSnapshot?.installments || 1,
              }),
            });
            targetOrderId = orderData.id;
            setPendingOrderId(orderData.id);
          }

          const payData = await apiFetch<any>('/api/checkout/pay', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              orderId: targetOrderId,
              paymentMethod: submittedMethod,
              cardData: cardPayloadSnapshot,
              customerData: {
                name: activeUser.name,
                email: activeUser.email,
              },
            }),
          });

          if (submittedMethod === 'pix' && payData.status === 'pending') {
            setPixResult(payData);
            setPixPollError('');
          } else {
            setSuccessResult(payData);
            setPixResult(null);
            if (activeUser) {
              onLogin(activeUser);
            }
          }
        } catch (err: any) {
          const baseMessage = err?.message || 'Não foi possível concluir o pagamento. Verifique seus dados.';
          const detailParts: string[] = [];
          if (err?.details?.returnCode) detailParts.push(`Código Rede: ${err.details.returnCode}`);
          if (err?.details?.status) detailParts.push(`Status: ${err.details.status}`);
          if (err?.details?.transactionId) detailParts.push(`TID: ${err.details.transactionId}`);
          setCheckoutError(detailParts.length > 0 ? `${baseMessage} (${detailParts.join(' · ')})` : baseMessage);
        } finally {
          setProcessing(false);
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center font-sans tracking-tight">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-3 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-400 uppercase tracking-widest font-display">
            Carregando checkout seguro...
          </p>
        </div>
      </div>
    );
  }

  if (loadError || (!selectedOffer && !product)) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white rounded-[36px] border border-slate-200 p-10 text-center space-y-5 shadow-sm">
          <AlertCircle size={36} className="text-amber-600 mx-auto" />
          <h2 className="text-2xl font-bold text-slate-900 font-display">Oferta Indisponível</h2>
          <p className="text-sm text-slate-600">{loadError || 'Oferta ou produto comercial não encontrado.'}</p>
          <Link
            to="/vitrine"
            className="inline-flex items-center gap-2 px-6 py-3 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display"
          >
            Voltar para a Vitrine
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] font-sans text-slate-900 pb-20">
      {/* Header */}
      <header className="bg-white border-b border-slate-200/80 px-8 h-20 flex items-center justify-between sticky top-0 z-50">
        <Link to="/vitrine" className="flex items-center gap-3">
          <div className="w-9 h-9 bg-brand-primary rounded-2xl flex items-center justify-center text-white">
            <Sparkles size={18} />
          </div>
          <span className="font-bold text-xl tracking-tight text-slate-900 font-display whitespace-nowrap">
            PoliFelicidade
          </span>
        </Link>
        <div className="flex items-center gap-2 text-slate-500 text-xs font-bold uppercase tracking-widest">
          <span className="hidden sm:inline">
            {paymentCapabilities.environment === 'production'
              ? 'Checkout Seguro · e.Rede'
              : 'Checkout Seguro · Rede Sandbox'}
          </span>
          <ShieldCheck size={18} className="text-emerald-600" />
        </div>
      </header>

      <main className="container mx-auto px-4 pt-12 max-w-6xl">
        {successResult ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-w-2xl mx-auto bg-white rounded-[40px] border border-slate-200 shadow-xl p-10 text-center space-y-6"
          >
            <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 size={40} />
            </div>

            <div className="space-y-2">
              <h2 className="text-3xl font-bold text-slate-900 font-display">
                Parabéns! Sua Matrícula foi Confirmada
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Seu pagamento foi aprovado com sucesso via <span className="font-bold text-brand-secondary">e.Rede</span>{' '}
                {successResult.is_sandbox ? '(Ambiente Sandbox — sem cobrança financeira real)' : ''} e seus direitos de acesso já foram liberados instantaneamente.
              </p>
              {successResult.order_id && (
                <div className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-600 mt-2">
                  <span>Pedido #{successResult.order_id}</span>
                  <span>Ref: ORD-{successResult.order_id}</span>
                  {successResult.transaction_id ? <span>TID: {successResult.transaction_id}</span> : null}
                </div>
              )}
            </div>

            {successResult.granted_experiences && successResult.granted_experiences.length > 0 && (
              <div className="p-6 bg-slate-50 rounded-3xl border border-slate-100 text-left space-y-3">
                <div className="text-xs uppercase font-bold text-slate-400 tracking-wider font-display">
                  Experiências Liberadas para Você:
                </div>
                <div className="space-y-2">
                  {successResult.granted_experiences.map((exp: any) => (
                    <div
                      key={exp.id}
                      className="p-3 bg-white border border-slate-200/80 rounded-2xl flex items-center justify-between"
                    >
                      <span className="font-bold text-sm text-slate-800 font-display flex items-center gap-2">
                        <Sparkles size={14} className="text-amber-500" /> {exp.title || `Experiência #${exp.id}`}
                      </span>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                        Liberado
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              onClick={() => navigate('/')}
              className="w-full py-5 bg-brand-primary text-white rounded-2xl font-bold text-base hover:bg-brand-primary/90 transition-all shadow-xl shadow-brand-primary/20 font-display flex items-center justify-center gap-2"
            >
              Acessar Minha Área de Aluna <ArrowRight size={20} />
            </button>
          </motion.div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
            {/* Form Side */}
            <div className="lg:col-span-7 space-y-8">
              {checkoutError && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{checkoutError}</span>
                </div>
              )}

              {/* Offer Selector if multiple offers exist */}
              {availableOffers.length > 1 && (
                <div className="bg-white border border-slate-200 rounded-[36px] p-6 sm:p-8 shadow-sm space-y-4">
                  <h2 className="text-lg font-bold font-display text-slate-900">
                    Escolha sua Oferta Comercial
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {availableOffers.map((offer) => {
                      const isSel = selectedOffer?.id === offer.id;
                      const offerPrice = Number(offer.promotional_price ?? offer.price ?? 0);
                      return (
                        <button
                          key={offer.id}
                          type="button"
                          onClick={() => handleSelectOffer(offer)}
                          className={`p-4 rounded-2xl border text-left transition-all space-y-1.5 ${
                            isSel
                              ? 'border-brand-primary bg-brand-primary/5 ring-2 ring-brand-primary/20'
                              : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sm text-slate-900 font-display">{offer.title}</span>
                            {isSel && <CheckCircle2 size={16} className="text-brand-primary shrink-0" />}
                          </div>
                          <div className="text-base font-bold text-brand-secondary font-display tabular-nums">
                            R$ {offerPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            Até {offer.max_installments}x ·{' '}
                            {offer.access_duration_days ? `${offer.access_duration_days} dias` : 'Vitalício'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="bg-white border border-slate-200 rounded-[40px] p-8 sm:p-10 shadow-sm space-y-8"
              >
                {/* Step 1: User Identity */}
                <div>
                  <h2 className="text-xl font-bold mb-6 flex items-center gap-3 font-display">
                    <div className="w-8 h-8 bg-brand-primary/10 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs tabular-nums">
                      1
                    </div>
                    Identificação da Aluna
                  </h2>

                  {user ? (
                    <div className="p-5 bg-slate-50 rounded-3xl border border-slate-200 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-0.5">
                          Conectada como
                        </p>
                        <p className="font-bold text-slate-900 font-display text-sm">{user.name}</p>
                        <p className="text-xs text-slate-500">{user.email}</p>
                      </div>
                      <CheckCircle2 className="text-emerald-600" size={24} />
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            Nome Completo
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Seu nome"
                            value={formData.name}
                            onChange={e => setFormData({ ...formData, name: e.target.value })}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            E-mail de Acesso
                          </label>
                          <input
                            type="email"
                            required
                            placeholder="seu@email.com"
                            value={formData.email}
                            onChange={e => setFormData({ ...formData, email: e.target.value })}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                          Criar Senha de Acesso
                        </label>
                        <input
                          type="password"
                          required
                          placeholder="Mínimo 6 caracteres"
                          value={formData.password}
                          onChange={e => setFormData({ ...formData, password: e.target.value })}
                          className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Step 2: Payment Method */}
                <div className="pt-4 border-t border-slate-100 space-y-6">
                  <h2 className="text-xl font-bold flex items-center gap-3 font-display">
                    <div className="w-8 h-8 bg-brand-primary/10 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs tabular-nums">
                      2
                    </div>
                    Forma de Pagamento (e.Rede)
                  </h2>

                  <div className={`grid gap-3 ${acceptedMethods.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {acceptedMethods.includes('credit_card') && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('credit_card')}
                        className={`p-4 rounded-3xl border text-left transition-all flex items-center gap-3 ${
                          paymentMethod === 'credit_card'
                            ? 'border-brand-primary bg-brand-primary/5 text-brand-secondary font-bold'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}
                      >
                        <CreditCard
                          size={20}
                          className={paymentMethod === 'credit_card' ? 'text-brand-primary' : 'text-slate-400'}
                        />
                        <div>
                          <div className="text-sm font-display">Cartão de Crédito</div>
                          <div className="text-[10px] text-slate-400 font-normal tabular-nums">
                            {allowCashPayment ? `Até ${maxInstallments}x` : `2x a ${maxInstallments}x`}
                          </div>
                        </div>
                      </button>
                    )}

                    {acceptedMethods.includes('pix') && paymentCapabilities.pix && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('pix')}
                        className={`p-4 rounded-3xl border text-left transition-all flex items-center gap-3 ${
                          paymentMethod === 'pix'
                            ? 'border-brand-primary bg-brand-primary/5 text-brand-secondary font-bold'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}
                      >
                        <QrCode
                          size={20}
                          className={paymentMethod === 'pix' ? 'text-brand-primary' : 'text-slate-400'}
                        />
                        <div>
                          <div className="text-sm font-display">PIX Instantâneo</div>
                          <div className="text-[10px] text-slate-400 font-normal">QR Code & Copia e Cola</div>
                        </div>
                      </button>
                    )}
                  </div>

                  {offerOffersPix && !paymentCapabilities.pix && (
                    <div className="px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 text-xs">
                      {paymentCapabilities.pix_unavailable_reason ||
                        'Pagamento via PIX indisponível no momento. Conclua sua matrícula com Cartão de Crédito.'}
                    </div>
                  )}

                  {paymentMethod === 'credit_card' ? (
                    <div className="space-y-4 p-6 bg-slate-50 rounded-3xl border border-slate-200">
                      <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                          Número do Cartão
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="cc-number"
                          placeholder="0000 0000 0000 0000"
                          value={cardData.cardNumber}
                          onChange={e => setCardData({ ...cardData, cardNumber: e.target.value })}
                          className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl outline-none font-mono text-sm tabular-nums"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            Nome no Cartão
                          </label>
                          <input
                            type="text"
                            autoComplete="cc-name"
                            placeholder="Como impresso no cartão"
                            value={cardData.cardHolderName}
                            onChange={e => setCardData({ ...cardData, cardHolderName: e.target.value })}
                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                              Mês
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="cc-exp-month"
                              placeholder="MM"
                              maxLength={2}
                              value={cardData.expirationMonth}
                              onChange={e => setCardData({ ...cardData, expirationMonth: e.target.value })}
                              className="w-full px-2 py-3 bg-white border border-slate-200 rounded-2xl outline-none font-mono text-xs text-center tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                              Ano
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="cc-exp-year"
                              placeholder="AAAA"
                              maxLength={4}
                              value={cardData.expirationYear}
                              onChange={e => setCardData({ ...cardData, expirationYear: e.target.value })}
                              className="w-full px-2 py-3 bg-white border border-slate-200 rounded-2xl outline-none font-mono text-xs text-center tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                              CVV
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="cc-csc"
                              placeholder="123"
                              maxLength={4}
                              value={cardData.securityCode}
                              onChange={e => setCardData({ ...cardData, securityCode: e.target.value })}
                              className="w-full px-2 py-3 bg-white border border-slate-200 rounded-2xl outline-none font-mono text-xs text-center tabular-nums"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                          Parcelamento Permitido pela Oferta
                        </label>
                        <select
                          value={cardData.installments}
                          onChange={e => setCardData({ ...cardData, installments: Number(e.target.value) })}
                          className="w-full px-4 py-3 bg-white border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                        >
                          {installmentOptions.map(n => (
                            <option key={n} value={n}>
                              {n === 1
                                ? `1x à vista de R$ ${finalPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                                : `${n}x de R$ ${(finalPrice / n).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} ${
                                    installmentPolicy === 'no_interest' ? 'sem juros' : '(condições do gateway)'
                                  }`}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 bg-slate-50 rounded-3xl border border-slate-200 text-center space-y-5">
                      {pixResult ? (
                        <div className="space-y-4">
                          {/* Cabeçalho de status e validade */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-left bg-white p-3.5 rounded-2xl border border-slate-200">
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                    effectivePixStatus === 'expired'
                                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                                      : effectivePixStatus === 'cancelled' || effectivePixStatus === 'denied'
                                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                                        : 'bg-sky-100 text-sky-800 border-sky-200'
                                  }`}
                                >
                                  {effectivePixStatus === 'expired'
                                    ? 'QR Code Expirado'
                                    : effectivePixStatus === 'cancelled'
                                      ? 'Cobrança Cancelada'
                                      : effectivePixStatus === 'denied'
                                        ? 'Cobrança Recusada'
                                        : 'Aguardando Pagamento PIX'}
                                </span>
                                {pixResult.is_sandbox && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                    Sandbox e.Rede
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-bold text-slate-800 font-display tabular-nums pt-1">
                                Valor: R${' '}
                                {Number(pixResult.amount ?? finalPrice).toLocaleString('pt-BR', {
                                  minimumFractionDigits: 2,
                                })}
                              </div>
                              {pixResult.reference && (
                                <div className="text-[10px] font-mono text-slate-400">
                                  Pedido #{pixResult.order_id} · Ref: {pixResult.reference}
                                  {pixResult.transaction_id ? ` · TID: ${pixResult.transaction_id}` : ''}
                                </div>
                              )}
                            </div>

                            {pixResult.pix_expires_at && (
                              <div className="text-right tabular-nums">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                  {effectivePixStatus === 'pending' ? 'Expira em' : 'Expiração'}
                                </div>
                                {effectivePixStatus === 'pending' && pixCountdownInfo.label && (
                                  <div className="text-base font-bold font-mono text-brand-secondary">
                                    {pixCountdownInfo.label}
                                  </div>
                                )}
                                <div className="text-[10px] text-slate-500">
                                  {new Date(pixResult.pix_expires_at).toLocaleString('pt-BR', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          {effectivePixStatus === 'pending' ? (
                            <>
                              {pixResult.pix_qr_code ? (
                                <img
                                  src={pixResult.pix_qr_code}
                                  alt="QR Code PIX oficial e.Rede"
                                  className="w-52 h-52 mx-auto rounded-2xl shadow-sm bg-white p-2 border border-slate-200"
                                />
                              ) : (
                                <div className="p-4 rounded-2xl bg-white border border-slate-200 text-xs text-slate-600">
                                  Imagem do QR Code indisponível; utilize o código <strong>PIX Copia e Cola</strong> abaixo no aplicativo do seu banco.
                                </div>
                              )}

                              <div className="space-y-2 text-left">
                                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider font-display">
                                  PIX Copia e Cola
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    readOnly
                                    value={pixResult.pix_qr_code_text || ''}
                                    className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleCopyPix}
                                    className="px-4 py-2.5 bg-brand-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 hover:bg-brand-primary/90 transition-all"
                                  >
                                    {copiedPix ? <Check size={14} /> : <Copy size={14} />}
                                    {copiedPix ? 'Copiado!' : 'Copiar'}
                                  </button>
                                </div>
                              </div>

                              <div className="p-3.5 rounded-2xl bg-white border border-slate-200 text-left text-xs text-slate-600 space-y-1">
                                <div className="font-bold text-slate-800 font-display">
                                  Como pagar pelo aplicativo do seu banco:
                                </div>
                                <p className="leading-relaxed">
                                  Abra o aplicativo do seu banco, acesse a área <strong>PIX</strong>, escolha{' '}
                                  <strong>Ler QR Code</strong> ou <strong>PIX Copia e Cola</strong> e confirme o pagamento de{' '}
                                  <strong>
                                    R${' '}
                                    {Number(pixResult.amount ?? finalPrice).toLocaleString('pt-BR', {
                                      minimumFractionDigits: 2,
                                    })}
                                  </strong>
                                  . Esta tela atualiza automaticamente assim que a Rede confirmar a liquidação.
                                </p>
                              </div>

                              {pixPollError && (
                                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-left">
                                  {pixPollError}
                                </div>
                              )}

                              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleCheckPixStatus(false)}
                                  disabled={checkingPixStatus}
                                  className="px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold font-display transition-all inline-flex items-center gap-2 disabled:opacity-50"
                                >
                                  <RefreshCw size={14} className={checkingPixStatus ? 'animate-spin' : ''} />
                                  {checkingPixStatus ? 'Consultando e.Rede...' : 'Verificar pagamento agora'}
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="p-5 rounded-2xl bg-white border border-amber-200 space-y-3 text-center">
                              <AlertCircle size={28} className="text-amber-600 mx-auto" />
                              <div className="space-y-1">
                                <p className="text-sm font-bold text-slate-900 font-display">
                                  {effectivePixStatus === 'cancelled'
                                    ? 'Esta cobrança PIX foi cancelada.'
                                    : effectivePixStatus === 'denied'
                                      ? 'Esta cobrança PIX não pôde ser concluída.'
                                      : 'O prazo deste QR Code PIX expirou.'}
                                </p>
                                <p className="text-xs text-slate-500">
                                  Se você acabou de pagar nos últimos instantes, clique em verificar antes de gerar um novo código. Caso contrário, gere um novo QR Code para o mesmo pedido ou escolha pagar com cartão de crédito.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleCheckPixStatus(false)}
                                  disabled={checkingPixStatus || regeneratingPix}
                                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold font-display inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <RefreshCw size={13} className={checkingPixStatus ? 'animate-spin' : ''} />
                                  Verificar se foi pago
                                </button>
                                <button
                                  type="button"
                                  onClick={handleRegeneratePix}
                                  disabled={regeneratingPix || checkingPixStatus}
                                  className="px-5 py-2.5 bg-brand-primary hover:bg-brand-primary/90 text-white rounded-xl text-xs font-bold font-display inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <QrCode size={14} />
                                  {regeneratingPix ? 'Gerando novo QR Code...' : 'Gerar novo QR Code PIX'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="py-6 space-y-2">
                          <QrCode size={36} className="text-brand-primary mx-auto" />
                          <p className="text-sm font-bold text-slate-800 font-display">
                            O QR Code PIX oficial e.Rede será gerado ao clicar em Confirmar
                          </p>
                          <p className="text-xs text-slate-500">
                            Liberação automática do acesso logo após a liquidação bancária.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-xs text-slate-400 flex items-center gap-1.5 justify-center pt-2">
                    <Lock size={12} /> Criptografia de ponta a ponta processada pelo gateway oficial e.Rede.
                  </p>
                </div>
              </motion.div>
            </div>

            {/* Summary Side */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-brand-secondary text-white rounded-[40px] p-8 sm:p-10 shadow-2xl relative overflow-hidden space-y-6">
                <h3 className="text-xs font-bold text-brand-accent uppercase tracking-widest font-display">
                  Resumo da Oferta Comercial
                </h3>

                <div className="flex gap-4">
                  <div className="w-20 h-24 rounded-2xl overflow-hidden border border-white/10 shrink-0 bg-slate-900">
                    <img
                      src={product?.thumbnail_url || includedExperiences[0]?.thumbnail_url || '/poli_writing.png'}
                      alt={product?.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <h4 className="font-bold text-base leading-tight mb-1 font-display text-white">
                      {selectedOffer?.title || product?.title}
                    </h4>
                    <p className="text-xs text-brand-accent/80 font-medium">{product?.title}</p>
                    <p className="text-xs text-brand-accent/60 line-clamp-2 mt-1">
                      {selectedOffer?.description || product?.description}
                    </p>
                  </div>
                </div>

                {/* Included Experiences */}
                {includedExperiences.length > 0 && (
                  <div className="p-4 rounded-2xl bg-white/10 border border-white/10 space-y-2">
                    <div className="text-[10px] font-bold text-brand-accent uppercase tracking-wider flex items-center gap-1.5">
                      <Layers size={12} /> Experiências Incluídas ({includedExperiences.length})
                    </div>
                    <ul className="space-y-1 text-xs text-white/90">
                      {includedExperiences.map((exp: any) => (
                        <li key={exp.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">{exp.title}</span>
                          <span className="text-[10px] text-brand-accent/80 shrink-0 tabular-nums">
                            {exp.access_duration_days || selectedOffer?.access_duration_days
                              ? `${exp.access_duration_days || selectedOffer?.access_duration_days} dias`
                              : 'Vitalício'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Access conditions */}
                <div className="flex items-center gap-2 text-xs text-brand-accent/80 tabular-nums">
                  <Clock size={14} />
                  <span>
                    Prazo de acesso:{' '}
                    {selectedOffer?.access_duration_days
                      ? `${selectedOffer.access_duration_days} dias a partir da aprovação`
                      : 'Acesso vitalício'}
                  </span>
                </div>

                {/* Coupon Box */}
                <div className="pt-4 border-t border-white/10 space-y-2">
                  <label className="text-[10px] font-bold text-brand-accent uppercase tracking-widest block font-display">
                    Cupom de Desconto
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Código do cupom (ex: POLI10)"
                      value={couponInput}
                      onChange={e => setCouponInput(e.target.value.toUpperCase())}
                      className="flex-1 px-4 py-2.5 bg-white/10 border border-white/15 rounded-xl text-xs font-mono font-bold uppercase text-white outline-none placeholder:text-white/40"
                    />
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={validatingCoupon}
                      className="px-4 py-2.5 bg-brand-primary text-white rounded-xl text-xs font-bold font-display hover:bg-brand-primary/90 transition-all disabled:opacity-50"
                    >
                      {validatingCoupon ? '...' : 'Aplicar'}
                    </button>
                  </div>
                  {couponError && <p className="text-[11px] text-rose-300 font-medium">{couponError}</p>}
                  {appliedCoupon && <p className="text-[11px] text-emerald-300 font-bold">{appliedCoupon.message}</p>}
                </div>

                {/* Pricing Calculation */}
                <div className="space-y-3 pt-4 border-t border-white/10 tabular-nums">
                  {originalPrice > unitPrice && (
                    <div className="flex justify-between items-center text-xs text-brand-accent/60">
                      <span>Valor Original</span>
                      <span className="line-through">
                        R$ {originalPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}

                  {discountVal > 0 && (
                    <div className="flex justify-between items-center text-xs text-emerald-300 font-bold">
                      <span>Desconto do Cupom ({appliedCoupon?.coupon?.code})</span>
                      <span>- R$ {discountVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-2">
                    <span className="text-base font-bold font-display">Total a Pagar</span>
                    <span className="text-3xl font-bold font-display text-white">
                      R$ {finalPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  {paymentMethod === 'credit_card' && (
                    <p className="text-[10px] text-brand-accent/70 text-right font-medium">
                      {cardData.installments === 1
                        ? `À vista no cartão`
                        : `Em ${cardData.installments}x de R$ ${(finalPrice / cardData.installments).toLocaleString(
                            'pt-BR',
                            { minimumFractionDigits: 2 }
                          )}`}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handlePurchase}
                  disabled={
                    processing ||
                    regeneratingPix ||
                    (paymentMethod === 'pix' && Boolean(pixResult) && effectivePixStatus === 'pending')
                  }
                  className="w-full py-5 bg-brand-primary text-white rounded-2xl font-bold text-base hover:bg-brand-primary/90 transition-all shadow-xl shadow-brand-primary/20 flex items-center justify-center gap-2 font-display disabled:opacity-50"
                >
                  {processing ? (
                    <span>Processando na Rede...</span>
                  ) : paymentMethod === 'pix' && pixResult && effectivePixStatus === 'pending' ? (
                    <span>PIX Gerado · Aguardando Pagamento</span>
                  ) : (
                    <>
                      Confirmar & Liberar Acesso <ArrowRight size={20} />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
