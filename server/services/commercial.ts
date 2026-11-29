/**
 * ==============================================================================
 * FASE 3A: DOMÍNIO COMERCIAL & MOTOR DE CONCESSÃO DE ACESSOS (ENTITLEMENTS)
 * ==============================================================================
 * Separação rigorosa:
 *   PRODUTO ≠ EXPERIÊNCIA
 *   PAGAMENTO NÃO CONCEDE ACESSO DIRETAMENTE
 * Fluxo:
 *   Produto → Order → Order_Items → Payment (Rede) → Confirmação →
 *   Product_Experiences → Access_Grants → Usuária acessa a Experiência
 * ==============================================================================
 */

import type {
  Product,
  Offer,
  Order,
  OrderItem,
  Payment,
  AccessGrant,
  Coupon,
  OfferStatus,
  CommercialPaymentMethod,
  InstallmentPolicy,
} from '../../src/types/ecosystem.js';
import { logAuditEvent } from './audit.js';

// Shared in-memory stores for local mode (when Supabase is not configured)
export const SEED_PRODUCTS: (Product & { experience_ids: number[]; status: 'draft' | 'active' | 'paused' | 'archived' })[] = [
  {
    id: 1,
    slug: 'produto-jornada-florescer',
    title: 'Jornada Florescer — Formação Completa em Autocuidado & Autoestima',
    description: 'Acesso total à Jornada Florescer durante 6 meses + bônus vitalício do Santuário de Meditações Guiadas.',
    thumbnail_url: '/poli_writing.png',
    price: 497.00,
    compare_at_price: 997.00,
    billing_type: 'one_time',
    status: 'active',
    is_active: true,
    experience_ids: [1, 2],
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2,
    slug: 'produto-santuario-livre',
    title: 'Santuário de Meditações & Frequências Terapêuticas (Livre)',
    description: 'Acesso gratuito para todas as alunas cadastradas ao nosso acervo de meditações matinais e noturnas.',
    thumbnail_url: '/poli_laptop.png',
    price: 0.00,
    billing_type: 'one_time',
    status: 'active',
    is_active: true,
    experience_ids: [2],
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 3,
    slug: 'produto-imersao-mulher-plena',
    title: 'Imersão Mulher Plena — 7 Dias de Desintoxicação Mental',
    description: 'Um ciclo intensivo para aliviar a sobrecarga invisível e renovar suas energias.',
    thumbnail_url: '/poli_writing.png',
    price: 297.00,
    compare_at_price: 597.00,
    billing_type: 'one_time',
    status: 'active',
    is_active: true,
    experience_ids: [3, 2],
    created_at: new Date(Date.now() - 3600000 * 24 * 20).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 4,
    slug: 'produto-mentoria-despertar',
    title: 'Mentoria Despertar Feminino — Ciclo Anual com Acompanhamento',
    description: 'Acompanhamento próximo com a Poli Felicidade, encontros mensais e passe livre para todas as jornadas e retiros.',
    thumbnail_url: '/poli_laptop.png',
    price: 997.00,
    compare_at_price: 1800.00,
    billing_type: 'one_time',
    status: 'active',
    is_active: true,
    experience_ids: [4, 1, 2, 5],
    created_at: new Date(Date.now() - 3600000 * 24 * 15).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 5,
    slug: 'produto-retiro-digital',
    title: 'Retiro Digital da Calmaria Interior — Fim de Semana Restaurador',
    description: 'Práticas, silêncio e condução acolhedora para você vivenciar um retiro dentro do seu próprio lar.',
    thumbnail_url: '/poli_writing.png',
    price: 197.00,
    compare_at_price: 397.00,
    billing_type: 'one_time',
    status: 'active',
    is_active: true,
    experience_ids: [5],
    created_at: new Date(Date.now() - 3600000 * 24 * 10).toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export const SEED_OFFERS: Offer[] = [
  {
    id: 101,
    product_id: 1,
    slug: 'oferta-jornada-florescer-padrao',
    title: 'Jornada Florescer — Acesso Completo (12x sem juros)',
    description: 'Oferta principal com acesso à Jornada Florescer + Santuário por 180 dias.',
    price: 997.00,
    promotional_price: 497.00,
    currency: 'BRL',
    billing_mode: 'one_time',
    allow_cash_payment: true,
    max_installments: 12,
    installment_policy: 'no_interest',
    accepted_payment_methods: ['credit_card', 'pix'],
    starts_at: null,
    ends_at: null,
    is_indefinite: true,
    status: 'active',
    access_duration_days: 180,
    access_starts_at: null,
    is_default: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 102,
    product_id: 1,
    slug: 'oferta-jornada-florescer-anual',
    title: 'Jornada Florescer — Turma Estendida 12 Meses',
    description: 'Condição especial com 365 dias de acesso estendido.',
    price: 597.00,
    promotional_price: null,
    currency: 'BRL',
    billing_mode: 'one_time',
    allow_cash_payment: true,
    max_installments: 10,
    installment_policy: 'no_interest',
    accepted_payment_methods: ['credit_card', 'pix'],
    starts_at: null,
    ends_at: null,
    is_indefinite: true,
    status: 'active',
    access_duration_days: 365,
    access_starts_at: null,
    is_default: false,
    created_at: new Date(Date.now() - 3600000 * 24 * 25).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 103,
    product_id: 3,
    slug: 'oferta-imersao-mulher-plena-padrao',
    title: 'Imersão Mulher Plena — Oferta de Lançamento',
    description: 'Acesso imediato aos 7 dias intensivos.',
    price: 597.00,
    promotional_price: 297.00,
    currency: 'BRL',
    billing_mode: 'one_time',
    allow_cash_payment: true,
    max_installments: 6,
    installment_policy: 'no_interest',
    accepted_payment_methods: ['credit_card', 'pix'],
    starts_at: null,
    ends_at: null,
    is_indefinite: true,
    status: 'active',
    access_duration_days: 90,
    access_starts_at: null,
    is_default: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 20).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 104,
    product_id: 4,
    slug: 'oferta-mentoria-despertar-padrao',
    title: 'Mentoria Despertar Feminino — Ciclo Anual',
    description: 'Passe completo do ecossistema por 365 dias.',
    price: 1800.00,
    promotional_price: 997.00,
    currency: 'BRL',
    billing_mode: 'one_time',
    allow_cash_payment: true,
    max_installments: 12,
    installment_policy: 'no_interest',
    accepted_payment_methods: ['credit_card', 'pix'],
    starts_at: null,
    ends_at: null,
    is_indefinite: true,
    status: 'active',
    access_duration_days: 365,
    access_starts_at: null,
    is_default: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 15).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 105,
    product_id: 5,
    slug: 'oferta-retiro-digital-padrao',
    title: 'Retiro Digital da Calmaria — Acesso Individual',
    description: 'Acesso completo ao retiro digital.',
    price: 397.00,
    promotional_price: 197.00,
    currency: 'BRL',
    billing_mode: 'one_time',
    allow_cash_payment: true,
    max_installments: 6,
    installment_policy: 'no_interest',
    accepted_payment_methods: ['credit_card', 'pix'],
    starts_at: null,
    ends_at: null,
    is_indefinite: true,
    status: 'active',
    access_duration_days: 120,
    access_starts_at: null,
    is_default: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 10).toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export const SEED_COUPONS: Coupon[] = [
  {
    id: 1,
    code: 'POLI10',
    description: '10% de desconto de boas-vindas em qualquer experiência',
    discount_type: 'percentage',
    discount_value: 10,
    min_order_value: 0,
    max_uses: 500,
    used_count: 42,
    valid_from: new Date(Date.now() - 3600000 * 24 * 60).toISOString(),
    valid_until: null,
    is_active: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 60).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2,
    code: 'BEMVINDA50',
    description: 'R$ 50 de desconto imediato em compras acima de R$ 200',
    discount_type: 'fixed',
    discount_value: 50,
    min_order_value: 200,
    max_uses: 100,
    used_count: 18,
    valid_from: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    valid_until: null,
    is_active: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 3,
    code: 'TRANSFORMAR20',
    description: '20% de desconto especial em jornadas e mentorias',
    discount_type: 'percentage',
    discount_value: 20,
    min_order_value: 400,
    max_uses: 50,
    used_count: 9,
    valid_from: new Date(Date.now() - 3600000 * 24 * 15).toISOString(),
    valid_until: null,
    is_active: true,
    created_at: new Date(Date.now() - 3600000 * 24 * 15).toISOString(),
    updated_at: new Date().toISOString(),
  }
];

