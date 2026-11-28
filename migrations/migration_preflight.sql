-- ==============================================================================
-- ETAPA 1: MIGRATION PREFLIGHT (DIAGNÓSTICO ESTRITAMENTE SOMENTE LEITURA)
-- Projeto: Poli Felicidade EAD
-- Finalidade: Validar pré-requisitos das migrations 005 e 006 no Supabase
--             SEM alterar schema, privilégios, sequências ou registros.
-- Garantia:   Apenas instruções SELECT / WITH. Zero CREATE, ALTER, DROP,
--             INSERT, UPDATE, DELETE, GRANT, REVOKE, TRUNCATE, CALL ou DO.
-- Resiliência: Tabelas, colunas, papéis ou sequências ausentes são reportados
--              como linhas de diagnóstico, sem interromper as demais consultas.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. CONTEXTO DO EXECUTOR, VERSÃO DO POSTGRESQL E ACL DO SCHEMA public
--    PUBLIC é um pseudo-grupo (grantee = 0 no ACL), não um papel comum.
--    A verificação de CREATE/USAGE para PUBLIC usa pg_catalog.aclexplode.
-- ------------------------------------------------------------------------------
SELECT
  '1_EXECUTOR_AND_SCHEMA' AS check_section,
  current_user AS executor_current_user,
  session_user AS executor_session_user,
  pg_catalog.version() AS postgres_version,
  CASE
    WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
      THEN pg_catalog.pg_has_role(current_user, 'postgres', 'MEMBER')
    ELSE NULL
  END AS is_member_of_postgres,
  CASE
    WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'supabase_admin')
      THEN pg_catalog.pg_has_role(current_user, 'supabase_admin', 'MEMBER')
    ELSE NULL
  END AS is_member_of_supabase_admin,
  EXISTS (
    SELECT 1
      FROM pg_catalog.pg_namespace ns
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(ns.nspacl, pg_catalog.acldefault('n', ns.nspowner))
      ) AS acl
     WHERE ns.nspname = 'public'
       AND acl.grantee = 0
       AND acl.privilege_type = 'CREATE'
  ) AS public_can_create_in_public_via_acl,
  EXISTS (
    SELECT 1
      FROM pg_catalog.pg_namespace ns
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(ns.nspacl, pg_catalog.acldefault('n', ns.nspowner))
      ) AS acl
     WHERE ns.nspname = 'public'
       AND acl.grantee = 0
       AND acl.privilege_type = 'USAGE'
  ) AS public_has_usage_in_public_via_acl,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    THEN pg_catalog.has_schema_privilege('anon', 'public', 'CREATE') ELSE NULL END AS anon_can_create_in_public,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    THEN pg_catalog.has_schema_privilege('authenticated', 'public', 'CREATE') ELSE NULL END AS authenticated_can_create_in_public,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
    THEN pg_catalog.has_schema_privilege('service_role', 'public', 'USAGE') ELSE NULL END AS service_role_has_usage_in_public;

-- ------------------------------------------------------------------------------
-- 2. ESTRUTURA REAL DAS TABELAS LEGADAS VS PRÉ-VALIDAÇÃO DA MIGRATION 005 E 006
--    Inclui verificação de metadados de public.users.password (sem ler valores).
-- ------------------------------------------------------------------------------
WITH expected_legacy(tbl, col, expected_type, required_by) AS (
  VALUES
    ('users',           'id',             'bigint',                   '005+006'),
    ('users',           'name',           'text',                     '005+006'),
    ('users',           'email',          'text',                     '005+006'),
    ('users',           'password',       'text',                     'legacy_preserved'),
    ('users',           'role',           'text',                     '005+006'),
    ('users',           'created_at',     'timestamp with time zone', '005+006'),
    ('courses',         'id',             'bigint',                   '005+006'),
    ('courses',         'title',          'text',                     '005+006'),
    ('courses',         'description',    'text',                     '005+006'),
    ('courses',         'thumbnail',      'text',                     '005+006'),
    ('courses',         'price',          'numeric',                  '005+006'),
    ('courses',         'created_at',     'timestamp with time zone', '005+006'),
    ('modules',         'id',             'bigint',                   '005+006'),
    ('modules',         'course_id',      'bigint',                   '005+006'),
    ('modules',         'title',          'text',                     '005+006'),
    ('modules',         'order_index',    'integer',                  '005+006'),
    ('modules',         'created_at',     'timestamp with time zone', '005+006'),
    ('lessons',         'id',             'bigint',                   '005+006'),
    ('lessons',         'module_id',      'bigint',                   '005+006'),
    ('lessons',         'title',          'text',                     '005+006'),
    ('lessons',         'content',        'text',                     '005+006'),
    ('lessons',         'video_url',      'text',                     '005+006'),
    ('lessons',         'attachment_url', 'text',                     '005+006'),
    ('lessons',         'order_index',    'integer',                  '005+006'),
    ('lessons',         'created_at',     'timestamp with time zone', '005+006'),
    ('enrollments',     'id',             'bigint',                   '005+006'),
    ('enrollments',     'user_id',        'bigint',                   '005+006'),
    ('enrollments',     'course_id',      'bigint',                   '005+006'),
    ('enrollments',     'status',         'text',                     '005+006'),
    ('enrollments',     'price_paid',     'numeric',                  '005+006'),
    ('enrollments',     'created_at',     'timestamp with time zone', '005+006'),
    ('lesson_progress', 'id',             'bigint',                   '005+006'),
    ('lesson_progress', 'user_id',        'bigint',                   '005+006'),
    ('lesson_progress', 'lesson_id',      'bigint',                   '005+006'),
    ('lesson_progress', 'completed',      'boolean',                  '005+006'),
    ('lesson_progress', 'completed_at',   'timestamp with time zone', '005+006'),
    ('transactions',    'id',             'bigint',                   '005+006'),
    ('transactions',    'user_id',        'bigint',                   '005+006'),
    ('transactions',    'course_id',      'bigint',                   '005+006'),
    ('transactions',    'amount',         'numeric',                  '005+006'),
    ('transactions',    'payment_method', 'text',                     '005+006'),
    ('transactions',    'status',         'text',                     '005+006'),
    ('transactions',    'created_at',     'timestamp with time zone', '005+006'),
    ('questions',       'id',             'bigint',                   '006')
)
SELECT
  '2_LEGACY_COLUMNS_CHECK' AS check_section,
  e.tbl AS table_name,
  e.col AS column_name,
  e.expected_type,
  c.data_type AS actual_type,
  c.is_nullable,
  e.required_by,
  CASE
    WHEN t.tablename IS NULL THEN 'BLOCKER_MISSING_TABLE'
    WHEN c.column_name IS NULL THEN 'BLOCKER_MISSING_COLUMN'
    WHEN c.data_type <> e.expected_type THEN 'BLOCKER_TYPE_MISMATCH'
    ELSE 'OK'
  END AS compatibility_status
FROM expected_legacy e
LEFT JOIN pg_catalog.pg_tables t
  ON t.schemaname = 'public'
 AND t.tablename = e.tbl
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = e.tbl
 AND c.column_name = e.col
ORDER BY
  CASE WHEN t.tablename IS NULL OR c.column_name IS NULL OR c.data_type <> e.expected_type THEN 0 ELSE 1 END,
  e.tbl,
  e.col;

