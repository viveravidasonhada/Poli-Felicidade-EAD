-- ==============================================================================
-- MIGRATION 006 FINAL: ENDURECIMENTO DE SEGURANÇA (RLS, FUNÇÕES E DEFAULT PRIVILEGES)
-- Arquivo: 006_final.sql
-- Projeto: Poli Felicidade EAD
-- Ordem de execução: aplicar APÓS 005_final.sql
-- ==============================================================================
-- ESCOPO E GARANTIAS:
--   1. Ativa Row Level Security (RLS) nas 8 tabelas legadas do schema public:
--        - public.users            (protege coluna legada password, email e role)
--        - public.courses          (protege rascunhos, arquivados e metadados)
--        - public.modules          (reafirma de forma idempotente a proteção da 005)
--        - public.lessons          (protege vídeos, conteúdos e anexos pagos)
--        - public.enrollments      (protege matrículas e valores pagos)
--        - public.transactions     (protege histórico financeiro)
--        - public.lesson_progress  (protege progresso individual das alunas)
--        - public.questions        (protege Q&A das aulas)
--   2. Reafirma e valida RLS nas 17 tabelas da 005_final.sql.
--   3. Revoga TODOS os privilégios diretos de PUBLIC, anon e authenticated sobre
--      as tabelas legadas e suas respectivas sequências de identidade,
--      concedendo acesso operacional exclusivamente a service_role.
--   4. Auditoria completa de TODAS as funções/procedimentos do schema public
--      (excluindo extensões e preservando integralmente o schema auth.*):
--        - Inspeção real de PUBLIC via aclexplode(COALESCE(proacl, acldefault('f', proowner)))
--          identificando grantee = 0 (nunca has_function_privilege('public', ...)).
--        - Inspeção de anon, authenticated, service_role, SECURITY DEFINER e search_path.
--        - Inventário explícito via NOTICE para cada função encontrada.
--        - Revogação de EXECUTE de PUBLIC, anon e authenticated nas funções não
--          presentes na allowlist justificada (v_justified_public_routines).
--          (Auditoria da aplicação confirmou 0 chamadas .rpc() no frontend;
--          todas as chamadas RPC ocorrem via backend com service_role.)
--        - Pós-verificação rigorosa assegurando que nenhuma função fora da allowlist
--          manteve EXECUTE para PUBLIC, anon ou authenticated.
--   5. Endurecimento do schema public (REVOKE CREATE) e configuração de
--      ALTER DEFAULT PRIVILEGES POR PAPEL OPERACIONAL (FOR ROLE).
--   6. NÃO apaga a coluna public.users.password.
--   7. NÃO exclui tabelas legadas nem modifica registros existentes.
--   8. NÃO altera o schema auth.*.
--   9. 100% idempotente e atômica (BEGIN ... COMMIT).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. RLS E PRIVILÉGIOS NAS 8 TABELAS LEGADAS E SUAS SEQUÊNCIAS
-- ==============================================================================
DO $$
DECLARE
  v_tbl TEXT;
  v_seq TEXT;
  v_legacy_tables TEXT[] := ARRAY[
    'users',
    'courses',
    'modules',
    'lessons',
    'enrollments',
    'transactions',
    'lesson_progress',
    'questions'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_legacy_tables
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_catalog.pg_tables
       WHERE schemaname = 'public'
         AND tablename = v_tbl
    ) THEN
      RAISE EXCEPTION 'Tabela legada esperada public.% não encontrada. Abortando endurecimento com rollback.', v_tbl;
    END IF;

    EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
    EXECUTE pg_catalog.format('GRANT ALL ON TABLE public.%I TO service_role', v_tbl);
    EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', 'service_role_full_access_' || v_tbl, v_tbl);
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      'service_role_full_access_' || v_tbl,
      v_tbl
    );

    v_seq := pg_catalog.pg_get_serial_sequence('public.' || v_tbl, 'id');
    IF v_seq IS NOT NULL THEN
      EXECUTE pg_catalog.format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated', v_seq);
      EXECUTE pg_catalog.format('GRANT USAGE, SELECT, UPDATE ON SEQUENCE %s TO service_role', v_seq);
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 2. AUDITORIA COMPLETA E ENDURECIMENTO DE FUNÇÕES EXISTENTES NO SCHEMA public
--    - Preserva integralmente o schema auth.*.
--    - Ignora funções pertencentes a extensões (deptype = 'e').
--    - Emite aviso explícito caso exista função SECURITY DEFINER sem search_path.
--    - Revoga EXECUTE de PUBLIC, anon e authenticated (exceto allowlist).
--    - Garante EXECUTE para service_role em rotinas operacionais não-trigger.
--    - Realiza pós-checagem de conformidade após a revogação.
-- ==============================================================================
DO $$
DECLARE
  v_fn RECORD;
  v_sig TEXT;
  v_kind_kw TEXT;
  v_pub_exec BOOLEAN;
  v_anon_exec BOOLEAN;
  v_auth_exec BOOLEAN;
  v_srv_exec BOOLEAN;
  v_has_anon BOOLEAN;
  v_has_auth BOOLEAN;
  v_has_srv BOOLEAN;
  v_has_search_path BOOLEAN;
  -- Allowlist de funções de public que precisam de EXECUTE por anon/authenticated.
  -- Auditoria da aplicação confirmou 0 chamadas .rpc() no frontend (src/);
  -- apenas o backend (service_role) executa RPCs administrativas/transacionais.
  v_justified_public_routines TEXT[] := ARRAY[]::TEXT[];
