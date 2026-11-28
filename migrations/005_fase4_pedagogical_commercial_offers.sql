-- ==============================================================================
-- FASE 4: POLI FELICIDADE EAD — MIGRATION FINAL CONSOLIDADA (ADITIVA E IDEMPOTENTE)
-- Arquivo: 005_final.sql
-- ==============================================================================
-- ESCOPO E GARANTIAS:
--   1. Pré-validação explícita via information_schema das tabelas e colunas legadas
--      (users, courses, modules, lessons, enrollments, lesson_progress, transactions)
--      antes de executar qualquer ALTER ou INSERT.
--   2. Criação não-destrutiva das 17 tabelas oficiais do ecossistema:
--      experiences (SEM preço), modules (evolução aditiva), contents, module_contents,
--      products, product_experiences, offers, orders (com snapshot imutável),
--      order_items (com snapshot imutável), payments, access_grants, coupons,
--      profiles, content_progress, certificates, audit_logs, payment_gateway_configs.
--   3. Estratégia explícita de segurança (RLS + REVOKE/GRANT) em TODAS as 17 tabelas:
--      acesso direto negado a PUBLIC/anon/authenticated; acesso operacional restrito
--      ao backend autenticado via service_role.
--   4. Preservação integral dos acessos legados (enrollments -> access_grants) com
--      origin_type = 'legacy_enrollment', coluna dedicada legacy_enrollment_id (UNIQUE)
--      e origin_id = NULL (ZERO colisão com estornos de orders).
--   5. Proteção baseada na identificação real de registros de teste (sem hardcode
--      por ID): experiências legítimas como "Imersão: As 6 Necessidades Humanas"
--      (ID 8) preservam seu status original de publicação; registros identificados
--      como teste técnico são mantidos como 'draft' e nunca auto-publicados.
--   6. NÃO cria produtos ou ofertas automaticamente para experiências legadas.
--   7. Funções transacionais endurecidas com SECURITY DEFINER, SET search_path = '',
--      objetos totalmente qualificados e EXECUTE restrito a service_role:
--        - public.create_experience_integrated(JSONB)
--        - public.confirm_order_payment(JSONB)
--        - public.refund_order_payment(JSONB)
--   8. Consistência financeira e imutabilidade comercial em nível de banco:
--        - Bloqueio de oferta ativa vinculada a produto inativo (INSERT/UPDATE).
--        - Bloqueio de transição de pedido para 'paid' sem pagamento 'completed'
--          com valor igual a orders.total_amount.
--        - Bloqueio de pagamento 'completed' com valor divergente, para pedido
--          inválido ('paid', 'cancelled', 'refunded') ou em duplicidade.
--        - Índice único parcial uq_payments_one_completed_per_order garantindo no
--          máximo 1 pagamento concluído por pedido.
--        - Imutabilidade comercial integral em orders, order_items e payments após
--          conclusão/estorno, preservando transições legítimas e estornos.
--        - Bloqueio de concessão free_tier em experiências pagas ou restritas.
--   9. Validação estrita de accepted_payment_methods e extra_experience_ids em
--      create_experience_integrated usando jsonb_array_elements + jsonb_typeof.
--  10. 100% idempotente e atômica (BEGIN ... COMMIT).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 0. PRÉ-VALIDAÇÃO DO SCHEMA LEGADO REAL VIA information_schema
--    Falha imediatamente (com ROLLBACK total) se qualquer coluna esperada faltar.
-- ==============================================================================
DO $$
DECLARE
  v_req RECORD;
  v_actual_type TEXT;
BEGIN
  FOR v_req IN
    SELECT * FROM (VALUES
      ('users',           'id',             'bigint'),
      ('users',           'name',           'text'),
      ('users',           'email',          'text'),
      ('users',           'role',           'text'),
      ('users',           'created_at',     'timestamp with time zone'),
      ('courses',         'id',             'bigint'),
      ('courses',         'title',          'text'),
      ('courses',         'description',    'text'),
      ('courses',         'thumbnail',      'text'),
      ('courses',         'price',          'numeric'),
      ('courses',         'created_at',     'timestamp with time zone'),
      ('modules',         'id',             'bigint'),
      ('modules',         'course_id',      'bigint'),
      ('modules',         'title',          'text'),
      ('modules',         'order_index',    'integer'),
      ('modules',         'created_at',     'timestamp with time zone'),
      ('lessons',         'id',             'bigint'),
      ('lessons',         'module_id',      'bigint'),
      ('lessons',         'title',          'text'),
      ('lessons',         'content',        'text'),
      ('lessons',         'video_url',      'text'),
      ('lessons',         'attachment_url', 'text'),
      ('lessons',         'order_index',    'integer'),
      ('lessons',         'created_at',     'timestamp with time zone'),
      ('enrollments',     'id',             'bigint'),
      ('enrollments',     'user_id',        'bigint'),
      ('enrollments',     'course_id',      'bigint'),
      ('enrollments',     'status',         'text'),
      ('enrollments',     'price_paid',     'numeric'),
      ('enrollments',     'created_at',     'timestamp with time zone'),
      ('lesson_progress', 'id',             'bigint'),
      ('lesson_progress', 'user_id',        'bigint'),
      ('lesson_progress', 'lesson_id',      'bigint'),
      ('lesson_progress', 'completed',      'boolean'),
      ('lesson_progress', 'completed_at',   'timestamp with time zone'),
      ('transactions',    'id',             'bigint'),
      ('transactions',    'user_id',        'bigint'),
      ('transactions',    'course_id',      'bigint'),
      ('transactions',    'amount',         'numeric'),
      ('transactions',    'payment_method', 'text'),
      ('transactions',    'status',         'text'),
      ('transactions',    'created_at',     'timestamp with time zone')
    ) AS t(tbl, col, expected_type)
  LOOP
    SELECT c.data_type
      INTO v_actual_type
      FROM information_schema.columns c
     WHERE c.table_schema = 'public'
       AND c.table_name = v_req.tbl
       AND c.column_name = v_req.col;

    IF v_actual_type IS NULL THEN
      RAISE EXCEPTION 'Pré-validação falhou: coluna legada public.%.% não encontrada em information_schema.', v_req.tbl, v_req.col;
    END IF;

    IF v_actual_type <> v_req.expected_type THEN
      RAISE EXCEPTION 'Pré-validação falhou: public.%.% tem tipo "%", esperado "%".', v_req.tbl, v_req.col, v_actual_type, v_req.expected_type;
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 1. IDENTIDADE E PERFIL
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT,
  avatar_url TEXT,
  bio TEXT,
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_profiles_user_id UNIQUE (user_id)
);