export const IN_MEMORY_ORDERS: (Order & { items: OrderItem[]; user?: any; payment?: Payment })[] = [
  {
    id: 1001,
    user_id: 2,
    product_id: 1,
    offer_id: 101,
    product_title_snapshot: 'Jornada Florescer — Formação Completa em Autocuidado & Autoestima',
    offer_title_snapshot: 'Jornada Florescer — Acesso Completo (12x sem juros)',
    status: 'paid',
    original_amount: 997.00,
    subtotal_amount: 497.00,
    discount_amount: 0,
    total_amount: 497.00,
    currency: 'BRL',
    installments_chosen: 1,
    max_installments_snapshot: 12,
    installment_policy_snapshot: 'no_interest',
    granted_experiences_snapshot: [
      { experience_id: 1, title: 'Jornada Florescer — Autoconhecimento, Propósito e Autoestima', access_duration_days: 180, access_starts_at: null },
      { experience_id: 2, title: 'Santuário de Meditações Guiadas & Frequências Sonoras', access_duration_days: 180, access_starts_at: null },
    ],
    metadata: { coupon: null, payment_method: 'credit_card', provider: 'rede' },
    created_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
    updated_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
    user: { id: 2, name: 'Mariana Silva', email: 'mariana.silva@exemplo.com' },
    items: [
      {
        id: 1,
        order_id: 1001,
        product_id: 1,
        offer_id: 101,
        product_title_snapshot: 'Jornada Florescer — Formação Completa em Autocuidado & Autoestima',
        offer_title_snapshot: 'Jornada Florescer — Acesso Completo (12x sem juros)',
        original_price: 997.00,
        unit_price: 497.00,
        discount_amount: 0,
        quantity: 1,
        created_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
        product: SEED_PRODUCTS[0],
      }
    ],
    payment: {
      id: 501,
      order_id: 1001,
      provider: 'rede',
      payment_method: 'credit_card',
      installments: 1,
      status: 'completed',
      amount: 497.00,
      gateway_transaction_id: 'REDE-TID-88392019',
      paid_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
      created_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
    }
  },
  {
    id: 1002,
    user_id: 3,
    product_id: 3,
    offer_id: 103,
    product_title_snapshot: 'Imersão Mulher Plena — 7 Dias de Desintoxicação Mental',
    offer_title_snapshot: 'Imersão Mulher Plena — Oferta de Lançamento',
    status: 'paid',
    original_amount: 597.00,
    subtotal_amount: 297.00,
    discount_amount: 0,
    total_amount: 297.00,
    currency: 'BRL',
    installments_chosen: 1,
    max_installments_snapshot: 6,
    installment_policy_snapshot: 'no_interest',
    granted_experiences_snapshot: [
      { experience_id: 3, title: 'Imersão Mulher Plena — 7 Dias de Desintoxicação Mental', access_duration_days: 90, access_starts_at: null },
      { experience_id: 2, title: 'Santuário de Meditações Guiadas & Frequências Sonoras', access_duration_days: 90, access_starts_at: null },
    ],
    metadata: { coupon: null, payment_method: 'pix', provider: 'rede' },
    created_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
    updated_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
    user: { id: 3, name: 'Carla Dias', email: 'carla.dias@exemplo.com' },
    items: [
      {
        id: 2,
        order_id: 1002,
        product_id: 3,
        offer_id: 103,
        product_title_snapshot: 'Imersão Mulher Plena — 7 Dias de Desintoxicação Mental',
        offer_title_snapshot: 'Imersão Mulher Plena — Oferta de Lançamento',
        original_price: 597.00,
        unit_price: 297.00,
        discount_amount: 0,
        quantity: 1,
        created_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
        product: SEED_PRODUCTS[2],
      }
    ],
    payment: {
      id: 502,
      order_id: 1002,
      provider: 'rede',
      payment_method: 'pix',
      installments: 1,
      status: 'completed',
      amount: 297.00,
      gateway_transaction_id: 'PIX-REDE-44910291',
      paid_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
      created_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
    }
  }
];

export const IN_MEMORY_ACCESS_GRANTS: AccessGrant[] = [
  {
    id: 1,
    user_id: 2,
    experience_id: 1,
    origin_type: 'purchase',
    origin_id: 1001,
    status: 'active',
    valid_until: null,
    created_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 2,
    user_id: 2,
    experience_id: 2,
    origin_type: 'free_tier',
    origin_id: null,
    status: 'active',
    valid_until: null,
    created_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 3,
    user_id: 3,
    experience_id: 3,
    origin_type: 'purchase',
    origin_id: 1002,
    status: 'active',
    valid_until: null,
    created_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
    updated_at: new Date().toISOString(),
  }
];

export const SEED_QUESTIONS: Array<{
  id: number;
  lesson_id: number;
  experience_id: number | null;
  user_id: number;
  user_name: string;
  experience_title?: string;
  lesson_title?: string;
  content: string;
  answer: string | null;
  answered_by: number | null;
  answered_at: string | null;
  created_at: string;
}> = [
  {
    id: 1,
    lesson_id: 1002,
    experience_id: 1,
    user_id: 2,
    user_name: 'Mariana Silva',
    experience_title: 'Jornada Florescer',
    lesson_title: 'Meditação Guiada: Conexão com Seu Centro',
    content: 'Como manter o foco nas meditações nos dias em que a ansiedade está mais alta?',
    answer: 'Querida Mariana, nesses dias não tente lutar contra os pensamentos. Apenas observe-os como nuvens passando no céu e volte gentilmente a atenção para a respiração.',
    answered_by: 1,
    answered_at: new Date(Date.now() - 3600000 * 24).toISOString(),
    created_at: new Date(Date.now() - 3600000 * 48).toISOString(),
  },
  {
    id: 2,
    lesson_id: 1003,
    experience_id: 1,
    user_id: 3,
    user_name: 'Carla Dias',
    experience_title: 'Jornada Florescer',
    lesson_title: 'Prática Diária: O Caderno das Intenções Claras',
    content: 'Posso fazer a prática das intenções à noite ao invés de pela manhã?',
    answer: null,
    answered_by: null,
    answered_at: null,
    created_at: new Date(Date.now() - 3600000 * 5).toISOString(),
  },
];

// Shared in-memory progress & certificates when Supabase is not configured
export const IN_MEMORY_PROGRESS = new Map<number, Set<number>>([
  [2, new Set<number>([1001])],
]);

export const IN_MEMORY_CERTIFICATES: Array<{
  id: number;
  user_id: number;
  experience_id: number;
  certificate_code: string;
  student_name: string;
  experience_title: string;
  issued_at: string;
}> = [
  {
    id: 1,
    user_id: 2,
    experience_id: 1,
    certificate_code: 'POLI-FLOR-2-9921',
    student_name: 'Mariana Silva',
    experience_title: 'Jornada Florescer — Autoconhecimento, Propósito e Autoestima',
    issued_at: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
  },
];

export const GATEWAY_PAYMENT_CAPABILITIES = {
  provider: 'rede' as const,
  supported_methods: ['credit_card', 'pix'] as CommercialPaymentMethod[],
  unsupported_methods: [
    {
      method: 'bank_slip',
      label: 'Boleto bancário',
      reason: 'Método ainda não processado pela integração atual do gateway e.Rede.',
    },
  ],
};

export interface ResolvedOfferSnapshot {
  product: any;
  offer: any | null;
  availableOffers: Offer[];
  unitPrice: number;
  originalPrice: number;
  experiences: Array<{
    id: number;
    slug?: string;
    title: string;
    type?: string;
    thumbnail_url?: string;
    duration?: string;
    access_mode?: 'free' | 'paid' | 'restricted';
    status?: string;
    access_duration_days: number | null;
    access_starts_at: string | null;
  }>;
}

export function computeOfferEffectivePrice(offer: any): { effectivePrice: number; originalPrice: number } {
  const rawPrice = Number(offer?.price ?? 0);
  const promo = offer?.promotional_price !== null && offer?.promotional_price !== undefined
    ? Number(offer.promotional_price)
    : null;
  if (promo !== null && promo >= 0 && promo < rawPrice) {
    return { effectivePrice: promo, originalPrice: rawPrice };
  }
  return { effectivePrice: rawPrice, originalPrice: rawPrice };
}

export function isOfferCurrentlyValid(offer: any): boolean {
  if (!offer || offer.status !== 'active') return false;
  if (offer.is_indefinite !== false) return true;
  const now = Date.now();
  if (offer.starts_at && new Date(offer.starts_at).getTime() > now) return false;
  if (offer.ends_at && new Date(offer.ends_at).getTime() <= now) return false;
  return true;
}

