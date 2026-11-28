-- ==============================================================================
-- ETAPA 2: SUÍTE DE TESTES DE VALIDAÇÃO PÓS-005 E PÓS-006 (HOMOLOGAÇÃO)
-- Projeto: Poli Felicidade EAD
-- Pré-requisito: executar APENAS em ambiente de homologação DEPOIS de rodar:
--                  1) 005_fase4_pedagogical_commercial_offers.sql
--                  2) 006_harden_legacy_tables_rls.sql
-- Comportamento: roda inteiramente dentro de BEGIN ... ROLLBACK, desfazendo
--                todas as linhas e DDL temporários de teste ao final.
--                (Observação PostgreSQL: incrementos de sequências nextval não
--                são revertidos por ROLLBACK — execute apenas em homologação.)
-- Classificação de resultados:
--   - PASS:         verificação executada e comprovada.
--   - FAIL:         verificação executada e reprovada (aborta com EXCEPTION).
--   - NOT_VERIFIED: não foi possível assumir o papel ou o dado prévio não existe;
--                   NUNCA é contabilizado como aprovação.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_user_id BIGINT;
  v_course_id BIGINT;
  v_enrollment_id BIGINT;

  v_res JSONB;
  v_exp_free_id BIGINT;
  v_exp_restr_id BIGINT;
  v_exp_paid_id BIGINT;
  v_exp_arch_id BIGINT;
  v_prod_id BIGINT;
  v_offer_id BIGINT;

  v_order_pending_id BIGINT;
  v_order_paid_id BIGINT;
  v_order_cancel_id BIGINT;
  v_item_pending_id BIGINT;
  v_item_paid_id BIGINT;
  v_payment_id BIGINT;

  -- Fixtures financeiras e cenário D2 independente
  v_order_nopay_id BIGINT;
  v_order_fin_id BIGINT;
  v_payment_fin_pending_id BIGINT;
  v_payment_fin_id BIGINT;
  v_order_dup_tx_id BIGINT;
  v_order_d2_id BIGINT;
  v_order_d2_other_id BIGINT;
  v_payment_d2_id BIGINT;

  v_content_id BIGINT;

  v_grant_legacy_id BIGINT;
  v_grant_manual_id BIGINT;
  v_grant_purchase_d2_id BIGINT;
  v_grant_purchase_other_id BIGINT;

  v_cnt BIGINT;
  v_cnt2 BIGINT;
  v_extra_cnt BIGINT;
  v_bad_ids TEXT;
  v_extra_ids TEXT;
  v_orphan_ids TEXT;
  v_dummy BOOLEAN;
  v_caught BOOLEAN;
  v_sqlstate TEXT;
  v_constraint TEXT;
  v_errmsg TEXT;
  v_acl_anon BOOLEAN;
  v_acl_auth BOOLEAN;
  v_acl_srv BOOLEAN;

  v_pass_count INTEGER := 0;
  v_not_verified_count INTEGER := 0;
  v_bad_method_idx INTEGER;
  v_bad_method_name TEXT;
  v_bad_method_val JSONB;
  v_bad_method_expected TEXT;
