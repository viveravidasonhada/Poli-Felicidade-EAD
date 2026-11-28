# ARQUITETURA TÉCNICA — ECOSSISTEMA DIGITAL POLI FELICIDADE

## 1. VISÃO GERAL
A plataforma Poli Felicidade é um ecossistema proprietário de desenvolvimento, educação e transformação feminina.

O sistema é construído sobre 4 domínios desacoplados:
1. **Identidade & Perfis:** Contas de usuárias independentes de compras (`users` + `profiles`).
2. **Domínio Comercial:** Produtos, ofertas, pedidos e pagamentos (`products`, `orders`, `payments`).
3. **Motor de Direitos de Acesso (*Entitlements*):** Liberação de experiências e conteúdos através de regras explícitas (`access_grants`).
4. **Domínio Educacional:** Experiências (Jornadas, Mentorias, Bibliotecas, Retiros), Módulos e Conteúdos atômicos reutilizáveis (`experiences`, `modules`, `contents`, `module_contents`, `content_progress`, `certificates`).

---

## 2. FLUXO CONCEITUAL
```
VISITANTE PÚBLICO
      │ (Explora vitrine, apresentações e aulas abertas)
      ▼
CADASTRO GRATUITO
      │ (Cria conta / identidade sem necessidade de cartão)
      ▼
USUÁRIA IDENTIFICADA
      │ (Consome conteúdos gratuitos / acumula XP / salva práticas)
      ▼
COMPRA DE PRODUTO
      │ (Criação de Order + Payment)
      ▼
CONCESSÃO DE DIREITOS (ACCESS_GRANTS)
      │ (Mapeamento Product -> Experiences ativado)
      ▼
EXPERIÊNCIA LIBERADA
      │ (Jornada, Mentoria, Biblioteca de Meditações)
      ▼
CONSUMO DE CONTEÚDOS ATÔMICOS (VÍDEO, ÁUDIO, PRÁTICAS, PDFs)
      │
      ▼
PROGRESSO UNIFICADO (CONTENT_PROGRESS) -> CERTIFICAÇÃO
```

---

## 3. MODELO DE DADOS & ENTIDADES

### 3.1 Identidade
* **`users` (Legada mantida):** `id`, `name`, `email`, `password`, `role`, `created_at`.
* **`profiles` (Nova):** `id`, `user_id`, `name`, `avatar_url`, `bio`, `xp`, `level`, `metadata`, `created_at`, `updated_at`.

### 3.2 Comercial
* **`products`:** `id`, `slug`, `title`, `description`, `thumbnail_url`, `price`, `compare_at_price`, `billing_type`, `is_active`, `metadata`, `created_at`, `updated_at`.
* **`product_experiences`:** `id`, `product_id`, `experience_id`, `access_duration_days`, `created_at`.
* **`orders`:** `id`, `user_id`, `status`, `total_amount`, `currency`, `metadata`, `created_at`, `updated_at`.
* **`order_items`:** `id`, `order_id`, `product_id`, `unit_price`, `quantity`, `created_at`.
* **`payments`:** `id`, `order_id`, `payment_method`, `status`, `amount`, `gateway_transaction_id`, `paid_at`, `created_at`.

### 3.3 Direitos de Acesso
* **`access_grants`:** `id`, `user_id`, `experience_id`, `origin_type`, `origin_id`, `status`, `valid_until`, `created_at`, `updated_at`.

### 3.4 Educacional
* **`experiences`:** `id`, `slug`, `title`, `description`, `type`, `thumbnail_url`, `access_level`, `status`, `metadata`, `created_at`, `updated_at`.
* **`modules`:** `id`, `experience_id`, `title`, `description`, `order_index`, `drip_days`, `created_at`, `updated_at`.
* **`contents`:** `id`, `title`, `description`, `content_type`, `media_url`, `media_duration_seconds`, `attachment_url`, `text_body`, `is_free_preview`, `metadata`, `created_at`, `updated_at`.
* **`module_contents`:** `id`, `module_id`, `content_id`, `order_index`, `created_at`.
* **`content_progress`:** `id`, `user_id`, `content_id`, `experience_id`, `completed`, `playback_seconds`, `xp_awarded`, `completed_at`, `created_at`, `updated_at`.
* **`certificates`:** `id`, `user_id`, `experience_id`, `certificate_code`, `metadata`, `issued_at`, `created_at`.

---

## 4. ESTRATÉGIA DE MIGRAÇÃO NÃO-DESTRUTIVA
1. As tabelas legadas (`users`, `courses`, `modules`, `lessons`, `enrollments`, `transactions`, `questions`, `lesson_progress`) são preservadas 100% ativas durante a transição.
2. O script `migrations/001_initial_ecosystem_schema.sql` cria as novas estruturas com cláusulas `CREATE TABLE IF NOT EXISTS`.
3. O script `migrations/002_migrate_legacy_data.sql` copia os registros legados para as novas entidades de forma idempotente (`ON CONFLICT DO NOTHING`).
4. Caso necessário, o script `migrations/001_rollback_ecosystem_schema.sql` remove as novas entidades sem tocar nas tabelas legadas.

---

## 5. REGRAS DE SEGURANÇA
* Autorização estrita no backend via `access_grants`. O frontend apenas reflete o estado autorizado.
* URLs de mídia protegidas e anexos só são disponibilizados para usuárias com direito de acesso ativo.