export function validateOfferConstraints(
  input: {
    price: number;
    promotional_price?: number | null;
    allow_cash_payment?: boolean;
    max_installments?: number;
    installment_policy?: string;
    accepted_payment_methods?: string[];
    is_indefinite?: boolean;
    starts_at?: string | null;
    ends_at?: string | null;
    status?: string;
  },
  parentProductStatus?: string
): { valid: boolean; error?: string; normalized?: {
  price: number;
  promotional_price: number | null;
  allow_cash_payment: boolean;
  max_installments: number;
  installment_policy: InstallmentPolicy;
  accepted_payment_methods: CommercialPaymentMethod[];
  is_indefinite: boolean;
  starts_at: string | null;
  ends_at: string | null;
  status: OfferStatus;
} } {
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0) {
    return { valid: false, error: 'O preço da oferta deve ser maior que zero.' };
  }

  const promotional_price =
    input.promotional_price !== undefined && input.promotional_price !== null && input.promotional_price !== ('' as any)
      ? Number(input.promotional_price)
      : null;

  if (promotional_price !== null) {
    if (!Number.isFinite(promotional_price) || promotional_price < 0) {
      return { valid: false, error: 'O preço promocional não pode ser negativo.' };
    }
    if (promotional_price >= price) {
      return { valid: false, error: 'O preço promocional deve ser estritamente menor que o preço cheio.' };
    }
  }

  const allow_cash_payment = input.allow_cash_payment !== undefined ? Boolean(input.allow_cash_payment) : true;
  const max_installments = Math.trunc(Number(input.max_installments ?? 12));
  if (!Number.isFinite(max_installments) || max_installments < 1 || max_installments > 12) {
    return { valid: false, error: 'O parcelamento máximo deve estar entre 1 e 12 parcelas.' };
  }
  if (!allow_cash_payment && max_installments < 2) {
    return { valid: false, error: 'Se o pagamento à vista não for permitido, o parcelamento máximo deve ser de pelo menos 2x.' };
  }

  const installment_policy: InstallmentPolicy =
    input.installment_policy === 'gateway_standard' ? 'gateway_standard' : 'no_interest';

  const rawMethods = Array.isArray(input.accepted_payment_methods) && input.accepted_payment_methods.length > 0
    ? input.accepted_payment_methods
    : ['credit_card', 'pix'];

  const accepted_payment_methods = Array.from(
    new Set(rawMethods.filter((m): m is CommercialPaymentMethod => m === 'credit_card' || m === 'pix'))
  );

  if (accepted_payment_methods.length === 0) {
    return { valid: false, error: 'Selecione ao menos um meio de pagamento aceito (Cartão de Crédito ou PIX).' };
  }

  if (max_installments > 1 && !accepted_payment_methods.includes('credit_card')) {
    return { valid: false, error: 'Ofertas com parcelamento acima de 1x exigem Cartão de Crédito habilitado.' };
  }

  const is_indefinite = input.is_indefinite !== undefined ? Boolean(input.is_indefinite) : true;
  const starts_at = !is_indefinite && input.starts_at ? new Date(input.starts_at).toISOString() : null;
  const ends_at = !is_indefinite && input.ends_at ? new Date(input.ends_at).toISOString() : null;

  if (!is_indefinite && !starts_at && !ends_at) {
    return { valid: false, error: 'Ofertas com prazo determinado exigem data de início ou término.' };
  }
  if (starts_at && ends_at && new Date(ends_at).getTime() <= new Date(starts_at).getTime()) {
    return { valid: false, error: 'A data de término da oferta deve ser posterior à data de início.' };
  }

  const validStatuses: OfferStatus[] = ['draft', 'active', 'paused', 'archived'];
  const status: OfferStatus = validStatuses.includes(input.status as OfferStatus)
    ? (input.status as OfferStatus)
    : 'active';

  if (status === 'active' && parentProductStatus && parentProductStatus !== 'active') {
    return {
      valid: false,
      error: `Não é possível ativar a oferta porque o produto vinculado está com status "${parentProductStatus}". Ative o produto antes.`,
    };
  }

  return {
    valid: true,
    normalized: {
      price,
      promotional_price,
      allow_cash_payment,
      max_installments,
      installment_policy,
      accepted_payment_methods,
      is_indefinite,
      starts_at,
      ends_at,
      status,
    },
  };
}

/**
 * Busca produtos comerciais ativos do Supabase (com suas ofertas e experiências vinculadas).
 * Usa SEED_PRODUCTS/SEED_OFFERS apenas quando sb === null (modo offline).
 */
export async function fetchCatalogProducts(
  sb: any,
  fallbackExperiences: any[] = [],
  options?: { includeInactive?: boolean }
): Promise<any[]> {
  if (!sb) {
    return SEED_PRODUCTS
      .filter(p => options?.includeInactive || (p.status === 'active' && p.is_active))
      .map(p => {
        const prodOffers = SEED_OFFERS.filter(o => Number(o.product_id) === Number(p.id));
        const activeOffers = prodOffers.filter(o => isOfferCurrentlyValid(o));
        const defaultOffer = activeOffers.find(o => o.is_default) || activeOffers[0] || prodOffers[0] || null;
        const pricing = defaultOffer
          ? computeOfferEffectivePrice(defaultOffer)
          : { effectivePrice: Number(p.price || 0), originalPrice: Number(p.compare_at_price || p.price || 0) };

        const grantedExperiences = fallbackExperiences.filter(e => p.experience_ids?.includes(e.id));
        return {
          ...p,
          status: p.status || (p.is_active ? 'active' : 'paused'),
          price: pricing.effectivePrice,
          compare_at_price: pricing.originalPrice > pricing.effectivePrice ? pricing.originalPrice : p.compare_at_price,
          default_offer: defaultOffer,
          offers: prodOffers,
          experiences: grantedExperiences.map(e => ({
            id: e.id,
            slug: e.slug,
            title: e.title,
            type: e.type,
            thumbnail_url: e.thumbnail_url,
            duration: e.duration,
            access_duration_days: defaultOffer?.access_duration_days ?? null,
            access_starts_at: defaultOffer?.access_starts_at ?? null,
          })),
        };
      });
  }

  let prodQuery = sb.from('products').select('*').order('id', { ascending: true });
  if (!options?.includeInactive) {
    prodQuery = prodQuery.eq('status', 'active');
  }
  const { data: products, error: prodErr } = await prodQuery;
  if (prodErr) {
    throw new Error(`Erro ao consultar produtos no Supabase: ${prodErr.message}`);
  }

  const productList = products || [];
  if (productList.length === 0) return [];

  const productIds = productList.map((p: any) => Number(p.id));
  const [{ data: links }, { data: offers }, { data: experiences }] = await Promise.all([
    sb.from('product_experiences').select('*').in('product_id', productIds),
    sb.from('offers').select('*').in('product_id', productIds).order('is_default', { ascending: false }),
    sb.from('experiences').select('id, slug, title, type, thumbnail_url, duration, access_mode, status'),
  ]);

  const expMap = new Map<number, any>((experiences || []).map((e: any) => [Number(e.id), e]));

  return productList.map((p: any) => {
    const pid = Number(p.id);
    const prodOffers = (offers || []).filter((o: any) => Number(o.product_id) === pid);
    const activeOffers = prodOffers.filter((o: any) => isOfferCurrentlyValid(o));
    const defaultOffer = activeOffers.find((o: any) => o.is_default) || activeOffers[0] || prodOffers[0] || null;
    const { effectivePrice, originalPrice } = defaultOffer
      ? computeOfferEffectivePrice(defaultOffer)
      : { effectivePrice: Number(p.price || 0), originalPrice: Number(p.compare_at_price || p.price || 0) };

    const prodLinks = (links || []).filter((l: any) => Number(l.product_id) === pid);
    const linkedExps = prodLinks
      .map((l: any) => {
        const exp = expMap.get(Number(l.experience_id));
        if (!exp) return null;
        return {
          id: exp.id,
          slug: exp.slug,
          title: exp.title,
          type: exp.type,
          thumbnail_url: exp.thumbnail_url,
          duration: exp.duration,
          access_duration_days: l.access_duration_days ?? defaultOffer?.access_duration_days ?? null,
          access_starts_at: l.access_starts_at ?? defaultOffer?.access_starts_at ?? null,
        };
      })
      .filter(Boolean);

    return {
      ...p,
      status: p.status || (p.is_active ? 'active' : 'paused'),
      is_active: p.status ? p.status === 'active' : Boolean(p.is_active),
      price: effectivePrice,
      compare_at_price: originalPrice > effectivePrice ? originalPrice : p.compare_at_price,
      default_offer: defaultOffer,
      offers: prodOffers,
      experience_ids: prodLinks.map((l: any) => Number(l.experience_id)),
      experiences: linkedExps,
    };
  });
}

/**
 * Busca um produto específico por ID ou slug junto com a oferta selecionada (ou oferta padrão ativa).
 */