-- ------------------------------------------------------------------------------
-- 3. EXISTÊNCIA PRÉVIA DAS 17 TABELAS DA 005 E VERIFICAÇÃO DE COLUNAS / BLOQUEIOS
-- ------------------------------------------------------------------------------
WITH target_tables(tbl, category) AS (
  VALUES
    ('profiles',                '005_new_table'),
    ('experiences',             '005_new_or_existing'),
    ('modules',                 '005_evolved_legacy'),
    ('contents',                '005_new_table'),
    ('module_contents',         '005_new_table'),
    ('products',                '005_new_or_existing'),
    ('product_experiences',     '005_new_or_existing'),
    ('offers',                  '005_new_or_existing'),
    ('orders',                  '005_new_or_existing'),
    ('order_items',             '005_new_or_existing'),
    ('payments',                '005_new_or_existing'),
    ('access_grants',           '005_new_or_existing'),
    ('coupons',                 '005_new_or_existing'),
    ('content_progress',        '005_new_or_existing'),
    ('certificates',            '005_new_table'),
    ('audit_logs',              '005_new_table'),
    ('payment_gateway_configs', '005_new_table'),
    ('users',                   '006_legacy'),
    ('courses',                 '006_legacy'),
    ('lessons',                 '006_legacy'),
    ('enrollments',             '006_legacy'),
    ('transactions',            '006_legacy'),
    ('lesson_progress',         '006_legacy'),
    ('questions',               '006_legacy')
)
SELECT
  '3A_TABLE_EXISTENCE' AS check_section,
  tt.tbl AS table_name,
  tt.category,
  (t.tablename IS NOT NULL) AS exists_in_public,
  t.tableowner AS current_owner,
  (
    SELECT pg_catalog.count(*)
      FROM information_schema.columns ic
     WHERE ic.table_schema = 'public'
       AND ic.table_name = tt.tbl
  ) AS column_count,
  CASE
    WHEN tt.tbl = 'experiences' AND EXISTS (
      SELECT 1 FROM information_schema.columns ic
       WHERE ic.table_schema = 'public' AND ic.table_name = 'experiences' AND ic.column_name = 'price'
    ) THEN 'BLOCKER_EXPERIENCES_HAS_PRICE_COLUMN'
    WHEN tt.category = '006_legacy' AND t.tablename IS NULL THEN 'BLOCKER_LEGACY_TABLE_MISSING'
    WHEN t.tablename IS NOT NULL THEN 'ALREADY_EXISTS_WILL_VALIDATE_4B'
    ELSE 'NOT_EXISTS_WILL_CREATE_IN_005'
  END AS preflight_status
FROM target_tables tt
LEFT JOIN pg_catalog.pg_tables t
  ON t.schemaname = 'public'
 AND t.tablename = tt.tbl
ORDER BY tt.category, tt.tbl;

-- 3B. Verificação das colunas esperadas pela Seção 4B.2 da 005 nas tabelas que já existam
WITH expected_005_cols(tbl, col, expected_type) AS (
  VALUES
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
    ('payments',                'provider',                     'text'),
    ('payments',                'payment_method',               'text'),
    ('payments',                'installments',                 'integer'),
    ('payments',                'status',                       'text'),
    ('payments',                'amount',                       'numeric'),
    ('payments',                'gateway_transaction_id',       'text'),
    ('payments',                'gateway_response',             'jsonb'),
    ('payments',                'refunded_at',                  'timestamp with time zone'),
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
)
SELECT
  '3B_PREEXISTING_005_COLUMNS' AS check_section,
  e.tbl AS table_name,
  e.col AS column_name,
  e.expected_type,
  c.data_type AS actual_type,
  CASE
    WHEN t.tablename IS NULL THEN 'TABLE_NOT_CREATED_YET'
    WHEN c.column_name IS NULL AND e.tbl IN ('experiences', 'modules', 'products', 'product_experiences', 'orders', 'order_items', 'payments', 'access_grants')
      THEN 'WILL_BE_ADDED_BY_ALTER_IN_005'
    WHEN c.column_name IS NULL THEN 'POTENTIAL_BLOCKER_MISSING_COL_ON_EXISTING_TABLE'
    WHEN c.data_type <> e.expected_type THEN 'BLOCKER_TYPE_MISMATCH'
    ELSE 'OK'
  END AS preflight_status
FROM expected_005_cols e
LEFT JOIN pg_catalog.pg_tables t
  ON t.schemaname = 'public'
 AND t.tablename = e.tbl
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = e.tbl
 AND c.column_name = e.col
ORDER BY
  CASE
    WHEN t.tablename IS NOT NULL AND c.data_type <> e.expected_type THEN 0
    WHEN t.tablename IS NOT NULL AND c.column_name IS NULL THEN 1
    WHEN t.tablename IS NOT NULL THEN 2
    ELSE 3
  END,
  e.tbl,
  e.col;

-- ------------------------------------------------------------------------------
-- 4. CONSTRAINTS EXISTENTES E DETECÇÃO DE CONFLITOS LEGADOS (CHECK, UNIQUE, FK)
-- ------------------------------------------------------------------------------
SELECT
  '4A_EXISTING_CONSTRAINTS' AS check_section,
  tbl.relname AS table_name,
  c.conname AS constraint_name,
  CASE c.contype
    WHEN 'c' THEN 'CHECK'
    WHEN 'u' THEN 'UNIQUE'
    WHEN 'p' THEN 'PRIMARY KEY'
    WHEN 'f' THEN 'FOREIGN KEY'
    WHEN 'x' THEN 'EXCLUDE'
    ELSE c.contype::TEXT
  END AS constraint_type,
  c.confdeltype AS fk_on_delete_code,
  pg_catalog.pg_get_constraintdef(c.oid, true) AS definition,
  CASE
    WHEN tbl.relname = 'access_grants'
     AND c.contype = 'u'
     AND pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.pg_get_constraintdef(c.oid, true)), '\s+', ' ', 'g') = 'unique (user_id, experience_id, origin_type)'
      THEN 'BLOCKER_4B4_OLD_ACCESS_GRANTS_UNIQUE'
    WHEN tbl.relname = 'experiences' AND c.contype = 'c'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) ~* 'access_level'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) !~* 'restricted'
      THEN 'BLOCKER_4B4_OLD_EXPERIENCES_ACCESS_LEVEL_CHECK'
    WHEN tbl.relname = 'access_grants' AND c.contype = 'c'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) ~* 'origin_type'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) !~* 'legacy_enrollment'
      THEN 'BLOCKER_4B4_OLD_ACCESS_GRANTS_ORIGIN_CHECK'
    WHEN tbl.relname = 'contents' AND c.contype = 'c'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) ~* 'content_type'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) !~* 'reflection'
      THEN 'BLOCKER_4B4_OLD_CONTENTS_TYPE_CHECK'
    WHEN tbl.relname = 'products' AND c.contype = 'c'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) ~* 'billing_type'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) ~* 'subscription'
      THEN 'BLOCKER_4B4_OLD_PRODUCTS_SUBSCRIPTION_CHECK'
    WHEN tbl.relname = 'content_progress' AND c.contype = 'u'
     AND pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.pg_get_constraintdef(c.oid, true)), '\s+', ' ', 'g') = 'unique (user_id, content_id, experience_id)'
     AND c.conname <> 'content_progress_user_id_content_id_experience_id_key'
      THEN 'BLOCKER_UNEXPECTED_CONTENT_PROGRESS_UNIQUE_NAME'
    WHEN tbl.relname = 'product_experiences' AND c.contype = 'f'
     AND pg_catalog.pg_get_constraintdef(c.oid, true) ~* 'REFERENCES products\('
     AND c.confdeltype <> 'c'
      THEN 'BLOCKER_4B5_FK_ON_DELETE_NOT_CASCADE'
    ELSE 'INFO'
  END AS compatibility_flag
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_class tbl ON tbl.oid = c.conrelid
JOIN pg_catalog.pg_namespace ns ON ns.oid = tbl.relnamespace
WHERE ns.nspname = 'public'
  AND tbl.relname IN (
    'profiles', 'experiences', 'modules', 'contents', 'module_contents',
    'products', 'product_experiences', 'offers', 'orders', 'order_items',
    'payments', 'access_grants', 'coupons', 'content_progress', 'certificates',
    'audit_logs', 'payment_gateway_configs',
    'users', 'courses', 'lessons', 'enrollments', 'transactions',
    'lesson_progress', 'questions'
  )
ORDER BY
  CASE WHEN compatibility_flag LIKE 'BLOCKER%' THEN 0 ELSE 1 END,
  tbl.relname,
  c.contype,
  c.conname;