-- ==============================================================================
-- 2. DOMÍNIO PEDAGÓGICO (EXPERIENCES SEM PREÇO, MODULES, CONTENTS, MODULE_CONTENTS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.experiences (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  slug TEXT NOT NULL CONSTRAINT uq_experiences_slug UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  pedagogical_objectives TEXT,
  type TEXT NOT NULL
    CONSTRAINT chk_experiences_type
    CHECK(type IN ('course', 'journey', 'immersion', 'mentorship', 'retreat', 'training', 'program', 'library'))
    DEFAULT 'journey',
  thumbnail_url TEXT,
  access_mode TEXT NOT NULL
    CONSTRAINT chk_experiences_access_mode
    CHECK(access_mode IN ('free', 'paid', 'restricted'))
    DEFAULT 'paid',
  access_level TEXT NOT NULL
    CONSTRAINT chk_experiences_access_level
    CHECK(access_level IN ('public', 'free_registered', 'paid', 'restricted'))
    DEFAULT 'paid',
  status TEXT NOT NULL
    CONSTRAINT chk_experiences_status
    CHECK(status IN ('draft', 'published', 'archived'))
    DEFAULT 'draft',
  instructor_name TEXT DEFAULT 'Poli Felicidade',
  duration TEXT DEFAULT '4 Semanas',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS pedagogical_objectives TEXT;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS access_mode TEXT NOT NULL DEFAULT 'paid';
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS instructor_name TEXT DEFAULT 'Poli Felicidade';
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS duration TEXT DEFAULT '4 Semanas';

-- Evolução aditiva e não-destrutiva da tabela legada public.modules
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS experience_id BIGINT REFERENCES public.experiences(id) ON DELETE CASCADE;
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS drip_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.modules ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.modules ALTER COLUMN order_index SET DEFAULT 1;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'modules'
       AND column_name = 'course_id'
       AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.modules ALTER COLUMN course_id DROP NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_modules_status'
  ) THEN
    ALTER TABLE public.modules
      ADD CONSTRAINT chk_modules_status
      CHECK (status IN ('draft', 'published', 'archived'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_modules_drip_days'
  ) THEN
    ALTER TABLE public.modules
      ADD CONSTRAINT chk_modules_drip_days
      CHECK (drip_days >= 0);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.contents (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  content_type TEXT NOT NULL
    CONSTRAINT chk_contents_type
    CHECK(content_type IN ('video', 'audio', 'meditation', 'practice', 'text', 'pdf', 'live', 'replay', 'quiz', 'reflection'))
    DEFAULT 'video',
  media_url TEXT,
  video_url TEXT,
  media_duration_seconds INTEGER NOT NULL DEFAULT 0
    CONSTRAINT chk_contents_media_duration CHECK (media_duration_seconds >= 0),
  attachment_url TEXT,
  text_body TEXT,
  is_free_preview BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL
    CONSTRAINT chk_contents_status
    CHECK(status IN ('draft', 'published', 'archived'))
    DEFAULT 'published',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.module_contents (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  module_id BIGINT NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
  content_id BIGINT NOT NULL REFERENCES public.contents(id) ON DELETE RESTRICT,
  order_index INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_module_contents_pair UNIQUE(module_id, content_id)
);

-- ==============================================================================
-- 3. DOMÍNIO COMERCIAL (PRODUCTS, PRODUCT_EXPERIENCES, OFFERS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.products (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  slug TEXT NOT NULL CONSTRAINT uq_products_slug UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  thumbnail_url TEXT,
  billing_type TEXT NOT NULL
    CONSTRAINT chk_products_billing_type
    CHECK(billing_type IN ('one_time'))
    DEFAULT 'one_time',
  status TEXT NOT NULL
    CONSTRAINT chk_products_status
    CHECK(status IN ('draft', 'active', 'paused', 'archived'))
    DEFAULT 'draft',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_products_status_active_sync CHECK (is_active = (status = 'active'))
);

-- Caso public.products preexista sem a coluna status (schema antigo), adiciona e sincroniza com is_active
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'products'
       AND column_name = 'status'
  ) THEN
    ALTER TABLE public.products ADD COLUMN status TEXT NOT NULL DEFAULT 'draft';
    UPDATE public.products
       SET status = CASE WHEN is_active IS TRUE THEN 'active' ELSE 'paused' END;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.product_experiences (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  experience_id BIGINT NOT NULL REFERENCES public.experiences(id) ON DELETE RESTRICT,
  access_duration_days INTEGER
    CONSTRAINT chk_product_experiences_duration_days CHECK(access_duration_days IS NULL OR access_duration_days > 0),
  access_starts_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_experiences_pair UNIQUE(product_id, experience_id)
);

ALTER TABLE public.product_experiences ADD COLUMN IF NOT EXISTS access_starts_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.offers (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  slug TEXT NOT NULL CONSTRAINT uq_offers_slug UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  price DECIMAL(10,2) NOT NULL CONSTRAINT chk_offers_price CHECK(price > 0),
  promotional_price DECIMAL(10,2)
    CONSTRAINT chk_offers_promotional_price CHECK(promotional_price IS NULL OR (promotional_price >= 0 AND promotional_price < price)),
  currency TEXT NOT NULL DEFAULT 'BRL',
  billing_mode TEXT NOT NULL
    CONSTRAINT chk_offers_billing_mode
    CHECK(billing_mode IN ('one_time'))
    DEFAULT 'one_time',
  allow_cash_payment BOOLEAN NOT NULL DEFAULT TRUE,
  max_installments INTEGER NOT NULL DEFAULT 1
    CONSTRAINT chk_offers_max_installments CHECK(max_installments >= 1 AND max_installments <= 12),
  installment_policy TEXT NOT NULL
    CONSTRAINT chk_offers_installment_policy
    CHECK(installment_policy IN ('no_interest', 'gateway_standard'))
    DEFAULT 'no_interest',
  accepted_payment_methods JSONB NOT NULL DEFAULT '["credit_card"]'::jsonb,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  is_indefinite BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL
    CONSTRAINT chk_offers_status
    CHECK(status IN ('draft', 'active', 'paused', 'archived'))
    DEFAULT 'draft',
  access_duration_days INTEGER
    CONSTRAINT chk_offers_access_duration_days CHECK(access_duration_days IS NULL OR access_duration_days > 0),
  access_starts_at TIMESTAMPTZ,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_offers_dates CHECK(ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  CONSTRAINT chk_offers_indefinite_window CHECK(is_indefinite = TRUE OR starts_at IS NOT NULL OR ends_at IS NOT NULL),
  CONSTRAINT chk_offers_cash_or_installments CHECK(allow_cash_payment = TRUE OR max_installments >= 2),
  CONSTRAINT chk_offers_payment_methods CHECK(jsonb_typeof(accepted_payment_methods) = 'array' AND jsonb_array_length(accepted_payment_methods) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_one_default_per_product
  ON public.offers(product_id)
  WHERE is_default = TRUE;

-- ==============================================================================
-- 4. PEDIDOS (COM SNAPSHOT COMERCIAL COMPLETO E IMUTÁVEL), PAGAMENTOS, ACCESS GRANTS E CUPONS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.orders (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  product_id BIGINT REFERENCES public.products(id) ON DELETE RESTRICT,
  offer_id BIGINT REFERENCES public.offers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL
    CONSTRAINT chk_orders_status
    CHECK(status IN ('pending', 'paid', 'cancelled', 'refunded'))
    DEFAULT 'pending',
  product_title_snapshot TEXT NOT NULL DEFAULT '',
  offer_title_snapshot TEXT,
  original_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_orders_original_amount CHECK(original_amount >= 0),
  subtotal_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_orders_subtotal_amount CHECK(subtotal_amount >= 0),
  discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_orders_discount_amount CHECK(discount_amount >= 0),
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_orders_total_amount CHECK(total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  coupon_code TEXT,
  installments_chosen INTEGER NOT NULL DEFAULT 1
    CONSTRAINT chk_orders_installments_chosen CHECK(installments_chosen >= 1 AND installments_chosen <= 12),
  max_installments_snapshot INTEGER NOT NULL DEFAULT 1
    CONSTRAINT chk_orders_max_installments_snapshot CHECK(max_installments_snapshot >= 1 AND max_installments_snapshot <= 12),
  installment_policy_snapshot TEXT,
  granted_experiences_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  access_conditions_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  commercial_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS product_id BIGINT REFERENCES public.products(id) ON DELETE RESTRICT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS offer_id BIGINT REFERENCES public.offers(id) ON DELETE RESTRICT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS product_title_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS offer_title_snapshot TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS original_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS subtotal_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS coupon_code TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS installments_chosen INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS max_installments_snapshot INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS installment_policy_snapshot TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS granted_experiences_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS access_conditions_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS commercial_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.order_items (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  offer_id BIGINT REFERENCES public.offers(id) ON DELETE RESTRICT,
  product_title_snapshot TEXT NOT NULL DEFAULT '',
  offer_title_snapshot TEXT,
  original_price DECIMAL(10,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_order_items_original_price CHECK(original_price >= 0),
  unit_price DECIMAL(10,2) NOT NULL
    CONSTRAINT chk_order_items_unit_price CHECK(unit_price >= 0),
  discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00
    CONSTRAINT chk_order_items_discount_amount CHECK(discount_amount >= 0),
  quantity INTEGER NOT NULL DEFAULT 1
    CONSTRAINT chk_order_items_quantity CHECK(quantity >= 1),
  installment_terms_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  granted_experiences_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  access_conditions_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  item_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS offer_id BIGINT REFERENCES public.offers(id) ON DELETE RESTRICT;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS product_title_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS offer_title_snapshot TEXT;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS original_price DECIMAL(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS installment_terms_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS granted_experiences_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS access_conditions_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS item_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.payments (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'rede',
  payment_method TEXT NOT NULL
    CONSTRAINT chk_payments_method
    CHECK(payment_method IN ('credit_card', 'pix', 'bank_slip', 'mock_checkout'))
    DEFAULT 'credit_card',
  installments INTEGER NOT NULL DEFAULT 1
    CONSTRAINT chk_payments_installments CHECK(installments >= 1 AND installments <= 12),
  status TEXT NOT NULL
    CONSTRAINT chk_payments_status
    CHECK(status IN ('pending', 'completed', 'failed', 'refunded'))
    DEFAULT 'pending',
  amount DECIMAL(10,2) NOT NULL
    CONSTRAINT chk_payments_amount CHECK(amount >= 0),
  gateway_transaction_id TEXT,
  gateway_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  paid_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'rede';
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS installments INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS gateway_response JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

-- Verifica ausência de duplicidades antes de criar os índices únicos de pagamentos
DO $$
DECLARE
  v_dup_order_id BIGINT;
  v_dup_tx TEXT;
BEGIN
  SELECT p.order_id
    INTO v_dup_order_id
    FROM public.payments p
   WHERE p.status = 'completed'
   GROUP BY p.order_id
  HAVING COUNT(*) > 1
   LIMIT 1;

  IF v_dup_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'Inconsistência preexistente em public.payments: pedido #% possui múltiplos pagamentos com status "completed". Reconcilie antes de prosseguir.', v_dup_order_id;
  END IF;

  SELECT p.gateway_transaction_id
    INTO v_dup_tx
    FROM public.payments p
   WHERE p.gateway_transaction_id IS NOT NULL
     AND p.status IN ('completed', 'refunded')
   GROUP BY p.provider, p.gateway_transaction_id
  HAVING COUNT(*) > 1
   LIMIT 1;

  IF v_dup_tx IS NOT NULL THEN
    RAISE EXCEPTION 'Inconsistência preexistente em public.payments: gateway_transaction_id "%" duplicado em pagamentos concluídos/estornados.', v_dup_tx;
  END IF;
END $$;

-- Garante no máximo 1 pagamento concluído por pedido (bloqueio estrutural contra duplicidade)
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_completed_per_order
  ON public.payments(order_id)
  WHERE status = 'completed';

-- Garante unicidade de transação de gateway em pagamentos confirmados/estornados
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_gateway_tx
  ON public.payments(provider, gateway_transaction_id)
  WHERE gateway_transaction_id IS NOT NULL AND status IN ('completed', 'refunded');

-- Access Grants com separação explícita de origens:
--   * purchase          -> origin_id = orders.id (revogável isoladamente em caso de estorno)
--   * legacy_enrollment -> legacy_enrollment_id = enrollments.id e origin_id = NULL
--   * free_tier         -> inscrição gratuita
--   * manual_grant      -> concessão manual administrativa
--   * subscription      -> reservado para uso futuro
CREATE TABLE IF NOT EXISTS public.access_grants (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  experience_id BIGINT NOT NULL REFERENCES public.experiences(id) ON DELETE RESTRICT,
  origin_type TEXT NOT NULL
    CONSTRAINT chk_access_grants_origin_type
    CHECK(origin_type IN ('purchase', 'subscription', 'free_tier', 'manual_grant', 'legacy_enrollment'))
    DEFAULT 'purchase',
  origin_id BIGINT,
  legacy_enrollment_id BIGINT REFERENCES public.enrollments(id) ON DELETE RESTRICT,
  status TEXT NOT NULL
    CONSTRAINT chk_access_grants_status
    CHECK(status IN ('active', 'expired', 'revoked', 'paused'))
    DEFAULT 'active',
  starts_at TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_access_grants_legacy_isolation CHECK (
    (origin_type = 'legacy_enrollment' AND legacy_enrollment_id IS NOT NULL AND origin_id IS NULL)
    OR (origin_type <> 'legacy_enrollment' AND legacy_enrollment_id IS NULL)
  )
);

ALTER TABLE public.access_grants ADD COLUMN IF NOT EXISTS legacy_enrollment_id BIGINT REFERENCES public.enrollments(id) ON DELETE RESTRICT;
ALTER TABLE public.access_grants ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
ALTER TABLE public.access_grants ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_access_grants_origin_id
  ON public.access_grants(user_id, experience_id, origin_type, origin_id)
  WHERE origin_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_access_grants_legacy_enrollment_id
  ON public.access_grants(legacy_enrollment_id)
  WHERE legacy_enrollment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_access_grants_free_tier
  ON public.access_grants(user_id, experience_id)
  WHERE origin_type = 'free_tier';

CREATE TABLE IF NOT EXISTS public.coupons (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  code TEXT NOT NULL CONSTRAINT uq_coupons_code UNIQUE,
  description TEXT,
  discount_type TEXT NOT NULL
    CONSTRAINT chk_coupons_discount_type CHECK(discount_type IN ('percentage', 'fixed'))
    DEFAULT 'percentage',
  discount_value DECIMAL(10,2) NOT NULL
    CONSTRAINT chk_coupons_discount_value CHECK(discount_value > 0),
  min_order_value DECIMAL(10,2) DEFAULT 0.00
    CONSTRAINT chk_coupons_min_order_value CHECK(min_order_value >= 0),
  max_uses INTEGER DEFAULT NULL
    CONSTRAINT chk_coupons_max_uses CHECK(max_uses IS NULL OR max_uses > 0),
  used_count INTEGER NOT NULL DEFAULT 0
    CONSTRAINT chk_coupons_used_count CHECK(used_count >= 0),
  valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  valid_until TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  applicable_product_ids JSONB DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.content_progress (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content_id BIGINT NOT NULL REFERENCES public.contents(id) ON DELETE CASCADE,
  experience_id BIGINT REFERENCES public.experiences(id) ON DELETE CASCADE,
  completed BOOLEAN NOT NULL DEFAULT TRUE,
  playback_seconds INTEGER NOT NULL DEFAULT 0
    CONSTRAINT chk_content_progress_playback_seconds CHECK(playback_seconds >= 0),
  xp_awarded INTEGER NOT NULL DEFAULT 50
    CONSTRAINT chk_content_progress_xp_awarded CHECK(xp_awarded >= 0),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  v_con RECORD;
  v_def_norm TEXT;
BEGIN
  FOR v_con IN
    SELECT c.oid,
           c.conname,
           pg_catalog.pg_get_constraintdef(c.oid, true) AS condef
      FROM pg_catalog.pg_constraint c
     WHERE c.conrelid = 'public.content_progress'::regclass
       AND c.contype = 'u'
  LOOP
    v_def_norm := pg_catalog.regexp_replace(pg_catalog.lower(v_con.condef), '\s+', ' ', 'g');
    IF v_con.conname = 'content_progress_user_id_content_id_experience_id_key'
       AND v_def_norm = 'unique (user_id, content_id, experience_id)' THEN
      ALTER TABLE public.content_progress
        DROP CONSTRAINT content_progress_user_id_content_id_experience_id_key;
    ELSIF v_def_norm = 'unique (user_id, content_id, experience_id)' THEN
      RAISE EXCEPTION 'Constraint UNIQUE legada com nome não esperado em public.content_progress (%: "%"). Avalie manualmente antes de prosseguir.', v_con.conname, v_con.condef;
    END IF;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_content_progress_with_experience
  ON public.content_progress(user_id, content_id, experience_id)
  WHERE experience_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_content_progress_without_experience
  ON public.content_progress(user_id, content_id)
  WHERE experience_id IS NULL;

CREATE TABLE IF NOT EXISTS public.certificates (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  experience_id BIGINT NOT NULL REFERENCES public.experiences(id) ON DELETE RESTRICT,
  certificate_code TEXT NOT NULL CONSTRAINT uq_certificates_code UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_certificates_user_experience UNIQUE(user_id, experience_id)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  actor_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  actor_name TEXT,
  actor_email TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payment_gateway_configs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'rede' CONSTRAINT uq_payment_gateway_provider UNIQUE,
  environment TEXT NOT NULL
    CONSTRAINT chk_payment_gateway_environment CHECK(environment IN ('sandbox', 'production'))
    DEFAULT 'sandbox',
  merchant_id TEXT,
  client_id TEXT,
  client_secret_configured BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT,
  last_test_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- 4B. VALIDAÇÃO ESTRUTURAL EXPLÍCITA DAS 17 TABELAS, CONSTRAINTS E ÍNDICES
-- ==============================================================================
DO $$
DECLARE
  v_req RECORD;
  v_actual_type TEXT;
  v_con RECORD;
  v_expected_def TEXT;
  v_expected_def_pretty TEXT;
  v_actual_def TEXT;
  v_actual_def_pretty TEXT;
  v_match_oid OID;
  v_fk RECORD;
  v_fk_actual RECORD;
  v_unexpected RECORD;
  v_idx RECORD;
  v_idx_rec RECORD;
BEGIN
  -- 4B.1 Separação pedagógico vs comercial: public.experiences não pode possuir coluna price
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'experiences'
       AND column_name = 'price'
  ) THEN
    RAISE EXCEPTION 'Validação estrutural falhou: public.experiences preexistente contém coluna "price", incompatível com a arquitetura da Fase 4.';
  END IF;

  -- 4B.2 Verificação explícita de colunas e data_type esperados nas 17 tabelas do ecossistema
  FOR v_req IN
    SELECT * FROM (VALUES
      ('profiles',                'user_id',                      'bigint'),
      ('profiles',                'xp',                           'integer'),
      ('experiences',             'id',                           'bigint'),
      ('experiences',             'slug',                         'text'),
      ('experiences',             'type',                         'text'),
      ('experiences',             'access_mode',                  'text'),
      ('experiences',             'access_level',                 'text'),
      ('experiences',             'status',                       'text'),
      ('experiences',             'metadata',                     'jsonb'),
      ('modules',                 'id',                           'bigint'),
      ('modules',                 'experience_id',                'bigint'),
      ('modules',                 'status',                       'text'),
      ('modules',                 'drip_days',                    'integer'),
      ('contents',                'id',                           'bigint'),
      ('contents',                'content_type',                 'text'),
      ('contents',                'media_duration_seconds',       'integer'),
      ('contents',                'status',                       'text'),
      ('module_contents',         'module_id',                    'bigint'),
      ('module_contents',         'content_id',                   'bigint'),
      ('products',                'id',                           'bigint'),
      ('products',                'slug',                         'text'),
      ('products',                'billing_type',                 'text'),
      ('products',                'status',                       'text'),
      ('products',                'is_active',                    'boolean'),
      ('product_experiences',     'product_id',                   'bigint'),
      ('product_experiences',     'experience_id',                'bigint'),
      ('product_experiences',     'access_duration_days',         'integer'),
      ('offers',                  'product_id',                   'bigint'),
      ('offers',                  'slug',                         'text'),
      ('offers',                  'price',                        'numeric'),
      ('offers',                  'promotional_price',            'numeric'),
      ('offers',                  'billing_mode',                 'text'),
      ('offers',                  'allow_cash_payment',           'boolean'),
      ('offers',                  'max_installments',             'integer'),
      ('offers',                  'installment_policy',           'text'),
      ('offers',                  'accepted_payment_methods',     'jsonb'),
      ('offers',                  'starts_at',                    'timestamp with time zone'),
      ('offers',                  'ends_at',                      'timestamp with time zone'),
      ('offers',                  'is_indefinite',                'boolean'),
      ('offers',                  'status',                       'text'),
      ('offers',                  'access_duration_days',         'integer'),
      ('offers',                  'is_default',                   'boolean'),
      ('orders',                  'id',                           'bigint'),
      ('orders',                  'user_id',                      'bigint'),
      ('orders',                  'product_id',                   'bigint'),
      ('orders',                  'offer_id',                     'bigint'),
      ('orders',                  'status',                       'text'),
      ('orders',                  'product_title_snapshot',       'text'),
      ('orders',                  'original_amount',              'numeric'),
      ('orders',                  'subtotal_amount',              'numeric'),
      ('orders',                  'discount_amount',              'numeric'),
      ('orders',                  'total_amount',                 'numeric'),
      ('orders',                  'installments_chosen',          'integer'),
      ('orders',                  'max_installments_snapshot',    'integer'),
      ('orders',                  'granted_experiences_snapshot', 'jsonb'),
      ('orders',                  'commercial_snapshot',          'jsonb'),
      ('order_items',             'order_id',                     'bigint'),
      ('order_items',             'product_id',                   'bigint'),
      ('order_items',             'offer_id',                     'bigint'),
      ('order_items',             'original_price',               'numeric'),
      ('order_items',             'unit_price',                   'numeric'),
      ('order_items',             'discount_amount',              'numeric'),
      ('order_items',             'quantity',                     'integer'),
      ('order_items',             'item_snapshot',                'jsonb'),
      ('payments',                'order_id',                     'bigint'),
      ('payments',                'payment_method',               'text'),
      ('payments',                'installments',                 'integer'),
      ('payments',                'status',                       'text'),
      ('payments',                'amount',                       'numeric'),
      ('access_grants',           'user_id',                      'bigint'),
      ('access_grants',           'experience_id',                'bigint'),
      ('access_grants',           'origin_type',                  'text'),
      ('access_grants',           'origin_id',                    'bigint'),
      ('access_grants',           'legacy_enrollment_id',         'bigint'),
      ('access_grants',           'status',                       'text'),
      ('coupons',                 'code',                         'text'),
      ('coupons',                 'discount_type',                'text'),
      ('coupons',                 'discount_value',               'numeric'),
      ('coupons',                 'min_order_value',              'numeric'),
      ('coupons',                 'max_uses',                     'integer'),
      ('coupons',                 'used_count',                   'integer'),
      ('content_progress',        'user_id',                      'bigint'),
      ('content_progress',        'content_id',                   'bigint'),
      ('content_progress',        'experience_id',                'bigint'),
      ('content_progress',        'playback_seconds',             'integer'),
      ('content_progress',        'xp_awarded',                   'integer'),
      ('certificates',            'user_id',                      'bigint'),
      ('certificates',            'experience_id',                'bigint'),
      ('certificates',            'certificate_code',             'text'),
      ('audit_logs',              'action',                       'text'),
      ('payment_gateway_configs', 'provider',                     'text'),
      ('payment_gateway_configs', 'environment',                  'text')
    ) AS t(tbl, col, expected_type)
  LOOP
    SELECT c.data_type
      INTO v_actual_type
      FROM information_schema.columns c
     WHERE c.table_schema = 'public'
       AND c.table_name = v_req.tbl
       AND c.column_name = v_req.col;

    IF v_actual_type IS NULL THEN
      RAISE EXCEPTION 'Validação estrutural falhou: coluna esperada public.%.% ausente (tabela preexistente divergente).', v_req.tbl, v_req.col;
    END IF;

    IF v_actual_type <> v_req.expected_type THEN
      RAISE EXCEPTION 'Validação estrutural falhou: public.%.% tem tipo "%", esperado "%".', v_req.tbl, v_req.col, v_actual_type, v_req.expected_type;
    END IF;
  END LOOP;

  -- 4B.3 Reconciliação segura e comparação real de cada constraint crítica (CHECK e UNIQUE)
  FOR v_con IN
    SELECT * FROM (VALUES
      ('profiles',                'uq_profiles_user_id',                     'u', 'UNIQUE (user_id)'),
      ('experiences',             'uq_experiences_slug',                     'u', 'UNIQUE (slug)'),
      ('experiences',             'chk_experiences_type',                    'c', 'CHECK (type IN (''course'', ''journey'', ''immersion'', ''mentorship'', ''retreat'', ''training'', ''program'', ''library''))'),
      ('experiences',             'chk_experiences_access_mode',             'c', 'CHECK (access_mode IN (''free'', ''paid'', ''restricted''))'),
      ('experiences',             'chk_experiences_access_level',            'c', 'CHECK (access_level IN (''public'', ''free_registered'', ''paid'', ''restricted''))'),
      ('experiences',             'chk_experiences_status',                  'c', 'CHECK (status IN (''draft'', ''published'', ''archived''))'),
      ('modules',                 'chk_modules_status',                      'c', 'CHECK (status IN (''draft'', ''published'', ''archived''))'),
      ('modules',                 'chk_modules_drip_days',                   'c', 'CHECK (drip_days >= 0)'),
      ('contents',                'chk_contents_type',                       'c', 'CHECK (content_type IN (''video'', ''audio'', ''meditation'', ''practice'', ''text'', ''pdf'', ''live'', ''replay'', ''quiz'', ''reflection''))'),
      ('contents',                'chk_contents_media_duration',             'c', 'CHECK (media_duration_seconds >= 0)'),
      ('contents',                'chk_contents_status',                     'c', 'CHECK (status IN (''draft'', ''published'', ''archived''))'),
      ('module_contents',         'uq_module_contents_pair',                 'u', 'UNIQUE (module_id, content_id)'),
      ('products',                'uq_products_slug',                        'u', 'UNIQUE (slug)'),
      ('products',                'chk_products_billing_type',               'c', 'CHECK (billing_type IN (''one_time''))'),
      ('products',                'chk_products_status',                     'c', 'CHECK (status IN (''draft'', ''active'', ''paused'', ''archived''))'),
      ('products',                'chk_products_status_active_sync',         'c', 'CHECK (is_active = (status = ''active''))'),
      ('product_experiences',     'chk_product_experiences_duration_days',   'c', 'CHECK (access_duration_days IS NULL OR access_duration_days > 0)'),
      ('product_experiences',     'uq_product_experiences_pair',             'u', 'UNIQUE (product_id, experience_id)'),
      ('offers',                  'uq_offers_slug',                          'u', 'UNIQUE (slug)'),
      ('offers',                  'chk_offers_price',                        'c', 'CHECK (price > 0)'),
      ('offers',                  'chk_offers_promotional_price',            'c', 'CHECK (promotional_price IS NULL OR (promotional_price >= 0 AND promotional_price < price))'),
      ('offers',                  'chk_offers_billing_mode',                 'c', 'CHECK (billing_mode IN (''one_time''))'),
      ('offers',                  'chk_offers_max_installments',             'c', 'CHECK (max_installments >= 1 AND max_installments <= 12)'),
      ('offers',                  'chk_offers_installment_policy',           'c', 'CHECK (installment_policy IN (''no_interest'', ''gateway_standard''))'),
      ('offers',                  'chk_offers_status',                       'c', 'CHECK (status IN (''draft'', ''active'', ''paused'', ''archived''))'),
      ('offers',                  'chk_offers_access_duration_days',         'c', 'CHECK (access_duration_days IS NULL OR access_duration_days > 0)'),
      ('offers',                  'chk_offers_dates',                        'c', 'CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)'),
      ('offers',                  'chk_offers_indefinite_window',            'c', 'CHECK (is_indefinite = TRUE OR starts_at IS NOT NULL OR ends_at IS NOT NULL)'),
      ('offers',                  'chk_offers_cash_or_installments',         'c', 'CHECK (allow_cash_payment = TRUE OR max_installments >= 2)'),
      ('offers',                  'chk_offers_payment_methods',              'c', 'CHECK (jsonb_typeof(accepted_payment_methods) = ''array'' AND jsonb_array_length(accepted_payment_methods) > 0)'),
      ('orders',                  'chk_orders_status',                       'c', 'CHECK (status IN (''pending'', ''paid'', ''cancelled'', ''refunded''))'),
      ('orders',                  'chk_orders_original_amount',              'c', 'CHECK (original_amount >= 0)'),
      ('orders',                  'chk_orders_subtotal_amount',              'c', 'CHECK (subtotal_amount >= 0)'),
      ('orders',                  'chk_orders_discount_amount',              'c', 'CHECK (discount_amount >= 0)'),
      ('orders',                  'chk_orders_total_amount',                 'c', 'CHECK (total_amount >= 0)'),
      ('orders',                  'chk_orders_installments_chosen',          'c', 'CHECK (installments_chosen >= 1 AND installments_chosen <= 12)'),
      ('orders',                  'chk_orders_max_installments_snapshot',    'c', 'CHECK (max_installments_snapshot >= 1 AND max_installments_snapshot <= 12)'),
      ('order_items',             'chk_order_items_original_price',          'c', 'CHECK (original_price >= 0)'),
      ('order_items',             'chk_order_items_unit_price',              'c', 'CHECK (unit_price >= 0)'),
      ('order_items',             'chk_order_items_discount_amount',         'c', 'CHECK (discount_amount >= 0)'),
      ('order_items',             'chk_order_items_quantity',                'c', 'CHECK (quantity >= 1)'),
      ('payments',                'chk_payments_method',                     'c', 'CHECK (payment_method IN (''credit_card'', ''pix'', ''bank_slip'', ''mock_checkout''))'),
      ('payments',                'chk_payments_installments',               'c', 'CHECK (installments >= 1 AND installments <= 12)'),
      ('payments',                'chk_payments_status',                     'c', 'CHECK (status IN (''pending'', ''completed'', ''failed'', ''refunded''))'),
      ('payments',                'chk_payments_amount',                     'c', 'CHECK (amount >= 0)'),
      ('access_grants',           'chk_access_grants_origin_type',           'c', 'CHECK (origin_type IN (''purchase'', ''subscription'', ''free_tier'', ''manual_grant'', ''legacy_enrollment''))'),
      ('access_grants',           'chk_access_grants_status',                'c', 'CHECK (status IN (''active'', ''expired'', ''revoked'', ''paused''))'),
      ('access_grants',           'chk_access_grants_legacy_isolation',      'c', 'CHECK ((origin_type = ''legacy_enrollment'' AND legacy_enrollment_id IS NOT NULL AND origin_id IS NULL) OR (origin_type <> ''legacy_enrollment'' AND legacy_enrollment_id IS NULL))'),
      ('coupons',                 'uq_coupons_code',                         'u', 'UNIQUE (code)'),
      ('coupons',                 'chk_coupons_discount_type',               'c', 'CHECK (discount_type IN (''percentage'', ''fixed''))'),
      ('coupons',                 'chk_coupons_discount_value',              'c', 'CHECK (discount_value > 0)'),
      ('coupons',                 'chk_coupons_min_order_value',             'c', 'CHECK (min_order_value >= 0)'),
      ('coupons',                 'chk_coupons_max_uses',                    'c', 'CHECK (max_uses IS NULL OR max_uses > 0)'),
      ('coupons',                 'chk_coupons_used_count',                  'c', 'CHECK (used_count >= 0)'),
      ('content_progress',        'chk_content_progress_playback_seconds',   'c', 'CHECK (playback_seconds >= 0)'),
      ('content_progress',        'chk_content_progress_xp_awarded',         'c', 'CHECK (xp_awarded >= 0)'),
      ('certificates',            'uq_certificates_code',                    'u', 'UNIQUE (certificate_code)'),
      ('certificates',            'uq_certificates_user_experience',         'u', 'UNIQUE (user_id, experience_id)'),
      ('payment_gateway_configs', 'uq_payment_gateway_provider',             'u', 'UNIQUE (provider)'),
      ('payment_gateway_configs', 'chk_payment_gateway_environment',         'c', 'CHECK (environment IN (''sandbox'', ''production''))')
    ) AS c_req(tbl, conname, contype, expected_sql)
  LOOP
    EXECUTE pg_catalog.format('CREATE TEMP TABLE pg_temp._ref_chk_tbl (LIKE public.%I) ON COMMIT DROP', v_con.tbl);
    EXECUTE pg_catalog.format('ALTER TABLE pg_temp._ref_chk_tbl ADD CONSTRAINT _ref_expected %s', v_con.expected_sql);

    SELECT pg_catalog.pg_get_constraintdef(c.oid, false),
           pg_catalog.pg_get_constraintdef(c.oid, true)
      INTO v_expected_def, v_expected_def_pretty
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class tc ON tc.oid = c.conrelid
     WHERE tc.relnamespace = pg_catalog.pg_my_temp_schema()
       AND tc.relname = '_ref_chk_tbl'
       AND c.conname = '_ref_expected';

    EXECUTE 'DROP TABLE pg_temp._ref_chk_tbl';

    SELECT c.oid,
           pg_catalog.pg_get_constraintdef(c.oid, false),
           pg_catalog.pg_get_constraintdef(c.oid, true)
      INTO v_match_oid, v_actual_def, v_actual_def_pretty
      FROM pg_catalog.pg_constraint c
     WHERE c.conrelid = ('public.' || v_con.tbl)::regclass
       AND c.conname = v_con.conname;

    IF v_match_oid IS NOT NULL THEN
      IF v_actual_def <> v_expected_def THEN
        RAISE EXCEPTION 'Validação de constraint falhou: public.%.% possui definição divergente ("%"), esperado "%".',
          v_con.tbl, v_con.conname, v_actual_def_pretty, v_expected_def_pretty;
      END IF;
    ELSE
      SELECT c.oid
        INTO v_match_oid
        FROM pg_catalog.pg_constraint c
       WHERE c.conrelid = ('public.' || v_con.tbl)::regclass
         AND c.contype = v_con.contype
         AND pg_catalog.pg_get_constraintdef(c.oid, false) = v_expected_def
       LIMIT 1;

      IF v_match_oid IS NULL THEN
        EXECUTE pg_catalog.format(
          'ALTER TABLE public.%I ADD CONSTRAINT %I %s',
          v_con.tbl, v_con.conname, v_con.expected_sql
        );
      END IF;
    END IF;
  END LOOP;

  -- 4B.4 Verificação explícita contra constraints legadas conflitantes
  SELECT c.conname, pg_catalog.pg_get_constraintdef(c.oid, true) AS condef
    INTO v_unexpected
    FROM pg_catalog.pg_constraint c
   WHERE c.conrelid = 'public.access_grants'::regclass
     AND c.contype = 'u'
     AND pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.pg_get_constraintdef(c.oid, true)), '\s+', ' ', 'g')
         = 'unique (user_id, experience_id, origin_type)'
   LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Constraint UNIQUE legada incompatível encontrada em public.access_grants (%: "%"). Ela impede múltiplos grants independentes; avalie e remova explicitamente antes de prosseguir.',
      v_unexpected.conname, v_unexpected.condef;
  END IF;

  FOR v_unexpected IN
    SELECT t.tbl, c.conname, c.contype, pg_catalog.pg_get_constraintdef(c.oid, true) AS condef
      FROM (VALUES
        ('experiences'), ('modules'), ('contents'), ('module_contents'),
        ('products'), ('product_experiences'), ('offers'), ('orders'),
        ('order_items'), ('payments'), ('access_grants'), ('coupons'),
        ('profiles'), ('content_progress'), ('certificates'),
        ('audit_logs'), ('payment_gateway_configs')
      ) AS t(tbl)
      JOIN pg_catalog.pg_constraint c
        ON c.conrelid = ('public.' || t.tbl)::regclass
     WHERE c.contype = 'c'
       AND c.conname NOT LIKE 'chk\_%' ESCAPE '\'
       AND c.conname !~ '^[0-9]+_[0-9]+_[0-9]+_not_null$'
  LOOP
    IF v_unexpected.tbl = 'experiences' AND v_unexpected.condef ~* 'access_level' AND v_unexpected.condef !~* 'restricted' THEN
      RAISE EXCEPTION 'Constraint CHECK legada restritiva em public.experiences (%: "%") bloqueia "restricted". Avalie manualmente antes de prosseguir.',
        v_unexpected.conname, v_unexpected.condef;
    ELSIF v_unexpected.tbl = 'access_grants' AND v_unexpected.condef ~* 'origin_type' AND v_unexpected.condef !~* 'legacy_enrollment' THEN
      RAISE EXCEPTION 'Constraint CHECK legada restritiva em public.access_grants (%: "%") bloqueia "legacy_enrollment". Avalie manualmente antes de prosseguir.',
        v_unexpected.conname, v_unexpected.condef;
    ELSIF v_unexpected.tbl = 'contents' AND v_unexpected.condef ~* 'content_type' AND v_unexpected.condef !~* 'reflection' THEN
      RAISE EXCEPTION 'Constraint CHECK legada restritiva em public.contents (%: "%") bloqueia "reflection". Avalie manualmente antes de prosseguir.',
        v_unexpected.conname, v_unexpected.condef;
    ELSIF v_unexpected.tbl = 'products' AND v_unexpected.condef ~* 'billing_type' AND v_unexpected.condef ~* 'subscription' THEN
      RAISE EXCEPTION 'Constraint CHECK legada divergente em public.products (%: "%") aceita "subscription". Avalie manualmente antes de prosseguir.',
        v_unexpected.conname, v_unexpected.condef;
    END IF;
  END LOOP;

  -- 4B.5 Verificação explícita das FOREIGN KEYs críticas e respectivas regras ON DELETE
  FOR v_fk IN
    SELECT * FROM (VALUES
      ('profiles',            'user_id',              'users',       'id', 'c'),
      ('modules',             'experience_id',        'experiences', 'id', 'c'),
      ('module_contents',     'module_id',            'modules',     'id', 'c'),
      ('module_contents',     'content_id',           'contents',    'id', 'r'),
      ('product_experiences', 'product_id',           'products',    'id', 'c'),
      ('product_experiences', 'experience_id',        'experiences', 'id', 'r'),
      ('offers',              'product_id',           'products',    'id', 'c'),
      ('orders',              'user_id',              'users',       'id', 'r'),
      ('orders',              'product_id',           'products',    'id', 'r'),
      ('orders',              'offer_id',             'offers',      'id', 'r'),
      ('order_items',         'order_id',             'orders',      'id', 'c'),
      ('order_items',         'product_id',           'products',    'id', 'r'),
      ('order_items',         'offer_id',             'offers',      'id', 'r'),
      ('payments',            'order_id',             'orders',      'id', 'r'),
      ('access_grants',       'user_id',              'users',       'id', 'c'),
      ('access_grants',       'experience_id',        'experiences', 'id', 'r'),
      ('access_grants',       'legacy_enrollment_id', 'enrollments', 'id', 'r'),
      ('content_progress',    'user_id',              'users',       'id', 'c'),
      ('content_progress',    'content_id',           'contents',    'id', 'c'),
      ('content_progress',    'experience_id',        'experiences', 'id', 'c'),
      ('certificates',        'user_id',              'users',       'id', 'r'),
      ('certificates',        'experience_id',        'experiences', 'id', 'r'),
      ('audit_logs',          'actor_id',             'users',       'id', 'n')
    ) AS f_req(tbl, col, ref_tbl, ref_col, expected_deltype)
  LOOP
    SELECT c.conname,
           c.confdeltype,
           pg_catalog.pg_get_constraintdef(c.oid, true) AS condef
      INTO v_fk_actual
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute src_att
        ON src_att.attrelid = c.conrelid
       AND src_att.attnum = c.conkey[1]
      JOIN pg_catalog.pg_attribute ref_att
        ON ref_att.attrelid = c.confrelid
       AND ref_att.attnum = c.confkey[1]
     WHERE c.conrelid = ('public.' || v_fk.tbl)::regclass
       AND c.contype = 'f'
       AND pg_catalog.array_length(c.conkey, 1) = 1
       AND src_att.attname = v_fk.col
       AND c.confrelid = ('public.' || v_fk.ref_tbl)::regclass
       AND ref_att.attname = v_fk.ref_col
     LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Validação de FK falhou: chave estrangeira esperada public.%(%) -> public.%(%) ausente.',
        v_fk.tbl, v_fk.col, v_fk.ref_tbl, v_fk.ref_col;
    END IF;

    IF v_fk_actual.confdeltype <> v_fk.expected_deltype THEN
      RAISE EXCEPTION 'Validação de FK falhou em public.%(%) [%]: regra ON DELETE atual "%" diverge da esperada "%" (definição: "%").',
        v_fk.tbl, v_fk.col, v_fk_actual.conname, v_fk_actual.confdeltype, v_fk.expected_deltype, v_fk_actual.condef;
    END IF;
  END LOOP;

  -- 4B.6 Verificação rigorosa dos 8 índices únicos críticos
  FOR v_idx IN
    SELECT * FROM (VALUES
      ('uq_offers_one_default_per_product',      'offers',           'product_id',                                '(is_default = true)'),
      ('uq_payments_one_completed_per_order',    'payments',         'order_id',                                  '(status = ''completed'')'),
      ('uq_payments_gateway_tx',                 'payments',         'provider,gateway_transaction_id',           '((gateway_transaction_id IS NOT NULL) AND (status = ANY (ARRAY[''completed'', ''refunded''])))'),
      ('uq_access_grants_origin_id',             'access_grants',    'user_id,experience_id,origin_type,origin_id','(origin_id IS NOT NULL)'),
      ('uq_access_grants_legacy_enrollment_id',  'access_grants',    'legacy_enrollment_id',                      '(legacy_enrollment_id IS NOT NULL)'),
      ('uq_access_grants_free_tier',             'access_grants',    'user_id,experience_id',                     '(origin_type = ''free_tier'')'),
      ('uq_content_progress_with_experience',    'content_progress', 'user_id,content_id,experience_id',          '(experience_id IS NOT NULL)'),
      ('uq_content_progress_without_experience', 'content_progress', 'user_id,content_id',                        '(experience_id IS NULL)')
    ) AS i_req(idx_name, expected_table, expected_cols, expected_pred)
  LOOP
    SELECT idx_cls.oid AS index_oid,
           tbl_cls.relname AS actual_table,
           am.amname AS actual_am,
           ix.indisunique,
           ix.indisvalid,
           ix.indisready,
           (ix.indexprs IS NOT NULL) AS has_exprs,
           (
             SELECT pg_catalog.string_agg(att.attname, ',' ORDER BY k.ord)
               FROM pg_catalog.unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_catalog.pg_attribute att
                 ON att.attrelid = ix.indrelid
                AND att.attnum = k.attnum
                AND NOT att.attisdropped
           ) AS actual_cols,
           pg_catalog.regexp_replace(
             pg_catalog.replace(COALESCE(pg_catalog.pg_get_expr(ix.indpred, ix.indrelid), ''), '::text', ''),
             '\s+', ' ', 'g'
           ) AS actual_pred_norm,
           pg_catalog.pg_get_indexdef(idx_cls.oid) AS actual_indexdef
      INTO v_idx_rec
      FROM pg_catalog.pg_class idx_cls
      JOIN pg_catalog.pg_namespace idx_ns ON idx_ns.oid = idx_cls.relnamespace
      JOIN pg_catalog.pg_index ix ON ix.indexrelid = idx_cls.oid
      JOIN pg_catalog.pg_class tbl_cls ON tbl_cls.oid = ix.indrelid
      JOIN pg_catalog.pg_namespace tbl_ns ON tbl_ns.oid = tbl_cls.relnamespace
      JOIN pg_catalog.pg_am am ON am.oid = idx_cls.relam
     WHERE idx_ns.nspname = 'public'
       AND tbl_ns.nspname = 'public'
       AND idx_cls.relkind = 'i'
       AND idx_cls.relname = v_idx.idx_name;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Validação de índice falhou: índice único crítico public.% não encontrado.', v_idx.idx_name;
    END IF;

    IF v_idx_rec.actual_table <> v_idx.expected_table THEN
      RAISE EXCEPTION 'Validação de índice falhou: public.% pertence à tabela public.%, esperado public.% (definição: %).',
        v_idx.idx_name, v_idx_rec.actual_table, v_idx.expected_table, v_idx_rec.actual_indexdef;
    END IF;

    IF v_idx_rec.indisunique IS NOT TRUE THEN
      RAISE EXCEPTION 'Validação de índice falhou: public.% não possui unicidade (indisunique=FALSE, definição: %).',
        v_idx.idx_name, v_idx_rec.actual_indexdef;
    END IF;

    IF v_idx_rec.indisvalid IS NOT TRUE OR v_idx_rec.indisready IS NOT TRUE THEN
      RAISE EXCEPTION 'Validação de índice falhou: public.% não está válido/pronto (indisvalid=%, indisready=%, definição: %).',
        v_idx.idx_name, v_idx_rec.indisvalid, v_idx_rec.indisready, v_idx_rec.actual_indexdef;
    END IF;

    IF v_idx_rec.actual_am <> 'btree' OR v_idx_rec.has_exprs THEN
      RAISE EXCEPTION 'Validação de índice falhou: public.% usa método "%" ou expressão divergente (definição: %).',
        v_idx.idx_name, v_idx_rec.actual_am, v_idx_rec.actual_indexdef;
    END IF;

    IF COALESCE(v_idx_rec.actual_cols, '') <> v_idx.expected_cols THEN
      RAISE EXCEPTION 'Validação de índice falhou: public.% indexa colunas "(%)", esperado "(%)" (definição: %).',
        v_idx.idx_name, COALESCE(v_idx_rec.actual_cols, ''), v_idx.expected_cols, v_idx_rec.actual_indexdef;
    END IF;

    IF COALESCE(v_idx_rec.actual_pred_norm, '') <> v_idx.expected_pred THEN
      RAISE EXCEPTION 'Validação de índice falhou: public.% possui predicado "%", esperado "%" (definição: %).',
        v_idx.idx_name, COALESCE(v_idx_rec.actual_pred_norm, '<SEM PREDICADO>'), v_idx.expected_pred, v_idx_rec.actual_indexdef;
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 5. TRIGGERS DE INTEGRIDADE COMERCIAL, CONSISTÊNCIA FINANCEIRA E IMUTABILIDADE
-- ==============================================================================

-- 5.1 Impede criação/ativação de oferta ativa vinculada a produto inativo
CREATE OR REPLACE FUNCTION public.trg_enforce_offer_product_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_prod_status TEXT;
  v_prod_active BOOLEAN;
BEGIN
  IF NEW.status = 'active' THEN
    SELECT p.status, p.is_active
      INTO v_prod_status, v_prod_active
      FROM public.products p
     WHERE p.id = NEW.product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produto comercial ID % não encontrado.', NEW.product_id;
    END IF;

    IF v_prod_status <> 'active' OR v_prod_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Não é permitido manter uma oferta ativa vinculada a um produto inativo (status atual do produto: %).', v_prod_status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_offers_require_active_product ON public.offers;
CREATE TRIGGER trg_offers_require_active_product
  BEFORE INSERT OR UPDATE OF status, product_id
  ON public.offers
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_enforce_offer_product_consistency();

-- 5.2 Sincroniza products.is_active e impede desativar produto com ofertas ativas
CREATE OR REPLACE FUNCTION public.trg_enforce_product_status_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_active_offers INTEGER;
BEGIN
  NEW.is_active := (NEW.status = 'active');

  IF TG_OP = 'UPDATE' AND OLD.status = 'active' AND NEW.status <> 'active' THEN
    SELECT pg_catalog.count(*)::INTEGER
      INTO v_active_offers
      FROM public.offers o
     WHERE o.product_id = NEW.id
       AND o.status = 'active';

    IF v_active_offers > 0 THEN
      RAISE EXCEPTION 'Não é possível alterar o produto para "%" enquanto existirem % oferta(s) ativa(s) vinculada(s). Pause ou arquive as ofertas antes.', NEW.status, v_active_offers;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_status_consistency ON public.products;
CREATE TRIGGER trg_products_status_consistency
  BEFORE INSERT OR UPDATE OF status, is_active
  ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_enforce_product_status_consistency();

-- 5.3 Imutabilidade comercial + consistência financeira em orders
--     - Pedido pendente só pode avançar para 'paid' ou 'cancelled'.
--     - Transição para 'paid' EXIGE pagamento 'completed' correspondente em public.payments
--       cujo valor seja idêntico a NEW.total_amount.
--     - Pedido pago só pode permanecer 'paid' ou avançar para 'refunded' (estorno).
--     - Pedidos 'refunded' e 'cancelled' são terminais (sem regressão).
--     - Snapshots e colunas comerciais de pedidos 'paid'/'refunded' são imutáveis;
--       DELETE em 'paid'/'refunded' é bloqueado.
CREATE OR REPLACE FUNCTION public.trg_protect_order_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_completed_count INTEGER;
  v_completed_total DECIMAL(10,2);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('paid', 'refunded') THEN
      RAISE EXCEPTION 'Pedido histórico #% (status "%") não pode ser excluído.', OLD.id, OLD.status;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'pending' AND NEW.status NOT IN ('pending', 'paid', 'cancelled') THEN
    RAISE EXCEPTION 'Transição de status inválida para pedido pendente #%: "%" -> "%".', OLD.id, OLD.status, NEW.status;
  END IF;

  IF OLD.status = 'paid' AND NEW.status NOT IN ('paid', 'refunded') THEN
    RAISE EXCEPTION 'Transição de status inválida para pedido pago #%: "%" -> "%". Pedidos pagos devem seguir para "refunded" em caso de estorno.', OLD.id, OLD.status, NEW.status;
  END IF;

  IF OLD.status = 'refunded' AND NEW.status <> 'refunded' THEN
    RAISE EXCEPTION 'Pedido estornado #% não pode alterar status de "refunded" para "%".', OLD.id, NEW.status;
  END IF;

  IF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Pedido cancelado #% não pode alterar status de "cancelled" para "%".', OLD.id, NEW.status;
  END IF;

  -- Exige pagamento 'completed' com valor exato antes de marcar pedido como 'paid'
  IF OLD.status <> 'paid' AND NEW.status = 'paid' THEN
    SELECT pg_catalog.count(*)::INTEGER,
           COALESCE(pg_catalog.sum(p.amount), 0.00)::DECIMAL(10,2)
      INTO v_completed_count, v_completed_total
      FROM public.payments p
     WHERE p.order_id = NEW.id
       AND p.status = 'completed';

    IF v_completed_count = 0 THEN
      RAISE EXCEPTION 'Consistência financeira: pedido #% não pode ser marcado como "paid" sem um pagamento "completed" registrado.', NEW.id;
    END IF;

    IF v_completed_count > 1 THEN
      RAISE EXCEPTION 'Consistência financeira: pedido #% possui múltiplos pagamentos concluídos (%).', NEW.id, v_completed_count;
    END IF;

    IF v_completed_total <> NEW.total_amount THEN
      RAISE EXCEPTION 'Consistência financeira: valor do pagamento concluído (%) diverge do total do pedido #% (%).', v_completed_total, NEW.id, NEW.total_amount;
    END IF;
  END IF;

  IF OLD.status IN ('paid', 'refunded') THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.product_id IS DISTINCT FROM OLD.product_id
       OR NEW.offer_id IS DISTINCT FROM OLD.offer_id
       OR NEW.product_title_snapshot IS DISTINCT FROM OLD.product_title_snapshot
       OR NEW.offer_title_snapshot IS DISTINCT FROM OLD.offer_title_snapshot
       OR NEW.original_amount IS DISTINCT FROM OLD.original_amount
       OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
       OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.coupon_code IS DISTINCT FROM OLD.coupon_code
       OR NEW.installments_chosen IS DISTINCT FROM OLD.installments_chosen
       OR NEW.max_installments_snapshot IS DISTINCT FROM OLD.max_installments_snapshot
       OR NEW.installment_policy_snapshot IS DISTINCT FROM OLD.installment_policy_snapshot
       OR NEW.granted_experiences_snapshot IS DISTINCT FROM OLD.granted_experiences_snapshot
       OR NEW.access_conditions_snapshot IS DISTINCT FROM OLD.access_conditions_snapshot
       OR NEW.commercial_snapshot IS DISTINCT FROM OLD.commercial_snapshot
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Pedido histórico #% (status "%"): snapshot comercial e dados financeiros são imutáveis após pagamento.', OLD.id, OLD.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_protect_snapshot ON public.orders;
CREATE TRIGGER trg_orders_protect_snapshot
  BEFORE UPDATE OR DELETE
  ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_order_snapshot();

-- 5.4 Imutabilidade de order_items em INSERT, UPDATE (OLD e NEW) e DELETE
CREATE OR REPLACE FUNCTION public.trg_protect_order_item_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_old_order_status TEXT;
  v_new_order_status TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT o.status
      INTO v_new_order_status
      FROM public.orders o
     WHERE o.id = NEW.order_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido #% não encontrado para inclusão de item.', NEW.order_id;
    END IF;

    IF v_new_order_status IN ('paid', 'refunded') THEN
      RAISE EXCEPTION 'Não é permitido inserir itens no pedido histórico #% (status "%").', NEW.order_id, v_new_order_status;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT o.status
      INTO v_old_order_status
      FROM public.orders o
     WHERE o.id = OLD.order_id;

    IF v_old_order_status IN ('paid', 'refunded') THEN
      RAISE EXCEPTION 'Itens do pedido histórico #% (status "%") não podem ser alterados após pagamento/estorno.', OLD.order_id, v_old_order_status;
    END IF;

    SELECT o.status
      INTO v_new_order_status
      FROM public.orders o
     WHERE o.id = NEW.order_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido de destino #% não encontrado para o item.', NEW.order_id;
    END IF;

    IF v_new_order_status IN ('paid', 'refunded') THEN
      RAISE EXCEPTION 'Não é permitido vincular ou mover item para o pedido histórico #% (status "%").', NEW.order_id, v_new_order_status;
    END IF;

    RETURN NEW;
  END IF;

  SELECT o.status
    INTO v_old_order_status
    FROM public.orders o
   WHERE o.id = OLD.order_id;

  IF v_old_order_status IN ('paid', 'refunded') THEN
    RAISE EXCEPTION 'Itens do pedido histórico #% (status "%") não podem ser removidos após pagamento/estorno.', OLD.order_id, v_old_order_status;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_items_protect_snapshot ON public.order_items;
CREATE TRIGGER trg_order_items_protect_snapshot
  BEFORE INSERT OR UPDATE OR DELETE
  ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_order_item_snapshot();

-- 5.5 Consistência financeira e imutabilidade histórica de payments (INSERT, UPDATE e DELETE)
--     - INSERT: impede pagamento para pedido cancelado/estornado, impede pagamento 'completed'
--       para pedido já pago ou com valor divergente, e impede inserção direta como 'refunded'.
--     - UPDATE: valida transição pending -> completed (valor exato, pedido pendente e sem
--       duplicidade), impede ressurreição de 'failed', permite completed -> refunded (preenchendo
--       refunded_at), e torna registros completed/refunded imutáveis.
--     - DELETE: bloqueia exclusão de pagamentos completed/refunded.
CREATE OR REPLACE FUNCTION public.trg_protect_payment_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_order_status TEXT;
  v_order_total DECIMAL(10,2);
  v_has_other_completed BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('completed', 'refunded') THEN
      RAISE EXCEPTION 'Pagamento histórico #% (status "%") não pode ser excluído.', OLD.id, OLD.status;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT o.status, o.total_amount
      INTO v_order_status, v_order_total
      FROM public.orders o
     WHERE o.id = NEW.order_id
       FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pedido #% não encontrado para registro de pagamento.', NEW.order_id;
    END IF;

    IF NEW.status = 'refunded' THEN
      RAISE EXCEPTION 'Não é permitido inserir um pagamento diretamente com status "refunded".';
    END IF;

    IF v_order_status IN ('cancelled', 'refunded') THEN
      RAISE EXCEPTION 'Não é permitido registrar pagamento para pedido #% com status "%".', NEW.order_id, v_order_status;
    END IF;

    IF NEW.status = 'completed' THEN
      IF v_order_status = 'paid' THEN
        RAISE EXCEPTION 'Confirmação duplicada bloqueada: o pedido #% já está pago.', NEW.order_id;
      END IF;

      IF NEW.amount <> v_order_total THEN
        RAISE EXCEPTION 'Consistência financeira: valor do pagamento (%) diverge do total do pedido #% (%).', NEW.amount, NEW.order_id, v_order_total;
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.payments p WHERE p.order_id = NEW.order_id AND p.status = 'completed'
      ) INTO v_has_other_completed;

      IF v_has_other_completed THEN
        RAISE EXCEPTION 'Confirmação duplicada bloqueada: já existe um pagamento "completed" para o pedido #%.', NEW.order_id;
      END IF;

      IF NEW.paid_at IS NULL THEN
        NEW.paid_at := pg_catalog.now();
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status = 'pending' THEN
    IF NEW.order_id IS DISTINCT FROM OLD.order_id THEN
      RAISE EXCEPTION 'Pagamento #% não pode ser transferido para outro pedido.', OLD.id;
    END IF;

    IF NEW.status = 'refunded' THEN
      RAISE EXCEPTION 'Pagamento pendente #% não pode transicionar diretamente para "refunded".', OLD.id;
    END IF;

    IF NEW.status = 'completed' THEN
      SELECT o.status, o.total_amount
        INTO v_order_status, v_order_total
        FROM public.orders o
       WHERE o.id = NEW.order_id
         FOR SHARE;

      IF v_order_status IN ('cancelled', 'refunded', 'paid') THEN
        RAISE EXCEPTION 'Não é permitido concluir pagamento para pedido #% com status "%".', NEW.order_id, v_order_status;
      END IF;

      IF NEW.amount <> v_order_total THEN
        RAISE EXCEPTION 'Consistência financeira: valor do pagamento (%) diverge do total do pedido #% (%).', NEW.amount, NEW.order_id, v_order_total;
      END IF;

      SELECT EXISTS (
        SELECT 1
          FROM public.payments p
         WHERE p.order_id = NEW.order_id
           AND p.status = 'completed'
           AND p.id <> OLD.id
      ) INTO v_has_other_completed;

      IF v_has_other_completed THEN
        RAISE EXCEPTION 'Confirmação duplicada bloqueada: já existe outro pagamento "completed" para o pedido #%.', NEW.order_id;
      END IF;

      IF NEW.paid_at IS NULL THEN
        NEW.paid_at := pg_catalog.now();
      END IF;
    END IF;
  ELSIF OLD.status = 'failed' THEN
    IF NEW.status <> 'failed' THEN
      RAISE EXCEPTION 'Pagamento recusado #% não pode alterar status para "%". Gere uma nova tentativa.', OLD.id, NEW.status;
    END IF;
  ELSIF OLD.status = 'completed' THEN
    IF NEW.status NOT IN ('completed', 'refunded') THEN
      RAISE EXCEPTION 'Transição de status inválida para pagamento concluído #%: "%" -> "%".', OLD.id, OLD.status, NEW.status;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.order_id IS DISTINCT FROM OLD.order_id
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
       OR NEW.installments IS DISTINCT FROM OLD.installments
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR (OLD.gateway_transaction_id IS NOT NULL AND NEW.gateway_transaction_id IS DISTINCT FROM OLD.gateway_transaction_id)
    THEN
      RAISE EXCEPTION 'Pagamento histórico #% (status "%"): dados financeiros são imutáveis após conclusão.', OLD.id, OLD.status;
    END IF;

    IF NEW.status = 'completed' THEN
      IF NEW.refunded_at IS DISTINCT FROM OLD.refunded_at
         OR NEW.gateway_response IS DISTINCT FROM OLD.gateway_response
      THEN
        RAISE EXCEPTION 'Pagamento concluído #% não pode alterar dados de estorno/gateway sem transição para "refunded".', OLD.id;
      END IF;
    ELSIF NEW.status = 'refunded' THEN
      IF NEW.refunded_at IS NULL THEN
        NEW.refunded_at := pg_catalog.now();
      END IF;
    END IF;
  ELSIF OLD.status = 'refunded' THEN
    IF NEW.status <> 'refunded' THEN
      RAISE EXCEPTION 'Pagamento estornado #% não pode alterar status de "refunded" para "%".', OLD.id, NEW.status;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.order_id IS DISTINCT FROM OLD.order_id
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
       OR NEW.installments IS DISTINCT FROM OLD.installments
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.gateway_transaction_id IS DISTINCT FROM OLD.gateway_transaction_id
       OR NEW.gateway_response IS DISTINCT FROM OLD.gateway_response
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
       OR NEW.refunded_at IS DISTINCT FROM OLD.refunded_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Pagamento estornado #% é imutável após o estorno: não é permitido alterar refunded_at, gateway_response, gateway_transaction_id ou dados históricos.', OLD.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_protect_history ON public.payments;
CREATE TRIGGER trg_payments_protect_history
  BEFORE INSERT OR UPDATE OR DELETE
  ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_payment_history();

-- 5.6 Impede concessão de acesso free_tier para experiências pagas ou restritas
CREATE OR REPLACE FUNCTION public.trg_block_free_grant_on_paid_experience()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_access_mode TEXT;
  v_access_level TEXT;
BEGIN
  IF NEW.origin_type = 'free_tier' THEN
    SELECT e.access_mode, e.access_level
      INTO v_access_mode, v_access_level
      FROM public.experiences e
     WHERE e.id = NEW.experience_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Experiência ID % não encontrada para concessão de acesso.', NEW.experience_id;
    END IF;

    IF v_access_mode <> 'free' OR v_access_level NOT IN ('public', 'free_registered') THEN
      RAISE EXCEPTION 'Não é permitido conceder acesso free_tier para experiência paga ou restrita (ID %, access_mode=%, access_level=%).', NEW.experience_id, v_access_mode, v_access_level;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_access_grants_validate_free_tier ON public.access_grants;
CREATE TRIGGER trg_access_grants_validate_free_tier
  BEFORE INSERT OR UPDATE OF origin_type, experience_id, status
  ON public.access_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_block_free_grant_on_paid_experience();

REVOKE ALL ON FUNCTION public.trg_enforce_offer_product_consistency() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_enforce_product_status_consistency() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_protect_order_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_protect_order_item_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_protect_payment_history() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_block_free_grant_on_paid_experience() FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 6. ÍNDICES DE PERFORMANCE E INTEGRIDADE
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_experiences_slug ON public.experiences(slug);
CREATE INDEX IF NOT EXISTS idx_experiences_type ON public.experiences(type);
CREATE INDEX IF NOT EXISTS idx_experiences_status ON public.experiences(status);
CREATE INDEX IF NOT EXISTS idx_experiences_access_mode ON public.experiences(access_mode);
CREATE INDEX IF NOT EXISTS idx_modules_experience_id ON public.modules(experience_id);
CREATE INDEX IF NOT EXISTS idx_modules_order_index ON public.modules(experience_id, order_index);
CREATE INDEX IF NOT EXISTS idx_contents_type ON public.contents(content_type);
CREATE INDEX IF NOT EXISTS idx_module_contents_lookup ON public.module_contents(module_id, content_id);
CREATE INDEX IF NOT EXISTS idx_module_contents_content_id ON public.module_contents(content_id);
CREATE INDEX IF NOT EXISTS idx_products_slug ON public.products(slug);
CREATE INDEX IF NOT EXISTS idx_products_status ON public.products(status);
CREATE INDEX IF NOT EXISTS idx_product_experiences_product ON public.product_experiences(product_id);
CREATE INDEX IF NOT EXISTS idx_product_experiences_experience ON public.product_experiences(experience_id);
CREATE INDEX IF NOT EXISTS idx_offers_product ON public.offers(product_id);
CREATE INDEX IF NOT EXISTS idx_offers_status ON public.offers(status);
CREATE INDEX IF NOT EXISTS idx_offers_slug ON public.offers(slug);
CREATE INDEX IF NOT EXISTS idx_orders_user_status ON public.orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_offer ON public.orders(offer_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments(order_id);
CREATE INDEX IF NOT EXISTS idx_access_grants_lookup ON public.access_grants(user_id, experience_id, status);
CREATE INDEX IF NOT EXISTS idx_access_grants_origin ON public.access_grants(origin_type, origin_id) WHERE origin_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coupons_code ON public.coupons(code);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- ==============================================================================
-- 7. SEGURANÇA E ROW LEVEL SECURITY (RLS) EM TODAS AS 17 TABELAS
-- ==============================================================================
DO $$
DECLARE
  v_tbl TEXT;
  v_seq TEXT;
  v_tables TEXT[] := ARRAY[
    'experiences',
    'modules',
    'contents',
    'module_contents',
    'products',
    'product_experiences',
    'offers',
    'orders',
    'order_items',
    'payments',
    'access_grants',
    'coupons',
    'profiles',
    'content_progress',
    'certificates',
    'audit_logs',
    'payment_gateway_configs'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'service_role_full_access_' || v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      'service_role_full_access_' || v_tbl,
      v_tbl
    );

    v_seq := pg_get_serial_sequence('public.' || v_tbl, 'id');
    IF v_seq IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated', v_seq);
      EXECUTE format('GRANT USAGE, SELECT, UPDATE ON SEQUENCE %s TO service_role', v_seq);
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 8. MIGRAÇÃO IDEMPOTENTE E NÃO-DESTRUTIVA DOS DADOS LEGADOS
-- ==============================================================================

-- 8.1 users -> profiles
INSERT INTO public.profiles (user_id, name, avatar_url, xp, level, created_at, updated_at)
SELECT
  u.id,
  u.name,
  NULL,
  0,
  1,
  COALESCE(u.created_at, NOW()),
  NOW()
FROM public.users u
ON CONFLICT (user_id) DO NOTHING;

-- 8.2 courses -> experiences (sem coluna de preço; identificação real de registros de teste)
INSERT INTO public.experiences (
  id,
  slug,
  title,
  description,
  pedagogical_objectives,
  type,
  thumbnail_url,
  access_mode,
  access_level,
  status,
  instructor_name,
  duration,
  metadata,
  created_at,
  updated_at
)
SELECT
  c.id,
  COALESCE(
    NULLIF(TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(TRIM(c.title)), '[^a-z0-9]+', '-', 'g')), ''),
    'experiencia'
  ) || '-' || c.id AS slug,
  c.title,
  NULLIF(TRIM(REGEXP_REPLACE(COALESCE(c.description, ''), '<!--meta:.*?-->', '', 'g')), '') AS description,
  NULL AS pedagogical_objectives,
  CASE
    WHEN c.description ~ '<!--meta:.*?"type":"(course|journey|immersion|mentorship|retreat|training|program|library)"'
      THEN SUBSTRING(c.description FROM '"type":"([^"]+)"')
    WHEN LOWER(c.title) LIKE '%jornada%' THEN 'journey'
    WHEN LOWER(c.title) LIKE '%mentoria%' THEN 'mentorship'
    WHEN LOWER(c.title) LIKE '%imers%' THEN 'immersion'
    WHEN LOWER(c.title) LIKE '%retiro%' THEN 'retreat'
    WHEN LOWER(c.title) LIKE '%treinamento%' THEN 'training'
    WHEN LOWER(c.title) LIKE '%programa%' THEN 'program'
    WHEN LOWER(c.title) LIKE '%biblioteca%' OR LOWER(c.title) LIKE '%acervo%' THEN 'library'
    ELSE 'course'
  END AS type,
  COALESCE(NULLIF(TRIM(c.thumbnail), ''), '/poli_writing.png') AS thumbnail_url,
  CASE
    WHEN c.description ~ '<!--meta:.*?"access_level":"free_registered"' THEN 'free'
    WHEN c.description ~ '<!--meta:.*?"access_level":"public"' THEN 'free'
    WHEN c.description ~ '<!--meta:.*?"access_level":"paid"' THEN 'paid'
    WHEN COALESCE(c.price, 0) = 0 THEN 'free'
    ELSE 'paid'
  END AS access_mode,
  CASE
    WHEN c.description ~ '<!--meta:.*?"access_level":"free_registered"' THEN 'free_registered'
    WHEN c.description ~ '<!--meta:.*?"access_level":"public"' THEN 'public'
    WHEN c.description ~ '<!--meta:.*?"access_level":"paid"' THEN 'paid'
    WHEN COALESCE(c.price, 0) = 0 THEN 'free_registered'
    ELSE 'paid'
  END AS access_level,
  CASE
    WHEN (
      LOWER(TRIM(c.title)) ~ '\m(teste|test|homolog|sandbox|debug|conex[aã]o[[:space:]]+supabase)\M'
      OR LOWER(COALESCE(c.description, '')) LIKE '%teste de conexão supabase%'
      OR LOWER(COALESCE(c.description, '')) LIKE '%teste de conexao supabase%'
      OR c.description ~ '<!--meta:.*?"is_test"[[:space:]]*:[[:space:]]*true'
    ) THEN 'draft'
    WHEN c.description ~ '<!--meta:.*?"status":"(draft|published|archived)"'
      THEN SUBSTRING(c.description FROM '"status":"([^"]+)"')
    ELSE 'published'
  END AS status,
  'Poli Felicidade' AS instructor_name,
  '4 Semanas' AS duration,
  jsonb_build_object(
    'migrated_from_legacy_course', TRUE,
    'legacy_course_id', c.id,
    'legacy_price_reference', COALESCE(c.price, 0),
    'migrated_as_protected_test_draft', (
      LOWER(TRIM(c.title)) ~ '\m(teste|test|homolog|sandbox|debug|conex[aã]o[[:space:]]+supabase)\M'
      OR LOWER(COALESCE(c.description, '')) LIKE '%teste de conexão supabase%'
      OR LOWER(COALESCE(c.description, '')) LIKE '%teste de conexao supabase%'
      OR c.description ~ '<!--meta:.*?"is_test"[[:space:]]*:[[:space:]]*true'
    )
  ) AS metadata,
  COALESCE(c.created_at, NOW()),
  NOW()
FROM public.courses c
ON CONFLICT (id) DO NOTHING;

-- 8.3 modules.course_id -> modules.experience_id
UPDATE public.modules m
SET experience_id = m.course_id
WHERE m.experience_id IS NULL
  AND m.course_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id);

-- 8.4 lessons -> contents
INSERT INTO public.contents (
  id,
  title,
  description,
  content_type,
  media_url,
  video_url,
  media_duration_seconds,
  attachment_url,
  text_body,
  is_free_preview,
  status,
  created_at,
  updated_at
)
SELECT
  l.id,
  l.title,
  NULL,
  CASE
    WHEN COALESCE(TRIM(l.video_url), '') <> '' THEN 'video'
    WHEN COALESCE(TRIM(l.attachment_url), '') <> '' THEN 'pdf'
    ELSE 'practice'
  END AS content_type,
  COALESCE(l.video_url, ''),
  COALESCE(l.video_url, ''),
  600,
  COALESCE(l.attachment_url, ''),
  COALESCE(l.content, ''),
  FALSE,
  'published',
  COALESCE(l.created_at, NOW()),
  NOW()
FROM public.lessons l
ON CONFLICT (id) DO NOTHING;

-- 8.5 lessons -> module_contents
INSERT INTO public.module_contents (module_id, content_id, order_index, created_at)
SELECT
  l.module_id,
  l.id,
  COALESCE(l.order_index, 1),
  COALESCE(l.created_at, NOW())
FROM public.lessons l
WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id)
  AND EXISTS (SELECT 1 FROM public.contents c WHERE c.id = l.id)
ON CONFLICT (module_id, content_id) DO NOTHING;

-- 8.6 enrollments -> access_grants
INSERT INTO public.access_grants (
  user_id,
  experience_id,
  origin_type,
  origin_id,
  legacy_enrollment_id,
  status,
  valid_until,
  metadata,
  created_at,
  updated_at
)
SELECT
  e.user_id,
  e.course_id,
  'legacy_enrollment',
  NULL,
  e.id,
  CASE WHEN e.status = 'active' THEN 'active' ELSE 'revoked' END,
  NULL,
  jsonb_build_object(
    'legacy_enrollment_id', e.id,
    'legacy_course_id', e.course_id,
    'legacy_price_paid', COALESCE(e.price_paid, 0),
    'legacy_status', e.status
  ),
  COALESCE(e.created_at, NOW()),
  NOW()
FROM public.enrollments e
WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
  AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
ON CONFLICT (legacy_enrollment_id) WHERE legacy_enrollment_id IS NOT NULL DO NOTHING;

-- 8.7 lesson_progress -> content_progress
INSERT INTO public.content_progress (
  user_id,
  content_id,
  experience_id,
  completed,
  xp_awarded,
  completed_at,
  created_at,
  updated_at
)
SELECT
  lp.user_id,
  lp.lesson_id,
  COALESCE(m.experience_id, m.course_id),
  COALESCE(lp.completed, TRUE),
  50,
  COALESCE(lp.completed_at, NOW()),
  COALESCE(lp.completed_at, NOW()),
  NOW()
FROM public.lesson_progress lp
JOIN public.lessons l ON l.id = lp.lesson_id
JOIN public.modules m ON m.id = l.module_id
WHERE lp.user_id IS NOT NULL
  AND lp.lesson_id IS NOT NULL
  AND COALESCE(m.experience_id, m.course_id) IS NOT NULL
  AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
  AND EXISTS (SELECT 1 FROM public.contents c WHERE c.id = lp.lesson_id)
  AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id))
ON CONFLICT (user_id, content_id, experience_id) WHERE experience_id IS NOT NULL DO NOTHING;

-- ==============================================================================
-- 9. FUNÇÃO TRANSACIONAL ENDURECIDA: create_experience_integrated(JSONB)
--    - Validação element-by-element via jsonb_array_elements + jsonb_typeof em
--      accepted_payment_methods e extra_experience_ids.
--    - Quando accepted_payment_methods não está presente no objeto commercial,
--      aplica o padrão documentado ["credit_card"]. Quando presente, exige array
--      não vazio contendo apenas strings válidas ('credit_card' ou 'pix').
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.create_experience_integrated(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_exp_title TEXT;
  v_exp_slug TEXT;
  v_exp_type TEXT;
  v_exp_desc TEXT;
  v_exp_objectives TEXT;
  v_exp_thumb TEXT;
  v_exp_status TEXT;
  v_access_mode TEXT;
  v_access_level TEXT;
  v_instructor TEXT;
  v_duration TEXT;
  v_exp_meta JSONB;
  v_exp_rec public.experiences%ROWTYPE;

  v_comm JSONB;
  v_prod_title TEXT;
  v_prod_slug TEXT;
  v_prod_desc TEXT;
  v_prod_status TEXT;
  v_prod_rec public.products%ROWTYPE;

  v_offer_title TEXT;
  v_offer_slug TEXT;
  v_offer_desc TEXT;
  v_price_text TEXT;
  v_promo_text TEXT;
  v_max_inst_text TEXT;
  v_dur_text TEXT;
  v_offer_price DECIMAL(10,2);
  v_offer_promo DECIMAL(10,2);
  v_offer_max_inst INTEGER;
  v_offer_allow_cash BOOLEAN;
  v_offer_inst_policy TEXT;
  v_offer_methods JSONB;
  v_method_elem JSONB;
  v_method TEXT;
  v_offer_starts TIMESTAMPTZ;
  v_offer_ends TIMESTAMPTZ;
  v_offer_indef BOOLEAN;
  v_offer_status TEXT;
  v_access_duration_days INTEGER;
  v_access_starts_at TIMESTAMPTZ;
  v_offer_rec public.offers%ROWTYPE;

  v_extra_elem JSONB;
  v_extra_raw TEXT;
  v_extra_exp_id BIGINT;
  v_extra_exp_status TEXT;
  v_links JSONB := '[]'::jsonb;
  v_slug_base TEXT;
  v_ts_suffix TEXT;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Payload inválido: esperado objeto JSON.';
  END IF;

  -- 1. Validação pedagógica estrita
  v_exp_title := TRIM(COALESCE(p_payload->>'title', ''));
  IF v_exp_title = '' THEN
    RAISE EXCEPTION 'Informe o título da experiência.';
  END IF;

  v_exp_type := TRIM(COALESCE(p_payload->>'type', ''));
  IF v_exp_type NOT IN ('course', 'journey', 'immersion', 'mentorship', 'retreat', 'training', 'program', 'library') THEN
    RAISE EXCEPTION 'Formato pedagógico inválido: "%".', v_exp_type;
  END IF;

  v_exp_status := TRIM(COALESCE(p_payload->>'status', ''));
  IF v_exp_status NOT IN ('draft', 'published', 'archived') THEN
    RAISE EXCEPTION 'Status pedagógico inválido: "%".', v_exp_status;
  END IF;

  v_access_mode := TRIM(COALESCE(p_payload->>'access_mode', ''));
  IF v_access_mode NOT IN ('free', 'paid', 'restricted') THEN
    RAISE EXCEPTION 'Modalidade de acesso inválida: "%". Valores aceitos: free, paid, restricted.', v_access_mode;
  END IF;

  v_exp_desc := COALESCE(p_payload->>'description', '');
  v_exp_objectives := COALESCE(p_payload->>'pedagogical_objectives', '');
  v_exp_thumb := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'thumbnail_url', '')), ''), '/poli_writing.png');
  v_instructor := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'instructor_name', '')), ''), 'Poli Felicidade');
  v_duration := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'duration', '')), ''), '4 Semanas');

  v_exp_meta := COALESCE(p_payload->'metadata', '{}'::jsonb);
  IF pg_catalog.jsonb_typeof(v_exp_meta) <> 'object' THEN
    RAISE EXCEPTION 'Campo metadata deve ser um objeto JSON.';
  END IF;

  v_access_level := CASE
    WHEN v_access_mode = 'free' THEN 'free_registered'
    WHEN v_access_mode = 'restricted' THEN 'restricted'
    ELSE 'paid'
  END;

  v_ts_suffix := pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::BIGINT::TEXT;
  v_exp_slug := NULLIF(TRIM(COALESCE(p_payload->>'slug', '')), '');
  IF v_exp_slug IS NULL THEN
    v_slug_base := COALESCE(
      NULLIF(TRIM(BOTH '-' FROM pg_catalog.regexp_replace(pg_catalog.lower(v_exp_title), '[^a-z0-9]+', '-', 'g')), ''),
      'experiencia'
    );
    v_exp_slug := v_slug_base || '-' || v_ts_suffix;
  END IF;

  INSERT INTO public.experiences (
    slug, title, description, pedagogical_objectives, type,
    thumbnail_url, access_mode, access_level, status,
    instructor_name, duration, metadata
  ) VALUES (
    v_exp_slug, v_exp_title, v_exp_desc, v_exp_objectives, v_exp_type,
    v_exp_thumb, v_access_mode, v_access_level, v_exp_status,
    v_instructor, v_duration, v_exp_meta
  )
  RETURNING * INTO v_exp_rec;

  IF v_access_mode <> 'paid' THEN
    RETURN pg_catalog.jsonb_build_object(
      'experience', pg_catalog.to_jsonb(v_exp_rec),
      'product', NULL,
      'offer', NULL,
      'product_experiences', '[]'::jsonb
    );
  END IF;

  -- 2. Validação comercial estrita para experiências pagas
  v_comm := p_payload->'commercial';
  IF v_comm IS NULL OR pg_catalog.jsonb_typeof(v_comm) <> 'object' THEN
    RAISE EXCEPTION 'Configuração comercial é obrigatória para experiências pagas.';
  END IF;

  v_prod_title := COALESCE(NULLIF(TRIM(COALESCE(v_comm->>'product_title', '')), ''), v_exp_title);
  v_prod_desc := COALESCE(v_comm->>'product_description', v_exp_desc);
  v_prod_status := TRIM(COALESCE(v_comm->>'product_status', ''));

  IF v_prod_status NOT IN ('draft', 'active', 'paused', 'archived') THEN
    RAISE EXCEPTION 'Status do produto inválido: "%".', v_prod_status;
  END IF;

  v_offer_status := TRIM(COALESCE(v_comm->>'offer_status', v_prod_status));
  IF v_offer_status NOT IN ('draft', 'active', 'paused', 'archived') THEN
    RAISE EXCEPTION 'Status da oferta inválido: "%".', v_offer_status;
  END IF;

  IF v_offer_status = 'active' AND v_prod_status <> 'active' THEN
    RAISE EXCEPTION 'Não é permitido criar uma oferta ativa vinculada a um produto inativo (status do produto: "%").', v_prod_status;
  END IF;

  v_price_text := TRIM(COALESCE(v_comm->>'price', ''));
  IF v_price_text = '' OR v_price_text !~ '^[0-9]+(\.[0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'Preço de venda inválido: "%". Informe um valor monetário válido maior que zero.', v_price_text;
  END IF;
  v_offer_price := v_price_text::DECIMAL(10,2);
  IF v_offer_price <= 0 THEN
    RAISE EXCEPTION 'Preço de venda deve ser maior que zero para experiências pagas.';
  END IF;

  v_promo_text := TRIM(COALESCE(v_comm->>'promotional_price', ''));
  IF v_promo_text = '' THEN
    v_offer_promo := NULL;
  ELSE
    IF v_promo_text !~ '^[0-9]+(\.[0-9]{1,2})?$' THEN
      RAISE EXCEPTION 'Preço promocional inválido: "%".', v_promo_text;
    END IF;
    v_offer_promo := v_promo_text::DECIMAL(10,2);
    IF v_offer_promo < 0 OR v_offer_promo >= v_offer_price THEN
      RAISE EXCEPTION 'O preço promocional (%) deve ser maior ou igual a zero e estritamente menor que o preço de venda (%).', v_offer_promo, v_offer_price;
    END IF;
  END IF;

  IF (v_comm->'allow_cash_payment') IS NOT NULL AND pg_catalog.jsonb_typeof(v_comm->'allow_cash_payment') <> 'boolean' THEN
    RAISE EXCEPTION 'Campo allow_cash_payment deve ser booleano.';
  END IF;
  v_offer_allow_cash := COALESCE((v_comm->>'allow_cash_payment')::BOOLEAN, TRUE);

  v_max_inst_text := TRIM(COALESCE(v_comm->>'max_installments', '1'));
  IF v_max_inst_text !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Número máximo de parcelas inválido: "%".', v_max_inst_text;
  END IF;
  v_offer_max_inst := v_max_inst_text::INTEGER;
  IF v_offer_max_inst < 1 OR v_offer_max_inst > 12 THEN
    RAISE EXCEPTION 'Número máximo de parcelas deve estar entre 1 e 12.';
  END IF;
  IF v_offer_allow_cash IS FALSE AND v_offer_max_inst < 2 THEN
    RAISE EXCEPTION 'Quando pagamento à vista está desabilitado, max_installments deve ser no mínimo 2.';
  END IF;

  v_offer_inst_policy := TRIM(COALESCE(v_comm->>'installment_policy', 'no_interest'));
  IF v_offer_inst_policy NOT IN ('no_interest', 'gateway_standard') THEN
    RAISE EXCEPTION 'Política de parcelamento inválida: "%". Valores aceitos: no_interest, gateway_standard.', v_offer_inst_policy;
  END IF;

  -- Validação rigorosa de accepted_payment_methods (campo ausente -> padrão seguro; qualquer valor inválido -> erro controlado)
  IF NOT (v_comm ? 'accepted_payment_methods') THEN
    v_offer_methods := '["credit_card"]'::jsonb;
  ELSE
    v_offer_methods := v_comm->'accepted_payment_methods';

    IF v_offer_methods IS NULL OR pg_catalog.jsonb_typeof(v_offer_methods) = 'null' THEN
      RAISE EXCEPTION 'Campo accepted_payment_methods não pode ser null.';
    END IF;

    IF pg_catalog.jsonb_typeof(v_offer_methods) <> 'array' THEN
      RAISE EXCEPTION 'Campo accepted_payment_methods deve ser um array JSON (tipo recebido: %).', pg_catalog.jsonb_typeof(v_offer_methods);
    END IF;

    IF pg_catalog.jsonb_array_length(v_offer_methods) = 0 THEN
      RAISE EXCEPTION 'Campo accepted_payment_methods deve ser um array não vazio.';
    END IF;

    FOR v_method_elem IN
      SELECT elem.val
        FROM pg_catalog.jsonb_array_elements(v_offer_methods) AS elem(val)
    LOOP
      IF pg_catalog.jsonb_typeof(v_method_elem) = 'null' THEN
        RAISE EXCEPTION 'accepted_payment_methods não pode conter valores nulos.';
      END IF;

      IF pg_catalog.jsonb_typeof(v_method_elem) <> 'string' THEN
        RAISE EXCEPTION 'Cada item de accepted_payment_methods deve ser uma string de método válido (tipo recebido: %).', pg_catalog.jsonb_typeof(v_method_elem);
      END IF;

      v_method := TRIM(v_method_elem #>> '{}');
      IF v_method NOT IN ('credit_card', 'pix') THEN
        RAISE EXCEPTION 'Método de pagamento não suportado pelo gateway atual: "%".', v_method;
      END IF;
    END LOOP;

    SELECT pg_catalog.jsonb_agg(DISTINCT pg_catalog.to_jsonb(TRIM(elem.val #>> '{}')) ORDER BY pg_catalog.to_jsonb(TRIM(elem.val #>> '{}')))
      INTO v_offer_methods
      FROM pg_catalog.jsonb_array_elements(v_offer_methods) AS elem(val);
  END IF;

  IF v_offer_max_inst > 1 AND NOT EXISTS (
    SELECT 1
      FROM pg_catalog.jsonb_array_elements(v_offer_methods) AS elem(val)
     WHERE TRIM(elem.val #>> '{}') = 'credit_card'
  ) THEN
    RAISE EXCEPTION 'Parcelamento acima de 1x exige credit_card em accepted_payment_methods.';
  END IF;

  -- Janela de disponibilidade da oferta
  IF (v_comm->'is_indefinite') IS NOT NULL AND pg_catalog.jsonb_typeof(v_comm->'is_indefinite') <> 'boolean' THEN
    RAISE EXCEPTION 'Campo is_indefinite deve ser booleano.';
  END IF;
  v_offer_indef := COALESCE((v_comm->>'is_indefinite')::BOOLEAN, TRUE);

  IF v_offer_indef THEN
    v_offer_starts := NULL;
    v_offer_ends := NULL;
  ELSE
    v_offer_starts := CASE
      WHEN NULLIF(TRIM(COALESCE(v_comm->>'starts_at', '')), '') IS NULL THEN NULL
      ELSE (v_comm->>'starts_at')::TIMESTAMPTZ
    END;
    v_offer_ends := CASE
      WHEN NULLIF(TRIM(COALESCE(v_comm->>'ends_at', '')), '') IS NULL THEN NULL
      ELSE (v_comm->>'ends_at')::TIMESTAMPTZ
    END;

    IF v_offer_starts IS NULL AND v_offer_ends IS NULL THEN
      RAISE EXCEPTION 'Para oferta com prazo definido, informe starts_at e/ou ends_at.';
    END IF;
    IF v_offer_starts IS NOT NULL AND v_offer_ends IS NOT NULL AND v_offer_ends <= v_offer_starts THEN
      RAISE EXCEPTION 'A data de encerramento da oferta deve ser posterior à data de início.';
    END IF;
    IF v_offer_status = 'active' AND v_offer_ends IS NOT NULL AND v_offer_ends <= pg_catalog.now() THEN
      RAISE EXCEPTION 'Não é permitido ativar uma oferta cuja data de encerramento já expirou.';
    END IF;
  END IF;

  -- Duração e data de início do acesso concedido
  v_dur_text := TRIM(COALESCE(v_comm->>'access_duration_days', ''));
  IF v_dur_text = '' THEN
    v_access_duration_days := NULL;
  ELSE
    IF v_dur_text !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Duração do acesso inválida: "%". Informe um número inteiro positivo de dias.', v_dur_text;
    END IF;
    v_access_duration_days := v_dur_text::INTEGER;
    IF v_access_duration_days <= 0 OR v_access_duration_days > 36500 THEN
      RAISE EXCEPTION 'Duração do acesso deve estar entre 1 e 36500 dias.';
    END IF;
  END IF;

  v_access_starts_at := CASE
    WHEN NULLIF(TRIM(COALESCE(v_comm->>'access_starts_at', '')), '') IS NULL THEN NULL
    ELSE (v_comm->>'access_starts_at')::TIMESTAMPTZ
  END;

  -- 3. Criação do produto comercial
  v_slug_base := COALESCE(
    NULLIF(TRIM(BOTH '-' FROM pg_catalog.regexp_replace(pg_catalog.lower(v_prod_title), '[^a-z0-9]+', '-', 'g')), ''),
    'produto'
  );
  v_prod_slug := 'produto-' || v_slug_base || '-' || v_ts_suffix;

  INSERT INTO public.products (
    slug, title, description, thumbnail_url, billing_type, status, is_active, metadata
  ) VALUES (
    v_prod_slug, v_prod_title, v_prod_desc, v_exp_thumb, 'one_time', v_prod_status, (v_prod_status = 'active'), '{}'::jsonb
  )
  RETURNING * INTO v_prod_rec;

  -- 4. Vínculo produto -> experiência recém-criada
  INSERT INTO public.product_experiences (product_id, experience_id, access_duration_days, access_starts_at)
  VALUES (v_prod_rec.id, v_exp_rec.id, v_access_duration_days, v_access_starts_at);

  v_links := v_links || pg_catalog.jsonb_build_object(
    'product_id', v_prod_rec.id,
    'experience_id', v_exp_rec.id,
    'access_duration_days', v_access_duration_days,
    'access_starts_at', v_access_starts_at
  );

  -- 5. Validação e vínculo de experiências adicionais via jsonb_array_elements
  IF (v_comm ? 'extra_experience_ids') AND pg_catalog.jsonb_typeof(v_comm->'extra_experience_ids') <> 'null' THEN
    IF pg_catalog.jsonb_typeof(v_comm->'extra_experience_ids') <> 'array' THEN
      RAISE EXCEPTION 'extra_experience_ids deve ser um array de IDs numéricos (tipo recebido: %).', pg_catalog.jsonb_typeof(v_comm->'extra_experience_ids');
    END IF;

    FOR v_extra_elem IN
      SELECT extra_ids.val
        FROM pg_catalog.jsonb_array_elements(v_comm->'extra_experience_ids') AS extra_ids(val)
    LOOP
      IF pg_catalog.jsonb_typeof(v_extra_elem) = 'null' THEN
        RAISE EXCEPTION 'extra_experience_ids não pode conter valores nulos.';
      END IF;

      IF pg_catalog.jsonb_typeof(v_extra_elem) NOT IN ('number', 'string') THEN
        RAISE EXCEPTION 'ID de experiência adicional inválido (tipo recebido: %).', pg_catalog.jsonb_typeof(v_extra_elem);
      END IF;

      v_extra_raw := TRIM(v_extra_elem #>> '{}');
      IF v_extra_raw = '' OR v_extra_raw !~ '^[0-9]+$' THEN
        RAISE EXCEPTION 'ID de experiência adicional inválido: "%".', v_extra_raw;
      END IF;

      v_extra_exp_id := v_extra_raw::BIGINT;
      IF v_extra_exp_id <= 0 THEN
        RAISE EXCEPTION 'ID de experiência adicional deve ser positivo: %.', v_extra_exp_id;
      END IF;

      IF v_extra_exp_id <> v_exp_rec.id THEN
        SELECT e.status
          INTO v_extra_exp_status
          FROM public.experiences e
         WHERE e.id = v_extra_exp_id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Experiência adicional ID % não encontrada.', v_extra_exp_id;
        END IF;

        IF v_extra_exp_status = 'archived' THEN
          RAISE EXCEPTION 'Experiência adicional ID % está arquivada e não é elegível para vinculação comercial.', v_extra_exp_id;
        END IF;

        INSERT INTO public.product_experiences (product_id, experience_id, access_duration_days, access_starts_at)
        VALUES (v_prod_rec.id, v_extra_exp_id, v_access_duration_days, v_access_starts_at)
        ON CONFLICT (product_id, experience_id) DO NOTHING;

        IF FOUND THEN
          v_links := v_links || pg_catalog.jsonb_build_object(
            'product_id', v_prod_rec.id,
            'experience_id', v_extra_exp_id,
            'access_duration_days', v_access_duration_days,
            'access_starts_at', v_access_starts_at
          );
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- 6. Criação da primeira oferta comercial
  v_offer_title := COALESCE(NULLIF(TRIM(COALESCE(v_comm->>'offer_title', '')), ''), v_prod_title);
  v_offer_desc := COALESCE(v_comm->>'offer_description', v_prod_desc);
  v_slug_base := COALESCE(
    NULLIF(TRIM(BOTH '-' FROM pg_catalog.regexp_replace(pg_catalog.lower(v_offer_title), '[^a-z0-9]+', '-', 'g')), ''),
    'oferta'
  );
  v_offer_slug := 'oferta-' || v_slug_base || '-' || v_ts_suffix;

  INSERT INTO public.offers (
    product_id, slug, title, description, price, promotional_price,
    currency, billing_mode, allow_cash_payment, max_installments,
    installment_policy, accepted_payment_methods, starts_at, ends_at,
    is_indefinite, status, access_duration_days, access_starts_at, is_default, metadata
  ) VALUES (
    v_prod_rec.id, v_offer_slug, v_offer_title, v_offer_desc, v_offer_price, v_offer_promo,
    'BRL', 'one_time', v_offer_allow_cash, v_offer_max_inst,
    v_offer_inst_policy, v_offer_methods, v_offer_starts, v_offer_ends,
    v_offer_indef, v_offer_status, v_access_duration_days, v_access_starts_at, TRUE, '{}'::jsonb
  )
  RETURNING * INTO v_offer_rec;

  RETURN pg_catalog.jsonb_build_object(
    'experience', pg_catalog.to_jsonb(v_exp_rec),
    'product', pg_catalog.to_jsonb(v_prod_rec),
    'offer', pg_catalog.to_jsonb(v_offer_rec),
    'product_experiences', v_links
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_experience_integrated(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_experience_integrated(JSONB) TO service_role;

-- ==============================================================================
-- 9B. FUNÇÃO TRANSACIONAL ENDURECIDA: confirm_order_payment(JSONB)
--     Garante atomicidade completa entre:
--       1. Registro/confirmação em public.payments (status='completed', valor exato)
--       2. Transição em public.orders (status='paid')
--       3. Concessão idempotente de public.access_grants (origin_type='purchase',
--          origin_id=order.id)
--     Bloqueia confirmação duplicada e divergência de valor ou status inválido.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.confirm_order_payment(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order_id BIGINT;
  v_payment_method TEXT;
  v_installments INTEGER;
  v_amount DECIMAL(10,2);
  v_provider TEXT;
  v_tx_id TEXT;
  v_gw_response JSONB;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_pending_payment_id BIGINT;
  v_grant public.access_grants%ROWTYPE;
  v_grants_json JSONB := '[]'::jsonb;
  v_exp_item JSONB;
  v_exp_id BIGINT;
  v_dur_days INTEGER;
  v_starts_at TIMESTAMPTZ;
  v_valid_until TIMESTAMPTZ;
  v_pe RECORD;
  v_granted_count INTEGER := 0;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Payload inválido para confirm_order_payment.';
  END IF;

  IF NULLIF(TRIM(COALESCE(p_payload->>'order_id', '')), '') IS NULL
     OR (p_payload->>'order_id') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'order_id inválido para confirmação de pagamento.';
  END IF;
  v_order_id := (p_payload->>'order_id')::BIGINT;

  v_payment_method := TRIM(COALESCE(p_payload->>'payment_method', 'credit_card'));
  IF v_payment_method NOT IN ('credit_card', 'pix', 'bank_slip', 'mock_checkout') THEN
    RAISE EXCEPTION 'Método de pagamento inválido: "%".', v_payment_method;
  END IF;

  v_installments := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'installments', '')), '')::INTEGER, 1);
  v_provider := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'provider', '')), ''), 'rede');
  v_tx_id := NULLIF(TRIM(COALESCE(p_payload->>'gateway_transaction_id', '')), '');
  v_gw_response := COALESCE(p_payload->'gateway_response', '{}'::jsonb);

  IF NULLIF(TRIM(COALESCE(p_payload->>'amount', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Valor do pagamento (amount) é obrigatório.';
  END IF;
  v_amount := (p_payload->>'amount')::DECIMAL(10,2);

  -- Bloqueia o pedido para evitar concorrência / confirmação dupla
  SELECT *
    INTO v_order
    FROM public.orders o
   WHERE o.id = v_order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido #% não encontrado.', v_order_id;
  END IF;

  IF v_order.status = 'paid' THEN
    RAISE EXCEPTION 'Confirmação duplicada bloqueada: pedido #% já foi pago e confirmado.', v_order_id;
  END IF;

  IF v_order.status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Não é possível confirmar pagamento para pedido #% com status "%".', v_order_id, v_order.status;
  END IF;

  IF v_amount <> v_order.total_amount THEN
    RAISE EXCEPTION 'Consistência financeira: valor pago (%) diverge do total do pedido #% (%).', v_amount, v_order_id, v_order.total_amount;
  END IF;

  IF v_installments < 1 OR v_installments > v_order.max_installments_snapshot THEN
    RAISE EXCEPTION 'Número de parcelas (%) excede o máximo permitido pelo snapshot do pedido (%).', v_installments, v_order.max_installments_snapshot;
  END IF;

  -- Se existir pagamento pendente compatível (ex.: PIX gerado aguardando quitação), atualiza-o; senão insere
  SELECT p.id
    INTO v_pending_payment_id
    FROM public.payments p
   WHERE p.order_id = v_order_id
     AND p.status = 'pending'
     AND (v_tx_id IS NULL OR p.gateway_transaction_id IS NULL OR p.gateway_transaction_id = v_tx_id)
   ORDER BY p.id DESC
   LIMIT 1
     FOR UPDATE;

  IF v_pending_payment_id IS NOT NULL THEN
    UPDATE public.payments
       SET status = 'completed',
           payment_method = v_payment_method,
           installments = v_installments,
           amount = v_amount,
           provider = v_provider,
           gateway_transaction_id = COALESCE(v_tx_id, gateway_transaction_id),
           gateway_response = v_gw_response,
           paid_at = pg_catalog.now()
     WHERE id = v_pending_payment_id
     RETURNING * INTO v_payment;
  ELSE
    INSERT INTO public.payments (
      order_id, provider, payment_method, installments, status,
      amount, gateway_transaction_id, gateway_response, paid_at
    ) VALUES (
      v_order_id, v_provider, v_payment_method, v_installments, 'completed',
      v_amount, v_tx_id, v_gw_response, pg_catalog.now()
    )
    RETURNING * INTO v_payment;
  END IF;

  -- Atualiza pedido para 'paid' (validado pelo trigger trg_orders_protect_snapshot)
  UPDATE public.orders
     SET status = 'paid',
         installments_chosen = v_installments,
         updated_at = pg_catalog.now()
   WHERE id = v_order_id
   RETURNING * INTO v_order;

  -- Concede acessos a partir do snapshot imutável do pedido
  IF v_order.granted_experiences_snapshot IS NOT NULL
     AND pg_catalog.jsonb_typeof(v_order.granted_experiences_snapshot) = 'array'
     AND pg_catalog.jsonb_array_length(v_order.granted_experiences_snapshot) > 0 THEN
    FOR v_exp_item IN
      SELECT elem.val
        FROM pg_catalog.jsonb_array_elements(v_order.granted_experiences_snapshot) AS elem(val)
    LOOP
      v_exp_id := (v_exp_item->>'experience_id')::BIGINT;
      v_dur_days := NULLIF(TRIM(COALESCE(v_exp_item->>'access_duration_days', '')), '')::INTEGER;
      v_starts_at := NULLIF(TRIM(COALESCE(v_exp_item->>'access_starts_at', '')), '')::TIMESTAMPTZ;
      v_valid_until := CASE
        WHEN v_dur_days IS NOT NULL THEN
          pg_catalog.greatest(COALESCE(v_starts_at, pg_catalog.now()), pg_catalog.now()) + pg_catalog.make_interval(days => v_dur_days)
        ELSE NULL
      END;

      INSERT INTO public.access_grants (
        user_id, experience_id, origin_type, origin_id, legacy_enrollment_id,
        status, starts_at, valid_until, metadata
      ) VALUES (
        v_order.user_id, v_exp_id, 'purchase', v_order.id, NULL,
        'active', v_starts_at, v_valid_until,
        pg_catalog.jsonb_build_object('order_id', v_order.id, 'payment_id', v_payment.id, 'product_id', v_order.product_id, 'offer_id', v_order.offer_id)
      )
      ON CONFLICT (user_id, experience_id, origin_type, origin_id) WHERE origin_id IS NOT NULL DO NOTHING
      RETURNING * INTO v_grant;

      IF v_grant.id IS NOT NULL THEN
        v_grants_json := v_grants_json || pg_catalog.to_jsonb(v_grant);
        v_granted_count := v_granted_count + 1;
      END IF;
    END LOOP;
  END IF;

  -- Fallback determinístico via product_experiences se o snapshot não estava preenchido
  IF v_granted_count = 0 AND v_order.product_id IS NOT NULL THEN
    FOR v_pe IN
      SELECT pe.experience_id, pe.access_duration_days, pe.access_starts_at
        FROM public.product_experiences pe
       WHERE pe.product_id = v_order.product_id
       ORDER BY pe.id
    LOOP
      v_valid_until := CASE
        WHEN v_pe.access_duration_days IS NOT NULL THEN
          pg_catalog.greatest(COALESCE(v_pe.access_starts_at, pg_catalog.now()), pg_catalog.now()) + pg_catalog.make_interval(days => v_pe.access_duration_days)
        ELSE NULL
      END;

      INSERT INTO public.access_grants (
        user_id, experience_id, origin_type, origin_id, legacy_enrollment_id,
        status, starts_at, valid_until, metadata
      ) VALUES (
        v_order.user_id, v_pe.experience_id, 'purchase', v_order.id, NULL,
        'active', v_pe.access_starts_at, v_valid_until,
        pg_catalog.jsonb_build_object('order_id', v_order.id, 'payment_id', v_payment.id, 'product_id', v_order.product_id)
      )
      ON CONFLICT (user_id, experience_id, origin_type, origin_id) WHERE origin_id IS NOT NULL DO NOTHING
      RETURNING * INTO v_grant;

      IF v_grant.id IS NOT NULL THEN
        v_grants_json := v_grants_json || pg_catalog.to_jsonb(v_grant);
      END IF;
    END LOOP;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'order', pg_catalog.to_jsonb(v_order),
    'payment', pg_catalog.to_jsonb(v_payment),
    'access_grants', v_grants_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_order_payment(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_order_payment(JSONB) TO service_role;

-- ==============================================================================
-- 9C. FUNÇÃO TRANSACIONAL ENDURECIDA: refund_order_payment(JSONB)
--     Executa estorno atômico entre payments ('refunded'), orders ('refunded')
--     e revogação isolada exclusivamente dos access_grants de origin_type='purchase'
--     e origin_id=order_id (preservando outros pedidos, manual_grant e legacy_enrollment).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.refund_order_payment(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order_id BIGINT;
  v_payment_id BIGINT;
  v_reason TEXT;
  v_gw_response JSONB;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_revoked_exp_ids JSONB := '[]'::jsonb;
  v_revoked_count INTEGER := 0;
  v_grant_rec RECORD;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Payload inválido para refund_order_payment.';
  END IF;

  IF NULLIF(TRIM(COALESCE(p_payload->>'order_id', '')), '') IS NOT NULL THEN
    v_order_id := (p_payload->>'order_id')::BIGINT;
  ELSIF NULLIF(TRIM(COALESCE(p_payload->>'payment_id', '')), '') IS NOT NULL THEN
    v_payment_id := (p_payload->>'payment_id')::BIGINT;
    SELECT p.order_id INTO v_order_id FROM public.payments p WHERE p.id = v_payment_id;
    IF v_order_id IS NULL THEN
      RAISE EXCEPTION 'Pagamento #% não encontrado para estorno.', v_payment_id;
    END IF;
  ELSE
    RAISE EXCEPTION 'Informe order_id ou payment_id para estorno.';
  END IF;

  v_reason := COALESCE(NULLIF(TRIM(COALESCE(p_payload->>'reason', '')), ''), 'Estorno administrativo');
  v_gw_response := COALESCE(p_payload->'gateway_response', '{}'::jsonb);

  SELECT *
    INTO v_order
    FROM public.orders o
   WHERE o.id = v_order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido #% não encontrado.', v_order_id;
  END IF;

  IF v_order.status = 'refunded' THEN
    RAISE EXCEPTION 'Pedido #% já foi estornado anteriormente.', v_order_id;
  END IF;

  IF v_order.status <> 'paid' THEN
    RAISE EXCEPTION 'Apenas pedidos com status "paid" podem ser estornados (status atual: "%").', v_order.status;
  END IF;

  UPDATE public.payments p
     SET status = 'refunded',
         refunded_at = pg_catalog.now(),
         gateway_response = CASE
           WHEN v_gw_response = '{}'::jsonb THEN p.gateway_response
           ELSE v_gw_response
         END
   WHERE p.order_id = v_order_id
     AND p.status = 'completed'
   RETURNING * INTO v_payment;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nenhum pagamento concluído encontrado para estornar no pedido #%.', v_order_id;
  END IF;

  UPDATE public.orders
     SET status = 'refunded',
         updated_at = pg_catalog.now()
   WHERE id = v_order_id
   RETURNING * INTO v_order;

  FOR v_grant_rec IN
    UPDATE public.access_grants ag
       SET status = 'revoked',
           updated_at = pg_catalog.now(),
           metadata = ag.metadata || pg_catalog.jsonb_build_object('revoked_reason', v_reason, 'revoked_at', pg_catalog.now())
     WHERE ag.origin_type = 'purchase'
       AND ag.origin_id = v_order_id
       AND ag.status = 'active'
     RETURNING ag.id, ag.experience_id
  LOOP
    v_revoked_count := v_revoked_count + 1;
    v_revoked_exp_ids := v_revoked_exp_ids || pg_catalog.to_jsonb(v_grant_rec.experience_id);
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'order', pg_catalog.to_jsonb(v_order),
    'payment', pg_catalog.to_jsonb(v_payment),
    'revoked_grants_count', v_revoked_count,
    'affected_experience_ids', v_revoked_exp_ids
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refund_order_payment(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_order_payment(JSONB) TO service_role;

-- ==============================================================================
-- 10. SINCRONIZAÇÃO MONOTÔNICA DE SEQUÊNCIAS EM TODAS AS 17 TABELAS
-- ==============================================================================
DO $$
DECLARE
  v_tbl TEXT;
  v_seq TEXT;
  v_max BIGINT;
  v_curr_last BIGINT;
  v_is_called BOOLEAN;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'public.profiles',
    'public.experiences',
    'public.modules',
    'public.contents',
    'public.module_contents',
    'public.products',
    'public.product_experiences',
    'public.offers',
    'public.orders',
    'public.order_items',
    'public.payments',
    'public.access_grants',
    'public.coupons',
    'public.content_progress',
    'public.certificates',
    'public.audit_logs',
    'public.payment_gateway_configs'
  ]
  LOOP
    v_seq := pg_get_serial_sequence(v_tbl, 'id');
    IF v_seq IS NOT NULL THEN
      EXECUTE format('SELECT MAX(id) FROM %s', v_tbl) INTO v_max;
      IF v_max IS NOT NULL AND v_max > 0 THEN
        EXECUTE format('SELECT last_value, is_called FROM %s', v_seq) INTO v_curr_last, v_is_called;
        IF NOT v_is_called OR v_curr_last IS NULL OR v_curr_last < v_max THEN
          PERFORM setval(v_seq, v_max, true);
        END IF;
      END IF;
    END IF;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
