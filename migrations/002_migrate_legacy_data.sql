-- ==============================================================================
-- FASE 0: POLI FELICIDADE EAD - SCRIPT DE MIGRAÇÃO DE DADOS LEGADOS
-- Versão: 002
-- Data: 2026-09-26
-- Objetivo: Migração aditiva, idempotente e não-destrutiva de dados do modelo legado
--           para o novo modelo do ecossistema Poli Felicidade.
-- ==============================================================================

-- 1. MIGRAÇÃO DE PERFIS DE USUÁRIOS (users -> profiles)
INSERT INTO profiles (user_id, name, avatar_url, xp, level, created_at, updated_at)
SELECT 
  u.id AS user_id,
  u.name,
  u.avatar_url,
  COALESCE(u.xp, 0) AS xp,
  (COALESCE(u.xp, 0) / 100) + 1 AS level,
  COALESCE(u.created_at, NOW()),
  NOW()
FROM users u
ON CONFLICT (user_id) DO NOTHING;

-- 2. MIGRAÇÃO DE CURSOS PARA EXPERIÊNCIAS (courses -> experiences)
INSERT INTO experiences (id, slug, title, description, type, thumbnail_url, access_level, status, created_at, updated_at)
SELECT 
  c.id,
  LOWER(REGEXP_REPLACE(REGEXP_REPLACE(TRIM(c.title), '[^a-zA-Z0-9\s-]', '', 'g'), '\s+', '-', 'g')) || '-' || c.id AS slug,
  c.title,
  c.description,
  'journey' AS type,
  c.thumbnail,
  'paid' AS access_level,
  'published' AS status,
  COALESCE(c.created_at, NOW()),
  NOW()
FROM courses c
ON CONFLICT (id) DO NOTHING;

-- 3. CRIAÇÃO DE PRODUTOS COMERCIAIS CORRESPONDENTES (courses -> products)
INSERT INTO products (id, slug, title, description, thumbnail_url, price, billing_type, is_active, created_at, updated_at)
SELECT 
  c.id,
  'produto-' || LOWER(REGEXP_REPLACE(REGEXP_REPLACE(TRIM(c.title), '[^a-zA-Z0-9\s-]', '', 'g'), '\s+', '-', 'g')) || '-' || c.id AS slug,
  c.title,
  c.description,
  c.thumbnail,
  COALESCE(c.price, 497.00),
  'one_time' AS billing_type,
  TRUE AS is_active,
  COALESCE(c.created_at, NOW()),
  NOW()
FROM courses c
ON CONFLICT (id) DO NOTHING;

-- 4. VINCULAÇÃO PRODUTO -> EXPERIÊNCIA (product_experiences)
INSERT INTO product_experiences (product_id, experience_id, access_duration_days)
SELECT 
  c.id AS product_id,
  c.id AS experience_id,
  NULL AS access_duration_days -- Vitalício
FROM courses c
ON CONFLICT (product_id, experience_id) DO NOTHING;

-- 5. MIGRAÇÃO DE AULAS PARA CONTEÚDOS ATÔMICOS (lessons -> contents)
INSERT INTO contents (id, title, description, content_type, media_url, attachment_url, text_body, is_free_preview, created_at, updated_at)
SELECT 
  l.id,
  l.title,
  NULL AS description,
  'video' AS content_type,
  l.video_url,
  l.attachment_url,
  l.content AS text_body,
  FALSE AS is_free_preview,
  COALESCE(l.created_at, NOW()),
  NOW()
FROM lessons l
ON CONFLICT (id) DO NOTHING;

-- 6. VINCULAÇÃO MÓDULO -> CONTEÚDO (lessons -> module_contents)
INSERT INTO module_contents (module_id, content_id, order_index)
SELECT 
  l.module_id,
  l.id AS content_id,
  COALESCE(l.order_index, 0) AS order_index
FROM lessons l
ON CONFLICT (module_id, content_id) DO NOTHING;

-- 7. MIGRAÇÃO DE MATRÍCULAS PARA DIREITOS DE ACESSO (enrollments -> access_grants)
INSERT INTO access_grants (user_id, experience_id, origin_type, status, valid_until, created_at, updated_at)
SELECT 
  e.user_id,
  e.course_id AS experience_id,
  'purchase' AS origin_type,
  CASE WHEN e.status = 'active' THEN 'active' ELSE 'revoked' END AS status,
  NULL AS valid_until,
  COALESCE(e.created_at, NOW()),
  NOW()
FROM enrollments e
ON CONFLICT (user_id, experience_id, origin_type) DO NOTHING;

-- 8. MIGRAÇÃO DE TRANSAÇÕES PARA PEDIDOS E PAGAMENTOS (transactions -> orders & payments)
-- 8.1 Inserção em Orders
INSERT INTO orders (id, user_id, status, total_amount, currency, created_at, updated_at)
SELECT 
  t.id,
  t.user_id,
  CASE WHEN t.status = 'completed' THEN 'paid' ELSE 'pending' END AS status,
  COALESCE(t.amount, 0.00),
  'BRL' AS currency,
  COALESCE(t.created_at, NOW()),
  NOW()
FROM transactions t
ON CONFLICT (id) DO NOTHING;

-- 8.2 Inserção em Order Items
INSERT INTO order_items (order_id, product_id, unit_price, quantity)
SELECT 
  t.id AS order_id,
  t.course_id AS product_id,
  COALESCE(t.amount, 0.00) AS unit_price,
  1 AS quantity
FROM transactions t
WHERE t.course_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- 8.3 Inserção em Payments
INSERT INTO payments (id, order_id, payment_method, status, amount, paid_at, created_at)
SELECT 
  t.id,
  t.id AS order_id,
  COALESCE(t.payment_method, 'credit_card'),
  CASE WHEN t.status = 'completed' THEN 'completed' ELSE 'pending' END AS status,
  COALESCE(t.amount, 0.00),
  COALESCE(t.created_at, NOW()),
  COALESCE(t.created_at, NOW())
FROM transactions t
ON CONFLICT (id) DO NOTHING;

-- 9. MIGRAÇÃO DE PROGRESSO (lesson_progress -> content_progress)
INSERT INTO content_progress (user_id, content_id, experience_id, completed, xp_awarded, completed_at, created_at, updated_at)
SELECT 
  lp.user_id,
  lp.lesson_id AS content_id,
  m.course_id AS experience_id,
  COALESCE(lp.completed, TRUE),
  50 AS xp_awarded,
  COALESCE(lp.completed_at, NOW()),
  COALESCE(lp.completed_at, NOW()),
  NOW()
FROM lesson_progress lp
JOIN lessons l ON l.id = lp.lesson_id
JOIN modules m ON m.id = l.module_id
ON CONFLICT (user_id, content_id, experience_id) DO NOTHING;