-- ------------------------------------------------------------------------------
-- 5. ÍNDICES EXISTENTES E AUDITORIA DOS 8 ÍNDICES CRÍTICOS DA 005 (SEÇÃO 4B.6)
-- ------------------------------------------------------------------------------
WITH expected_indexes(idx_name, expected_table, expected_cols, expected_pred) AS (
  VALUES
    ('uq_offers_one_default_per_product',      'offers',           'product_id',                                 '(is_default = true)'),
    ('uq_payments_one_completed_per_order',    'payments',         'order_id',                                   '(status = ''completed'')'),
    ('uq_payments_gateway_tx',                 'payments',         'provider,gateway_transaction_id',            '((gateway_transaction_id IS NOT NULL) AND (status = ANY (ARRAY[''completed'', ''refunded''])))'),
    ('uq_access_grants_origin_id',             'access_grants',    'user_id,experience_id,origin_type,origin_id', '(origin_id IS NOT NULL)'),
    ('uq_access_grants_legacy_enrollment_id',  'access_grants',    'legacy_enrollment_id',                       '(legacy_enrollment_id IS NOT NULL)'),
    ('uq_access_grants_free_tier',             'access_grants',    'user_id,experience_id',                      '(origin_type = ''free_tier'')'),
    ('uq_content_progress_with_experience',    'content_progress', 'user_id,content_id,experience_id',           '(experience_id IS NOT NULL)'),
    ('uq_content_progress_without_experience', 'content_progress', 'user_id,content_id',                         '(experience_id IS NULL)')
)
SELECT
  '5A_CRITICAL_INDEXES_CHECK' AS check_section,
  ei.idx_name,
  ei.expected_table,
  tbl_cls.relname AS actual_table,
  am.amname AS actual_am,
  ix.indisunique,
  ix.indisvalid,
  ix.indisready,
  (ix.indexprs IS NOT NULL) AS has_expressions,
  (
    SELECT pg_catalog.string_agg(att.attname, ',' ORDER BY k.ord)
      FROM pg_catalog.unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_catalog.pg_attribute att
        ON att.attrelid = ix.indrelid
       AND att.attnum = k.attnum
       AND NOT att.attisdropped
  ) AS actual_cols,
  ei.expected_cols,
  pg_catalog.regexp_replace(
    pg_catalog.replace(COALESCE(pg_catalog.pg_get_expr(ix.indpred, ix.indrelid), ''), '::text', ''),
    '\s+', ' ', 'g'
  ) AS actual_pred_norm,
  ei.expected_pred,
  pg_catalog.pg_get_indexdef(idx_cls.oid) AS actual_indexdef,
  CASE
    WHEN idx_cls.oid IS NULL THEN 'NOT_CREATED_YET_WILL_CREATE_IN_005'
    WHEN tbl_cls.relname <> ei.expected_table
      OR ix.indisunique IS NOT TRUE
      OR ix.indisvalid IS NOT TRUE
      OR ix.indisready IS NOT TRUE
      OR am.amname <> 'btree'
      OR ix.indexprs IS NOT NULL
      THEN 'BLOCKER_DIVERGENT_INDEX_DEF'
    ELSE 'EXISTS_CHECK_COLS_AND_PRED'
  END AS preflight_status
FROM expected_indexes ei
LEFT JOIN pg_catalog.pg_class idx_cls
  ON idx_cls.relname = ei.idx_name
 AND idx_cls.relkind = 'i'
 AND idx_cls.relnamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
LEFT JOIN pg_catalog.pg_index ix ON ix.indexrelid = idx_cls.oid
LEFT JOIN pg_catalog.pg_class tbl_cls ON tbl_cls.oid = ix.indrelid
LEFT JOIN pg_catalog.pg_am am ON am.oid = idx_cls.relam
ORDER BY ei.idx_name;

SELECT
  '5B_ALL_PUBLIC_INDEXES' AS check_section,
  tbl_cls.relname AS table_name,
  idx_cls.relname AS index_name,
  am.amname AS access_method,
  ix.indisunique,
  ix.indisprimary,
  ix.indisvalid,
  pg_catalog.pg_get_indexdef(idx_cls.oid) AS index_definition
FROM pg_catalog.pg_class idx_cls
JOIN pg_catalog.pg_namespace ns ON ns.oid = idx_cls.relnamespace
JOIN pg_catalog.pg_index ix ON ix.indexrelid = idx_cls.oid
JOIN pg_catalog.pg_class tbl_cls ON tbl_cls.oid = ix.indrelid
JOIN pg_catalog.pg_am am ON am.oid = idx_cls.relam
WHERE ns.nspname = 'public'
  AND idx_cls.relkind = 'i'
ORDER BY tbl_cls.relname, idx_cls.relname;

-- ------------------------------------------------------------------------------
-- 6. TRIGGERS, VIEWS E FUNÇÕES/PROCEDIMENTOS EXISTENTES (ACLEXPLODE PARA PUBLIC)
-- ------------------------------------------------------------------------------
SELECT
  '6A_EXISTING_TRIGGERS' AS check_section,
  tbl.relname AS table_name,
  tg.tgname AS trigger_name,
  tg.tgenabled AS enabled_mode,
  pg_catalog.pg_get_triggerdef(tg.oid, true) AS trigger_definition
FROM pg_catalog.pg_trigger tg
JOIN pg_catalog.pg_class tbl ON tbl.oid = tg.tgrelid
JOIN pg_catalog.pg_namespace ns ON ns.oid = tbl.relnamespace
WHERE ns.nspname = 'public'
  AND NOT tg.tgisinternal
ORDER BY tbl.relname, tg.tgname;

SELECT
  '6B_PUBLIC_VIEWS' AS check_section,
  c.relname AS view_name,
  CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' END AS view_kind,
  pg_catalog.pg_get_userbyid(c.relowner) AS owner_role,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    THEN pg_catalog.has_table_privilege('anon', c.oid, 'SELECT') ELSE NULL END AS anon_select,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    THEN pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT') ELSE NULL END AS auth_select
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace ns ON ns.oid = c.relnamespace
WHERE ns.nspname = 'public'
  AND c.relkind IN ('v', 'm')
ORDER BY c.relname;

SELECT
  '6C_PUBLIC_USER_ROUTINES_ACL' AS check_section,
  p.proname AS routine_name,
  CASE p.prokind
    WHEN 'p' THEN 'PROCEDURE'
    WHEN 'a' THEN 'AGGREGATE'
    WHEN 'w' THEN 'WINDOW'
    ELSE 'FUNCTION'
  END AS routine_kind,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
  rt.typname AS return_type,
  pg_catalog.pg_get_userbyid(p.proowner) AS owner_role,
  pg_catalog.pg_has_role(current_user, p.proowner, 'MEMBER') AS executor_can_manage_owner,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_settings,
  EXISTS (
    SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
     WHERE acl.grantee = 0
       AND acl.privilege_type = 'EXECUTE'
  ) AS public_execute_via_acl,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    THEN pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') ELSE NULL END AS anon_execute,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    THEN pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') ELSE NULL END AS authenticated_execute,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
    THEN pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') ELSE NULL END AS service_role_execute
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
WHERE n.nspname = 'public'
  AND NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_depend d
     WHERE d.classid = 'pg_catalog.pg_proc'::regclass
       AND d.objid = p.oid
       AND d.deptype = 'e'
  )
ORDER BY p.proname, p.oid;

SELECT
  '6D_EXTENSION_AND_AUTH_ROUTINE_COUNTS' AS check_section,
  (
    SELECT pg_catalog.count(*)
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND EXISTS (
         SELECT 1 FROM pg_catalog.pg_depend d
          WHERE d.classid = 'pg_catalog.pg_proc'::regclass
            AND d.objid = p.oid AND d.deptype = 'e'
       )
  ) AS public_extension_routines_count,
  (
    SELECT pg_catalog.count(*)
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'auth'
  ) AS auth_schema_routines_count_untouched;

-- ------------------------------------------------------------------------------
-- 7. DEPENDÊNCIAS DE FUNÇÕES RPC, TRIGGERS E OBJETOS EM public
-- ------------------------------------------------------------------------------
SELECT
  '7_RPC_AND_OBJECT_DEPENDENCIES' AS check_section,
  pg_catalog.pg_describe_object(d.classid, d.objid, d.objsubid) AS dependent_object,
  pg_catalog.pg_describe_object(d.refclassid, d.refobjid, d.refobjsubid) AS referenced_object,
  CASE d.deptype
    WHEN 'n' THEN 'NORMAL'
    WHEN 'a' THEN 'AUTO'
    WHEN 'i' THEN 'INTERNAL'
    WHEN 'p' THEN 'PIN'
    WHEN 'e' THEN 'EXTENSION'
    ELSE d.deptype::TEXT
  END AS dependency_type
