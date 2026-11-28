# ETAPA 2 — Plano Seguro de Execução em Homologação e Classificação dos Testes

**Projeto:** Poli Felicidade EAD  
**Escopo:** Validação pré-produção das migrations:
1. `/migrations/005_fase4_pedagogical_commercial_offers.sql`
2. `/migrations/006_harden_legacy_tables_rls.sql`

> **Status atual:** Nenhum SQL foi executado no Supabase original, nenhum arquivo da aplicação foi alterado e as migrations **ainda não estão liberadas para produção**.

---

## 1. Alerta Crítico sobre Transações (`BEGIN; ... COMMIT;`)

Os arquivos `005_fase4_pedagogical_commercial_offers.sql` e `006_harden_legacy_tables_rls.sql` possuem **seus próprios blocos `BEGIN;` ... `COMMIT;`** e terminam com `NOTIFY pgrst, 'reload schema';`.

- **NUNCA** envolva `005` ou `006` em um bloco externo `BEGIN; ... ROLLBACK;` esperando que um `ROLLBACK` final desfaça as alterações.
- No PostgreSQL / Supabase SQL Editor, o `COMMIT;` interno confirma a transação e o `ROLLBACK;` final não desfaz o que já foi commitado.
- Por esse motivo, a execução de `005` e `006` deve ocorrer **exclusivamente em um banco ou branch de homologação descartável** (ou clone isolado), **nunca** em produção.

---

## 2. Etapa 1 — Diagnóstico Somente Leitura no Projeto Original (`migration_preflight.sql`)

Antes de criar ou validar a homologação, execute `/migrations/migration_preflight.sql` no **SQL Editor do projeto original**.

- **Estritamente somente leitura:** contém apenas `SELECT` / `WITH`. Zero `CREATE`, `ALTER`, `DROP`, `INSERT`, `UPDATE`, `DELETE`, `GRANT`, `REVOKE`, `TRUNCATE`, `CALL` ou `DO`.
- **Sem leitura de senhas:** consulta apenas metadados de `public.users.password` via `information_schema.columns`.
- **Resiliência diagnóstica:** se alguma tabela, coluna, papel (`anon`, `authenticated`, `service_role`, `supabase_admin`) ou sequência estiver ausente, o script **não interrompe** as demais verificações — reporta a ausência em coluna/linha diagnóstica (`MISSING_TABLE`, `SKIPPED_*`, `NOT_MIGRATED_YET_SKIPPED` ou `NULL`).

### Seções auditadas pelo preflight
- **`1_EXECUTOR_AND_SCHEMA`**: executor atual (`current_user`, `session_user`), associação a `postgres`/`supabase_admin` e privilégios de `PUBLIC` (`grantee = 0`) no schema `public` via `pg_catalog.aclexplode` (sem usar `has_schema_privilege('public', ...)`).
- **`2_LEGACY_COLUMNS_CHECK`**: compatibilidade real de colunas/tipos legados exigidos por `005` e `006`.
- **`3A_TABLE_EXISTENCE` e `3B_PREEXISTING_005_COLUMNS`**: inventário das 24 tabelas distintas e detecção de `BLOCKER_EXPERIENCES_HAS_PRICE_COLUMN` ou `BLOCKER_TYPE_MISMATCH`.
- **`4A_EXISTING_CONSTRAINTS`**: conflitos legados de `CHECK`, `UNIQUE` e `FOREIGN KEY` (`BLOCKER_4B4_*`, `BLOCKER_4B5_*`).
- **`5A_CRITICAL_INDEXES_CHECK` e `5B_ALL_PUBLIC_INDEXES`**: auditoria de todos os **8 índices únicos críticos** da seção `4B.6` da `005` (incluindo `uq_payments_one_completed_per_order` e `uq_payments_gateway_tx`).
- **`6A`–`6D`**: triggers, views, rotinas não-extensão em `public` com `aclexplode` (`grantee = 0` para `PUBLIC`), contagem preservada de `auth.*`.
- **`7_RPC_AND_OBJECT_DEPENDENCIES`**: dependências via `pg_depend`.
- **`8A`–`8C`**: RLS atual, políticas, privilégios de tabelas/sequências e `ALTER DEFAULT PRIVILEGES` existentes.
- **`9A`–`9D`**: contagens, `MAX(id)`, simulação da regra `8.2` confirmando se `courses.id = 8` (`"Imersão: As 6 Necessidades Humanas"`) será migrada como `published`, e prévia de `enrollments` / `lesson_progress` (incluindo verificação de órfãos cujo `course_id` não exista em `public.courses`).
- **`10_LEGACY_VS_MIGRATED_AUDIT`**: comparação completa legado vs migrado quando a `005` já estiver aplicada (antes da `005`, retorna `NOT_MIGRATED_YET_SKIPPED`), reportando para cada um dos 6 pares:
  - `legacy_total_count` e `legacy_eligible_count`;
  - `migrated_matching_count` (registros presentes e com **todos os campos equivalentes íntegros**);
  - `missing_in_target_count` e `missing_source_ids`;
  - `field_mismatch_count` e `field_mismatch_ids`;
  - `orphan_source_count` e `orphan_source_ids`;
  - `extra_in_target_count` e `extra_target_ids`.

