import React from 'react';
import { Play, Sparkles, Star, Users, BookOpen, Compass, Headphones, Lock, CheckCircle2, ArrowRight } from 'lucide-react';
import { motion } from 'motion/react';
import { ExperienceType, ExperienceAccessLevel, ExperienceAccessMode, Offer } from '../types/ecosystem';

export interface ExperienceCardData {
  id: number;
  slug: string;
  title: string;
  description?: string;
  type: ExperienceType;
  thumbnail_url?: string;
  access_mode?: ExperienceAccessMode;
  access_level: ExperienceAccessLevel;
  status?: string;
  price?: number;
  compare_at_price?: number;
  default_offer?: Offer | null;
  offers?: Offer[];
  instructor_name?: string;
  duration?: string;
  modules_count?: number;
  contents_count?: number;
  progress_percentage?: number;
  completed_contents?: number;
  total_contents?: number;
  is_enrolled?: boolean;
  has_access?: boolean;
  grant_status?: string;
  origin_type?: string;
  valid_until?: string | null;
}

interface ExperienceCardProps {
  experience: ExperienceCardData;
  onExplore: (exp: ExperienceCardData) => void;
  onEnrollOrBuy?: (exp: ExperienceCardData, offer?: Offer | null) => void;
  onContinue?: (exp: ExperienceCardData) => void;
}

export const typeBadges: Record<
  ExperienceType,
  { label: string; bg: string; text: string; icon: React.ComponentType<{ size?: number; className?: string }> }