FROM pg_catalog.pg_depend d
WHERE (
  d.classid = 'pg_catalog.pg_proc'::regclass
  AND d.objid IN (
    SELECT p.oid
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND NOT EXISTS (
         SELECT 1 FROM pg_catalog.pg_depend ed
          WHERE ed.classid = 'pg_catalog.pg_proc'::regclass
            AND ed.objid = p.oid AND ed.deptype = 'e'
       )
  )
) OR (
  d.refclassid = 'pg_catalog.pg_proc'::regclass
  AND d.refobjid IN (
    SELECT p.oid
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND NOT EXISTS (
         SELECT 1 FROM pg_catalog.pg_depend ed
          WHERE ed.classid = 'pg_catalog.pg_proc'::regclass
            AND ed.objid = p.oid AND ed.deptype = 'e'
       )
  )
)
ORDER BY dependent_object, referenced_object;

-- ------------------------------------------------------------------------------
-- 8. POLÍTICAS RLS, PRIVILÉGIOS ATUAIS E DEFAULT PRIVILEGES NO SCHEMA public
--    Protegido contra ausência eventual de papéis (anon/authenticated/service_role).
-- ------------------------------------------------------------------------------
SELECT
  '8A_TABLES_RLS_AND_PRIVILEGES' AS check_section,
  tt.tbl AS table_name,
  (c.oid IS NOT NULL) AS exists_in_public,
  CASE WHEN c.oid IS NOT NULL THEN pg_catalog.pg_get_userbyid(c.relowner) ELSE NULL END AS owner_role,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced,
  CASE WHEN c.oid IS NOT NULL THEN EXISTS (
    SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) AS acl
     WHERE acl.grantee = 0
  ) ELSE NULL END AS public_has_any_table_priv,
  CASE WHEN c.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    THEN pg_catalog.has_table_privilege('anon', c.oid, 'SELECT') ELSE NULL END AS anon_select,
  CASE WHEN c.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    THEN pg_catalog.has_table_privilege('anon', c.oid, 'INSERT') ELSE NULL END AS anon_insert,
  CASE WHEN c.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    THEN pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT') ELSE NULL END AS auth_select,
  CASE WHEN c.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    THEN pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT') ELSE NULL END AS auth_insert,
  CASE WHEN c.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
    THEN pg_catalog.has_table_privilege('service_role', c.oid, 'SELECT') ELSE NULL END AS service_select,
  CASE WHEN c.oid IS NOT NULL THEN (
    SELECT pg_catalog.string_agg(
      pol.polname || ' (' || COALESCE(
        (
          SELECT pg_catalog.string_agg(
            CASE WHEN r = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(r) END,
            ','
          )
          FROM pg_catalog.unnest(pol.polroles) AS r
        ),
        'PUBLIC'
      ) || ')',
      '; ' ORDER BY pol.polname
    )
      FROM pg_catalog.pg_policy pol
     WHERE pol.polrelid = c.oid
  ) ELSE 'TABLE_NOT_EXISTS' END AS existing_policies
FROM (
  VALUES
    ('profiles'), ('experiences'), ('modules'), ('contents'), ('module_contents'),
    ('products'), ('product_experiences'), ('offers'), ('orders'), ('order_items'),
    ('payments'), ('access_grants'), ('coupons'), ('content_progress'), ('certificates'),
    ('audit_logs'), ('payment_gateway_configs'),
    ('users'), ('courses'), ('lessons'), ('enrollments'), ('transactions'),
    ('lesson_progress'), ('questions')
) AS tt(tbl)
LEFT JOIN pg_catalog.pg_namespace ns ON ns.nspname = 'public'
LEFT JOIN pg_catalog.pg_class c
  ON c.relnamespace = ns.oid
 AND c.relname = tt.tbl
 AND c.relkind = 'r'
ORDER BY tt.tbl;

SELECT
  '8B_SEQUENCES_AND_PRIVILEGES' AS check_section,
  s.sequencename AS sequence_name,
  s.sequenceowner AS owner_role,
  s.last_value,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    THEN pg_catalog.has_sequence_privilege('anon', ('public.' || pg_catalog.quote_ident(s.sequencename))::regclass, 'USAGE') ELSE NULL END AS anon_usage,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    THEN pg_catalog.has_sequence_privilege('authenticated', ('public.' || pg_catalog.quote_ident(s.sequencename))::regclass, 'USAGE') ELSE NULL END AS auth_usage,
  CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
    THEN pg_catalog.has_sequence_privilege('service_role', ('public.' || pg_catalog.quote_ident(s.sequencename))::regclass, 'USAGE') ELSE NULL END AS service_usage
FROM pg_catalog.pg_sequences s
WHERE s.schemaname = 'public'
ORDER BY s.sequencename;

SELECT
  '8C_DEFAULT_PRIVILEGES_PUBLIC' AS check_section,
  pg_catalog.pg_get_userbyid(d.defaclrole) AS for_role,
  n.nspname AS schema_name,
  CASE d.defaclobjtype
    WHEN 'r' THEN 'TABLES'
    WHEN 'S' THEN 'SEQUENCES'
    WHEN 'f' THEN 'FUNCTIONS'
    WHEN 'T' THEN 'TYPES'
    ELSE d.defaclobjtype::TEXT
  END AS object_type,
  d.defaclacl AS acl_entries
FROM pg_catalog.pg_default_acl d
LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
WHERE n.nspname = 'public' OR d.defaclnamespace = 0
ORDER BY for_role, object_type;

-- ------------------------------------------------------------------------------
-- 9. CONTAGEM, MAX(id) E SIMULAÇÃO LEGADA (SEGURA CONTRA TABELA/COLUNA AUSENTE)
--    Usa query_to_xml apenas quando tabela e colunas existem no catálogo.
-- ------------------------------------------------------------------------------
WITH legacy_targets(tbl) AS (
  VALUES
    ('users'), ('courses'), ('modules'), ('lessons'),
    ('enrollments'), ('lesson_progress'), ('transactions'), ('questions')
),
stats AS (
  SELECT
    lt.tbl,
    (pg_catalog.to_regclass('public.' || lt.tbl) IS NOT NULL) AS table_exists,
    EXISTS (
      SELECT 1 FROM information_schema.columns ic
       WHERE ic.table_schema = 'public' AND ic.table_name = lt.tbl AND ic.column_name = 'id'
    ) AS has_id_col,
    CASE
      WHEN pg_catalog.to_regclass('public.' || lt.tbl) IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns ic WHERE ic.table_schema = 'public' AND ic.table_name = lt.tbl AND ic.column_name = 'id')
        THEN pg_catalog.query_to_xml(
          pg_catalog.format('SELECT pg_catalog.count(*)::bigint AS row_count, pg_catalog.max(id)::bigint AS max_id FROM public.%I', lt.tbl),
          false, true, ''
        )
      WHEN pg_catalog.to_regclass('public.' || lt.tbl) IS NOT NULL
        THEN pg_catalog.query_to_xml(
          pg_catalog.format('SELECT pg_catalog.count(*)::bigint AS row_count, NULL::bigint AS max_id FROM public.%I', lt.tbl),
          false, true, ''
        )
      ELSE NULL
    END AS stats_xml
  FROM legacy_targets lt
)
SELECT
  '9A_LEGACY_COUNTS_AND_MAX_ID' AS check_section,
  s.tbl,
  CASE
    WHEN NOT s.table_exists THEN 'MISSING_TABLE'
    WHEN NOT s.has_id_col THEN 'OK_WITHOUT_ID_COL'
    ELSE 'OK'
  END AS diagnostic_status,
  CASE WHEN s.stats_xml IS NOT NULL
    THEN ((pg_catalog.xpath('/table/row/row_count/text()', s.stats_xml))[1])::TEXT::BIGINT
    ELSE NULL
  END AS row_count,
  CASE WHEN s.stats_xml IS NOT NULL
    THEN NULLIF(((pg_catalog.xpath('/table/row/max_id/text()', s.stats_xml))[1])::TEXT, '')::BIGINT
    ELSE NULL
  END AS max_id
FROM stats s
ORDER BY s.tbl;