BEGIN
  v_has_anon := EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon');
  v_has_auth := EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated');
  v_has_srv  := EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role');

  FOR v_fn IN
    SELECT p.oid,
           p.proname,
           p.prokind,
           p.prosecdef,
           p.proconfig,
           p.proowner,
           p.proacl,
           pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
           pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
           rt.typname AS return_type_name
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
     ORDER BY p.proname, p.oid
  LOOP
    v_sig := pg_catalog.format('public.%I(%s)', v_fn.proname, v_fn.identity_args);
    v_kind_kw := CASE v_fn.prokind
      WHEN 'p' THEN 'PROCEDURE'
      ELSE 'FUNCTION'
    END;

    v_pub_exec := EXISTS (
      SELECT 1
        FROM pg_catalog.aclexplode(
          COALESCE(v_fn.proacl, pg_catalog.acldefault('f', v_fn.proowner))
        ) AS acl
       WHERE acl.grantee = 0
         AND acl.privilege_type = 'EXECUTE'
    );
    v_anon_exec := CASE WHEN v_has_anon THEN pg_catalog.has_function_privilege('anon', v_fn.oid, 'EXECUTE') ELSE FALSE END;
    v_auth_exec := CASE WHEN v_has_auth THEN pg_catalog.has_function_privilege('authenticated', v_fn.oid, 'EXECUTE') ELSE FALSE END;
    v_srv_exec  := CASE WHEN v_has_srv  THEN pg_catalog.has_function_privilege('service_role', v_fn.oid, 'EXECUTE') ELSE FALSE END;

    v_has_search_path := EXISTS (
      SELECT 1
        FROM pg_catalog.unnest(COALESCE(v_fn.proconfig, ARRAY[]::TEXT[])) AS cfg
       WHERE cfg LIKE 'search_path=%'
    );

    IF v_fn.prosecdef AND NOT v_has_search_path THEN
      RAISE WARNING 'ALERTA DE SEGURANÇA: função SECURITY DEFINER % não define search_path explícito. Revise manualmente.', v_sig;
    END IF;

    RAISE NOTICE 'Função auditada [%] % | owner=% | secdef=% | search_path=% | ANTES EXECUTE(PUBLIC=%, anon=%, authenticated=%, service_role=%)',
      v_kind_kw, v_sig, v_fn.owner_name, v_fn.prosecdef, COALESCE(v_fn.proconfig::TEXT, '<default>'),
      v_pub_exec, v_anon_exec, v_auth_exec, v_srv_exec;

    IF v_sig = ANY (v_justified_public_routines) THEN
      RAISE NOTICE 'Permissão preservada explicitamente (allowlist justificada): %', v_sig;
    ELSE
      BEGIN
        EXECUTE pg_catalog.format('REVOKE ALL ON %s %s FROM PUBLIC, anon, authenticated', v_kind_kw, v_sig);
      EXCEPTION WHEN insufficient_privilege THEN
        IF v_pub_exec OR v_anon_exec OR v_auth_exec THEN
          RAISE EXCEPTION 'Falha de privilégio ao revogar EXECUTE em % (owner: %, executor: %). Execute com papel proprietário ou superuser.',
            v_sig, v_fn.owner_name, current_user;
        END IF;
      END;

      IF v_has_srv AND v_fn.return_type_name <> 'trigger' THEN
        BEGIN
          EXECUTE pg_catalog.format('GRANT EXECUTE ON %s %s TO service_role', v_kind_kw, v_sig);
        EXCEPTION WHEN insufficient_privilege THEN
          IF NOT v_srv_exec THEN
            RAISE EXCEPTION 'Falha de privilégio ao conceder EXECUTE para service_role em % (owner: %, executor: %).',
              v_sig, v_fn.owner_name, current_user;
          END IF;
        END;
      END IF;
    END IF;
  END LOOP;

  -- Pós-verificação: nenhuma função não-extensão de public fora da allowlist pode manter EXECUTE para PUBLIC/anon/authenticated
  FOR v_fn IN
    SELECT p.oid,
           p.proname,
           p.proowner,
           p.proacl,
           pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND NOT EXISTS (
         SELECT 1
           FROM pg_catalog.pg_depend d
          WHERE d.classid = 'pg_catalog.pg_proc'::regclass
            AND d.objid = p.oid
            AND d.deptype = 'e'
       )
  LOOP
    v_sig := pg_catalog.format('public.%I(%s)', v_fn.proname, v_fn.identity_args);
    IF NOT (v_sig = ANY (v_justified_public_routines)) THEN
      v_pub_exec := EXISTS (
        SELECT 1
          FROM pg_catalog.aclexplode(
            COALESCE(v_fn.proacl, pg_catalog.acldefault('f', v_fn.proowner))
          ) AS acl
         WHERE acl.grantee = 0
           AND acl.privilege_type = 'EXECUTE'
      );
      v_anon_exec := CASE WHEN v_has_anon THEN pg_catalog.has_function_privilege('anon', v_fn.oid, 'EXECUTE') ELSE FALSE END;
      v_auth_exec := CASE WHEN v_has_auth THEN pg_catalog.has_function_privilege('authenticated', v_fn.oid, 'EXECUTE') ELSE FALSE END;

      IF v_pub_exec OR v_anon_exec OR v_auth_exec THEN
        RAISE EXCEPTION 'Pós-verificação de segurança falhou: % ainda possui EXECUTE exposto (PUBLIC=%, anon=%, authenticated=%).',
          v_sig, v_pub_exec, v_anon_exec, v_auth_exec;
      END IF;
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 3. PÓS-VERIFICAÇÃO DE RLS EM TODAS AS 24 TABELAS OFICIAIS (17 DE 005 + 7 LEGADAS DISTINTAS)
-- ==============================================================================
DO $$
DECLARE
  v_tbl TEXT;
  v_rls BOOLEAN;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'users', 'courses', 'modules', 'lessons', 'enrollments', 'transactions', 'lesson_progress', 'questions',
    'profiles', 'experiences', 'contents', 'module_contents', 'products', 'product_experiences',
    'offers', 'orders', 'order_items', 'payments', 'access_grants', 'coupons',
    'content_progress', 'certificates', 'audit_logs', 'payment_gateway_configs'
  ]
  LOOP
    SELECT c.relrowsecurity
      INTO v_rls
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = v_tbl;

    IF v_rls IS NOT TRUE THEN
      RAISE EXCEPTION 'Pós-verificação de RLS falhou: tabela public.% não está com Row Level Security ativado.', v_tbl;
    END IF;
  END LOOP;
