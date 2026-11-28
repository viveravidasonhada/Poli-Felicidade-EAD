-- ==============================================================================
-- FASE 0: POLI FELICIDADE EAD - SCRIPT DE ROLLBACK (REVERSÃO)
-- Versão: 001
-- Data: 2026-09-26
-- Objetivo: Remover exclusivamente as novas estruturas da Fase 0 caso seja necessário,
--           preservando intactas todas as tabelas legadas do sistema.
-- ==============================================================================

-- Remover índices criados na Fase 0
DROP INDEX IF EXISTS idx_certificates_code;
DROP INDEX IF EXISTS idx_certificates_lookup;
DROP INDEX IF EXISTS idx_content_progress_lookup;
DROP INDEX IF EXISTS idx_module_contents_order;
DROP INDEX IF EXISTS idx_contents_free_preview;
DROP INDEX IF EXISTS idx_contents_type;
DROP INDEX IF EXISTS idx_access_grants_lookup;
DROP INDEX IF EXISTS idx_payments_order;
DROP INDEX IF EXISTS idx_order_items_order;
DROP INDEX IF EXISTS idx_orders_user_status;
DROP INDEX IF EXISTS idx_product_experiences_experience;
DROP INDEX IF EXISTS idx_product_experiences_product;
DROP INDEX IF EXISTS idx_experiences_access_level;
DROP INDEX IF EXISTS idx_experiences_type;
DROP INDEX IF EXISTS idx_experiences_slug;
DROP INDEX IF EXISTS idx_products_is_active;
DROP INDEX IF EXISTS idx_products_slug;
DROP INDEX IF EXISTS idx_profiles_user_id;

-- Remover tabelas criadas na Fase 0 na ordem inversa de dependências
DROP TABLE IF EXISTS certificates;
DROP TABLE IF EXISTS content_progress;
DROP TABLE IF EXISTS module_contents;
DROP TABLE IF EXISTS contents;
DROP TABLE IF EXISTS access_grants;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS product_experiences;
DROP TABLE IF EXISTS experiences;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS profiles;

-- Observação de Segurança:
-- As tabelas legadas (users, courses, modules, lessons, enrollments, transactions, questions, lesson_progress)
-- NÃO são afetadas por este rollback.
