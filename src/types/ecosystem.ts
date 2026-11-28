/**
 * ==============================================================================
 * FASE 0: POLI FELICIDADE EAD - TIPOS DO NOVO DOMÍNIO DO ECOSSISTEMA
 * ==============================================================================
 * Define os contratos TypeScript para o novo ecossistema desacoplado:
 * Identidade, Comercial, Entitlements (Acessos), Experiências, Conteúdos e Progresso.
 */

// 1. IDENTIDADE & PERFIL
export interface UserProfile {
  id: number;
  user_id: number;
  name: string;
  avatar_url?: string;
  bio?: string;
  xp: number;
  level: number;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

// 2. DOMÍNIO COMERCIAL
export type BillingType = 'one_time' | 'subscription';
export type ProductStatus = 'draft' | 'active' | 'paused' | 'archived';
export type OfferStatus = 'draft' | 'active' | 'paused' | 'archived';
export type InstallmentPolicy = 'no_interest' | 'gateway_standard';
export type CommercialPaymentMethod = 'credit_card' | 'pix';

export interface ProductExperience {
  id?: number;
  product_id: number;
  experience_id: number;
  access_duration_days?: number | null;
  access_starts_at?: string | null;
  experience?: Experience;
}

export interface Offer {
  id: number;
  product_id: number;
  slug: string;
  title: string;
  description?: string;
  price: number;
  promotional_price?: number | null;
  currency: string;
  billing_mode: 'one_time';
  allow_cash_payment: boolean;
  max_installments: number;
  installment_policy: InstallmentPolicy;
  accepted_payment_methods: CommercialPaymentMethod[];
  starts_at?: string | null;
  ends_at?: string | null;
  is_indefinite: boolean;
  status: OfferStatus;
  access_duration_days?: number | null;
  access_starts_at?: string | null;
  is_default: boolean;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
  product_title?: string;
  product_status?: ProductStatus;
  experiences?: Experience[];
  orders_count?: number;
  paid_orders_count?: number;
  is_currently_valid?: boolean;
}

export interface Product {
  id: number;
  slug: string;
  title: string;
  description?: string;
  thumbnail_url?: string;
  price: number;
  compare_at_price?: number;
  billing_type: BillingType;
  status?: ProductStatus;
  is_active: boolean;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
  experience_ids?: number[];
  experiences?: Experience[];
  offers?: Offer[];
  default_offer?: Offer | null;
}

export type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded';

export interface Order {
  id: number;
  user_id: number;
  product_id?: number;
  offer_id?: number | null;
  product_title_snapshot?: string;
  offer_title_snapshot?: string;
  status: OrderStatus;
  original_amount?: number;
  subtotal_amount?: number;
  discount_amount?: number;
  total_amount: number;
  currency: string;
  coupon_code?: string | null;
  installments_chosen?: number;
  max_installments_snapshot?: number;
  installment_policy_snapshot?: InstallmentPolicy;
  granted_experiences_snapshot?: Array<{
    experience_id: number;
    title?: string;
    access_duration_days?: number | null;
    access_starts_at?: string | null;
  }>;
  access_conditions_snapshot?: Record<string, any>;
  commercial_snapshot?: Record<string, any>;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
  payment?: Payment | null;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  offer_id?: number | null;
  product_title_snapshot?: string;
  offer_title_snapshot?: string;
  original_price?: number;
  unit_price: number;
  discount_amount?: number;
  quantity: number;
  created_at: string;
  product?: Product;
}

export type PaymentMethod = 'credit_card' | 'pix' | 'bank_slip' | 'mock_checkout';
export type PaymentStatus = 'pending' | 'completed' | 'failed' | 'refunded';

export interface Payment {
  id: number;
  order_id: number;
  provider?: string;
  payment_method: PaymentMethod;
  installments?: number;
  status: PaymentStatus;
  amount: number;
  gateway_transaction_id?: string;
  paid_at?: string;
  created_at: string;
}

// 3. MOTOR DE DIREITOS DE ACESSO (ENTITLEMENTS)
export type AccessOriginType = 'purchase' | 'subscription' | 'free_tier' | 'manual_grant' | 'legacy_enrollment';
export type AccessGrantStatus = 'active' | 'expired' | 'revoked' | 'paused';

export interface AccessGrant {
  id: number;
  user_id: number;
  experience_id: number;
  origin_type: AccessOriginType;
  origin_id?: number | null;
  legacy_enrollment_id?: number | null;
  status: AccessGrantStatus;
  starts_at?: string | null;
  valid_until?: string | null;
  created_at: string;
  updated_at: string;
  experience?: Experience;
  experience_title?: string;
  experience_type?: string;
}

// 4. DOMÍNIO EDUCACIONAL (EXPERIÊNCIAS E CONTEÚDOS ATÔMICOS)
export type ExperienceType = 
  | 'course' 
  | 'journey' 
  | 'immersion' 
  | 'mentorship' 
  | 'retreat' 
  | 'training' 
  | 'program' 
  | 'library';

export type ExperienceAccessLevel = 'public' | 'free_registered' | 'paid' | 'restricted';
export type ExperienceAccessMode = 'free' | 'paid' | 'restricted';
export type ExperienceStatus = 'draft' | 'published' | 'archived';

export interface Experience {
  id: number;
  slug: string;
  title: string;
  description?: string;
  pedagogical_objectives?: string;
  type: ExperienceType;
  thumbnail_url?: string;
  access_mode?: ExperienceAccessMode;
  access_level: ExperienceAccessLevel;
  status: ExperienceStatus;
  price?: number;
  compare_at_price?: number;
  instructor_name?: string;
  duration?: string;
  modules_count?: number;
  contents_count?: number;
  offers?: Offer[];
  default_offer?: Offer | null;
  commercial_status?: 'free' | 'restricted' | 'needs_offer' | 'active';
  has_active_offer?: boolean;
  offers_count?: number;
  active_offers_count?: number;
  linked_products_count?: number;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
  modules?: ExperienceModule[];
  progress_percentage?: number;
  total_contents?: number;
  completed_contents?: number;
  is_enrolled?: boolean;
  grant_status?: AccessGrantStatus;
  valid_until?: string | null;
  origin_type?: AccessOriginType;
}

export interface IntegratedExperiencePayload {
  title: string;
  slug?: string;
  description?: string;
  pedagogical_objectives?: string;
  type: ExperienceType;
  thumbnail_url?: string;
  access_mode: ExperienceAccessMode;
  access_level?: ExperienceAccessLevel;
  status: ExperienceStatus;
  instructor_name?: string;
  duration?: string;
  initial_modules?: Array<{
    title: string;
    description?: string;
    contents?: Array<{
      title: string;
      content_type?: ContentType;
      text_body?: string;
      media_url?: string;
      is_free_preview?: boolean;
    }>;
  }>;
  commercial?: {
    mode: 'new_product' | 'existing_product';
    existing_product_id?: number;
    product_title?: string;
    product_description?: string;
    product_status?: ProductStatus;
    offer_title?: string;
    offer_description?: string;
    offer_status?: OfferStatus;
    price: number;
    promotional_price?: number | null;
    allow_cash_payment: boolean;
    max_installments: number;
    installment_policy: InstallmentPolicy;
    accepted_payment_methods: CommercialPaymentMethod[];
    is_indefinite: boolean;
    starts_at?: string | null;
    ends_at?: string | null;
    access_duration_days?: number | null;
    access_starts_at?: string | null;
    extra_experience_ids?: number[];
  };
}

export interface ExperienceCommercialOverview {
  experience: Experience;
  linked_products: Product[];
  all_products: Product[];
  offers: Offer[];
  has_active_offer: boolean;
  commercial_status: 'free' | 'restricted' | 'needs_offer' | 'active';
  gateway_capabilities: {
    provider: 'rede';
    supported_methods: CommercialPaymentMethod[];
    unsupported_methods: Array<{
      method: string;
      label: string;
      reason: string;
    }>;
  };
}

export interface ExperienceModule {
  id: number;
  experience_id: number;
  title: string;
  description?: string;
  order_index: number;
  status?: 'draft' | 'published';
  drip_days?: number;
  created_at?: string;
  updated_at?: string;
  lessons?: any[];
  contents?: Content[];
}

export type ContentType = 
  | 'video' 
  | 'audio' 
  | 'meditation' 
  | 'practice' 
  | 'text' 
  | 'pdf' 
  | 'live' 
  | 'replay' 
  | 'quiz'
  | 'reflection';

export interface Content {
  id: number;
  title: string;
  description?: string;
  content_type: ContentType;
  media_url?: string;
  media_duration_seconds: number;
  attachment_url?: string;
  text_body?: string;
  is_free_preview: boolean;
  status?: 'draft' | 'published';
  metadata?: Record<string, any>;
  order_index?: number;
  used_in?: {
    experience_id: number;
    experience_title: string;
    module_id: number;
    module_title: string;
  }[];
  created_at?: string;
  updated_at?: string;
}

export interface ModuleContentRelation {
  id: number;
  module_id: number;
  content_id: number;
  order_index: number;
  created_at: string;
}

// 5. PROGRESSO & CERTIFICAÇÃO
export interface ContentProgress {
  id: number;
  user_id: number;
  content_id: number;
  experience_id?: number;
  completed: boolean;
  playback_seconds: number;
  xp_awarded: number;
  completed_at: string;
  created_at: string;
  updated_at: string;
}

export interface Certificate {
  id: number;
  user_id: number;
  experience_id: number;
  certificate_code: string;
  metadata?: Record<string, any>;
  issued_at: string;
  created_at: string;
  experience?: Experience;
}

// 6. CUPONS DE DESCONTO
export type DiscountType = 'percentage' | 'fixed';

export interface Coupon {
  id: number;
  code: string;
  description?: string;
  discount_type: DiscountType;
  discount_value: number;
  min_order_value: number;
  max_uses?: number | null;
  used_count: number;
  valid_from: string;
  valid_until?: string | null;
  is_active: boolean;
  applicable_product_ids?: number[];
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

// 7. AUDITORIA ADMINISTRATIVA
export interface AuditLog {
  id: number;
  actor_id?: number | null;
  actor_name?: string;
  actor_email?: string;
  action: string;
  entity_type: string;
  entity_id?: string;
  details?: Record<string, any>;
  ip_address?: string;
  created_at: string;
}

// 8. CONFIGURAÇÕES DE GATEWAY DE PAGAMENTO (REDE)
export interface PaymentGatewayConfig {
  id: number;
  provider: 'rede';
  environment: 'sandbox' | 'production';
  merchant_id?: string;
  client_id?: string;
  client_secret_configured: boolean;
  is_active: boolean;
  settings?: Record<string, any>;
  last_tested_at?: string | null;
  last_test_status?: 'success' | 'error' | null;
  last_test_message?: string | null;
  created_at: string;
  updated_at: string;
}

// 9. MÉTRICAS DA CENTRAL ADMINISTRATIVA
export interface AdminOverviewStats {
  totalRevenue: number;
  totalSales: number;
  averageTicket: number;
  totalStudents: number;
  activeAccessGrants: number;
  publishedExperiences: number;
  publishedProducts: number;
  totalContents: number;
  issuedCertificates: number;
  pendingQuestions: number;
  conversionRate: number;
  recentOrders: Order[];
  recentAccessGrants: AccessGrant[];
  recentAuditLogs: AuditLog[];
}