-- 9B. Simulação read-only da regra 8.2 da Migration 005 sobre public.courses
WITH courses_ready AS (
  SELECT (
    pg_catalog.to_regclass('public.courses') IS NOT NULL
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'id')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'title')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'description')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'price')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'created_at')
  ) AS ok
),
courses_xml AS (
  SELECT
    cr.ok,
    CASE WHEN cr.ok THEN
      pg_catalog.query_to_xml(
        $q$
        SELECT
          c.id,
          c.title,
          c.price,
          c.created_at,
          (c.id = 8) AS is_id_8,
          (
            LOWER(TRIM(c.title)) ~ '\m(teste|test|homolog|sandbox|debug|conex[aã]o[[:space:]]+supabase)\M'
            OR LOWER(COALESCE(c.description, '')) LIKE '%teste de conexão supabase%'
            OR LOWER(COALESCE(c.description, '')) LIKE '%teste de conexao supabase%'
            OR c.description ~ '<!--meta:.*?"is_test"[[:space:]]*:[[:space:]]*true'
          ) AS detected_as_technical_test,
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
          END AS simulated_005_status,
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
          END AS simulated_005_type
        FROM public.courses c
        ORDER BY c.id
        $q$,
        false, true, ''
      )
    ELSE '<table></table>'::xml
    END AS doc
  FROM courses_ready cr
)
SELECT
  '9B_COURSES_PRESERVATION_SIMULATION' AS check_section,
  'OK' AS diagnostic_status,
  x.id,
  x.title,
  x.price,
  x.created_at,
  x.is_id_8,
  x.detected_as_technical_test,
  x.simulated_005_status,
  x.simulated_005_type
FROM courses_xml cx
CROSS JOIN LATERAL xmltable(
  '/table/row'
  PASSING cx.doc
  COLUMNS
    id BIGINT PATH 'id',
    title TEXT PATH 'title',
    price NUMERIC PATH 'price',
    created_at TEXT PATH 'created_at',
    is_id_8 BOOLEAN PATH 'is_id_8',
    detected_as_technical_test BOOLEAN PATH 'detected_as_technical_test',
    simulated_005_status TEXT PATH 'simulated_005_status',
    simulated_005_type TEXT PATH 'simulated_005_type'
) AS x
UNION ALL
SELECT
  '9B_COURSES_PRESERVATION_SIMULATION',
  'SKIPPED_MISSING_COURSES_TABLE_OR_COLUMNS',
  NULL::BIGINT, NULL::TEXT, NULL::NUMERIC, NULL::TEXT, NULL::BOOLEAN, NULL::BOOLEAN, NULL::TEXT, NULL::TEXT
FROM courses_ready cr
WHERE NOT cr.ok;

-- 9C. Auditoria de public.enrollments (segura contra ausência de tabelas/colunas)
WITH enr_ready AS (
  SELECT (
    pg_catalog.to_regclass('public.enrollments') IS NOT NULL
    AND pg_catalog.to_regclass('public.users') IS NOT NULL
    AND pg_catalog.to_regclass('public.courses') IS NOT NULL
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'status')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'user_id')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'course_id')
  ) AS ok
),
enr_xml AS (
  SELECT
    er.ok,
    CASE WHEN er.ok THEN
      pg_catalog.query_to_xml(
        $q$
        SELECT
          e.status AS legacy_status,
          pg_catalog.count(*)::bigint AS total_rows,
          pg_catalog.count(*) FILTER (
            WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
              AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = e.course_id)
          )::bigint AS eligible_for_access_grants,
          pg_catalog.count(*) FILTER (
            WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
               OR NOT EXISTS (SELECT 1 FROM public.courses c WHERE c.id = e.course_id)
          )::bigint AS orphan_rows_skipped
        FROM public.enrollments e
        GROUP BY e.status
        ORDER BY e.status
        $q$,
        false, true, ''
      )
    ELSE '<table></table>'::xml
    END AS doc
  FROM enr_ready er
)
SELECT
  '9C_ENROLLMENTS_MIGRATION_PREVIEW' AS check_section,
  'OK' AS diagnostic_status,
  x.legacy_status,
  x.total_rows,
  x.eligible_for_access_grants,
  x.orphan_rows_skipped
FROM enr_xml ex
CROSS JOIN LATERAL xmltable(
  '/table/row'
  PASSING ex.doc
  COLUMNS
    legacy_status TEXT PATH 'legacy_status',
    total_rows BIGINT PATH 'total_rows',
    eligible_for_access_grants BIGINT PATH 'eligible_for_access_grants',
    orphan_rows_skipped BIGINT PATH 'orphan_rows_skipped'
) AS x
UNION ALL
SELECT
  '9C_ENROLLMENTS_MIGRATION_PREVIEW',
  'SKIPPED_MISSING_ENROLLMENTS_USERS_OR_COURSES',
  NULL::TEXT, NULL::BIGINT, NULL::BIGINT, NULL::BIGINT
FROM enr_ready er
WHERE NOT er.ok;

-- 9D. Auditoria de public.lesson_progress (segura contra ausência de tabelas/colunas)
WITH lp_ready AS (
  SELECT (
    pg_catalog.to_regclass('public.lesson_progress') IS NOT NULL
    AND pg_catalog.to_regclass('public.users') IS NOT NULL
    AND pg_catalog.to_regclass('public.lessons') IS NOT NULL
    AND pg_catalog.to_regclass('public.modules') IS NOT NULL
    AND pg_catalog.to_regclass('public.courses') IS NOT NULL
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lesson_progress' AND column_name = 'user_id')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'lesson_progress' AND column_name = 'lesson_id')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modules' AND column_name = 'course_id')
  ) AS ok
),
lp_xml AS (
  SELECT
    lr.ok,
    CASE WHEN lr.ok THEN
      pg_catalog.query_to_xml(
        $q$
        SELECT
          pg_catalog.count(*)::bigint AS total_rows,
          pg_catalog.count(*) FILTER (
            WHERE lp.user_id IS NOT NULL
              AND lp.lesson_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
              AND EXISTS (
                SELECT 1
                  FROM public.lessons l
                  JOIN public.modules m ON m.id = l.module_id
                  JOIN public.courses c ON c.id = m.course_id
                 WHERE l.id = lp.lesson_id
              )
          )::bigint AS eligible_rows,
          pg_catalog.count(*) FILTER (
            WHERE lp.user_id IS NULL OR lp.lesson_id IS NULL
          )::bigint AS null_key_rows,
          pg_catalog.count(*) FILTER (
            WHERE lp.user_id IS NOT NULL
              AND lp.lesson_id IS NOT NULL
              AND (
                NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
                OR NOT EXISTS (
                  SELECT 1
                    FROM public.lessons l
                    JOIN public.modules m ON m.id = l.module_id
                    JOIN public.courses c ON c.id = m.course_id
                   WHERE l.id = lp.lesson_id
                )
              )
          )::bigint AS orphan_rows_skipped
        FROM public.lesson_progress lp
        $q$,
        false, true, ''
      )
    ELSE '<table></table>'::xml
    END AS doc
  FROM lp_ready lr
)
SELECT
  '9D_LESSON_PROGRESS_PREVIEW' AS check_section,
  'OK' AS diagnostic_status,
  x.total_rows,
  x.eligible_rows,
  x.null_key_rows,
  x.orphan_rows_skipped
FROM lp_xml lx
CROSS JOIN LATERAL xmltable(
  '/table/row'
  PASSING lx.doc
  COLUMNS
    total_rows BIGINT PATH 'total_rows',
    eligible_rows BIGINT PATH 'eligible_rows',
    null_key_rows BIGINT PATH 'null_key_rows',
    orphan_rows_skipped BIGINT PATH 'orphan_rows_skipped'
) AS x
UNION ALL
SELECT
  '9D_LESSON_PROGRESS_PREVIEW',
  'SKIPPED_MISSING_LESSON_PROGRESS_OR_DEPS',
  NULL::BIGINT, NULL::BIGINT, NULL::BIGINT, NULL::BIGINT
FROM lp_ready lr
WHERE NOT lr.ok;