END $$;

-- ==============================================================================
-- 4. SCHEMA public E DEFAULT PRIVILEGES POR PAPEL OPERACIONAL
-- ==============================================================================
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_op_role TEXT;
BEGIN
  RAISE NOTICE 'Executor da Migration 006: current_user="%", session_user="%".', current_user, session_user;

  FOR v_op_role IN
    SELECT DISTINCT r_name
      FROM (
        SELECT current_user::TEXT AS r_name
        UNION ALL
        SELECT session_user::TEXT AS r_name
        UNION ALL
        SELECT 'postgres'::TEXT
        UNION ALL
        SELECT 'supabase_admin'::TEXT
        UNION ALL
        SELECT pg_catalog.pg_get_userbyid(c.relowner)::TEXT
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind IN ('r', 'p', 'S')
        UNION ALL
        SELECT pg_catalog.pg_get_userbyid(p.proowner)::TEXT
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND NOT EXISTS (
             SELECT 1
               FROM pg_catalog.pg_depend d
              WHERE d.classid = 'pg_catalog.pg_proc'::regclass
                AND d.objid = p.oid
                AND d.deptype = 'e'
           )
      ) AS roles(r_name)
     WHERE r_name IS NOT NULL
       AND r_name NOT IN ('PUBLIC', 'anon', 'authenticated', 'authenticator', 'service_role')
       AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles pr WHERE pr.rolname = r_name)
     ORDER BY r_name
  LOOP
    IF pg_catalog.pg_has_role(current_user, v_op_role, 'MEMBER') THEN
      EXECUTE pg_catalog.format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated',
        v_op_role
      );
      EXECUTE pg_catalog.format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT ALL ON TABLES TO service_role',
        v_op_role
      );

      EXECUTE pg_catalog.format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated',
        v_op_role
      );
      EXECUTE pg_catalog.format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role',
        v_op_role
      );

      EXECUTE pg_catalog.format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated',
        v_op_role
      );
      EXECUTE pg_catalog.format(
        'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role',
        v_op_role
      );

      RAISE NOTICE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public aplicado explicitamente FOR ROLE "%".', v_op_role;
    ELSE
      RAISE WARNING 'Papel executor "%" não é membro de "%": privilégios padrão de "%" NÃO foram alterados automaticamente. Se "%" criar objetos futuros em public, execute ALTER DEFAULT PRIVILEGES FOR ROLE % diretamente como "%".',
        current_user, v_op_role, v_op_role, v_op_role, v_op_role, v_op_role;
    END IF;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