---

## 3. Etapa 2 — Roteiro Seguro de Execução em Homologação

Execute exatamente nesta ordem em um **ambiente de homologação descartável** (Supabase Database Branch ou clone dump+restore isolado):

### Passo 1 — Provisionar homologação descartável
- Crie o branch/banco de homologação com cópia do schema e dados atuais.
- Confirme que `current_database()` não é o projeto original de produção.

### Passo 2 — Rodar `migration_preflight.sql` na homologação (linha de base)
- Confirme que `9A`–`9D` espelham o projeto original e que não existem linhas `BLOCKER_*`.

### Passo 3 — Executar `005_fase4_pedagogical_commercial_offers.sql` (1ª execução)
- Execute o arquivo completo no SQL Editor da homologação (ou `psql -v ON_ERROR_STOP=1 -f migrations/005_fase4_pedagogical_commercial_offers.sql`).
- Salve todas as mensagens (`Messages` / `NOTICE` / `WARNING`).

### Passo 4 — Executar `006_harden_legacy_tables_rls.sql` (1ª execução)
- Execute o arquivo completo logo após a `005`.
- Salve integralmente a lista de `Função auditada [...]` e as mensagens de `ALTER DEFAULT PRIVILEGES IN SCHEMA public aplicado explicitamente FOR ROLE "..."` (além de qualquer `WARNING` sobre `supabase_admin`).

### Passo 5 — Comprovar idempotência real (2ª execução de `005` e `006`)
- Na mesma base de homologação, reexecute `005` e depois `006`.
- Confirme ausência de erros, duplicações ou alteração indevida de contagens e IDs.

### Passo 6 — Executar `migration_tests.sql` na homologação
- Execute `/migrations/migration_tests.sql` inteiro (roda dentro de `BEGIN; DO $$ ... END $$; ROLLBACK;`).
- **Regra estrita de aprovação:** `PASS` comprova, `FAIL` reprova e **`NOT_VERIFIED` NÃO conta como aprovação**. Se qualquer item resultar em `NOT_VERIFIED`, o script emitirá `RAISE WARNING` explícito ao final.

### Passo 7 — Conferência pós-migração somente leitura
- Execute `/migrations/migration_preflight.sql` novamente na homologação e valide especialmente as seções `6C`, `6D`, `8A`, `8B`, `8C` e **`10_LEGACY_VS_MIGRATED_AUDIT`** (`missing_in_target_count = 0`, `field_mismatch_count = 0`, `missing_source_ids = ''`, `field_mismatch_ids = ''` e verificação de `extra_in_target_count` em todos os 6 pares).

### Passo 8 — Como validar `E1`, `E2` e `E3` caso o SQL Editor emita `NOT_VERIFIED`
Se o executor SQL da homologação não for membro de `anon`, `authenticated` ou `service_role` (gerando `[NOT_VERIFIED E1/E2/E3]`):
- **NÃO** conceda privilégios extras a papéis de produção para fazer o teste passar.
- Valide na **homologação** por um dos dois métodos equivalentes:
  1. **Via PostgREST / API HTTP de homologação** (usando a URL da branch de homologação):
     - `anon`: `GET /rest/v1/users?select=id` e `POST /rest/v1/rpc/create_experience_integrated` usando a `ANON_KEY` -> deve retornar `401`/`403` (`permission denied`).
     - `authenticated`: mesma chamada com JWT de uma aluna autenticada em homologação -> deve retornar `401`/`403` (`permission denied`).
     - `service_role`: mesma chamada com `SUPABASE_SERVICE_ROLE_KEY` de homologação -> deve responder `200 OK`.
  2. **Via `psql` em homologação** usando um superusuário administrativo exclusivo do ambiente de homologação descartável (`SET LOCAL ROLE anon/authenticated/service_role`).