-- ------------------------------------------------------------------------------
-- 10. COMPARAÇÃO SOMENTE LEITURA LEGADO VS MIGRADO (ATIVA APÓS MIGRATION 005)
--     Antes da 005, retorna 'NOT_MIGRATED_YET_SKIPPED' sem interromper o script.
--     Após a 005, audita para cada par:
--       - registros ausentes no destino (missing_in_target_count / missing_source_ids)
--       - divergências reais de campos migrados (field_mismatch_count / field_mismatch_ids)
--       - registros órfãos na origem (orphan_source_count / orphan_source_ids)
--       - registros extras no destino sem origem correspondente (extra_in_target_count / extra_target_ids)
-- ------------------------------------------------------------------------------
WITH post005_ready AS (
  SELECT (
    pg_catalog.to_regclass('public.users') IS NOT NULL
    AND pg_catalog.to_regclass('public.courses') IS NOT NULL
    AND pg_catalog.to_regclass('public.experiences') IS NOT NULL
    AND pg_catalog.to_regclass('public.modules') IS NOT NULL
    AND pg_catalog.to_regclass('public.lessons') IS NOT NULL
    AND pg_catalog.to_regclass('public.contents') IS NOT NULL
    AND pg_catalog.to_regclass('public.module_contents') IS NOT NULL
    AND pg_catalog.to_regclass('public.enrollments') IS NOT NULL
    AND pg_catalog.to_regclass('public.access_grants') IS NOT NULL
    AND pg_catalog.to_regclass('public.lesson_progress') IS NOT NULL
    AND pg_catalog.to_regclass('public.content_progress') IS NOT NULL
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'experiences' AND column_name = 'access_mode')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'experiences' AND column_name = 'instructor_name')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modules' AND column_name = 'experience_id')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contents' AND column_name = 'text_body')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contents' AND column_name = 'video_url')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contents' AND column_name = 'media_url')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contents' AND column_name = 'attachment_url')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'access_grants' AND column_name = 'legacy_enrollment_id')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'content_progress' AND column_name = 'xp_awarded')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'content_progress' AND column_name = 'completed_at')
  ) AS ok
),
cmp_xml AS (
  SELECT
    pr.ok,
    CASE WHEN pr.ok THEN
      pg_catalog.query_to_xml(
        $q$
        WITH course_expected AS (
          SELECT
            c.id,
            c.title,
            NULLIF(TRIM(REGEXP_REPLACE(COALESCE(c.description, ''), '<!--meta:.*?-->', '', 'g')), '') AS expected_description,
            COALESCE(NULLIF(TRIM(c.thumbnail), ''), '/poli_writing.png') AS expected_thumbnail_url,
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
            END AS expected_type,
            CASE
              WHEN c.description ~ '<!--meta:.*?"access_level":"free_registered"' THEN 'free'
              WHEN c.description ~ '<!--meta:.*?"access_level":"public"' THEN 'free'
              WHEN c.description ~ '<!--meta:.*?"access_level":"paid"' THEN 'paid'
              WHEN COALESCE(c.price, 0) = 0 THEN 'free'
              ELSE 'paid'
            END AS expected_access_mode,
            CASE
              WHEN c.description ~ '<!--meta:.*?"access_level":"free_registered"' THEN 'free_registered'
              WHEN c.description ~ '<!--meta:.*?"access_level":"public"' THEN 'public'
              WHEN c.description ~ '<!--meta:.*?"access_level":"paid"' THEN 'paid'
              WHEN COALESCE(c.price, 0) = 0 THEN 'free_registered'
              ELSE 'paid'
            END AS expected_access_level,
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
            END AS expected_status,
            COALESCE(c.price, 0) AS expected_price_ref,
            c.created_at
          FROM public.courses c
        ),
        course_eval AS (
          SELECT
            ce.id,
            (e.id IS NULL) AS is_missing,
            (
              e.id IS NOT NULL AND (
                e.title IS DISTINCT FROM ce.title
                OR e.description IS DISTINCT FROM ce.expected_description
                OR e.thumbnail_url IS DISTINCT FROM ce.expected_thumbnail_url
                OR e.type IS DISTINCT FROM ce.expected_type
                OR e.access_mode IS DISTINCT FROM ce.expected_access_mode
                OR e.access_level IS DISTINCT FROM ce.expected_access_level
                OR e.status IS DISTINCT FROM ce.expected_status
                OR e.instructor_name IS DISTINCT FROM 'Poli Felicidade'
                OR e.duration IS DISTINCT FROM '4 Semanas'
                OR COALESCE(e.metadata->>'legacy_course_id', '') <> ce.id::TEXT
                OR COALESCE(e.metadata->>'migrated_from_legacy_course', '') <> 'true'
                OR NOT (
                  COALESCE(e.metadata->>'legacy_price_reference', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
                  AND (e.metadata->>'legacy_price_reference')::NUMERIC = ce.expected_price_ref
                )
                OR (ce.created_at IS NOT NULL AND e.created_at IS DISTINCT FROM ce.created_at)
              )
            ) AS is_mismatch
          FROM course_expected ce
          LEFT JOIN public.experiences e ON e.id = ce.id
        ),
        lesson_expected AS (
          SELECT
            l.id,
            l.module_id,
            l.title,
            COALESCE(l.content, '') AS expected_text_body,
            CASE
              WHEN COALESCE(TRIM(l.video_url), '') <> '' THEN 'video'
              WHEN COALESCE(TRIM(l.attachment_url), '') <> '' THEN 'pdf'
              ELSE 'practice'
            END AS expected_content_type,
            COALESCE(l.video_url, '') AS expected_video_url,
            COALESCE(l.attachment_url, '') AS expected_attachment_url,
            COALESCE(l.order_index, 1) AS expected_order_index,
            l.created_at
          FROM public.lessons l
        ),
        lesson_eval AS (
          SELECT
            le.id,
            (ct.id IS NULL) AS is_missing,
            (
              ct.id IS NOT NULL AND (
                ct.title IS DISTINCT FROM le.title
                OR ct.text_body IS DISTINCT FROM le.expected_text_body
                OR ct.content_type IS DISTINCT FROM le.expected_content_type
                OR ct.video_url IS DISTINCT FROM le.expected_video_url
                OR ct.media_url IS DISTINCT FROM le.expected_video_url
                OR ct.attachment_url IS DISTINCT FROM le.expected_attachment_url
                OR ct.is_free_preview IS DISTINCT FROM FALSE
                OR ct.status IS DISTINCT FROM 'published'
                OR ct.media_duration_seconds IS DISTINCT FROM 600
                OR (le.created_at IS NOT NULL AND ct.created_at IS DISTINCT FROM le.created_at)
              )
            ) AS is_mismatch
          FROM lesson_expected le
          LEFT JOIN public.contents ct ON ct.id = le.id
        ),
        lp_classified AS (
          SELECT
            lp.id,
            lp.user_id,
            lp.lesson_id,
            COALESCE(lp.completed, TRUE) AS expected_completed,
            lp.completed_at,
            COALESCE(m.experience_id, m.course_id) AS expected_experience_id,
            (
              lp.user_id IS NOT NULL
              AND lp.lesson_id IS NOT NULL
              AND l.id IS NOT NULL
              AND m.id IS NOT NULL
              AND COALESCE(m.experience_id, m.course_id) IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
              AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = lp.lesson_id)
              AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id))
            ) AS is_eligible
          FROM public.lesson_progress lp
          LEFT JOIN public.lessons l ON l.id = lp.lesson_id
          LEFT JOIN public.modules m ON m.id = l.module_id
        ),
        lp_eval AS (
          SELECT
            lpc.id,
            lpc.is_eligible,
            (lpc.is_eligible AND cp.id IS NULL) AS is_missing,
            (
              lpc.is_eligible AND cp.id IS NOT NULL AND (
                cp.completed IS DISTINCT FROM lpc.expected_completed
                OR cp.xp_awarded IS DISTINCT FROM 50
                OR cp.completed_at IS NULL
                OR (lpc.completed_at IS NOT NULL AND cp.completed_at IS DISTINCT FROM lpc.completed_at)
                OR (lpc.completed_at IS NOT NULL AND cp.created_at IS DISTINCT FROM lpc.completed_at)
              )
            ) AS is_mismatch
          FROM lp_classified lpc
          LEFT JOIN public.content_progress cp
            ON lpc.is_eligible
           AND cp.user_id = lpc.user_id
           AND cp.content_id = lpc.lesson_id
           AND cp.experience_id = lpc.expected_experience_id
        )
        SELECT
          'courses_vs_experiences' AS entity_pair,
          (SELECT pg_catalog.count(*)::bigint FROM public.courses) AS legacy_total_count,
          (SELECT pg_catalog.count(*)::bigint FROM course_eval) AS legacy_eligible_count,
          (SELECT pg_catalog.count(*)::bigint FROM course_eval WHERE NOT is_missing AND NOT is_mismatch) AS migrated_matching_count,
          (SELECT pg_catalog.count(*)::bigint FROM course_eval WHERE is_missing) AS missing_in_target_count,
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM course_eval WHERE is_missing), '') AS missing_source_ids,
          (SELECT pg_catalog.count(*)::bigint FROM course_eval WHERE is_mismatch) AS field_mismatch_count,
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM course_eval WHERE is_mismatch), '') AS field_mismatch_ids,
          0::bigint AS orphan_source_count,
          ''::text AS orphan_source_ids,
          (SELECT pg_catalog.count(*)::bigint FROM public.experiences e WHERE NOT EXISTS (SELECT 1 FROM public.courses c WHERE c.id = e.id)) AS extra_in_target_count,
          COALESCE((SELECT pg_catalog.string_agg(e.id::text, ',' ORDER BY e.id) FROM public.experiences e WHERE NOT EXISTS (SELECT 1 FROM public.courses c WHERE c.id = e.id)), '') AS extra_target_ids,
          'id_8_status=' || COALESCE((SELECT e.status FROM public.experiences e WHERE e.id = 8), '<ID_8_NOT_FOUND>') AS notes
        UNION ALL
        SELECT
          'modules_course_to_experience',
          (SELECT pg_catalog.count(*)::bigint FROM public.modules WHERE course_id IS NOT NULL),
          (SELECT pg_catalog.count(*)::bigint FROM public.modules m WHERE m.course_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id)),
          (SELECT pg_catalog.count(*)::bigint FROM public.modules m WHERE m.course_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id) AND m.experience_id = m.course_id AND m.status IS NOT NULL AND m.drip_days IS NOT NULL AND m.order_index IS NOT NULL),
          (SELECT pg_catalog.count(*)::bigint FROM public.modules m WHERE m.course_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id) AND m.experience_id IS NULL),
          COALESCE((SELECT pg_catalog.string_agg(m.id::text, ',' ORDER BY m.id) FROM public.modules m WHERE m.course_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id) AND m.experience_id IS NULL), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.modules m WHERE m.course_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id) AND m.experience_id IS NOT NULL AND (m.experience_id <> m.course_id OR m.status IS NULL OR m.drip_days IS NULL OR m.order_index IS NULL)),
          COALESCE((SELECT pg_catalog.string_agg(m.id::text, ',' ORDER BY m.id) FROM public.modules m WHERE m.course_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id) AND m.experience_id IS NOT NULL AND (m.experience_id <> m.course_id OR m.status IS NULL OR m.drip_days IS NULL OR m.order_index IS NULL)), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.modules m WHERE m.course_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id)),
          COALESCE((SELECT pg_catalog.string_agg(m.id::text, ',' ORDER BY m.id) FROM public.modules m WHERE m.course_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id)), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.modules m WHERE m.course_id IS NULL),
          COALESCE((SELECT pg_catalog.string_agg(m.id::text, ',' ORDER BY m.id) FROM public.modules m WHERE m.course_id IS NULL), ''),
          'compara experience_id=course_id, status, drip_days e order_index'
        UNION ALL
        SELECT
          'lessons_vs_contents',
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons),
          (SELECT pg_catalog.count(*)::bigint FROM lesson_eval),
          (SELECT pg_catalog.count(*)::bigint FROM lesson_eval WHERE NOT is_missing AND NOT is_mismatch),
          (SELECT pg_catalog.count(*)::bigint FROM lesson_eval WHERE is_missing),
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM lesson_eval WHERE is_missing), ''),
          (SELECT pg_catalog.count(*)::bigint FROM lesson_eval WHERE is_mismatch),
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM lesson_eval WHERE is_mismatch), ''),
          0::bigint,
          '',
          (SELECT pg_catalog.count(*)::bigint FROM public.contents ct WHERE NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.id = ct.id)),
          COALESCE((SELECT pg_catalog.string_agg(ct.id::text, ',' ORDER BY ct.id) FROM public.contents ct WHERE NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.id = ct.id)), ''),
          'compara title, text_body, content_type, video_url, media_url, attachment_url, status, is_free_preview, media_duration_seconds e created_at'
        UNION ALL
        SELECT
          'lessons_vs_module_contents',
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons),
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons l WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id)),
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons l JOIN public.module_contents mc ON mc.module_id = l.module_id AND mc.content_id = l.id WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id) AND mc.order_index IS NOT DISTINCT FROM COALESCE(l.order_index, 1) AND (l.created_at IS NULL OR mc.created_at IS NOT DISTINCT FROM l.created_at)),
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons l WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id) AND NOT EXISTS (SELECT 1 FROM public.module_contents mc WHERE mc.module_id = l.module_id AND mc.content_id = l.id)),
          COALESCE((SELECT pg_catalog.string_agg(l.id::text, ',' ORDER BY l.id) FROM public.lessons l WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id) AND NOT EXISTS (SELECT 1 FROM public.module_contents mc WHERE mc.module_id = l.module_id AND mc.content_id = l.id)), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons l JOIN public.module_contents mc ON mc.module_id = l.module_id AND mc.content_id = l.id WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id) AND (mc.order_index IS DISTINCT FROM COALESCE(l.order_index, 1) OR (l.created_at IS NOT NULL AND mc.created_at IS DISTINCT FROM l.created_at))),
          COALESCE((SELECT pg_catalog.string_agg(l.id::text, ',' ORDER BY l.id) FROM public.lessons l JOIN public.module_contents mc ON mc.module_id = l.module_id AND mc.content_id = l.id WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id) AND (mc.order_index IS DISTINCT FROM COALESCE(l.order_index, 1) OR (l.created_at IS NOT NULL AND mc.created_at IS DISTINCT FROM l.created_at))), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.lessons l WHERE NOT EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) OR NOT EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id)),
          COALESCE((SELECT pg_catalog.string_agg(l.id::text, ',' ORDER BY l.id) FROM public.lessons l WHERE NOT EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id) OR NOT EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id)), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.module_contents mc WHERE NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.module_id = mc.module_id AND l.id = mc.content_id)),
          COALESCE((SELECT pg_catalog.string_agg(mc.id::text, ',' ORDER BY mc.id) FROM public.module_contents mc WHERE NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.module_id = mc.module_id AND l.id = mc.content_id)), ''),
          'compara par (module_id, content_id), order_index e created_at'
        UNION ALL
        SELECT
          'enrollments_vs_access_grants',
          (SELECT pg_catalog.count(*)::bigint FROM public.enrollments),
          (SELECT pg_catalog.count(*)::bigint FROM public.enrollments e WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id) AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)),
          (
            SELECT pg_catalog.count(*)::bigint
              FROM public.enrollments e
              JOIN public.access_grants ag
                ON ag.origin_type = 'legacy_enrollment'
               AND ag.legacy_enrollment_id = e.id
             WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
               AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
               AND ag.origin_id IS NULL
               AND ag.user_id = e.user_id
               AND ag.experience_id = e.course_id
               AND ag.status = CASE WHEN e.status = 'active' THEN 'active' ELSE 'revoked' END
               AND ag.valid_until IS NULL
               AND COALESCE(ag.metadata->>'legacy_enrollment_id', '') = e.id::TEXT
               AND COALESCE(ag.metadata->>'legacy_course_id', '') = e.course_id::TEXT
               AND ag.metadata->>'legacy_status' IS NOT DISTINCT FROM e.status
               AND COALESCE(ag.metadata->>'legacy_price_paid', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
               AND (ag.metadata->>'legacy_price_paid')::NUMERIC = COALESCE(e.price_paid, 0)
               AND (e.created_at IS NULL OR ag.created_at IS NOT DISTINCT FROM e.created_at)
          ),
          (SELECT pg_catalog.count(*)::bigint FROM public.enrollments e WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id) AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id) AND NOT EXISTS (SELECT 1 FROM public.access_grants ag WHERE ag.origin_type = 'legacy_enrollment' AND ag.legacy_enrollment_id = e.id)),
          COALESCE((SELECT pg_catalog.string_agg(e.id::text, ',' ORDER BY e.id) FROM public.enrollments e WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id) AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id) AND NOT EXISTS (SELECT 1 FROM public.access_grants ag WHERE ag.origin_type = 'legacy_enrollment' AND ag.legacy_enrollment_id = e.id)), ''),
          (
            SELECT pg_catalog.count(*)::bigint
              FROM public.enrollments e
              JOIN public.access_grants ag
                ON ag.origin_type = 'legacy_enrollment'
               AND ag.legacy_enrollment_id = e.id
             WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
               AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
               AND (
                 ag.origin_id IS NOT NULL
                 OR ag.user_id IS DISTINCT FROM e.user_id
                 OR ag.experience_id IS DISTINCT FROM e.course_id
                 OR ag.status IS DISTINCT FROM CASE WHEN e.status = 'active' THEN 'active' ELSE 'revoked' END
                 OR ag.valid_until IS NOT NULL
                 OR COALESCE(ag.metadata->>'legacy_enrollment_id', '') <> e.id::TEXT
                 OR COALESCE(ag.metadata->>'legacy_course_id', '') <> e.course_id::TEXT
                 OR ag.metadata->>'legacy_status' IS DISTINCT FROM e.status
                 OR NOT (
                   COALESCE(ag.metadata->>'legacy_price_paid', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
                   AND (ag.metadata->>'legacy_price_paid')::NUMERIC = COALESCE(e.price_paid, 0)
                 )
                 OR (e.created_at IS NOT NULL AND ag.created_at IS DISTINCT FROM e.created_at)
               )
          ),
          COALESCE((
            SELECT pg_catalog.string_agg(e.id::text, ',' ORDER BY e.id)
              FROM public.enrollments e
              JOIN public.access_grants ag
                ON ag.origin_type = 'legacy_enrollment'
               AND ag.legacy_enrollment_id = e.id
             WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
               AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
               AND (
                 ag.origin_id IS NOT NULL
                 OR ag.user_id IS DISTINCT FROM e.user_id
                 OR ag.experience_id IS DISTINCT FROM e.course_id
                 OR ag.status IS DISTINCT FROM CASE WHEN e.status = 'active' THEN 'active' ELSE 'revoked' END
                 OR ag.valid_until IS NOT NULL
                 OR COALESCE(ag.metadata->>'legacy_enrollment_id', '') <> e.id::TEXT
                 OR COALESCE(ag.metadata->>'legacy_course_id', '') <> e.course_id::TEXT
                 OR ag.metadata->>'legacy_status' IS DISTINCT FROM e.status
                 OR NOT (
                   COALESCE(ag.metadata->>'legacy_price_paid', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
                   AND (ag.metadata->>'legacy_price_paid')::NUMERIC = COALESCE(e.price_paid, 0)
                 )
                 OR (e.created_at IS NOT NULL AND ag.created_at IS DISTINCT FROM e.created_at)
               )
          ), ''),
          (SELECT pg_catalog.count(*)::bigint FROM public.enrollments e WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id) OR NOT EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)),
          COALESCE((SELECT pg_catalog.string_agg(e.id::text, ',' ORDER BY e.id) FROM public.enrollments e WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id) OR NOT EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)), ''),
          (
            SELECT pg_catalog.count(*)::bigint
              FROM public.access_grants ag
             WHERE ag.origin_type = 'legacy_enrollment'
               AND NOT EXISTS (
                 SELECT 1 FROM public.enrollments e
                  WHERE e.id = ag.legacy_enrollment_id
                    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
                    AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
               )
          ),
          COALESCE((
            SELECT pg_catalog.string_agg(ag.id::text, ',' ORDER BY ag.id)
              FROM public.access_grants ag
             WHERE ag.origin_type = 'legacy_enrollment'
               AND NOT EXISTS (
                 SELECT 1 FROM public.enrollments e
                  WHERE e.id = ag.legacy_enrollment_id
                    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
                    AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
               )
          ), ''),
          'extra_in_target_count refere-se exclusivamente a origin_type=legacy_enrollment sem matricula elegivel'
        UNION ALL
        SELECT
          'lesson_progress_vs_content_progress',
          (SELECT pg_catalog.count(*)::bigint FROM lp_eval),
          (SELECT pg_catalog.count(*)::bigint FROM lp_eval WHERE is_eligible),
          (SELECT pg_catalog.count(*)::bigint FROM lp_eval WHERE is_eligible AND NOT is_missing AND NOT is_mismatch),
          (SELECT pg_catalog.count(*)::bigint FROM lp_eval WHERE is_missing),
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM lp_eval WHERE is_missing), ''),
          (SELECT pg_catalog.count(*)::bigint FROM lp_eval WHERE is_mismatch),
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM lp_eval WHERE is_mismatch), ''),
          (SELECT pg_catalog.count(*)::bigint FROM lp_eval WHERE NOT is_eligible),
          COALESCE((SELECT pg_catalog.string_agg(id::text, ',' ORDER BY id) FROM lp_eval WHERE NOT is_eligible), ''),
          (
            SELECT pg_catalog.count(*)::bigint
              FROM public.content_progress cp
             WHERE NOT EXISTS (
               SELECT 1 FROM lp_classified lpc
                WHERE lpc.is_eligible
                  AND lpc.user_id = cp.user_id
                  AND lpc.lesson_id = cp.content_id
                  AND lpc.expected_experience_id = cp.experience_id
             )
          ),
          COALESCE((
            SELECT pg_catalog.string_agg(cp.id::text, ',' ORDER BY cp.id)
              FROM public.content_progress cp
             WHERE NOT EXISTS (
               SELECT 1 FROM lp_classified lpc
                WHERE lpc.is_eligible
                  AND lpc.user_id = cp.user_id
                  AND lpc.lesson_id = cp.content_id
                  AND lpc.expected_experience_id = cp.experience_id
             )
          ), ''),
          'compara user_id, content_id, experience_id, completed, xp_awarded, completed_at e created_at'
        $q$,
        false, true, ''
      )
    ELSE '<table></table>'::xml
    END AS doc
  FROM post005_ready pr
)
SELECT
  '10_LEGACY_VS_MIGRATED_AUDIT' AS check_section,
  'POST_005_COMPARISON' AS diagnostic_status,
  x.entity_pair,
  x.legacy_total_count,
  x.legacy_eligible_count,
  x.migrated_matching_count,
  x.missing_in_target_count,
  x.missing_source_ids,
  x.field_mismatch_count,
  x.field_mismatch_ids,
  x.orphan_source_count,
  x.orphan_source_ids,
  x.extra_in_target_count,
  x.extra_target_ids,
  x.notes