> = {
  journey: { label: 'Jornada', bg: 'bg-rose-50 border-rose-200', text: 'text-rose-700', icon: Compass },
  immersion: { label: 'Imersão', bg: 'bg-purple-50 border-purple-200', text: 'text-purple-700', icon: Sparkles },
  mentorship: { label: 'Mentoria', bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800', icon: Users },
  library: { label: 'Meditações & Práticas', bg: 'bg-teal-50 border-teal-200', text: 'text-teal-800', icon: Headphones },
  retreat: { label: 'Retiro Digital', bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800', icon: Compass },
  training: { label: 'Formação', bg: 'bg-blue-50 border-blue-200', text: 'text-blue-800', icon: BookOpen },
  program: { label: 'Programa', bg: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-800', icon: BookOpen },
  course: { label: 'Curso', bg: 'bg-slate-100 border-slate-200', text: 'text-slate-800', icon: BookOpen },
};

export default function ExperienceCard({
  experience,
  onExplore,
  onEnrollOrBuy,
  onContinue,
}: ExperienceCardProps) {
  const badge = typeBadges[experience.type] || typeBadges.journey;
  const BadgeIcon = badge.icon;

  const accessMode: ExperienceAccessMode =
    experience.access_mode ||
    (experience.access_level === 'public' || experience.access_level === 'free_registered'
      ? 'free'
      : experience.access_level === 'restricted'
      ? 'restricted'
      : 'paid');

  const isFree = accessMode === 'free';
  const isRestricted = accessMode === 'restricted';

  const activeOffer = experience.default_offer || (experience.offers && experience.offers[0]) || null;
  const effectivePrice = activeOffer
    ? Number(activeOffer.promotional_price ?? activeOffer.price ?? 0)
    : Number(experience.price ?? 0);
  const originalPrice =
    activeOffer && activeOffer.promotional_price != null && Number(activeOffer.promotional_price) < Number(activeOffer.price)
      ? Number(activeOffer.price)
      : experience.compare_at_price;

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="group bg-white rounded-[36px] border border-slate-200 overflow-hidden hover:shadow-xl hover:border-brand-primary/40 transition-all flex flex-col justify-between"
    >
      <div>
        {/* Cover Thumbnail */}
        <div className="relative aspect-[16/10] overflow-hidden bg-slate-100">
          <img
            src={experience.thumbnail_url || '/poli_writing.png'}
            alt={experience.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            referrerPolicy="no-referrer"
          />

          {/* Type Badge Top Left */}
          <div className="absolute top-4 left-4">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider border shadow-sm backdrop-blur-md ${badge.bg} ${badge.text}`}
            >
              <BadgeIcon size={13} />
              {badge.label}
            </span>
          </div>

          {/* Access Mode Badge Top Right */}
          <div className="absolute top-4 right-4">
            {isFree ? (
              <span className="px-3 py-1.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider shadow-md">
                Gratuito
              </span>
            ) : isRestricted ? (
              <span className="px-3 py-1.5 rounded-full bg-amber-700 text-white text-[10px] font-bold uppercase tracking-wider shadow-md inline-flex items-center gap-1">
                <Lock size={10} /> Restrito
              </span>
            ) : (
              <span className="px-3 py-1.5 rounded-full bg-slate-900/80 backdrop-blur-md text-white text-[10px] font-bold uppercase tracking-wider shadow-md border border-white/20">
                Experiência Paga
              </span>
            )}
          </div>
        </div>

        {/* Content Details */}
        <div className="p-6 sm:p-8">
          <div className="flex items-center justify-between text-xs text-slate-400 font-bold mb-2">
            <span>{experience.instructor_name || 'Poli Felicidade'}</span>
            <div className="flex items-center gap-1 text-yellow-500 tabular-nums">
              <Star size={13} className="fill-yellow-500" />
              <span className="text-slate-700 font-bold">4.9</span>
            </div>
          </div>

          <h3 className="text-xl font-bold text-slate-900 mb-3 line-clamp-2 group-hover:text-brand-secondary transition-colors font-display">
            {experience.title}
          </h3>

          <p className="text-slate-500 text-sm line-clamp-2 leading-relaxed mb-6 font-sans">
            {experience.description || 'Uma jornada profunda de autoconhecimento, despertar e autocuidado.'}
          </p>

          {/* Progress Bar (if enrolled) */}
          {experience.is_enrolled && typeof experience.progress_percentage === 'number' && (
            <div className="mb-6 p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2 tabular-nums">
                <span>Progresso</span>
                <span className="text-brand-secondary font-bold">{experience.progress_percentage}%</span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-brand-primary to-brand-secondary rounded-full transition-all duration-700"
                  style={{ width: `${experience.progress_percentage}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] text-slate-400 mt-2 font-medium tabular-nums">
                <span>
                  {experience.completed_contents || 0} de {experience.total_contents || 0} conteúdos
                </span>
                {experience.progress_percentage === 100 && (
                  <span className="text-green-600 font-bold flex items-center gap-1">
                    <CheckCircle2 size={11} /> Concluído
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer CTA */}
      <div className="px-6 sm:px-8 pb-6 sm:pb-8 pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
        {experience.is_enrolled ? (
          <button
            onClick={() => onContinue && onContinue(experience)}
            className="w-full py-3.5 px-6 rounded-2xl bg-brand-secondary text-white font-bold text-sm hover:bg-brand-secondary/90 transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand-secondary/15 font-display"
          >
            <Play size={16} fill="white" /> Continuar Experiência
          </button>
        ) : isRestricted ? (
          <>
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Acesso</p>
              <p className="text-sm font-bold text-amber-800 font-display">Mediante Concessão</p>
            </div>
            <button
              onClick={() => onExplore(experience)}
              className="py-3 px-5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all font-display whitespace-nowrap"
            >
              Ver Detalhes
            </button>
          </>
        ) : (
          <>
            <div className="tabular-nums">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                {isFree ? 'Acesso Livre' : activeOffer?.title || (effectivePrice > 0 ? 'Investimento' : 'Disponibilidade')}
              </p>
              {isFree ? (
                <p className="text-lg font-bold text-emerald-700 font-display">100% Gratuito</p>
              ) : !activeOffer && effectivePrice <= 0 ? (
                <p className="text-sm font-bold text-slate-600 font-display">Oferta em preparação</p>
              ) : (
                <div>
                  <div className="flex items-baseline gap-2">
                    <p className="text-lg font-bold text-slate-900 font-display">
                      R$ {effectivePrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </p>
                    {originalPrice && originalPrice > effectivePrice && (
                      <span className="text-xs text-slate-400 line-through">
                        R$ {Number(originalPrice).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </span>
                    )}
                  </div>
                  {activeOffer && activeOffer.max_installments > 1 && (
                    <p className="text-[10px] text-slate-500 font-medium">
                      Em até {activeOffer.max_installments}x{' '}
                      {activeOffer.installment_policy === 'no_interest' ? 'sem juros' : ''}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => onExplore(experience)}
                className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all font-display whitespace-nowrap"
              >
                Conhecer
              </button>

              {(isFree || activeOffer || effectivePrice > 0) && (
                <button
                  onClick={() => (onEnrollOrBuy ? onEnrollOrBuy(experience, activeOffer) : onExplore(experience))}
                  className="py-3 px-4 rounded-2xl bg-brand-primary hover:bg-brand-primary/90 text-white font-bold text-xs transition-all shadow-md shadow-brand-primary/20 flex items-center gap-1.5 font-display whitespace-nowrap"
                >
                  {isFree ? 'Acessar Grátis' : 'Inscrever-se'}
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