### Passo 9 — Validação complementar obrigatória no Backend
Os triggers e RPCs do PostgreSQL **não** substituem testes de integração no backend (`server/routes/commercialRoutes.ts` e `server/routes/adminRoutes.ts`):
- Criação de pedido e montagem de snapshots + cupons (`POST /api/checkout/validate-coupon` e `POST /api/checkout/create-order`).
- Integração com a API Rede (autorização, retorno, captura/estorno `redeService.refundTransaction`) + invocação de `confirm_order_payment` / `refund_order_payment` + gravação de `audit_logs`.
- Fluxo de webhook/callback externo (assinatura, idempotência HTTP e tratamento de erros).

---

## 4. Relatório de Classificação dos Testes: Transação com `ROLLBACK` vs Homologação Descartável

### A. Testes executáveis em transação com `ROLLBACK` (implementados em `migration_tests.sql`)
> **Pré-condição:** `005` e `006` já devem estar aplicadas na homologação.  
> **Ressalva do PostgreSQL:** `ROLLBACK` desfaz linhas, triggers e a tabela sonda `public._tmp_default_priv_probe`, mas **não** reverte avanços de `nextval()` em sequências. Por isso, execute somente em homologação, nunca em produção.

| Bloco / Teste | O que comprova | Roda em `BEGIN ... ROLLBACK`? | Ressalva / Dependência |
| --- | --- | --- | --- |
| **A1 – A7** | Ausência de `experiences.price`; preservação de `users.password`; ID 8 `published` (ou `NOT_VERIFIED` se ausente); existência explícita das **24 tabelas** + RLS ativo (`FAIL` se qualquer uma faltar); 0 `PUBLIC EXECUTE` (`aclexplode grantee = 0`); 8 índices únicos críticos válidos; isolamento `legacy_enrollment` | **Sim** | `A3` depende da existência de `courses.id = 8` na base de homologação (se ausente, marca `NOT_VERIFIED`). |
| **F1 – F6** | Auditoria integral legado vs migrado (`courses->experiences`, `modules`, `lessons->contents`, `lessons->module_contents`, `enrollments->access_grants`, `lesson_progress->content_progress`) comparando **IDs e todos os campos equivalentes** (`title`, `text_body`, `content_type`, `video_url`, `media_url`, `attachment_url`, `completed`, `completed_at`, `created_at`, `xp_awarded`, `order_index`, metadados), além de detectar órfãos e registros extras no destino | **Sim** | Roda antes das fixtures sintéticas; `F5` reprova qualquer `legacy_enrollment` extra, e `F1/F2/F3/F4/F6` emitem `RAISE WARNING` explícito caso existam registros extras no destino. |
| **B1 – B6** | `create_experience_integrated(JSONB)` (`free`, `restricted`, `paid`), bloqueio de oferta ativa em produto inativo via RPC (`B4a`) e trigger (`B4b`), bloqueio de experiência `archived` (`B5`) e todos os **9 cenários** de `accepted_payment_methods` (`B3` + `B6`), validando `SQLSTATE = P0001` e mensagem exata | **Sim** | Cria fixtures sintéticas revertidas pelo `ROLLBACK` (sequências avançam). |
| **C1 – C6** | `uq_offers_one_default_per_product` (`23505` + `CONSTRAINT_NAME`); triggers produto ↔ oferta (`P0001` + mensagem); imutabilidade de `orders` (`paid->cancelled`, regressão, snapshots, `DELETE`), `order_items` (`INSERT`, `UPDATE OLD/NEW`, `DELETE`) e `payments` (`completed->refunded` e congelamento total pós-`refunded`), todos validando `SQLSTATE` e `MESSAGE_TEXT` específicos | **Sim** | Subtransações PL/pgSQL (`BEGIN ... EXCEPTION`) com `GET STACKED DIAGNOSTICS`. |
| **C7a – C7e** | Testes financeiros específicos: bloqueio de `orders.status = 'paid'` sem pagamento `completed`; bloqueio de pagamento `completed` com valor divergente (`INSERT`, `UPDATE` e RPC); confirmação válida via `confirm_order_payment`; bloqueio de confirmação duplicada (RPC e `INSERT` em `payments` validando `P0001` + mensagem) e reuso de `gateway_transaction_id` (`23505` + `uq_payments_gateway_tx`); bloqueio de `access_grants` duplicado (`23505` + `uq_access_grants_origin_id`) | **Sim** | Valida as regras do banco e RPCs com `SQLSTATE` e mensagem/constraint exatos; **C7f** documenta o que depende do backend/Rede/webhooks. |
| **D1 – D3** | Bloqueio de `free_tier` em experiência paga (`P0001` + mensagem); cenário **D2 independente** com **dois pedidos comerciais completos (`orders` + `order_items`)** confirmados e um deles estornado via `refund_order_payment`, preservando `legacy_enrollment`, `manual_grant` e a outra compra; unicidade de `content_progress` com `experience_id IS NULL` (`23505` + `uq_content_progress_without_experience`) | **Sim** | D2 comprova isolamento SQL + RPC `refund_order_payment`; fluxo completo Rede + `audit_logs` exige teste no backend. |
| **E1 – E4** | Verificação de `anon` (`42501`), `authenticated` (`42501`), `service_role` e tabela sonda `public._tmp_default_priv_probe` para `ALTER DEFAULT PRIVILEGES` | **Sim** | Emite `NOT_VERIFIED` (nunca `PASS`) se o executor não puder assumir os papéis via `SET LOCAL ROLE`. |