export async function fetchProductAndOffer(
  sb: any,
  slugOrId: string | number,
  offerId?: number | null,
  fallbackExperiences: any[] = []
): Promise<ResolvedOfferSnapshot | null> {
  if (!sb) {
    const isNum = !isNaN(Number(slugOrId));
    const product = SEED_PRODUCTS.find(p => isNum ? p.id === Number(slugOrId) : p.slug === String(slugOrId));
    if (!product) return null;

    const prodOffers = SEED_OFFERS.filter(o => Number(o.product_id) === Number(product.id));
    const validActiveOffers = prodOffers.filter(o => isOfferCurrentlyValid(o));
    let chosenOffer: Offer | null = null;
    if (offerId) {
      chosenOffer = prodOffers.find(o => Number(o.id) === Number(offerId)) || null;
    } else {
      chosenOffer = validActiveOffers.find(o => o.is_default) || validActiveOffers[0] || prodOffers[0] || null;
    }

    const pricing = chosenOffer
      ? computeOfferEffectivePrice(chosenOffer)
      : { effectivePrice: Number(product.price || 0), originalPrice: Number(product.compare_at_price || product.price || 0) };

    const exps = fallbackExperiences
      .filter(e => product.experience_ids?.includes(e.id))
      .map(e => ({
        id: e.id,
        slug: e.slug,
        title: e.title,
        type: e.type,
        thumbnail_url: e.thumbnail_url,
        duration: e.duration,
        access_mode: e.access_mode || (e.access_level === 'restricted' ? 'restricted' : e.access_level === 'free_registered' || e.access_level === 'public' ? 'free' : 'paid'),
        status: e.status,
        access_duration_days: chosenOffer?.access_duration_days ?? null,
        access_starts_at: chosenOffer?.access_starts_at ?? null,
      }));

    return {
      product: {
        ...product,
        price: pricing.effectivePrice,
        compare_at_price: pricing.originalPrice > pricing.effectivePrice ? pricing.originalPrice : product.compare_at_price,
        offers: validActiveOffers,
        default_offer: chosenOffer,
        experiences: exps,
      },
      offer: chosenOffer,
      availableOffers: validActiveOffers,
      unitPrice: pricing.effectivePrice,
      originalPrice: pricing.originalPrice,
      experiences: exps,
    };
  }

  const isNum = !isNaN(Number(slugOrId));
  let query = sb.from('products').select('*');
  query = isNum ? query.eq('id', Number(slugOrId)) : query.eq('slug', String(slugOrId));
  const { data: product, error } = await query.maybeSingle();
  if (error) {
    throw new Error(`Erro ao consultar produto no Supabase: ${error.message}`);
  }
  if (!product) return null;

  const { data: offers } = await sb
    .from('offers')
    .select('*')
    .eq('product_id', product.id)
    .order('is_default', { ascending: false });

  const allOffers = offers || [];
  const validActiveOffers = allOffers.filter((o: any) => isOfferCurrentlyValid(o));

  let chosenOffer: any = null;
  if (offerId) {
    chosenOffer = allOffers.find((o: any) => Number(o.id) === Number(offerId)) || null;
  } else {
    chosenOffer = validActiveOffers.find((o: any) => o.is_default) || validActiveOffers[0] || null;
  }

  const { data: links } = await sb
    .from('product_experiences')
    .select('*')
    .eq('product_id', product.id);

  const expIds = (links || []).map((l: any) => Number(l.experience_id)).filter(Boolean);
  let expRows: any[] = [];
  if (expIds.length > 0) {
    const { data } = await sb
      .from('experiences')
      .select('id, slug, title, type, thumbnail_url, duration, access_mode, access_level, status')
      .in('id', expIds);
    expRows = data || [];
  }

  const expMap = new Map<number, any>(expRows.map((e: any) => [Number(e.id), e]));
  const resolvedExps = (links || []).map((l: any) => {
    const exp = expMap.get(Number(l.experience_id));
    const derivedMode =
      exp?.access_mode ||
      (exp?.access_level === 'restricted'
        ? 'restricted'
        : exp?.access_level === 'free_registered' || exp?.access_level === 'public'
        ? 'free'
        : 'paid');
    return {
      id: Number(l.experience_id),
      slug: exp?.slug,
      title: exp?.title || `Experiência #${l.experience_id}`,
      type: exp?.type || 'journey',
      thumbnail_url: exp?.thumbnail_url,
      duration: exp?.duration,
      access_mode: derivedMode as 'free' | 'paid' | 'restricted',
      status: exp?.status,
      access_duration_days: l.access_duration_days ?? chosenOffer?.access_duration_days ?? null,
      access_starts_at: l.access_starts_at ?? chosenOffer?.access_starts_at ?? null,
    };
  });

  const pricing = chosenOffer
    ? computeOfferEffectivePrice(chosenOffer)
    : { effectivePrice: Number(product.price || 0), originalPrice: Number(product.compare_at_price || product.price || 0) };

  return {
    product: {
      ...product,
      status: product.status || (product.is_active ? 'active' : 'paused'),
      is_active: product.status ? product.status === 'active' : Boolean(product.is_active),
      price: pricing.effectivePrice,
      compare_at_price: pricing.originalPrice > pricing.effectivePrice ? pricing.originalPrice : product.compare_at_price,
      offers: validActiveOffers,
      default_offer: chosenOffer,
      experience_ids: resolvedExps.map((e: any) => e.id),
      experiences: resolvedExps,
    },
    offer: chosenOffer,
    availableOffers: validActiveOffers,
    unitPrice: pricing.effectivePrice,
    originalPrice: pricing.originalPrice,
    experiences: resolvedExps,
  };
}

/**
 * Busca uma oferta diretamente pelo ID (ou slug) junto com seu produto e experiências vinculadas.
 */
export async function fetchOfferById(
  sb: any,
  offerIdOrSlug: string | number,
  fallbackExperiences: any[] = []
): Promise<ResolvedOfferSnapshot | null> {
  if (!sb) {
    const isNum = !isNaN(Number(offerIdOrSlug));
    const offer = SEED_OFFERS.find(o => isNum ? o.id === Number(offerIdOrSlug) : o.slug === String(offerIdOrSlug));
    if (!offer) return null;
    return fetchProductAndOffer(null, offer.product_id, offer.id, fallbackExperiences);
  }

  const isNum = !isNaN(Number(offerIdOrSlug));
  let query = sb.from('offers').select('*');
  query = isNum ? query.eq('id', Number(offerIdOrSlug)) : query.eq('slug', String(offerIdOrSlug));
  const { data: offer, error } = await query.maybeSingle();
  if (error) {
    throw new Error(`Erro ao consultar oferta no Supabase: ${error.message}`);
  }
  if (!offer) return null;
  return fetchProductAndOffer(sb, offer.product_id, offer.id, fallbackExperiences);
}

/**
 * Lista todas as ofertas ativas e válidas que concedem acesso a uma experiência específica.
 */
export async function fetchOffersForExperience(
  sb: any,
  experienceId: number,
  fallbackExperiences: any[] = []
): Promise<Array<Offer & { product_title: string; product_slug: string; experiences: any[] }>> {
  // Never expose public checkout offers for restricted or free experiences
  let targetMode: string | undefined;
  if (sb) {
    const { data: expRow } = await sb
      .from('experiences')
      .select('id, access_mode, access_level')
      .eq('id', Number(experienceId))
      .maybeSingle();
    if (expRow) {
      targetMode =
        expRow.access_mode ||
        (expRow.access_level === 'restricted'
          ? 'restricted'
          : expRow.access_level === 'free_registered' || expRow.access_level === 'public'
          ? 'free'
          : 'paid');
    }
  } else {
    const expRow = fallbackExperiences.find((e: any) => Number(e.id) === Number(experienceId));
    if (expRow) {
      targetMode =
        expRow.access_mode ||
        (expRow.access_level === 'restricted'
          ? 'restricted'
          : expRow.access_level === 'free_registered' || expRow.access_level === 'public'
          ? 'free'
          : 'paid');
    }
  }

  if (targetMode === 'restricted' || targetMode === 'free') {
    return [];
  }

  const catalog = await fetchCatalogProducts(sb, fallbackExperiences, { includeInactive: false });
  const results: Array<Offer & { product_title: string; product_slug: string; experiences: any[] }> = [];

  for (const prod of catalog) {
    const linkedIds = Array.isArray(prod.experience_ids) ? prod.experience_ids.map(Number) : [];
    if (!linkedIds.includes(Number(experienceId))) continue;
    const validOffers = (prod.offers || []).filter((o: any) => isOfferCurrentlyValid(o));
    for (const offer of validOffers) {
      results.push({
        ...offer,
        product_title: prod.title,
        product_slug: prod.slug,
        experiences: prod.experiences || [],
      });
    }
  }

  return results.sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));
}

/**
 * Lista todas as ofertas para a Central Administrativa com produto pai, experiências e contagem de pedidos.
 */