FROM cmp_xml cx
CROSS JOIN LATERAL xmltable(
  '/table/row'
  PASSING cx.doc
  COLUMNS
    entity_pair TEXT PATH 'entity_pair',
    legacy_total_count BIGINT PATH 'legacy_total_count',
    legacy_eligible_count BIGINT PATH 'legacy_eligible_count',
    migrated_matching_count BIGINT PATH 'migrated_matching_count',
    missing_in_target_count BIGINT PATH 'missing_in_target_count',
    missing_source_ids TEXT PATH 'missing_source_ids',
    field_mismatch_count BIGINT PATH 'field_mismatch_count',
    field_mismatch_ids TEXT PATH 'field_mismatch_ids',
    orphan_source_count BIGINT PATH 'orphan_source_count',
    orphan_source_ids TEXT PATH 'orphan_source_ids',
    extra_in_target_count BIGINT PATH 'extra_in_target_count',
    extra_target_ids TEXT PATH 'extra_target_ids',
    notes TEXT PATH 'notes'
) AS x
UNION ALL
SELECT
  '10_LEGACY_VS_MIGRATED_AUDIT',
  'NOT_MIGRATED_YET_SKIPPED',
  NULL::TEXT,
  NULL::BIGINT, NULL::BIGINT, NULL::BIGINT,
  NULL::BIGINT, NULL::TEXT,
  NULL::BIGINT, NULL::TEXT,
  NULL::BIGINT, NULL::TEXT,
  NULL::BIGINT, NULL::TEXT,
  'Execute novamente após 005 e 006 em homologação para auditar ausentes, divergências de campos, órfãos e extras no destino.'
FROM post005_ready pr
WHERE NOT pr.ok;