### B. Procedimentos e validações que exigem Banco / Branch de Homologação Descartável
| Item | Motivo técnico |
| --- | --- |
| **Execução inicial de `005` e `006`** | Ambos os scripts possuem `BEGIN; ... COMMIT;` internos e `NOTIFY pgrst, 'reload schema';`. |
| **Comprovação de idempotência (2ª execução de `005` + `006`)** | Exige persistência real da 1ª execução antes da reexecução completa. |
| **Auditoria de `ALTER DEFAULT PRIVILEGES FOR ROLE` entre `postgres` e `supabase_admin`** | Se `postgres` não for membro de `supabase_admin`, a `006` emite `RAISE WARNING` indicando necessidade de validação/aplicação pelo papel criador correspondente. |
| **Testes HTTP/PostgREST de `anon`/`authenticated`/`service_role` (caso `NOT_VERIFIED` em E1–E3)** | Requer chamadas reais ao endpoint PostgREST da branch de homologação com as chaves correspondentes. |
| **Validação ponta a ponta do backend e gateway Rede** | `POST /api/checkout/create-order`, `POST /api/checkout/pay`, `POST /api/admin/payments/:id/refund`, `redeService`, `audit_logs` e `CoursePlayer` exigem execução do servidor Node.js contra o banco de homologação. |

---

## 5. O Que Enviar de Volta para a Próxima Validação

1. **Saída completa de `migration_preflight.sql` no projeto original** (seções `1` a `10`, incluindo qualquer `BLOCKER_*`).
2. **Mensagens completas (`Messages` / `NOTICE` / `WARNING`) da 1ª execução de `005` e `006` em homologação**.
3. **Confirmação e logs da 2ª execução (idempotência) de `005` e `006` em homologação**.
4. **Saída completa da execução de `migration_tests.sql` em homologação** (incluindo o resumo final `PASS` / `NOT_VERIFIED` / `FAIL`).
5. **Saída de `migration_preflight.sql` pós-migração em homologação** (especialmente seções `1`, `6C`, `6D`, `8A`, `8C` e **`10_LEGACY_VS_MIGRATED_AUDIT`**).
6. **Resultado das verificações HTTP/backend em homologação** (para quaisquer itens `NOT_VERIFIED` em `E1`–`E3` e rotas `/api/checkout/*` e `/api/admin/payments/:id/refund`).