export async function fetchAdminOffers(
  sb: any,
  allExperiences: any[] = []
): Promise<Offer[]> {
  if (!sb) {
    return SEED_OFFERS.map(offer => {
      const prod = SEED_PRODUCTS.find(p => Number(p.id) === Number(offer.product_id));
      const linkedExps = prod
        ? allExperiences.filter(e => prod.experience_ids?.includes(Number(e.id)))
        : [];
      const linkedOrders = IN_MEMORY_ORDERS.filter(o => Number(o.offer_id) === Number(offer.id));
      const prodActive = prod ? (prod.status ? prod.status === 'active' : Boolean(prod.is_active)) : false;
      return {
        ...offer,
        product_title: prod?.title || `Produto #${offer.product_id}`,
        product_status: prod?.status || (prod?.is_active ? 'active' : 'paused'),
        experiences: linkedExps,
        orders_count: linkedOrders.length,
        paid_orders_count: linkedOrders.filter(o => o.status === 'paid').length,
        is_currently_valid: prodActive && isOfferCurrentlyValid(offer),
      };
    });
  }

  const [{ data: offers, error }, { data: products }, { data: links }, { data: orders }] = await Promise.all([
    sb.from('offers').select('*').order('id', { ascending: false }),
    sb.from('products').select('id, title, status, is_active'),
    sb.from('product_experiences').select('product_id, experience_id'),
    sb.from('orders').select('id, offer_id, status'),
  ]);

  if (error) {
    throw new Error(`Erro ao consultar ofertas no Supabase: ${error.message}`);
  }

  const prodMap = new Map<number, any>((products || []).map((p: any) => [Number(p.id), p]));
  const expMap = new Map<number, any>((allExperiences || []).map((e: any) => [Number(e.id), e]));

  return (offers || []).map((offer: any) => {
    const prod = prodMap.get(Number(offer.product_id));
    const prodLinks = (links || []).filter((l: any) => Number(l.product_id) === Number(offer.product_id));
    const linkedExps = prodLinks
      .map((l: any) => expMap.get(Number(l.experience_id)))
      .filter(Boolean);
    const linkedOrders = (orders || []).filter((o: any) => Number(o.offer_id) === Number(offer.id));
    const prodActive = prod ? (prod.status ? prod.status === 'active' : Boolean(prod.is_active)) : false;

    return {
      ...offer,
      product_title: prod?.title || `Produto #${offer.product_id}`,
      product_status: prod?.status || (prod?.is_active ? 'active' : 'paused'),
      experiences: linkedExps,
      orders_count: linkedOrders.length,
      paid_orders_count: linkedOrders.filter((o: any) => o.status === 'paid').length,
      is_currently_valid: prodActive && isOfferCurrentlyValid(offer),
    };
  });
}

/**
 * Enriquece a lista administrativa de experiências com o resumo comercial derivado de products + offers,
 * mantendo a separação estrita do modelo de dados (sem armazenar preço na tabela experiences).
 */
export async function enrichExperiencesWithCommercialSummary(sb: any, experiences: any[]): Promise<any[]> {
  if (!Array.isArray(experiences) || experiences.length === 0) return [];

  let links: Array<{ product_id: number; experience_id: number }> = [];
  let products: any[] = [];
  let offers: any[] = [];

  if (!sb) {
    products = SEED_PRODUCTS;
    offers = SEED_OFFERS;
    for (const p of SEED_PRODUCTS) {
      for (const expId of p.experience_ids || []) {
        links.push({ product_id: Number(p.id), experience_id: Number(expId) });
      }
    }
  } else {
    const [{ data: dbLinks }, { data: dbProducts }, { data: dbOffers }] = await Promise.all([
      sb.from('product_experiences').select('product_id, experience_id'),
      sb.from('products').select('id, title, slug, status, is_active'),
      sb.from('offers').select('*').order('is_default', { ascending: false }).order('id', { ascending: false }),
    ]);
    links = (dbLinks || []).map((l: any) => ({
      product_id: Number(l.product_id),
      experience_id: Number(l.experience_id),
    }));
    products = dbProducts || [];
    offers = dbOffers || [];
  }

  const prodMap = new Map<number, any>(products.map((p: any) => [Number(p.id), p]));

  return experiences.map(exp => {
    const expId = Number(exp.id);
    const mode: 'free' | 'paid' | 'restricted' =
      exp.access_mode ||
      (exp.access_level === 'free_registered' || exp.access_level === 'public'
        ? 'free'
        : exp.access_level === 'restricted'
        ? 'restricted'
        : 'paid');

    const linkedProductIds = Array.from(
      new Set(links.filter(l => l.experience_id === expId).map(l => l.product_id))
    );
    const linkedOffers = offers
      .filter(o => linkedProductIds.includes(Number(o.product_id)))
      .map(o => {
        const prod = prodMap.get(Number(o.product_id));
        const prodActive = prod ? (prod.status ? prod.status === 'active' : Boolean(prod.is_active)) : false;
        return {
          ...o,
          product_title: prod?.title || `Produto #${o.product_id}`,
          product_status: prod?.status || (prod?.is_active ? 'active' : 'paused'),
          is_currently_valid: prodActive && isOfferCurrentlyValid(o),
        };
      });

    const activeValidOffers = linkedOffers.filter(o => o.is_currently_valid);
    const defaultOffer =
      activeValidOffers.find(o => o.is_default) ||
      activeValidOffers[0] ||
      linkedOffers.find(o => o.is_default) ||
      linkedOffers[0] ||
      null;

    const hasActiveOffer = activeValidOffers.length > 0;
    const commercialStatus: 'free' | 'restricted' | 'needs_offer' | 'active' =
      mode === 'free'
        ? 'free'
        : mode === 'restricted'
        ? 'restricted'
        : hasActiveOffer
        ? 'active'
        : 'needs_offer';

    return {
      ...exp,
      access_mode: mode,
      linked_products_count: linkedProductIds.length,
      offers_count: linkedOffers.length,
      active_offers_count: activeValidOffers.length,
      has_active_offer: hasActiveOffer,
      default_offer: defaultOffer,
      commercial_status: commercialStatus,
    };
  });
}

/**
 * Carrega todos os dados comerciais associados a uma experiência existente para a aba "Comercialização".
 */
export async function fetchExperienceCommercialDetails(
  sb: any,
  experience: any,
  allExperiences: any[] = []
) {
  const expId = Number(experience.id);
  const allProducts = await fetchCatalogProducts(sb, allExperiences, { includeInactive: true });
  const linkedProducts = allProducts.filter(
    (p: any) => Array.isArray(p.experience_ids) && p.experience_ids.map(Number).includes(expId)
  );
  const linkedProductIds = new Set(linkedProducts.map((p: any) => Number(p.id)));

  const allAdminOffers = await fetchAdminOffers(sb, allExperiences);
  const expOffers = allAdminOffers
    .filter(o => linkedProductIds.has(Number(o.product_id)))
    .sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)) || Number(b.id) - Number(a.id));

  const mode: 'free' | 'paid' | 'restricted' =
    experience.access_mode ||
    (experience.access_level === 'free_registered' || experience.access_level === 'public'
      ? 'free'
      : experience.access_level === 'restricted'
      ? 'restricted'
      : 'paid');

  const hasActiveOffer = expOffers.some(o => Boolean(o.is_currently_valid));
  const commercialStatus: 'free' | 'restricted' | 'needs_offer' | 'active' =
    mode === 'free'
      ? 'free'
      : mode === 'restricted'
      ? 'restricted'
      : hasActiveOffer
      ? 'active'
      : 'needs_offer';

  return {
    experience: {
      ...experience,
      access_mode: mode,
    },
    linked_products: linkedProducts,
    all_products: allProducts,
    offers: expOffers,
    has_active_offer: hasActiveOffer,
    commercial_status: commercialStatus,
    gateway_capabilities: GATEWAY_PAYMENT_CAPABILITIES,
  };
}

/**
 * Cria (ou associa) um produto comercial e cadastra uma nova oferta para uma experiência existente
 * sem duplicar experiências nem criar produtos redundantes desnecessariamente.
 */