BEGIN
  RAISE NOTICE '=== INÍCIO DA SUÍTE DE TESTES DE HOMOLOGAÇÃO (005 + 006) ===';

  -- ============================================================================
  -- BLOCO A: VALIDAÇÕES ESTRUTURAIS, RLS, ÍNDICES, FUNÇÕES E PRESERVAÇÃO
  -- ============================================================================

  -- A1. public.experiences NÃO pode conter coluna price
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'experiences' AND column_name = 'price'
  ) THEN
    RAISE EXCEPTION '[FAIL A1] public.experiences ainda possui coluna price.';
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS A1] public.experiences não possui coluna price.';

  -- A2. public.users.password preservada
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'password'
  ) THEN
    RAISE EXCEPTION '[FAIL A2] public.users.password foi removida indevidamente.';
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS A2] public.users.password preservada.';

  -- A3. Experiência ID 8 ("Imersão: As 6 Necessidades Humanas") preservada como published
  IF EXISTS (SELECT 1 FROM public.courses WHERE id = 8) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.experiences
       WHERE id = 8
         AND status = 'published'
    ) THEN
      RAISE EXCEPTION '[FAIL A3] Experiência ID 8 não está em public.experiences com status = published.';
    END IF;
    v_pass_count := v_pass_count + 1;
    RAISE NOTICE '[PASS A3] Experiência ID 8 preservada em public.experiences com status = published.';
  ELSE
    v_not_verified_count := v_not_verified_count + 1;
    RAISE NOTICE '[NOT_VERIFIED A3] public.courses id=8 ausente neste ambiente; preservação do registro real ID 8 não comprovada aqui.';
  END IF;

  -- A4. Existência explícita de todas as 24 tabelas distintas do schema public + RLS ativo
  WITH expected_tables(tbl) AS (
    VALUES
      ('experiences'), ('modules'), ('contents'), ('module_contents'), ('products'),
      ('product_experiences'), ('offers'), ('orders'), ('order_items'), ('payments'),
      ('access_grants'), ('coupons'), ('profiles'), ('content_progress'), ('certificates'),
      ('audit_logs'), ('payment_gateway_configs'),
      ('users'), ('courses'), ('lessons'), ('enrollments'), ('transactions'),
      ('lesson_progress'), ('questions')
  ),
  table_status AS (
    SELECT
      et.tbl,
      c.oid,
      c.relrowsecurity
    FROM expected_tables et
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_catalog.pg_class c
      ON c.relnamespace = n.oid
     AND c.relname = et.tbl
     AND c.relkind = 'r'
  )
  SELECT
    pg_catalog.count(*) FILTER (WHERE oid IS NULL),
    COALESCE(pg_catalog.string_agg(tbl, ',' ORDER BY tbl) FILTER (WHERE oid IS NULL), ''),
    pg_catalog.count(*) FILTER (WHERE oid IS NOT NULL AND relrowsecurity IS NOT TRUE),
    COALESCE(pg_catalog.string_agg(tbl, ',' ORDER BY tbl) FILTER (WHERE oid IS NOT NULL AND relrowsecurity IS NOT TRUE), '')
  INTO v_cnt, v_bad_ids, v_cnt2, v_extra_ids
  FROM table_status;

  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL A4] % tabela(s) esperada(s) ausente(s) no schema public: %.', v_cnt, v_bad_ids;
  END IF;
  IF v_cnt2 > 0 THEN
    RAISE EXCEPTION '[FAIL A4] % tabela(s) sem RLS ativado: %.', v_cnt2, v_extra_ids;
  END IF;

  SELECT pg_catalog.count(*)
    INTO v_cnt
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relkind = 'r'
     AND c.relrowsecurity IS TRUE
     AND c.relname IN (
       'experiences', 'modules', 'contents', 'module_contents', 'products',
       'product_experiences', 'offers', 'orders', 'order_items', 'payments',
       'access_grants', 'coupons', 'profiles', 'content_progress', 'certificates',
       'audit_logs', 'payment_gateway_configs',
       'users', 'courses', 'lessons', 'enrollments', 'transactions',
       'lesson_progress', 'questions'
     );
  IF v_cnt <> 24 THEN
    RAISE EXCEPTION '[FAIL A4] Esperadas 24 tabelas com RLS ativo, confirmadas %.', v_cnt;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS A4] Todas as 24 tabelas existem no schema public e possuem RLS ativado.';

  -- A5. Nenhuma rotina não-extensão em public tem EXECUTE concedido a PUBLIC (aclexplode grantee = 0)
  SELECT pg_catalog.count(*)
    INTO v_cnt
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.classid = 'pg_catalog.pg_proc'::regclass
          AND d.objid = p.oid AND d.deptype = 'e'
     )
     AND EXISTS (
       SELECT 1
         FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
        WHERE acl.grantee = 0
          AND acl.privilege_type = 'EXECUTE'
     );
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL A5] Encontrada(s) % rotina(s) em public com EXECUTE exposto a PUBLIC.', v_cnt;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS A5] Nenhuma rotina não-extensão em public possui EXECUTE para PUBLIC (grantee = 0).';

  -- A6. Todos os 8 índices únicos críticos (seção 4B.6 da 005) estão presentes, únicos, válidos e prontos
  SELECT pg_catalog.count(*)
    INTO v_cnt
    FROM pg_catalog.pg_class idx_cls
    JOIN pg_catalog.pg_namespace ns ON ns.oid = idx_cls.relnamespace
    JOIN pg_catalog.pg_index ix ON ix.indexrelid = idx_cls.oid
   WHERE ns.nspname = 'public'
     AND idx_cls.relname IN (
       'uq_offers_one_default_per_product',
       'uq_payments_one_completed_per_order',
       'uq_payments_gateway_tx',
       'uq_access_grants_origin_id',
       'uq_access_grants_legacy_enrollment_id',
       'uq_access_grants_free_tier',
       'uq_content_progress_with_experience',
       'uq_content_progress_without_experience'
     )
     AND ix.indisunique IS TRUE
     AND ix.indisvalid IS TRUE
     AND ix.indisready IS TRUE;
  IF v_cnt <> 8 THEN
    RAISE EXCEPTION '[FAIL A6] Esperados 8 índices únicos críticos válidos, encontrados %.', v_cnt;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS A6] Todos os 8 índices únicos críticos estão válidos e prontos.';

  -- A7. Integridade da migração de enrollments -> access_grants (sem origin_id colidente)
  IF EXISTS (
    SELECT 1 FROM public.access_grants
     WHERE origin_type = 'legacy_enrollment'
       AND (legacy_enrollment_id IS NULL OR origin_id IS NOT NULL)
  ) THEN
    RAISE EXCEPTION '[FAIL A7] Registro legacy_enrollment violando isolamento de origin_id/legacy_enrollment_id.';
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS A7] Todos os grants legacy_enrollment preservam legacy_enrollment_id e origin_id IS NULL.';

  -- ============================================================================
  -- BLOCO F: VALIDAÇÃO INTEGRAL DA MIGRAÇÃO DE DADOS LEGADOS (ID A ID + CAMPOS)
  --          Executado ANTES da inserção de fixtures sintéticas.
  --          Identifica: ausentes, divergências de campos, órfãos e extras no destino.
  -- ============================================================================

  -- F1. courses -> experiences (ausentes, comparação de campos equivalentes, ID 8 e extras)
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(c.id::TEXT, ',' ORDER BY c.id), '')
    INTO v_cnt, v_bad_ids
    FROM public.courses c
   WHERE NOT EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = c.id);
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F1] % curso(s) de public.courses ausentes em public.experiences (IDs: %).', v_cnt, v_bad_ids;
  END IF;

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
  )
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(ce.id::TEXT, ',' ORDER BY ce.id), '')
    INTO v_cnt2, v_bad_ids
    FROM course_expected ce
    JOIN public.experiences e ON e.id = ce.id
   WHERE e.title IS DISTINCT FROM ce.title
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
      OR (ce.created_at IS NOT NULL AND e.created_at IS DISTINCT FROM ce.created_at);
  IF v_cnt2 > 0 THEN
    RAISE EXCEPTION '[FAIL F1] % experiência(s) divergiram nos campos migrados de public.courses (IDs: %).', v_cnt2, v_bad_ids;
  END IF;

  IF EXISTS (SELECT 1 FROM public.courses WHERE id = 8) THEN
    IF NOT EXISTS (
      SELECT 1
        FROM public.courses c
        JOIN public.experiences e ON e.id = c.id
       WHERE c.id = 8
         AND e.title = c.title
         AND e.status = 'published'
    ) THEN
      RAISE EXCEPTION '[FAIL F1] Experiência ID 8 divergiu em título ou status após migração.';
    END IF;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(e.id::TEXT, ',' ORDER BY e.id), '')
    INTO v_extra_cnt, v_extra_ids
    FROM public.experiences e
   WHERE NOT EXISTS (SELECT 1 FROM public.courses c WHERE c.id = e.id);

  SELECT pg_catalog.count(*) INTO v_cnt FROM public.courses;
  v_pass_count := v_pass_count + 1;
  IF v_extra_cnt > 0 THEN
    RAISE WARNING '[AVISO F1] Existem % experiência(s) extra(s) em public.experiences sem correspondência em public.courses (IDs: %).', v_extra_cnt, v_extra_ids;
  END IF;
  RAISE NOTICE '[PASS F1] Migração courses -> experiences validada (IDs + campos equivalentes em % cursos; extras no destino: %).', v_cnt, v_extra_cnt;

  -- F2. modules (preservação course_id -> experience_id, campos, órfãos e extras)
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(m.id::TEXT, ',' ORDER BY m.id), '')
    INTO v_cnt, v_bad_ids
    FROM public.modules m
   WHERE m.course_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id)
     AND (
       m.experience_id IS NULL
       OR m.experience_id <> m.course_id
       OR m.status IS NULL
       OR m.drip_days IS NULL
       OR m.order_index IS NULL
     );
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F2] % módulo(s) elegível(is) com experience_id/campos divergentes após migração (IDs: %).', v_cnt, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(m.id::TEXT, ',' ORDER BY m.id), '')
    INTO v_cnt2, v_orphan_ids
    FROM public.modules m
   WHERE m.course_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id);

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(m.id::TEXT, ',' ORDER BY m.id), '')
    INTO v_extra_cnt, v_extra_ids
    FROM public.modules m
   WHERE m.course_id IS NULL;

  SELECT pg_catalog.count(*) INTO v_cnt
    FROM public.modules m
   WHERE m.course_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = m.course_id)
     AND m.experience_id = m.course_id;
  v_pass_count := v_pass_count + 1;
  IF v_extra_cnt > 0 THEN
    RAISE WARNING '[AVISO F2] Existem % módulo(s) extra(s) com course_id IS NULL (IDs: %).', v_extra_cnt, v_extra_ids;
  END IF;
  RAISE NOTICE '[PASS F2] Relação modules.course_id -> modules.experience_id validada (% elegíveis; órfãos=% [IDs: %]; extras=%).',
    v_cnt, v_cnt2, v_orphan_ids, v_extra_cnt;

  -- F3. lessons -> contents (IDs + comparação completa de campos equivalentes + extras)
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(l.id::TEXT, ',' ORDER BY l.id), '')
    INTO v_cnt, v_bad_ids
    FROM public.lessons l
   WHERE NOT EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id);
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F3] % aula(s) de public.lessons ausentes em public.contents (IDs: %).', v_cnt, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(l.id::TEXT, ',' ORDER BY l.id), '')
    INTO v_cnt2, v_bad_ids
    FROM public.lessons l
    JOIN public.contents ct ON ct.id = l.id
   WHERE ct.title IS DISTINCT FROM l.title
      OR ct.text_body IS DISTINCT FROM COALESCE(l.content, '')
      OR ct.content_type IS DISTINCT FROM CASE
           WHEN COALESCE(TRIM(l.video_url), '') <> '' THEN 'video'
           WHEN COALESCE(TRIM(l.attachment_url), '') <> '' THEN 'pdf'
           ELSE 'practice'
         END
      OR ct.video_url IS DISTINCT FROM COALESCE(l.video_url, '')
      OR ct.media_url IS DISTINCT FROM COALESCE(l.video_url, '')
      OR ct.attachment_url IS DISTINCT FROM COALESCE(l.attachment_url, '')
      OR ct.is_free_preview IS DISTINCT FROM FALSE
      OR ct.status IS DISTINCT FROM 'published'
      OR ct.media_duration_seconds IS DISTINCT FROM 600
      OR (l.created_at IS NOT NULL AND ct.created_at IS DISTINCT FROM l.created_at);
  IF v_cnt2 > 0 THEN
    RAISE EXCEPTION '[FAIL F3] % conteúdo(s) divergiram nos campos migrados de public.lessons (title, text_body, content_type, video_url, media_url, attachment_url, status, is_free_preview, media_duration_seconds ou created_at; IDs: %).',
      v_cnt2, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(ct.id::TEXT, ',' ORDER BY ct.id), '')
    INTO v_extra_cnt, v_extra_ids
    FROM public.contents ct
   WHERE NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.id = ct.id);

  SELECT pg_catalog.count(*) INTO v_cnt FROM public.lessons;
  v_pass_count := v_pass_count + 1;
  IF v_extra_cnt > 0 THEN
    RAISE WARNING '[AVISO F3] Existem % registro(s) extra(s) em public.contents sem origem em public.lessons (IDs: %).', v_extra_cnt, v_extra_ids;
  END IF;
  RAISE NOTICE '[PASS F3] Migração lessons -> contents validada (% registros; title, text_body, content_type, video_url, media_url, attachment_url, status e created_at equivalentes; extras no destino: %).',
    v_cnt, v_extra_cnt;

  -- F4. lessons -> module_contents (relação módulo <-> conteúdo, order_index, órfãos e extras)
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(l.id::TEXT, ',' ORDER BY l.id), '')
    INTO v_cnt, v_bad_ids
    FROM public.lessons l
   WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id)
     AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id)
     AND NOT EXISTS (
       SELECT 1 FROM public.module_contents mc
        WHERE mc.module_id = l.module_id
          AND mc.content_id = l.id
     );
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F4] % vínculo(s) module_contents ausente(s) para aulas elegíveis (lesson IDs: %).', v_cnt, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(l.id::TEXT, ',' ORDER BY l.id), '')
    INTO v_cnt2, v_bad_ids
    FROM public.lessons l
    JOIN public.module_contents mc
      ON mc.module_id = l.module_id
     AND mc.content_id = l.id
   WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id)
     AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id)
     AND (
       mc.order_index IS DISTINCT FROM COALESCE(l.order_index, 1)
       OR (l.created_at IS NOT NULL AND mc.created_at IS DISTINCT FROM l.created_at)
     );
  IF v_cnt2 > 0 THEN
    RAISE EXCEPTION '[FAIL F4] % vínculo(s) module_contents com order_index ou created_at divergentes (lesson IDs: %).', v_cnt2, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(l.id::TEXT, ',' ORDER BY l.id), '')
    INTO v_cnt2, v_orphan_ids
    FROM public.lessons l
   WHERE NOT EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id)
      OR NOT EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id);

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(mc.id::TEXT, ',' ORDER BY mc.id), '')
    INTO v_extra_cnt, v_extra_ids
    FROM public.module_contents mc
   WHERE NOT EXISTS (
     SELECT 1 FROM public.lessons l
      WHERE l.module_id = mc.module_id
        AND l.id = mc.content_id
   );

  SELECT pg_catalog.count(*) INTO v_cnt
    FROM public.lessons l
   WHERE EXISTS (SELECT 1 FROM public.modules m WHERE m.id = l.module_id)
     AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = l.id);
  v_pass_count := v_pass_count + 1;
  IF v_extra_cnt > 0 THEN
    RAISE WARNING '[AVISO F4] Existem % vínculo(s) extra(s) em public.module_contents sem origem em public.lessons (IDs: %).', v_extra_cnt, v_extra_ids;
  END IF;
  RAISE NOTICE '[PASS F4] Relação lessons -> module_contents validada (% elegíveis com order_index/created_at íntegros; órfãos=% [IDs: %]; extras=%).',
    v_cnt, v_cnt2, v_orphan_ids, v_extra_cnt;

  -- F5. enrollments -> access_grants (elegíveis, campos/metadata, órfãos não migrados e extras legacy_enrollment)
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(e.id::TEXT, ',' ORDER BY e.id), '')
    INTO v_cnt, v_bad_ids
    FROM public.enrollments e
   WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
     AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.access_grants ag
        WHERE ag.origin_type = 'legacy_enrollment'
          AND ag.legacy_enrollment_id = e.id
     );
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F5] % matrícula(s) elegível(is) ausente(s) em access_grants (enrollment IDs: %).', v_cnt, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(e.id::TEXT, ',' ORDER BY e.id), '')
    INTO v_cnt2, v_bad_ids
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
     );
  IF v_cnt2 > 0 THEN
    RAISE EXCEPTION '[FAIL F5] % matrícula(s) elegível(is) com campos ou metadados divergentes em access_grants (enrollment IDs: %).', v_cnt2, v_bad_ids;
  END IF;

  -- Garante que não existem registros extras/órfãos marcados como legacy_enrollment
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(ag.id::TEXT, ',' ORDER BY ag.id), '')
    INTO v_extra_cnt, v_extra_ids
    FROM public.access_grants ag
   WHERE ag.origin_type = 'legacy_enrollment'
     AND NOT EXISTS (
       SELECT 1 FROM public.enrollments e
        WHERE e.id = ag.legacy_enrollment_id
          AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
          AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id)
     );
  IF v_extra_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F5] Encontrados % access_grants legacy_enrollment extras/órfãos sem matrícula elegível correspondente (grant IDs: %).', v_extra_cnt, v_extra_ids;
  END IF;

  SELECT pg_catalog.count(*) INTO v_cnt
    FROM public.enrollments e
   WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
     AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id);
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(e.id::TEXT, ',' ORDER BY e.id), '')
    INTO v_cnt2, v_orphan_ids
    FROM public.enrollments e
   WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = e.user_id)
      OR NOT EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = e.course_id);
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS F5] Matrículas elegíveis (%) migradas com campos/metadados íntegros para access_grants (legacy_enrollment); órfãs excluídas=% [IDs: %]; extras legacy_enrollment=0.',
    v_cnt, v_cnt2, v_orphan_ids;

  -- F6. lesson_progress -> content_progress (tuplas elegíveis, comparação de campos, órfãos/nulos e extras)
  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(lp.id::TEXT, ',' ORDER BY lp.id), '')
    INTO v_cnt, v_bad_ids
    FROM public.lesson_progress lp
    JOIN public.lessons l ON l.id = lp.lesson_id
    JOIN public.modules m ON m.id = l.module_id
   WHERE lp.user_id IS NOT NULL
     AND lp.lesson_id IS NOT NULL
     AND COALESCE(m.experience_id, m.course_id) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
     AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = lp.lesson_id)
     AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id))
     AND NOT EXISTS (
       SELECT 1 FROM public.content_progress cp
        WHERE cp.user_id = lp.user_id
          AND cp.content_id = lp.lesson_id
          AND cp.experience_id = COALESCE(m.experience_id, m.course_id)
     );
  IF v_cnt > 0 THEN
    RAISE EXCEPTION '[FAIL F6] % registro(s) elegível(is) de lesson_progress ausente(s) em content_progress (IDs: %).', v_cnt, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(lp.id::TEXT, ',' ORDER BY lp.id), '')
    INTO v_cnt2, v_bad_ids
    FROM public.lesson_progress lp
    JOIN public.lessons l ON l.id = lp.lesson_id
    JOIN public.modules m ON m.id = l.module_id
    JOIN public.content_progress cp
      ON cp.user_id = lp.user_id
     AND cp.content_id = lp.lesson_id
     AND cp.experience_id = COALESCE(m.experience_id, m.course_id)
   WHERE lp.user_id IS NOT NULL
     AND lp.lesson_id IS NOT NULL
     AND COALESCE(m.experience_id, m.course_id) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
     AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = lp.lesson_id)
     AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id))
     AND (
       cp.completed IS DISTINCT FROM COALESCE(lp.completed, TRUE)
       OR cp.xp_awarded IS DISTINCT FROM 50
       OR cp.completed_at IS NULL
       OR (lp.completed_at IS NOT NULL AND cp.completed_at IS DISTINCT FROM lp.completed_at)
       OR (lp.completed_at IS NOT NULL AND cp.created_at IS DISTINCT FROM lp.completed_at)
     );
  IF v_cnt2 > 0 THEN
    RAISE EXCEPTION '[FAIL F6] % registro(s) de content_progress divergiram nos campos migrados de lesson_progress (completed, completed_at, created_at ou xp_awarded; lp IDs: %).',
      v_cnt2, v_bad_ids;
  END IF;

  SELECT pg_catalog.count(*) INTO v_cnt
    FROM public.lesson_progress lp
    JOIN public.lessons l ON l.id = lp.lesson_id
    JOIN public.modules m ON m.id = l.module_id
   WHERE lp.user_id IS NOT NULL
     AND lp.lesson_id IS NOT NULL
     AND COALESCE(m.experience_id, m.course_id) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
     AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = lp.lesson_id)
     AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id));

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(lp.id::TEXT, ',' ORDER BY lp.id), '')
    INTO v_cnt2, v_orphan_ids
    FROM public.lesson_progress lp
    LEFT JOIN public.lessons l ON l.id = lp.lesson_id
    LEFT JOIN public.modules m ON m.id = l.module_id
   WHERE lp.user_id IS NULL
      OR lp.lesson_id IS NULL
      OR l.id IS NULL
      OR m.id IS NULL
      OR COALESCE(m.experience_id, m.course_id) IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
      OR NOT EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = lp.lesson_id)
      OR NOT EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id));

  SELECT pg_catalog.count(*),
         COALESCE(pg_catalog.string_agg(cp.id::TEXT, ',' ORDER BY cp.id), '')
    INTO v_extra_cnt, v_extra_ids
    FROM public.content_progress cp
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.lesson_progress lp
       JOIN public.lessons l ON l.id = lp.lesson_id
       JOIN public.modules m ON m.id = l.module_id
      WHERE lp.user_id = cp.user_id
        AND lp.lesson_id = cp.content_id
        AND COALESCE(m.experience_id, m.course_id) = cp.experience_id
        AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = lp.user_id)
        AND EXISTS (SELECT 1 FROM public.contents ct WHERE ct.id = lp.lesson_id)
        AND EXISTS (SELECT 1 FROM public.experiences ex WHERE ex.id = COALESCE(m.experience_id, m.course_id))
   );
  v_pass_count := v_pass_count + 1;
  IF v_extra_cnt > 0 THEN
    RAISE WARNING '[AVISO F6] Existem % registro(s) extra(s) em public.content_progress sem origem elegível em lesson_progress (IDs: %).', v_extra_cnt, v_extra_ids;
  END IF;
  RAISE NOTICE '[PASS F6] Progresso elegível (%) validado em content_progress (completed, completed_at, created_at, xp_awarded, user_id, content_id, experience_id); órfãos/nulos=% [IDs: %]; extras=%).',
    v_cnt, v_cnt2, v_orphan_ids, v_extra_cnt;

  -- ============================================================================
  -- PREPARAÇÃO DE FIXTURES SINTÉTICAS INDEPENDENTES (DENTRO DE ROLLBACK)
  -- Não depende de dados preexistentes em homologação.
  -- ============================================================================
  INSERT INTO public.users (name, email, password, role)
  VALUES ('Usuária Teste Homolog', 'teste.homolog.' || floor(extract(epoch from clock_timestamp()) * 1000)::text || '@polifelicidade.local', 'hash_teste_nao_usado', 'student')
  RETURNING id INTO v_user_id;

  INSERT INTO public.courses (title, description, thumbnail, price)
  VALUES ('Curso Fixture Homolog', 'Fixture temporária independente', '/poli_writing.png', 100.00)
  RETURNING id INTO v_course_id;

  INSERT INTO public.enrollments (user_id, course_id, status, price_paid)
  VALUES (v_user_id, v_course_id, 'active', 100.00)
  RETURNING id INTO v_enrollment_id;

  -- ============================================================================
  -- BLOCO B: FUNÇÃO TRANSACIONAL create_experience_integrated(JSONB)
  --          E VALIDAÇÃO EXAUSTIVA DE accepted_payment_methods
  -- ============================================================================

  -- B1. Modalidade free -> sem produto e sem oferta
  v_res := public.create_experience_integrated(jsonb_build_object(
    'title', 'Experiência Gratuita Homolog',
    'type', 'journey',
    'status', 'draft',
    'access_mode', 'free'
  ));
  IF (v_res->'experience'->>'id') IS NULL OR (v_res->>'product') IS NOT NULL OR (v_res->>'offer') IS NOT NULL THEN
    RAISE EXCEPTION '[FAIL B1] Experiência free deveria retornar product=NULL e offer=NULL: %', v_res;
  END IF;
  v_exp_free_id := (v_res->'experience'->>'id')::BIGINT;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS B1] create_experience_integrated(free) criou experiência sem produto/oferta.';

  -- B2. Modalidade restricted -> sem produto e sem oferta
  v_res := public.create_experience_integrated(jsonb_build_object(
    'title', 'Experiência Restrita Homolog',
    'type', 'mentorship',
    'status', 'draft',
    'access_mode', 'restricted'
  ));
  IF (v_res->'experience'->>'access_level') <> 'restricted' OR (v_res->>'product') IS NOT NULL THEN
    RAISE EXCEPTION '[FAIL B2] Experiência restricted inválida: %', v_res;
  END IF;
  v_exp_restr_id := (v_res->'experience'->>'id')::BIGINT;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS B2] create_experience_integrated(restricted) criou experiência sem oferta paga.';

  -- B3a. Modalidade paid válida com accepted_payment_methods duplicados + extra_experience_ids
  v_res := public.create_experience_integrated(jsonb_build_object(
    'title', 'Experiência Paga Homolog',
    'type', 'immersion',
    'status', 'published',
    'access_mode', 'paid',
    'commercial', jsonb_build_object(
      'product_title', 'Produto Paga Homolog',
      'product_status', 'active',
      'offer_title', 'Oferta Padrão Homolog',
      'offer_status', 'active',
      'price', '497.00',
      'promotional_price', '397.00',
      'allow_cash_payment', true,
      'max_installments', 6,
      'installment_policy', 'no_interest',
      'accepted_payment_methods', jsonb_build_array('credit_card', 'pix', 'credit_card'),
      'is_indefinite', true,
      'extra_experience_ids', jsonb_build_array(v_exp_free_id)
    )
  ));
  v_exp_paid_id := (v_res->'experience'->>'id')::BIGINT;
  v_prod_id := (v_res->'product'->>'id')::BIGINT;
  v_offer_id := (v_res->'offer'->>'id')::BIGINT;
  IF (v_res->'offer'->'accepted_payment_methods') <> '["credit_card", "pix"]'::jsonb THEN
    RAISE EXCEPTION '[FAIL B3a] Array válido/deduplicação de accepted_payment_methods falhou: %', v_res->'offer'->'accepted_payment_methods';
  END IF;
  IF jsonb_array_length(v_res->'product_experiences') <> 2 THEN
    RAISE EXCEPTION '[FAIL B3a] Vínculo de extra_experience_ids falhou: %', v_res->'product_experiences';
  END IF;

  -- B3b. Campo accepted_payment_methods ausente -> aplica padrão seguro ["credit_card"]
  v_res := public.create_experience_integrated(jsonb_build_object(
    'title', 'Experiência Métodos Ausentes Homolog',
    'type', 'course',
    'status', 'draft',
    'access_mode', 'paid',
    'commercial', jsonb_build_object(
      'product_status', 'draft',
      'offer_status', 'draft',
      'price', '150.00'
    )
  ));
  IF (v_res->'offer'->'accepted_payment_methods') <> '["credit_card"]'::jsonb THEN
    RAISE EXCEPTION '[FAIL B3b] Campo accepted_payment_methods ausente não aplicou padrão ["credit_card"]: %', v_res->'offer'->'accepted_payment_methods';
  END IF;

  -- B3c. Array válido apenas ["pix"] com max_installments = 1
  v_res := public.create_experience_integrated(jsonb_build_object(
    'title', 'Experiência PIX Válido Homolog',
    'type', 'course',
    'status', 'draft',
    'access_mode', 'paid',
    'commercial', jsonb_build_object(
      'product_status', 'draft',
      'offer_status', 'draft',
      'price', '150.00',
      'max_installments', 1,
      'accepted_payment_methods', '["pix"]'::jsonb
    )
  ));
  IF (v_res->'offer'->'accepted_payment_methods') <> '["pix"]'::jsonb THEN
    RAISE EXCEPTION '[FAIL B3c] Array válido ["pix"] falhou: %', v_res->'offer'->'accepted_payment_methods';
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS B3] accepted_payment_methods válidos (ausente -> padrão, array deduplicado e ["pix"]) validados.';

  -- B4. Bloqueio de oferta ativa em produto inativo (via RPC e diretamente via trigger)
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    PERFORM public.create_experience_integrated(jsonb_build_object(
      'title', 'Bloqueio Oferta Ativa Produto Draft',
      'type', 'course',
      'status', 'draft',
      'access_mode', 'paid',
      'commercial', jsonb_build_object(
        'product_status', 'draft',
        'offer_status', 'active',
        'price', '100.00'
      )
    ));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001'
     OR position('Não é permitido criar uma oferta ativa vinculada a um produto inativo' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL B4a] Oferta active em produto draft via RPC não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  -- B4b: Validação direta do trigger trg_offers_require_active_product
  UPDATE public.offers SET status = 'paused' WHERE id = v_offer_id;
  UPDATE public.products SET status = 'paused' WHERE id = v_prod_id;
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.offers (product_id, slug, title, price, status, is_default)
    VALUES (v_prod_id, 'oferta-b4b-' || v_user_id, 'Oferta Ativa Bloqueada', 197.00, 'active', FALSE);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001'
     OR position('Não é permitido manter uma oferta ativa vinculada a um produto inativo' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL B4b] Trigger trg_offers_require_active_product não bloqueou oferta ativa em produto pausado (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  UPDATE public.products SET status = 'active' WHERE id = v_prod_id;
  UPDATE public.offers SET status = 'active' WHERE id = v_offer_id;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS B4] Bloqueio de oferta ativa em produto inativo validado (RPC e trigger).';

  -- B5. Bloqueio de experiência arquivada em extra_experience_ids
  INSERT INTO public.experiences (slug, title, type, access_mode, access_level, status)
  VALUES ('exp-arq-' || v_user_id, 'Experiência Arquivada Teste', 'course', 'paid', 'paid', 'archived')
  RETURNING id INTO v_exp_arch_id;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    PERFORM public.create_experience_integrated(jsonb_build_object(
      'title', 'Bloqueio Extra Arquivada',
      'type', 'course',
      'status', 'draft',
      'access_mode', 'paid',
      'commercial', jsonb_build_object(
        'product_status', 'draft',
        'offer_status', 'draft',
        'price', '100.00',
        'extra_experience_ids', jsonb_build_array(v_exp_arch_id)
      )
    ));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001'
     OR position('está arquivada e não é elegível para vinculação comercial' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL B5] Experiência arquivada em pacote não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS B5] Bloqueio de experiência arquivada em pacote validado.';

  -- B6. Todos os cenários inválidos de accepted_payment_methods devem gerar RAISE EXCEPTION controlada (SQLSTATE P0001),
  --     jamais erro inesperado de execução JSON (ex.: 22023 / 22P02).
  FOR v_bad_method_idx, v_bad_method_name, v_bad_method_val, v_bad_method_expected IN
    VALUES
      (1, 'JSON null',                  'null'::jsonb,                   'não pode ser null'),
      (2, 'Array vazio',                '[]'::jsonb,                     'array não vazio'),
      (3, 'String',                     '"credit_card"'::jsonb,          'deve ser um array JSON'),
      (4, 'Objeto',                     '{"method":"pix"}'::jsonb,       'deve ser um array JSON'),
      (5, 'Array com números',          '[123]'::jsonb,                  'deve ser uma string'),
      (6, 'Array com valores nulos',    '["credit_card", null]'::jsonb,  'não pode conter valores nulos'),
      (7, 'Método não permitido',       '["boleto"]'::jsonb,             'Método de pagamento não suportado'),
      (8, 'Método vazio/desconhecido',  '["crypto"]'::jsonb,             'Método de pagamento não suportado')
  LOOP
    v_caught := FALSE;
    v_sqlstate := NULL;
    v_errmsg := NULL;
    BEGIN
      PERFORM public.create_experience_integrated(jsonb_build_object(
        'title', 'Teste Metodo Invalido ' || v_bad_method_idx,
        'type', 'course',
        'status', 'draft',
        'access_mode', 'paid',
        'commercial', jsonb_build_object(
          'product_status', 'draft',
          'offer_status', 'draft',
          'price', '100.00',
          'accepted_payment_methods', v_bad_method_val
        )
      ));
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
      v_caught := TRUE;
    END;

    IF NOT v_caught THEN
      RAISE EXCEPTION '[FAIL B6.% - %] Função aceitou accepted_payment_methods inválido: %.',
        v_bad_method_idx, v_bad_method_name, v_bad_method_val;
    END IF;
    IF v_sqlstate <> 'P0001' OR position(v_bad_method_expected in v_errmsg) = 0 THEN
      RAISE EXCEPTION '[FAIL B6.% - %] Esperada exceção controlada P0001 contendo "%", obtido sqlstate=% msg="%".',
        v_bad_method_idx, v_bad_method_name, v_bad_method_expected, v_sqlstate, v_errmsg;
    END IF;
  END LOOP;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS B6] Todos os 8 cenários inválidos de accepted_payment_methods (null, [], string, objeto, números, nulos, não permitidos) retornaram exceção controlada P0001.';

  -- ============================================================================
  -- BLOCO C: TRIGGERS COMERCIAIS E TESTES FINANCEIROS ESPECÍFICOS
  -- ============================================================================

  -- C1. Impede segunda oferta is_default = TRUE no mesmo produto
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_constraint := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.offers (product_id, slug, title, price, status, is_default)
    VALUES (v_prod_id, 'oferta-dup-' || v_user_id, 'Segunda Default', 197.00, 'active', TRUE);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_constraint = CONSTRAINT_NAME, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> '23505' OR v_constraint <> 'uq_offers_one_default_per_product' THEN
    RAISE EXCEPTION '[FAIL C1] Esperado 23505/uq_offers_one_default_per_product ao duplicar oferta padrão (sqlstate=%, constraint=%, msg=%).',
      v_sqlstate, v_constraint, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C1] Índice uq_offers_one_default_per_product (SQLSTATE 23505) bloqueou segunda oferta padrão.';

  -- C2. Impede desativar produto com oferta ativa e valida sincronização is_active
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.products SET status = 'paused' WHERE id = v_prod_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('oferta(s) ativa(s) vinculada(s)' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C2] Pausar produto com oferta ativa não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  UPDATE public.offers SET status = 'paused' WHERE id = v_offer_id;
  UPDATE public.products SET status = 'paused' WHERE id = v_prod_id;
  SELECT is_active INTO v_dummy FROM public.products WHERE id = v_prod_id;
  IF v_dummy IS NOT FALSE THEN
    RAISE EXCEPTION '[FAIL C2] is_active não sincronizou para FALSE ao pausar produto.';
  END IF;
  UPDATE public.products SET status = 'active' WHERE id = v_prod_id;
  UPDATE public.offers SET status = 'active' WHERE id = v_offer_id;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C2] Triggers de consistência produto <-> oferta validadas (SQLSTATE P0001).';

  -- C3. Cria pedidos de teste para imutabilidade comercial
  INSERT INTO public.orders (
    user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot,
    original_amount, subtotal_amount, discount_amount, total_amount,
    granted_experiences_snapshot, commercial_snapshot
  ) VALUES (
    v_user_id, v_prod_id, v_offer_id, 'pending', 'Produto Paga Homolog', 'Oferta Padrão Homolog',
    497.00, 397.00, 0.00, 397.00,
    jsonb_build_array(jsonb_build_object('experience_id', v_exp_paid_id)), jsonb_build_object('test', true)
  ) RETURNING id INTO v_order_pending_id;

  INSERT INTO public.order_items (
    order_id, product_id, offer_id, product_title_snapshot, offer_title_snapshot,
    original_price, unit_price, discount_amount, quantity
  ) VALUES (
    v_order_pending_id, v_prod_id, v_offer_id, 'Produto Paga Homolog', 'Oferta Padrão Homolog',
    497.00, 397.00, 0.00, 1
  ) RETURNING id INTO v_item_pending_id;

  INSERT INTO public.orders (
    user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot,
    original_amount, subtotal_amount, discount_amount, total_amount,
    granted_experiences_snapshot, commercial_snapshot
  ) VALUES (
    v_user_id, v_prod_id, v_offer_id, 'pending', 'Produto Paga Homolog', 'Oferta Padrão Homolog',
    497.00, 397.00, 0.00, 397.00,
    jsonb_build_array(jsonb_build_object('experience_id', v_exp_paid_id)), jsonb_build_object('test', true)
  ) RETURNING id INTO v_order_paid_id;

  INSERT INTO public.order_items (
    order_id, product_id, offer_id, product_title_snapshot, offer_title_snapshot,
    original_price, unit_price, discount_amount, quantity
  ) VALUES (
    v_order_paid_id, v_prod_id, v_offer_id, 'Produto Paga Homolog', 'Oferta Padrão Homolog',
    497.00, 397.00, 0.00, 1
  ) RETURNING id INTO v_item_paid_id;

  INSERT INTO public.payments (order_id, provider, payment_method, installments, status, amount, paid_at)
  VALUES (v_order_paid_id, 'rede', 'credit_card', 1, 'completed', 397.00, NOW())
  RETURNING id INTO v_payment_id;

  UPDATE public.orders SET status = 'paid', updated_at = NOW() WHERE id = v_order_paid_id;

  -- C4. Bloqueios em orders paid: paid -> cancelled, paid -> pending, mutação de snapshot, DELETE
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET status = 'cancelled' WHERE id = v_order_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Transição de status inválida para pedido pago' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C4a] Transição paid -> cancelled não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET status = 'pending' WHERE id = v_order_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Transição de status inválida para pedido pago' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C4b] Regressão paid -> pending não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET total_amount = 1.00 WHERE id = v_order_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('snapshot comercial e dados financeiros são imutáveis após pagamento' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C4c] Alteração de total_amount em pedido paid não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    DELETE FROM public.orders WHERE id = v_order_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('não pode ser excluído' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C4d] DELETE de pedido paid não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  UPDATE public.orders SET metadata = jsonb_build_object('nota', 'ok'), updated_at = NOW() WHERE id = v_order_paid_id;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C4] Imutabilidade e bloqueio de paid->cancelled/regressão/DELETE em orders validados (SQLSTATE P0001).';

  -- C5. Bloqueios em order_items vinculados a pedido paid (INSERT, UPDATE OLD, UPDATE NEW, DELETE)
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.order_items (order_id, product_id, offer_id, unit_price, quantity)
    VALUES (v_order_paid_id, v_prod_id, v_offer_id, 10.00, 1);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Não é permitido inserir itens no pedido histórico' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C5a] INSERT em order_items de pedido paid não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.order_items SET unit_price = 1.00 WHERE id = v_item_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('não podem ser alterados após pagamento/estorno' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C5b] UPDATE em order_items de pedido paid (OLD) não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.order_items SET order_id = v_order_paid_id WHERE id = v_item_pending_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Não é permitido vincular ou mover item para o pedido histórico' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C5c] Mover item pending -> paid (NEW) não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    DELETE FROM public.order_items WHERE id = v_item_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('não podem ser removidos após pagamento/estorno' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C5d] DELETE em order_items de pedido paid não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C5] Imutabilidade de order_items (INSERT, UPDATE OLD/NEW, DELETE) validada (SQLSTATE P0001).';

  -- C6. Imutabilidade de payments antes e depois de refunded
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.payments SET gateway_response = jsonb_build_object('tamper', true) WHERE id = v_payment_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('não pode alterar dados de estorno/gateway sem transição para "refunded"' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6a] Alterar gateway_response em payment completed não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  UPDATE public.payments
     SET status = 'refunded',
         refunded_at = NOW(),
         gateway_response = jsonb_build_object('refund_code', '00')
   WHERE id = v_payment_id;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.payments SET refunded_at = NOW() + interval '1 day' WHERE id = v_payment_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('é imutável após o estorno' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6b] Alterar refunded_at após status=refunded não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.payments SET gateway_response = jsonb_build_object('tamper', true) WHERE id = v_payment_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('é imutável após o estorno' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6c] Alterar gateway_response após status=refunded não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.payments SET gateway_transaction_id = 'TID-LATE-TAMPER' WHERE id = v_payment_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('é imutável após o estorno' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6d] Alterar gateway_transaction_id após status=refunded não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    DELETE FROM public.payments WHERE id = v_payment_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('não pode ser excluído' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6e] DELETE de payment refunded não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  UPDATE public.orders SET status = 'refunded', updated_at = NOW() WHERE id = v_order_paid_id;
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET status = 'paid' WHERE id = v_order_paid_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Pedido estornado' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6f] Regressão refunded -> paid não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  INSERT INTO public.orders (user_id, status, total_amount)
  VALUES (v_user_id, 'pending', 50.00)
  RETURNING id INTO v_order_cancel_id;
  UPDATE public.orders SET status = 'cancelled' WHERE id = v_order_cancel_id;
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET status = 'pending' WHERE id = v_order_cancel_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Pedido cancelado' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C6g] Regressão cancelled -> pending não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C6] Ciclo de estorno (completed->refunded + bloqueio pós-refunded) e estados terminais validados (SQLSTATE P0001).';

  -- ============================================================================
  -- C7. TESTES FINANCEIROS ESPECÍFICOS (TRIGGERS + RPCs confirm_order_payment / refund_order_payment)
  -- ============================================================================

  -- C7a. Tentativa de marcar pedido como paid SEM pagamento concluído (sem pagamento e com pagamento pending)
  INSERT INTO public.orders (
    user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot,
    original_amount, subtotal_amount, discount_amount, total_amount,
    granted_experiences_snapshot
  ) VALUES (
    v_user_id, v_prod_id, v_offer_id, 'pending', 'Produto Fin', 'Oferta Fin',
    497.00, 397.00, 0.00, 397.00,
    jsonb_build_array(jsonb_build_object('experience_id', v_exp_paid_id))
  ) RETURNING id INTO v_order_nopay_id;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET status = 'paid' WHERE id = v_order_nopay_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('sem um pagamento "completed" registrado' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7a-1] Pedido paid sem pagamento não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  INSERT INTO public.payments (order_id, provider, payment_method, installments, status, amount)
  VALUES (v_order_nopay_id, 'rede', 'pix', 1, 'pending', 397.00);

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.orders SET status = 'paid' WHERE id = v_order_nopay_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('sem um pagamento "completed" registrado' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7a-2] Pedido paid com apenas pagamento pending não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C7a] Trigger trg_orders_protect_snapshot bloqueou paid sem pagamento completed (SQLSTATE P0001).';

  -- C7b. Pagamento concluído com valor DIFERENTE de orders.total_amount (INSERT, UPDATE e RPC confirm_order_payment)
  INSERT INTO public.orders (
    user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot,
    original_amount, subtotal_amount, discount_amount, total_amount,
    max_installments_snapshot, granted_experiences_snapshot
  ) VALUES (
    v_user_id, v_prod_id, v_offer_id, 'pending', 'Produto Fin 2', 'Oferta Fin 2',
    497.00, 397.00, 0.00, 397.00,
    6, jsonb_build_array(jsonb_build_object('experience_id', v_exp_paid_id))
  ) RETURNING id INTO v_order_fin_id;

  -- C7b-1: INSERT direto com amount divergente
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.payments (order_id, provider, payment_method, installments, status, amount)
    VALUES (v_order_fin_id, 'rede', 'credit_card', 1, 'completed', 10.00);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Consistência financeira: valor do pagamento' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7b-1] INSERT de pagamento completed com valor divergente não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  -- C7b-2: UPDATE pending -> completed com amount divergente
  INSERT INTO public.payments (order_id, provider, payment_method, installments, status, amount, gateway_transaction_id)
  VALUES (v_order_fin_id, 'rede', 'credit_card', 1, 'pending', 397.00, 'TID-FIN-' || v_order_fin_id)
  RETURNING id INTO v_payment_fin_pending_id;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    UPDATE public.payments SET status = 'completed', amount = 396.99 WHERE id = v_payment_fin_pending_id;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Consistência financeira: valor do pagamento' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7b-2] UPDATE para completed com valor divergente não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  -- C7b-3: RPC confirm_order_payment com amount divergente
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    PERFORM public.confirm_order_payment(jsonb_build_object(
      'order_id', v_order_fin_id,
      'amount', 100.00,
      'payment_method', 'credit_card',
      'installments', 1
    ));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Consistência financeira: valor pago' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7b-3] RPC confirm_order_payment com valor divergente não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C7b] Bloqueio de pagamento completed com valor diferente de orders.total_amount validado (INSERT, UPDATE e RPC; SQLSTATE P0001).';

  -- C7c. Pagamento concluído com valor CORRESPONDENTE ao pedido via RPC confirm_order_payment
  v_res := public.confirm_order_payment(jsonb_build_object(
    'order_id', v_order_fin_id,
    'amount', 397.00,
    'payment_method', 'credit_card',
    'installments', 3,
    'gateway_transaction_id', 'TID-FIN-' || v_order_fin_id,
    'gateway_response', jsonb_build_object('returnCode', '00')
  ));
  v_payment_fin_id := (v_res->'payment'->>'id')::BIGINT;
  IF (v_res->'order'->>'status') <> 'paid'
     OR (v_res->'payment'->>'status') <> 'completed'
     OR ((v_res->'payment'->>'amount')::NUMERIC) <> 397.00
     OR jsonb_array_length(v_res->'access_grants') <> 1 THEN
    RAISE EXCEPTION '[FAIL C7c] confirm_order_payment com valor exato não produziu order=paid, payment=completed e 1 access_grant: %', v_res;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C7c] Pagamento concluído com valor exato via confirm_order_payment quitou pedido e gerou access_grant.';

  -- C7d. Confirmação duplicada do mesmo pagamento (via RPC, INSERT em payments e reutilização de TID)
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    PERFORM public.confirm_order_payment(jsonb_build_object(
      'order_id', v_order_fin_id,
      'amount', 397.00,
      'payment_method', 'credit_card',
      'installments', 3,
      'gateway_transaction_id', 'TID-FIN-' || v_order_fin_id
    ));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Confirmação duplicada bloqueada: pedido' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7d-1] RPC confirm_order_payment em pedido já pago não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.payments (order_id, provider, payment_method, installments, status, amount)
    VALUES (v_order_fin_id, 'rede', 'credit_card', 1, 'completed', 397.00);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001' OR position('Confirmação duplicada bloqueada: o pedido' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL C7d-2] Segundo pagamento completed para o mesmo pedido não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;

  INSERT INTO public.orders (user_id, product_id, offer_id, status, total_amount)
  VALUES (v_user_id, v_prod_id, v_offer_id, 'pending', 397.00)
  RETURNING id INTO v_order_dup_tx_id;

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_constraint := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.payments (order_id, provider, payment_method, installments, status, amount, gateway_transaction_id)
    VALUES (v_order_dup_tx_id, 'rede', 'credit_card', 1, 'completed', 397.00, 'TID-FIN-' || v_order_fin_id);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_constraint = CONSTRAINT_NAME, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> '23505' OR v_constraint <> 'uq_payments_gateway_tx' THEN
    RAISE EXCEPTION '[FAIL C7d-3] Esperado 23505/uq_payments_gateway_tx ao reutilizar gateway_transaction_id (sqlstate=%, constraint=%, msg=%).',
      v_sqlstate, v_constraint, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C7d] Bloqueio de confirmação duplicada (P0001) e unicidade de gateway_transaction_id (23505/uq_payments_gateway_tx) validados.';

  -- C7e. Tentativa de gerar concessões duplicadas para o mesmo pedido
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_constraint := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.access_grants (user_id, experience_id, origin_type, origin_id, status)
    VALUES (v_user_id, v_exp_paid_id, 'purchase', v_order_fin_id, 'active');
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_constraint = CONSTRAINT_NAME, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> '23505' OR v_constraint <> 'uq_access_grants_origin_id' THEN
    RAISE EXCEPTION '[FAIL C7e] Esperado 23505/uq_access_grants_origin_id ao duplicar grant de compra (sqlstate=%, constraint=%, msg=%).',
      v_sqlstate, v_constraint, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS C7e] Índice uq_access_grants_origin_id (SQLSTATE 23505) bloqueou concessão duplicada para o mesmo pedido.';

  RAISE NOTICE '[INFO C7f] Fronteira de responsabilidade: atomicidade orders+payments+access_grants validada no PostgreSQL via RPCs confirm_order_payment/refund_order_payment; criação de pedido, cupom, chamadas HTTP à Rede e webhooks dependem do backend (server/routes/commercialRoutes.ts e adminRoutes.ts).';

  -- ============================================================================
  -- BLOCO D: ACCESS GRANTS, CENÁRIO D2 INDEPENDENTE E CONTENT_PROGRESS COM NULL
  -- ============================================================================

  -- D1. Bloqueio de free_tier em experiência paga ou restrita
  v_caught := FALSE;
  v_sqlstate := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.access_grants (user_id, experience_id, origin_type, status)
    VALUES (v_user_id, v_exp_paid_id, 'free_tier', 'active');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> 'P0001'
     OR position('Não é permitido conceder acesso free_tier para experiência paga ou restrita' in v_errmsg) = 0 THEN
    RAISE EXCEPTION '[FAIL D1] Grant free_tier em experiência paga não retornou exceção esperada (sqlstate=%, msg=%).', v_sqlstate, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS D1] Trigger trg_block_free_grant_on_paid_experience bloqueou free_tier em experiência paga (SQLSTATE P0001).';

  -- D2. Cenário INDEPENDENTE de isolamento de estorno:
  --     Cria dois pedidos comerciais completos (orders + order_items) próprios para D2
  --     (sem reutilizar v_order_paid_id do C6) e comprova via refund_order_payment que
  --     revogar o grant da compra estornada preserva:
  --       1) legacy_enrollment
  --       2) manual_grant
  --       3) outro purchase de pedido distinto (v_order_d2_other_id)
  INSERT INTO public.access_grants (user_id, experience_id, origin_type, origin_id, legacy_enrollment_id, status)
  VALUES (v_user_id, v_exp_paid_id, 'legacy_enrollment', NULL, v_enrollment_id, 'active')
  RETURNING id INTO v_grant_legacy_id;

  INSERT INTO public.access_grants (user_id, experience_id, origin_type, origin_id, legacy_enrollment_id, status)
  VALUES (v_user_id, v_exp_paid_id, 'manual_grant', NULL, NULL, 'active')
  RETURNING id INTO v_grant_manual_id;

  -- Pedido independente D2 (estornado ao final)
  INSERT INTO public.orders (
    user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot,
    original_amount, subtotal_amount, discount_amount, total_amount,
    max_installments_snapshot, granted_experiences_snapshot
  ) VALUES (
    v_user_id, v_prod_id, v_offer_id, 'pending', 'Produto D2', 'Oferta D2',
    497.00, 397.00, 0.00, 397.00,
    6, jsonb_build_array(jsonb_build_object('experience_id', v_exp_paid_id))
  ) RETURNING id INTO v_order_d2_id;

  INSERT INTO public.order_items (
    order_id, product_id, offer_id, product_title_snapshot, offer_title_snapshot,
    original_price, unit_price, discount_amount, quantity
  ) VALUES (
    v_order_d2_id, v_prod_id, v_offer_id, 'Produto D2', 'Oferta D2',
    497.00, 397.00, 0.00, 1
  );

  v_res := public.confirm_order_payment(jsonb_build_object(
    'order_id', v_order_d2_id,
    'amount', 397.00,
    'payment_method', 'pix',
    'installments', 1,
    'gateway_transaction_id', 'TID-D2-' || v_order_d2_id
  ));
  v_payment_d2_id := (v_res->'payment'->>'id')::BIGINT;
  v_grant_purchase_d2_id := ((v_res->'access_grants')->0->>'id')::BIGINT;

  -- Outro pedido independente D2 completo com order_item (deve permanecer active)
  INSERT INTO public.orders (
    user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot,
    original_amount, subtotal_amount, discount_amount, total_amount,
    max_installments_snapshot, granted_experiences_snapshot
  ) VALUES (
    v_user_id, v_prod_id, v_offer_id, 'pending', 'Produto D2 Outro', 'Oferta D2 Outro',
    497.00, 397.00, 0.00, 397.00,
    6, jsonb_build_array(jsonb_build_object('experience_id', v_exp_paid_id))
  ) RETURNING id INTO v_order_d2_other_id;

  INSERT INTO public.order_items (
    order_id, product_id, offer_id, product_title_snapshot, offer_title_snapshot,
    original_price, unit_price, discount_amount, quantity
  ) VALUES (
    v_order_d2_other_id, v_prod_id, v_offer_id, 'Produto D2 Outro', 'Oferta D2 Outro',
    497.00, 397.00, 0.00, 1
  );

  v_res := public.confirm_order_payment(jsonb_build_object(
    'order_id', v_order_d2_other_id,
    'amount', 397.00,
    'payment_method', 'credit_card',
    'installments', 1,
    'gateway_transaction_id', 'TID-D2-OTHER-' || v_order_d2_other_id
  ));
  v_grant_purchase_other_id := ((v_res->'access_grants')->0->>'id')::BIGINT;

  IF (SELECT pg_catalog.count(*) FROM public.order_items WHERE order_id = v_order_d2_id) <> 1
     OR (SELECT pg_catalog.count(*) FROM public.order_items WHERE order_id = v_order_d2_other_id) <> 1 THEN
    RAISE EXCEPTION '[FAIL D2] Ambos os pedidos de D2 devem possuir order_items registrados.';
  END IF;

  -- Executa o estorno atômico do pedido v_order_d2_id via RPC refund_order_payment
  v_res := public.refund_order_payment(jsonb_build_object(
    'order_id', v_order_d2_id,
    'reason', 'Teste D2 estorno isolado'
  ));

  IF (SELECT status FROM public.orders WHERE id = v_order_d2_id) <> 'refunded'
     OR (SELECT status FROM public.payments WHERE id = v_payment_d2_id) <> 'refunded'
     OR (SELECT status FROM public.access_grants WHERE id = v_grant_purchase_d2_id) <> 'revoked'
     OR (SELECT status FROM public.access_grants WHERE id = v_grant_legacy_id) <> 'active'
     OR (SELECT status FROM public.access_grants WHERE id = v_grant_manual_id) <> 'active'
     OR (SELECT status FROM public.access_grants WHERE id = v_grant_purchase_other_id) <> 'active' THEN
    RAISE EXCEPTION '[FAIL D2] Estorno de v_order_d2_id não isolou corretamente os acessos por origin_id.';
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS D2] Estorno independente (dois pedidos completos com order_items) via refund_order_payment revogou apenas o grant da compra estornada, preservando legacy_enrollment, manual_grant e outra compra. (Observação: comprova a RPC/isolamento SQL; fluxo completo com gateway Rede e audit_logs depende de teste no backend.)';

  -- D3. Unicidade de content_progress com experience_id IS NULL
  INSERT INTO public.contents (title, content_type, status)
  VALUES ('Conteúdo Teste NULL Homolog', 'text', 'published')
  RETURNING id INTO v_content_id;

  INSERT INTO public.content_progress (user_id, content_id, experience_id, completed)
  VALUES (v_user_id, v_content_id, NULL, TRUE);

  v_caught := FALSE;
  v_sqlstate := NULL;
  v_constraint := NULL;
  v_errmsg := NULL;
  BEGIN
    INSERT INTO public.content_progress (user_id, content_id, experience_id, completed)
    VALUES (v_user_id, v_content_id, NULL, TRUE);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_constraint = CONSTRAINT_NAME, v_errmsg = MESSAGE_TEXT;
    v_caught := TRUE;
  END;
  IF NOT v_caught OR v_sqlstate <> '23505' OR v_constraint <> 'uq_content_progress_without_experience' THEN
    RAISE EXCEPTION '[FAIL D3] Esperado 23505/uq_content_progress_without_experience quando experience_id IS NULL (sqlstate=%, constraint=%, msg=%).',
      v_sqlstate, v_constraint, v_errmsg;
  END IF;
  v_pass_count := v_pass_count + 1;
  RAISE NOTICE '[PASS D3] Unicidade real com experience_id IS NULL (SQLSTATE 23505/uq_content_progress_without_experience) validada.';

  -- ============================================================================
  -- BLOCO E: TESTES DE PERMISSÕES REAIS POR PAPEL (PASS / FAIL / NOT_VERIFIED)
  --          Um teste NOT_VERIFIED NÃO é contabilizado como aprovação.
  -- ============================================================================
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
     AND pg_catalog.pg_has_role(current_user, 'anon', 'MEMBER') THEN
    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE anon;
      PERFORM 1 FROM public.users LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E1a] Papel anon não retornou insufficient_privilege (42501) em public.users (sqlstate=%).', v_sqlstate;
    END IF;

    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE anon;
      PERFORM 1 FROM public.orders LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E1b] Papel anon não retornou insufficient_privilege (42501) em public.orders (sqlstate=%).', v_sqlstate;
    END IF;

    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE anon;
      PERFORM public.create_experience_integrated('{}'::jsonb);
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E1c] Papel anon não retornou insufficient_privilege (42501) em create_experience_integrated (sqlstate=%).', v_sqlstate;
    END IF;

    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE anon;
      PERFORM public.confirm_order_payment('{}'::jsonb);
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E1d] Papel anon não retornou insufficient_privilege (42501) em confirm_order_payment (sqlstate=%).', v_sqlstate;
    END IF;

    v_pass_count := v_pass_count + 1;
    RAISE NOTICE '[PASS E1] Papel anon bloqueado (SQLSTATE 42501) em tabelas legadas, novas e RPCs.';
  ELSE
    v_not_verified_count := v_not_verified_count + 1;
    RAISE NOTICE '[NOT_VERIFIED E1] Executor "%" não pôde assumir ROLE anon via SET LOCAL ROLE. Teste NÃO contabilizado como aprovado; valide via conexão/chave anon de homologação.', current_user;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
     AND pg_catalog.pg_has_role(current_user, 'authenticated', 'MEMBER') THEN
    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM 1 FROM public.experiences LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E2a] Papel authenticated não retornou insufficient_privilege (42501) em public.experiences (sqlstate=%).', v_sqlstate;
    END IF;

    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM public.create_experience_integrated('{}'::jsonb);
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E2b] Papel authenticated não retornou insufficient_privilege (42501) em create_experience_integrated (sqlstate=%).', v_sqlstate;
    END IF;

    v_caught := FALSE;
    v_sqlstate := NULL;
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM public.refund_order_payment('{}'::jsonb);
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      v_caught := TRUE;
    END;
    RESET ROLE;
    IF NOT v_caught OR v_sqlstate <> '42501' THEN
      RAISE EXCEPTION '[FAIL E2c] Papel authenticated não retornou insufficient_privilege (42501) em refund_order_payment (sqlstate=%).', v_sqlstate;
    END IF;

    v_pass_count := v_pass_count + 1;
    RAISE NOTICE '[PASS E2] Papel authenticated bloqueado (SQLSTATE 42501) em tabelas e RPCs.';
  ELSE
    v_not_verified_count := v_not_verified_count + 1;
    RAISE NOTICE '[NOT_VERIFIED E2] Executor "%" não pôde assumir ROLE authenticated via SET LOCAL ROLE. Teste NÃO contabilizado como aprovado; valide com JWT authenticated em homologação.', current_user;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
     AND pg_catalog.pg_has_role(current_user, 'service_role', 'MEMBER') THEN
    SET LOCAL ROLE service_role;
    PERFORM pg_catalog.count(*) FROM public.experiences;
    PERFORM pg_catalog.count(*) FROM public.users;
    RESET ROLE;
    v_pass_count := v_pass_count + 1;
    RAISE NOTICE '[PASS E3] Papel service_role manteve acesso operacional às tabelas.';
  ELSE
    v_not_verified_count := v_not_verified_count + 1;
    RAISE NOTICE '[NOT_VERIFIED E3] Executor "%" não pôde assumir ROLE service_role via SET LOCAL ROLE. Teste NÃO contabilizado como aprovado; valide via SUPABASE_SERVICE_ROLE_KEY em homologação.', current_user;
  END IF;

  -- E4. Teste de ALTER DEFAULT PRIVILEGES para o papel executor atual (desfeito pelo ROLLBACK)
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    CREATE TABLE public._tmp_default_priv_probe (id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY);
    v_acl_anon := pg_catalog.has_table_privilege('anon', 'public._tmp_default_priv_probe', 'SELECT');
    v_acl_auth := pg_catalog.has_table_privilege('authenticated', 'public._tmp_default_priv_probe', 'SELECT');
    v_acl_srv  := pg_catalog.has_table_privilege('service_role', 'public._tmp_default_priv_probe', 'SELECT');
    IF v_acl_anon IS TRUE OR v_acl_auth IS TRUE OR v_acl_srv IS NOT TRUE THEN
      RAISE EXCEPTION '[FAIL E4] Default privileges para papel "%" falharam em tabela futura (anon=%, authenticated=%, service_role=%).',
        current_user, v_acl_anon, v_acl_auth, v_acl_srv;
    END IF;
    v_pass_count := v_pass_count + 1;
    RAISE NOTICE '[PASS E4] Default privileges para o executor "%" protegeram tabela/sequência futura (anon=false, auth=false, service_role=true).', current_user;
  ELSE
    v_not_verified_count := v_not_verified_count + 1;
    RAISE NOTICE '[NOT_VERIFIED E4] Papéis Supabase (anon/authenticated/service_role) ausentes neste servidor PostgreSQL.';
  END IF;

  RAISE NOTICE '=== RESUMO DA SUÍTE: PASS=% | NOT_VERIFIED=% | FAIL=0 (ROLLBACK A SEGUIR) ===',
    v_pass_count, v_not_verified_count;

  IF v_not_verified_count > 0 THEN
    RAISE WARNING 'ATENÇÃO: Existem % verificação(ões) com status NOT_VERIFIED. Esta execução NÃO comprova aprovação integral até que os itens NOT_VERIFIED sejam validados.',
      v_not_verified_count;
  END IF;
END $$;

ROLLBACK;
