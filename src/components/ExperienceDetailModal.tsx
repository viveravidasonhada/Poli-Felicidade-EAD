import React, { useState, useEffect } from 'react';
import { X, Play, Video, Headphones, BookOpen, Lock, Sparkles, ArrowRight, CheckCircle2, CreditCard, QrCode, Clock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ExperienceCardData, typeBadges } from './ExperienceCard';
import { Offer, ExperienceAccessMode } from '../types/ecosystem';
import { apiFetch } from '../lib/api';

interface ExperienceDetailModalProps {
  experience: ExperienceCardData | null;
  isOpen: boolean;
  onClose: () => void;
  onStartExperience: (experienceId: number, lessonId?: number) => void;
  onEnrollOrBuy: (experience: ExperienceCardData, offer?: Offer | null) => void;
  isEnrolled?: boolean;
}

export default function ExperienceDetailModal({
  experience,
  isOpen,
  onClose,
  onStartExperience,
  onEnrollOrBuy,
  isEnrolled = false,
}: ExperienceDetailModalProps) {
  const [loading, setLoading] = useState(false);
  const [fullData, setFullData] = useState<any>(null);
  const [selectedOfferId, setSelectedOfferId] = useState<number | null>(null);

  useEffect(() => {
    if (experience && isOpen) {
      setLoading(true);
      apiFetch(`/api/experiences/${experience.id}`)
        .then((data) => {
          setFullData(data);
          const offers: Offer[] = Array.isArray(data?.offers) ? data.offers : [];
          const defId = data?.default_offer?.id || offers[0]?.id || null;
          setSelectedOfferId(defId);
          setLoading(false);
        })
        .catch(() => {
          setFullData(null);
          setSelectedOfferId(null);
          setLoading(false);
        });
    }
  }, [experience, isOpen]);

  if (!isOpen || !experience) return null;

  const badge = typeBadges[experience.type] || typeBadges.journey;
  const accessMode: ExperienceAccessMode =
    fullData?.access_mode ||
    experience.access_mode ||
    (experience.access_level === 'public' || experience.access_level === 'free_registered'
      ? 'free'
      : experience.access_level === 'restricted'
      ? 'restricted'
      : 'paid');

  const isFree = accessMode === 'free';
  const isRestricted = accessMode === 'restricted';
  const hasUnlockedAccess = isEnrolled || Boolean(fullData?.has_access) || Boolean(experience.is_enrolled);

  const modules = fullData?.modules || [];
  const lessons = fullData?.lessons || [];
  const offers: Offer[] = Array.isArray(fullData?.offers)
    ? fullData.offers
    : Array.isArray(experience.offers)
    ? experience.offers
    : [];

  const chosenOffer: Offer | null =
    offers.find((o) => o.id === selectedOfferId) ||
    fullData?.default_offer ||
    experience.default_offer ||
    offers[0] ||
    null;

  const displayPrice = chosenOffer
    ? Number(chosenOffer.promotional_price ?? chosenOffer.price ?? 0)
    : Number(fullData?.price ?? experience.price ?? 0);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/80 backdrop-blur-md overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="relative w-full max-w-4xl bg-white rounded-[40px] shadow-2xl overflow-hidden border border-slate-200 my-8 max-h-[90vh] flex flex-col"
        >
          {/* Header Cover */}
          <div className="relative h-64 sm:h-72 w-full overflow-hidden bg-slate-900 shrink-0">
            <img
              src={experience.thumbnail_url || '/poli_writing.png'}
              alt={experience.title}
              className="w-full h-full object-cover opacity-60"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />

            <button
              onClick={onClose}
              className="absolute top-6 right-6 z-20 p-3 rounded-full bg-black/40 text-white hover:bg-black/60 transition-all border border-white/20 backdrop-blur-sm"
            >
              <X size={20} />
            </button>

            <div className="absolute bottom-6 left-6 right-6 text-white">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${badge.bg} ${badge.text}`}
                >
                  {badge.label}
                </span>
                {isFree ? (
                  <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-bold uppercase tracking-wider">
                    Acesso Gratuito
                  </span>
                ) : isRestricted ? (
                  <span className="px-3 py-1 rounded-full bg-amber-600 text-white text-xs font-bold uppercase tracking-wider">
                    Acesso Restrito
                  </span>
                ) : (
                  <span className="px-3 py-1 rounded-full bg-brand-primary text-white text-xs font-bold uppercase tracking-wider">
                    Experiência Paga
                  </span>
                )}
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white font-display">
                {experience.title}
              </h2>
            </div>
          </div>

          {/* Scrollable Modal Body */}
          <div className="flex-1 overflow-y-auto p-6 sm:p-10 space-y-8">
            {/* Overview description */}
            <div>
              <h3 className="text-lg font-bold text-slate-900 font-display mb-2">Sobre esta Experiência</h3>
              <p className="text-slate-600 leading-relaxed text-sm sm:text-base font-sans">
                {experience.description ||
                  'Um espaço seguro e desenhado intencionalmente para você vivenciar sua transformação, expandir seu autocuidado e florescer em todas as áreas da sua vida.'}
              </p>
            </div>

            {/* Commercial Offers Selector (for paid experiences with active offers) */}
            {!isFree && !isRestricted && !hasUnlockedAccess && offers.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900 font-display">
                    {offers.length > 1 ? 'Escolha sua Condição de Acesso' : 'Condições Comerciais da Oferta'}
                  </h3>
                  <span className="text-xs text-slate-500 font-medium tabular-nums">
                    {offers.length} {offers.length === 1 ? 'oferta disponível' : 'ofertas disponíveis'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {offers.map((offer) => {
                    const isSelected = chosenOffer?.id === offer.id;
                    const priceVal = Number(offer.promotional_price ?? offer.price ?? 0);
                    const hasPromo = offer.promotional_price != null && Number(offer.promotional_price) < Number(offer.price);
                    const methods = Array.isArray(offer.accepted_payment_methods) ? offer.accepted_payment_methods : ['credit_card', 'pix'];

                    return (
                      <button
                        key={offer.id}
                        type="button"
                        onClick={() => setSelectedOfferId(offer.id)}
                        className={`p-4 rounded-3xl border text-left transition-all space-y-2 ${
                          isSelected
                            ? 'border-brand-primary bg-brand-primary/5 ring-2 ring-brand-primary/20'
                            : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-slate-900 font-display">{offer.title}</div>
                            {offer.product_title && (
                              <div className="text-[11px] text-slate-500 font-medium">{offer.product_title}</div>
                            )}
                          </div>
                          {isSelected && <CheckCircle2 size={18} className="text-brand-primary shrink-0" />}
                        </div>

                        <div className="flex items-baseline gap-2 tabular-nums">
                          <span className="text-lg font-bold text-slate-900 font-display">
                            R$ {priceVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </span>
                          {hasPromo && (
                            <span className="text-xs text-slate-400 line-through">
                              R$ {Number(offer.price).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 tabular-nums">
                          {methods.includes('credit_card') && (
                            <span className="inline-flex items-center gap-1">
                              <CreditCard size={12} /> Até {offer.max_installments}x{' '}
                              {offer.installment_policy === 'no_interest' ? 'sem juros' : ''}
                            </span>
                          )}
                          {methods.includes('pix') && (
                            <span className="inline-flex items-center gap-1">
                              <QrCode size={12} /> PIX
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} />{' '}
                            {offer.access_duration_days ? `${offer.access_duration_days} dias de acesso` : 'Acesso vitalício'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Curriculum breakdown */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-slate-900 font-display flex items-center gap-2">
                  <BookOpen size={20} className="text-brand-secondary" />
                  Grade de Conteúdos & Rituais
                </h3>
                <span className="text-xs font-bold text-slate-400 tabular-nums">
                  {lessons.length > 0 ? `${lessons.length} aulas/práticas` : 'Conteúdo completo'}
                </span>
              </div>

              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-16 bg-slate-100 rounded-2xl animate-pulse" />
                  ))}
                </div>
              ) : modules.length > 0 ? (
                <div className="space-y-6">
                  {modules.map((mod: any) => {
                    const moduleLessons = lessons.filter((l: any) => l.module_id === mod.id);
                    return (
                      <div key={mod.id} className="bg-slate-50 rounded-3xl p-6 border border-slate-200/80">
                        <h4 className="text-sm font-bold text-brand-secondary uppercase tracking-wider mb-4 font-display">
                          {mod.title}
                        </h4>
                        <div className="space-y-2">
                          {moduleLessons.map((l: any) => {
                            const isLocked = !hasUnlockedAccess && !l.is_free_preview && !isFree;
                            return (
                              <div
                                key={l.id}
                                className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                                  isLocked
                                    ? 'bg-white/60 border-slate-200/60 text-slate-400'
                                    : 'bg-white border-slate-200 text-slate-800 hover:border-brand-primary/40'
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  <div
                                    className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs ${
                                      isLocked
                                        ? 'bg-slate-100 text-slate-400'
                                        : 'bg-brand-primary/10 text-brand-primary'
                                    }`}
                                  >
                                    {l.content_type === 'meditation' || l.content_type === 'audio' ? (
                                      <Headphones size={15} />
                                    ) : l.content_type === 'practice' ? (
                                      <Sparkles size={15} />
                                    ) : (
                                      <Video size={15} />
                                    )}
                                  </div>
                                  <div>
                                    <p className="text-sm font-semibold">{l.title}</p>
                                    {l.is_free_preview && (
                                      <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 inline-block mt-0.5">
                                        Degustação Aberta
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div>
                                  {isLocked ? (
                                    <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
                                      <Lock size={14} />
                                      <span>Exclusivo</span>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => onStartExperience(experience.id, l.id)}
                                      className="px-3 py-1.5 rounded-xl bg-brand-secondary text-white text-xs font-bold hover:bg-brand-secondary/90 transition-all flex items-center gap-1 font-display"
                                    >
                                      <Play size={12} fill="white" />
                                      <span>{l.is_free_preview && !hasUnlockedAccess ? 'Experimentar' : 'Acessar'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-50 rounded-3xl border border-slate-200 text-slate-500 text-sm">
                  Esta experiência reúne vídeoaulas exclusivas, meditações guiadas e cadernos de prática terapêutica.
                </div>
              )}
            </div>

            {/* Instructor Bio banner */}
            <div className="p-6 bg-amber-50/50 rounded-3xl border border-amber-200/60 flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl overflow-hidden bg-amber-200 shrink-0 border-2 border-white shadow-md">
                <img
                  src="/poli_writing.png"
                  alt="Poli Felicidade"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 font-display">Conduzido por Poli Felicidade</h4>
                <p className="text-xs text-slate-600 mt-1">
                  Especialista em inteligência emocional, desenvolvimento da consciência feminina e facilitadora de processos de autoconhecimento.
                </p>
              </div>
            </div>
          </div>

          {/* Sticky Bottom Bar */}
          <div className="p-6 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
            <div className="tabular-nums">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                {hasUnlockedAccess
                  ? 'Status da Sua Conta'
                  : isRestricted
                  ? 'Acesso Exclusivo'
                  : isFree
                  ? 'Acesso Livre'
                  : !chosenOffer && displayPrice <= 0
                  ? 'Disponibilidade Comercial'
                  : chosenOffer?.title || 'Investimento'}
              </p>
              <p className="text-xl font-bold text-slate-900 font-display">
                {hasUnlockedAccess
                  ? 'Você já tem acesso liberado'
                  : isRestricted
                  ? 'Liberado apenas mediante concessão'
                  : isFree
                  ? '100% Gratuito'
                  : !chosenOffer && displayPrice <= 0
                  ? 'Inscrições em preparação (sem oferta ativa)'
                  : `R$ ${displayPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {hasUnlockedAccess ? (
                <button
                  onClick={() => onStartExperience(experience.id)}
                  className="px-8 py-4 rounded-2xl bg-brand-secondary text-white font-bold text-sm hover:bg-brand-secondary/90 transition-all shadow-lg shadow-brand-secondary/20 flex items-center gap-2 font-display"
                >
                  <Play size={16} fill="white" /> Acessar Agora
                </button>
              ) : isRestricted || (!isFree && !chosenOffer && displayPrice <= 0) ? (
                <button
                  onClick={onClose}
                  className="px-8 py-4 rounded-2xl bg-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-300 transition-all font-display"
                >
                  Fechar
                </button>
              ) : (
                <button
                  onClick={() => onEnrollOrBuy(experience, chosenOffer)}
                  className="px-8 py-4 rounded-2xl bg-brand-primary text-white font-bold text-sm hover:bg-brand-primary/90 transition-all shadow-lg shadow-brand-primary/20 flex items-center gap-2 font-display"
                >
                  <span>{isFree ? 'Garantir Acesso Gratuito' : 'Inscrever-se na Experiência'}</span>
                  <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