export async function createOfferForExperience(
  sb: any,
  experience: any,
  input: {
    product_id?: number | null;
    create_new_product?: boolean;
    product_title?: string;
    product_status?: string;
    title?: string;
    description?: string;
    price: number;
    promotional_price?: number | null;
    allow_cash_payment?: boolean;
    max_installments?: number;
    installment_policy?: string;
    accepted_payment_methods?: string[];
    is_indefinite?: boolean;
    starts_at?: string | null;
    ends_at?: string | null;
    status?: string;
    access_duration_days?: number | null;
    access_starts_at?: string | null;
    is_default?: boolean;
  }
): Promise<{ product: any; offer: any; created_new_product: boolean }> {
  const expId = Number(experience.id);
  const mode: 'free' | 'paid' | 'restricted' =
    experience.access_mode ||
    (experience.access_level === 'free_registered' || experience.access_level === 'public'
      ? 'free'
      : experience.access_level === 'restricted'
      ? 'restricted'
      : 'paid');

  if (mode === 'restricted') {
    const err: any = new Error(
      'Experiências com modo de acesso "Restrita" não possuem checkout público. Altere o modo de acesso para "Paga" na aba pedagógica caso deseje comercializá-la.'
    );
    err.statusCode = 400;
    throw err;
  }

  const cleanOfferTitle = (input.title || '').trim() || `Oferta Principal — ${experience.title}`;
  const cleanProductTitle = (input.product_title || '').trim() || experience.title;
  const desiredOfferStatus = (input.status || 'active') as OfferStatus;
  const desiredProductStatus = (input.product_status || (desiredOfferStatus === 'active' ? 'active' : 'draft')) as
    | 'draft'
    | 'active'
    | 'paused'
    | 'archived';

  const baseSlug = cleanProductTitle
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || `produto-${expId}`;

  if (sb) {
    let targetProduct: any = null;
    let createdNewProduct = false;

    if (input.product_id && !input.create_new_product) {
      const { data: existingProd, error: prodErr } = await sb
        .from('products')
        .select('*')
        .eq('id', Number(input.product_id))
        .maybeSingle();

      if (prodErr || !existingProd) {
        const err: any = new Error('Produto comercial selecionado não foi encontrado.');
        err.statusCode = 404;
        throw err;
      }
      targetProduct = existingProd;

      // Garantir vínculo idempotente em product_experiences
      const { data: existingLink } = await sb
        .from('product_experiences')
        .select('id')
        .eq('product_id', targetProduct.id)
        .eq('experience_id', expId)
        .maybeSingle();

      if (!existingLink) {
        const { error: linkErr } = await sb.from('product_experiences').insert([
          {
            product_id: targetProduct.id,
            experience_id: expId,
            access_duration_days: input.access_duration_days ? Number(input.access_duration_days) : null,
            access_starts_at: input.access_starts_at || null,
          },
        ]);
        if (linkErr) {
          const err: any = new Error(`Erro ao vincular experiência ao produto: ${linkErr.message}`);
          err.statusCode = 400;
          throw err;
        }
      }
    } else if (!input.create_new_product) {
      // Reaproveitar produto já vinculado a esta experiência, se existir
      const { data: existingLinks } = await sb
        .from('product_experiences')
        .select('product_id')
        .eq('experience_id', expId);

      const linkedProdIds = Array.from(new Set((existingLinks || []).map((l: any) => Number(l.product_id)).filter(Boolean)));
      if (linkedProdIds.length > 0) {
        const { data: linkedProds } = await sb
          .from('products')
          .select('*')
          .in('id', linkedProdIds)
          .order('id', { ascending: true });
        if (linkedProds && linkedProds.length > 0) {
          targetProduct = linkedProds.find((p: any) => p.status === 'active' || p.is_active) || linkedProds[0];
        }
      }
    }

    if (!targetProduct) {
      // Validar oferta antes de criar o produto para evitar produtos órfãos em caso de erro de validação
      const preCheck = validateOfferConstraints(
        {
          price: input.price,
          promotional_price: input.promotional_price,
          allow_cash_payment: input.allow_cash_payment,
          max_installments: input.max_installments,
          installment_policy: input.installment_policy,
          accepted_payment_methods: input.accepted_payment_methods,
          is_indefinite: input.is_indefinite,
          starts_at: input.starts_at,
          ends_at: input.ends_at,
          status: desiredOfferStatus,
        },
        desiredProductStatus
      );
      if (!preCheck.valid) {
        const err: any = new Error(preCheck.error || 'Dados comerciais inválidos.');
        err.statusCode = 400;
        throw err;
      }

      const { data: createdProd, error: createProdErr } = await sb
        .from('products')
        .insert([
          {
            slug: `${baseSlug}-${Date.now()}`,
            title: cleanProductTitle,
            description: experience.description || '',
            thumbnail_url: experience.thumbnail_url || '/poli_writing.png',
            billing_type: 'one_time',
            status: desiredProductStatus,
            is_active: desiredProductStatus === 'active',
            metadata: { primary_experience_id: expId },
          },
        ])
        .select()
        .single();

      if (createProdErr || !createdProd) {
        const err: any = new Error(createProdErr?.message || 'Erro ao criar produto comercial no Supabase.');
        err.statusCode = 400;
        throw err;
      }

      const { error: linkErr } = await sb.from('product_experiences').insert([
        {
          product_id: createdProd.id,
          experience_id: expId,
          access_duration_days: input.access_duration_days ? Number(input.access_duration_days) : null,
          access_starts_at: input.access_starts_at || null,
        },
      ]);

      if (linkErr) {
        const err: any = new Error(`Produto criado, mas falha ao vincular experiência: ${linkErr.message}`);
        err.statusCode = 400;
        throw err;
      }

      targetProduct = createdProd;
      createdNewProduct = true;
    }

    const prodStatus = targetProduct.status || (targetProduct.is_active ? 'active' : 'paused');
    const validation = validateOfferConstraints(
      {
        price: input.price,
        promotional_price: input.promotional_price,
        allow_cash_payment: input.allow_cash_payment,
        max_installments: input.max_installments,
        installment_policy: input.installment_policy,
        accepted_payment_methods: input.accepted_payment_methods,
        is_indefinite: input.is_indefinite,
        starts_at: input.starts_at,
        ends_at: input.ends_at,
        status: desiredOfferStatus,
      },
      prodStatus
    );

    if (!validation.valid || !validation.normalized) {
      const err: any = new Error(validation.error || 'Dados da oferta inválidos.');
      err.statusCode = 400;
      throw err;
    }

    const norm = validation.normalized;
    const { data: existingOffers } = await sb
      .from('offers')
      .select('id, is_default')
      .eq('product_id', targetProduct.id);

    const hasExistingDefault = (existingOffers || []).some((o: any) => Boolean(o.is_default));
    const shouldBeDefault = input.is_default !== undefined ? Boolean(input.is_default) : !hasExistingDefault;

    if (shouldBeDefault) {
      await sb
        .from('offers')
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq('product_id', targetProduct.id);
    }

    const offerSlugBase = cleanOfferTitle
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || `oferta-${expId}`;

    const { data: insertedOffer, error: offerErr } = await sb
      .from('offers')
      .insert([
        {
          product_id: targetProduct.id,
          slug: `${offerSlugBase}-${Date.now()}`,
          title: cleanOfferTitle,
          description: (input.description || '').trim(),
          price: norm.price,
          promotional_price: norm.promotional_price,
          currency: 'BRL',
          billing_mode: 'one_time',
          allow_cash_payment: norm.allow_cash_payment,
          max_installments: norm.max_installments,
          installment_policy: norm.installment_policy,
          accepted_payment_methods: norm.accepted_payment_methods,
          is_indefinite: norm.is_indefinite,
          starts_at: norm.starts_at,
          ends_at: norm.ends_at,
          status: norm.status,
          access_duration_days: input.access_duration_days ? Number(input.access_duration_days) : null,
          access_starts_at: input.access_starts_at || null,
          is_default: shouldBeDefault,
          metadata: {},
        },
      ])
      .select()
      .single();

    if (offerErr || !insertedOffer) {
      const err: any = new Error(offerErr?.message || 'Erro ao criar oferta comercial.');
      err.statusCode = 400;
      throw err;
    }

    return { product: targetProduct, offer: insertedOffer, created_new_product: createdNewProduct };
  }

  // Modo offline (sem Supabase)
  let targetProduct =
    input.product_id && !input.create_new_product
      ? SEED_PRODUCTS.find(p => Number(p.id) === Number(input.product_id))
      : !input.create_new_product
      ? SEED_PRODUCTS.find(p => p.experience_ids?.includes(expId))
      : undefined;

  let createdNewProduct = false;
  const nowIso = new Date().toISOString();

  if (!targetProduct) {
    const newProdId = SEED_PRODUCTS.reduce((m, p) => Math.max(m, Number(p.id)), 0) + 1;
    targetProduct = {
      id: newProdId,
      slug: `${baseSlug}-${newProdId}`,
      title: cleanProductTitle,
      description: experience.description || '',
      thumbnail_url: experience.thumbnail_url || '/poli_writing.png',
      price: Number(input.price || 0),
      billing_type: 'one_time',
      status: desiredProductStatus,
      is_active: desiredProductStatus === 'active',
      experience_ids: [expId],
      created_at: nowIso,
      updated_at: nowIso,
    };
    SEED_PRODUCTS.push(targetProduct);
    createdNewProduct = true;
  } else if (!targetProduct.experience_ids.includes(expId)) {
    targetProduct.experience_ids.push(expId);
  }

  const prodStatus = targetProduct.status || (targetProduct.is_active ? 'active' : 'paused');
  const validation = validateOfferConstraints(
    {
      price: input.price,
      promotional_price: input.promotional_price,
      allow_cash_payment: input.allow_cash_payment,
      max_installments: input.max_installments,
      installment_policy: input.installment_policy,
      accepted_payment_methods: input.accepted_payment_methods,
      is_indefinite: input.is_indefinite,
      starts_at: input.starts_at,
      ends_at: input.ends_at,
      status: desiredOfferStatus,
    },
    prodStatus
  );

  if (!validation.valid || !validation.normalized) {
    const err: any = new Error(validation.error || 'Dados da oferta inválidos.');
    err.statusCode = 400;
    throw err;
  }

  const norm = validation.normalized;
  const existingForProd = SEED_OFFERS.filter(o => Number(o.product_id) === Number(targetProduct!.id));
  const shouldBeDefault = input.is_default !== undefined ? Boolean(input.is_default) : !existingForProd.some(o => o.is_default);
  if (shouldBeDefault) {
    existingForProd.forEach(o => {
      o.is_default = false;
    });
  }

  const newOfferId = SEED_OFFERS.reduce((m, o) => Math.max(m, Number(o.id)), 100) + 1;
  const createdOffer: Offer = {
    id: newOfferId,
    product_id: targetProduct.id,
    slug: `oferta-${baseSlug}-${newOfferId}`,
    title: cleanOfferTitle,
    description: (input.description || '').trim(),
    price: norm.price,
    promotional_price: norm.promotional_price,
    currency: 'BRL',
    billing_mode: 'one_time',
    allow_cash_payment: norm.allow_cash_payment,
    max_installments: norm.max_installments,
    installment_policy: norm.installment_policy,
    accepted_payment_methods: norm.accepted_payment_methods,
    starts_at: norm.starts_at,
    ends_at: norm.ends_at,
    is_indefinite: norm.is_indefinite,
    status: norm.status,
    access_duration_days: input.access_duration_days ? Number(input.access_duration_days) : null,
    access_starts_at: input.access_starts_at || null,
    is_default: shouldBeDefault,
    created_at: nowIso,
    updated_at: nowIso,
  };
  SEED_OFFERS.push(createdOffer);

  return { product: targetProduct, offer: createdOffer, created_new_product: createdNewProduct };
}

/**
 * Validação segura de cupom no Backend (memória / fallback)
 */
export function validateCouponDiscount(
  couponCode: string,
  rawAmount: number,
  productId?: number,
  couponOverride?: Coupon | null
): { valid: boolean; discountAmount: number; finalAmount: number; message: string; coupon?: Coupon } {
  const cleanCode = couponCode.trim().toUpperCase();
  const coupon = couponOverride !== undefined
    ? couponOverride
    : SEED_COUPONS.find(c => c.code === cleanCode && c.is_active);

  if (!coupon || !coupon.is_active) {
    return { valid: false, discountAmount: 0, finalAmount: rawAmount, message: 'Cupom inválido ou expirado' };
  }

  const now = new Date();
  if (coupon.valid_from && new Date(coupon.valid_from) > now) {
    return { valid: false, discountAmount: 0, finalAmount: rawAmount, message: 'Este cupom ainda não está vigente' };
  }

  if (coupon.valid_until && new Date(coupon.valid_until) < now) {
    return { valid: false, discountAmount: 0, finalAmount: rawAmount, message: 'Este cupom já expirou' };
  }

  if (coupon.max_uses && Number(coupon.used_count || 0) >= Number(coupon.max_uses)) {
    return { valid: false, discountAmount: 0, finalAmount: rawAmount, message: 'Este cupom atingiu o limite máximo de utilizações' };
  }

  if (coupon.min_order_value && rawAmount < Number(coupon.min_order_value)) {
    return {
      valid: false,
      discountAmount: 0,
      finalAmount: rawAmount,
      message: `Cupom aplicável somente em compras acima de R$ ${Number(coupon.min_order_value).toFixed(2)}`
    };
  }

  if (coupon.applicable_product_ids && coupon.applicable_product_ids.length > 0 && productId) {
    if (!coupon.applicable_product_ids.map(Number).includes(Number(productId))) {
      return { valid: false, discountAmount: 0, finalAmount: rawAmount, message: 'Cupom não aplicável a este produto' };
    }
  }

  let discountAmount = 0;
  if (coupon.discount_type === 'percentage') {
    discountAmount = (rawAmount * Number(coupon.discount_value)) / 100;
  } else {
    discountAmount = Math.min(rawAmount, Number(coupon.discount_value));
  }

  const finalAmount = Math.max(0, rawAmount - discountAmount);

  return {
    valid: true,
    discountAmount: Math.round(discountAmount * 100) / 100,
    finalAmount: Math.round(finalAmount * 100) / 100,
    message: `Desconto de ${coupon.discount_type === 'percentage' ? `${coupon.discount_value}%` : `R$ ${Number(coupon.discount_value).toFixed(2)}`} aplicado com sucesso!`,
    coupon
  };
}

/**
 * Validação segura de cupom consultando public.coupons no Supabase quando disponível.
 */
export async function validateCouponWithDb(
  sb: any,
  couponCode: string,
  rawAmount: number,
  productId?: number
): Promise<{ valid: boolean; discountAmount: number; finalAmount: number; message: string; coupon?: Coupon }> {
  const cleanCode = couponCode.trim().toUpperCase();
  if (!sb) {
    return validateCouponDiscount(cleanCode, rawAmount, productId);
  }

  const { data: dbCoupon, error } = await sb
    .from('coupons')
    .select('*')
    .eq('code', cleanCode)
    .maybeSingle();

  if (error) {
    throw new Error(`Erro ao validar cupom no Supabase: ${error.message}`);
  }

  if (!dbCoupon) {
    return { valid: false, discountAmount: 0, finalAmount: rawAmount, message: 'Cupom inválido ou expirado' };
  }

  return validateCouponDiscount(cleanCode, rawAmount, productId, dbCoupon as Coupon);
}

/**
 * Concessão de Direitos de Acesso baseada estritamente em Pedidos Pagos
 * REGRA: UMA COMPRA = UMA ORIGEM DE DIREITO (Entitlements Independentes)
 * Se a usuária comprar dois produtos que concedem a mesma experiência,
 * cada pedido gera seu próprio access_grant independente.
 */
export async function grantAccessForPaidOrder(
  sb: any,
  order: Order & {
    items?: OrderItem[];
    product_id?: number;
    offer_id?: number | null;
    granted_experiences_snapshot?: Array<{
      experience_id: number;
      access_duration_days?: number | null;
      access_starts_at?: string | null;
    }>;
  }
): Promise<AccessGrant[]> {
  const grantedList: AccessGrant[] = [];
  const targets: Array<{
    experience_id: number;
    access_duration_days: number | null;
    access_starts_at: string | null;
  }> = [];

  if (Array.isArray(order.granted_experiences_snapshot) && order.granted_experiences_snapshot.length > 0) {
    for (const snap of order.granted_experiences_snapshot) {
      if (snap?.experience_id) {
        targets.push({
          experience_id: Number(snap.experience_id),
          access_duration_days: snap.access_duration_days ?? null,
          access_starts_at: snap.access_starts_at ?? null,
        });
      }
    }
  } else if (sb) {
    const productIds = new Set<number>();
    if (order.product_id) productIds.add(Number(order.product_id));
    for (const item of order.items || []) {
      if (item.product_id) productIds.add(Number(item.product_id));
    }

    if (productIds.size > 0) {
      const { data: links, error } = await sb
        .from('product_experiences')
        .select('experience_id, access_duration_days, access_starts_at')
        .in('product_id', Array.from(productIds));

      if (error) {
        throw new Error(`Erro ao consultar experiências do produto no Supabase: ${error.message}`);
      }

      for (const link of links || []) {
        targets.push({
          experience_id: Number(link.experience_id),
          access_duration_days: link.access_duration_days ?? null,
          access_starts_at: link.access_starts_at ?? null,
        });
      }
    }
  } else {
    for (const item of order.items || []) {
      const product = SEED_PRODUCTS.find(p => p.id === item.product_id);
      if (!product) continue;
      for (const expId of product.experience_ids || []) {
        targets.push({ experience_id: Number(expId), access_duration_days: null, access_starts_at: null });
      }
    }
  }

  for (const target of targets) {
    const expId = Number(target.experience_id);
    const now = new Date();
    const startsAt = target.access_starts_at || null;
    const validUntil = target.access_duration_days
      ? new Date(
          Math.max(now.getTime(), startsAt ? new Date(startsAt).getTime() : now.getTime()) +
            Number(target.access_duration_days) * 24 * 3600000
        ).toISOString()
      : null;

    if (sb) {
      const { data: existingDb, error: findErr } = await sb
        .from('access_grants')
        .select('*')
        .eq('user_id', order.user_id)
        .eq('experience_id', expId)
        .eq('origin_type', 'purchase')
        .eq('origin_id', order.id)
        .maybeSingle();

      if (findErr) {
        throw new Error(`Erro ao verificar access_grant existente: ${findErr.message}`);
      }

      if (existingDb) {
        if (existingDb.status !== 'active') {
          const { data: updatedDb, error: updErr } = await sb
            .from('access_grants')
            .update({ status: 'active', updated_at: now.toISOString() })
            .eq('id', existingDb.id)
            .select()
            .single();
          if (updErr) throw new Error(`Erro ao reativar access_grant: ${updErr.message}`);
          grantedList.push(updatedDb);
        } else {
          grantedList.push(existingDb);
        }
        continue;
      }

      const { data: insertedDb, error: insErr } = await sb
        .from('access_grants')
        .insert([{
          user_id: order.user_id,
          experience_id: expId,
          origin_type: 'purchase',
          origin_id: order.id,
          legacy_enrollment_id: null,
          status: 'active',
          starts_at: startsAt,
          valid_until: validUntil,
          metadata: {
            order_id: order.id,
            product_id: order.product_id || null,
            offer_id: order.offer_id || null,
          },
        }])
        .select()
        .single();

      if (insErr) {
        throw new Error(`Erro ao gravar access_grant no Supabase: ${insErr.message}`);
      }
      grantedList.push(insertedDb);
      continue;
    }

    // Modo offline
    const existingGrantSameOrder = IN_MEMORY_ACCESS_GRANTS.find(
      g => g.user_id === order.user_id &&
           g.experience_id === expId &&
           g.origin_type === 'purchase' &&
           g.origin_id === order.id
    );

    if (existingGrantSameOrder) {
      if (existingGrantSameOrder.status !== 'active') {
        existingGrantSameOrder.status = 'active';
        existingGrantSameOrder.updated_at = now.toISOString();
      }
      grantedList.push(existingGrantSameOrder);
      continue;
    }

    const newGrant: AccessGrant = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      user_id: order.user_id,
      experience_id: expId,
      origin_type: 'purchase',
      origin_id: order.id,
      status: 'active',
      starts_at: startsAt,
      valid_until: validUntil,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };

    IN_MEMORY_ACCESS_GRANTS.push(newGrant);
    grantedList.push(newGrant);
  }

  await logAuditEvent(sb, {
    actor: { id: order.user_id, name: 'Motor Comercial', email: 'checkout@polifelicidade.com.br' },
    action: 'ACCESS_GRANTED_ORDER',
    entityType: 'order',
    entityId: order.id,
    details: {
      order_id: order.id,
      total_amount: order.total_amount,
      experiences_granted: grantedList.map(g => g.experience_id)
    }
  });

  return grantedList;
}

/**
 * Concessão Manual de Acesso pela Central Administrativa
 */
export async function grantManualAccess(
  sb: any,
  params: {
    userId: number;
    experienceId: number;
    durationDays?: number | null;
    reason?: string;
    actor: { id: number; name: string; email: string };
  }
): Promise<AccessGrant> {
  const now = new Date();
  const validUntil = params.durationDays
    ? new Date(now.getTime() + params.durationDays * 24 * 3600000).toISOString()
    : null;
  const cleanReason = params.reason || 'Concessão manual via painel administrativo';

  let persistedGrant: AccessGrant;

  if (sb) {
    const { data: existingManual, error: findErr } = await sb
      .from('access_grants')
      .select('*')
      .eq('user_id', params.userId)
      .eq('experience_id', params.experienceId)
      .eq('origin_type', 'manual_grant')
      .eq('status', 'active')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (findErr) {
      throw new Error(`Erro ao verificar concessão manual existente no Supabase: ${findErr.message}`);
    }

    if (existingManual) {
      const { data: updatedGrant, error: updErr } = await sb
        .from('access_grants')
        .update({
          valid_until: validUntil,
          updated_at: now.toISOString(),
          metadata: {
            ...(existingManual.metadata || {}),
            reason: cleanReason,
            granted_by_actor_id: params.actor.id,
          },
        })
        .eq('id', existingManual.id)
        .select()
        .single();

      if (updErr) {
        throw new Error(`Erro ao atualizar concessão manual no Supabase: ${updErr.message}`);
      }
      persistedGrant = updatedGrant;
    } else {
      const { data: insertedGrant, error: insErr } = await sb
        .from('access_grants')
        .insert([{
          user_id: params.userId,
          experience_id: params.experienceId,
          origin_type: 'manual_grant',
          origin_id: null,
          legacy_enrollment_id: null,
          status: 'active',
          starts_at: now.toISOString(),
          valid_until: validUntil,
          metadata: {
            reason: cleanReason,
            granted_by_actor_id: params.actor.id,
          },
        }])
        .select()
        .single();

      if (insErr) {
        throw new Error(`Erro ao persistir concessão manual no Supabase: ${insErr.message}`);
      }
      persistedGrant = insertedGrant;
    }
  } else {
    persistedGrant = {
      id: Date.now(),
      user_id: params.userId,
      experience_id: params.experienceId,
      origin_type: 'manual_grant',
      origin_id: null,
      status: 'active',
      starts_at: now.toISOString(),
      valid_until: validUntil,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };
    IN_MEMORY_ACCESS_GRANTS.push(persistedGrant);
  }

  await logAuditEvent(sb, {
    actor: params.actor,
    action: 'MANUAL_ACCESS_GRANT',
    entityType: 'access_grant',
    entityId: persistedGrant.id,
    details: {
      target_user_id: params.userId,
      experience_id: params.experienceId,
      valid_until: validUntil,
      reason: cleanReason,
    }
  });

  return persistedGrant;
}

/**
 * Revogação de Acesso
 */
export async function revokeAccessGrant(
  sb: any,
  grantId: number,
  actor: { id: number; name: string; email: string },
  reason?: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  const cleanReason = reason || 'Revogação manual administrativa';

  if (sb) {
    const { data: updated, error } = await sb
      .from('access_grants')
      .update({ status: 'revoked', updated_at: nowIso })
      .eq('id', grantId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new Error(`Erro ao revogar access_grant no Supabase: ${error.message}`);
    }
    if (!updated) {
      return false;
    }
  } else {
    const grant = IN_MEMORY_ACCESS_GRANTS.find(g => g.id === grantId);
    if (!grant) return false;
    grant.status = 'revoked';
    grant.updated_at = nowIso;
  }

  const memGrant = IN_MEMORY_ACCESS_GRANTS.find(g => g.id === grantId);
  if (memGrant) {
    memGrant.status = 'revoked';
    memGrant.updated_at = nowIso;
  }

  await logAuditEvent(sb, {
    actor,
    action: 'ACCESS_REVOKE',
    entityType: 'access_grant',
    entityId: grantId,
    details: { grant_id: grantId, reason: cleanReason }
  });

  return true;
}

/**
 * Revogação pontual de direitos vinculados a um pedido estornado.
 * REGRA: Não revoga direitos vindos de outros pedidos ou concessões manuais.
 */
export async function revokeGrantsForOrder(
  sb: any,
  orderId: number,
  actor: { id: number; name: string; email: string },
  reason: string = 'Estorno de pedido'
): Promise<{ revokedCount: number; affectedExperiences: number[] }> {
  const affectedExperiences: number[] = [];
  let revokedCount = 0;
  const nowIso = new Date().toISOString();

  if (sb) {
    const { data: revokedRows, error } = await sb
      .from('access_grants')
      .update({ status: 'revoked', updated_at: nowIso })
      .eq('origin_id', orderId)
      .eq('origin_type', 'purchase')
      .eq('status', 'active')
      .select('id, experience_id');

    if (error) {
      throw new Error(`Erro ao revogar grants do pedido #${orderId} no Supabase: ${error.message}`);
    }

    for (const row of revokedRows || []) {
      revokedCount++;
      const expId = Number(row.experience_id);
      if (!affectedExperiences.includes(expId)) {
        affectedExperiences.push(expId);
      }
    }
  } else {
    for (const grant of IN_MEMORY_ACCESS_GRANTS) {
      if (grant.origin_id === orderId && grant.origin_type === 'purchase' && grant.status === 'active') {
        grant.status = 'revoked';
        grant.updated_at = nowIso;
        revokedCount++;
        if (!affectedExperiences.includes(grant.experience_id)) {
          affectedExperiences.push(grant.experience_id);
        }
      }
    }
  }

  await logAuditEvent(sb, {
    actor,
    action: 'ORDER_GRANTS_REVOKE',
    entityType: 'order',
    entityId: orderId,
    details: {
      order_id: orderId,
      revoked_count: revokedCount,
      affected_experiences: affectedExperiences,
      reason
    }
  });

  return { revokedCount, affectedExperiences };
}

/**
 * Verifica se a usuária possui pelo menos UMA origem válida e ativa que sustenta o acesso à experiência.
 * Quando o Supabase está conectado, public.access_grants é a única fonte de verdade.
 */
export async function checkUserEntitlement(
  sb: any,
  userId: number,
  experienceId: number
): Promise<{ hasValidOrigin: boolean; activeGrants: AccessGrant[]; primaryOrigin?: AccessGrant }> {
  const now = new Date();

  if (sb) {
    try {
      const { data: dbGrants, error } = await sb
        .from('access_grants')
        .select('*')
        .eq('user_id', userId)
        .eq('experience_id', experienceId)
        .eq('status', 'active');

      if (error) {
        console.warn('Erro ao consultar access_grants no Supabase:', error.message);
        return { hasValidOrigin: false, activeGrants: [] };
      }

      const validDbGrants = (dbGrants || []).filter((g: any) => {
        const startsOk = !g.starts_at || new Date(g.starts_at) <= now;
        const expiresOk = !g.valid_until || new Date(g.valid_until) > now;
        return startsOk && expiresOk;
      });

      if (validDbGrants.length > 0) {
        return {
          hasValidOrigin: true,
          activeGrants: validDbGrants,
          primaryOrigin: validDbGrants[0]
        };
      }
      return { hasValidOrigin: false, activeGrants: [] };
    } catch (err) {
      console.warn('Erro ao consultar access_grants no Supabase:', err);
      return { hasValidOrigin: false, activeGrants: [] };
    }
  }

  // Fallback em memória exclusivamente quando o Supabase está offline (sb === null)
  const memoryActiveGrants = IN_MEMORY_ACCESS_GRANTS.filter(
    g => g.user_id === userId &&
         g.experience_id === experienceId &&
         g.status === 'active' &&
         (!g.starts_at || new Date(g.starts_at) <= now) &&
         (!g.valid_until || new Date(g.valid_until) > now)
  );

  if (memoryActiveGrants.length > 0) {
    return {
      hasValidOrigin: true,
      activeGrants: memoryActiveGrants,
      primaryOrigin: memoryActiveGrants[0]
    };
  }

  return {
    hasValidOrigin: false,
    activeGrants: [],
  };
}
