/**
 * ==============================================================================
 * FASE 3A: SERVIÇO DE LOG DE AUDITORIA ADMINISTRATIVA
 * ==============================================================================
 * Registra todas as ações administrativas sensíveis:
 *  - Criação/edição de produtos
 *  - Criação/publicação de experiências
 *  - Concessão/revogação manual de acessos
 *  - Alteração de papéis/status de usuárias
 *  - Ajustes de configurações de gateway
 * ==============================================================================
 */

import type { AuditLog } from '../../src/types/ecosystem.js';

// Memória em runtime para fallback/desenvolvimento
const IN_MEMORY_AUDIT_LOGS: AuditLog[] = [
  {
    id: 1,
    actor_id: 1,
    actor_name: 'Poli Felicidade (Admin)',
    actor_email: 'viveravidasonhada@gmail.com',
    action: 'EXPERIENCE_PUBLISH',
    entity_type: 'experience',
    entity_id: '1',
    details: { title: 'Jornada Florescer', status: 'published' },
    ip_address: '127.0.0.1',
    created_at: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
  },
  {
    id: 2,
    actor_id: 1,
    actor_name: 'Poli Felicidade (Admin)',
    actor_email: 'viveravidasonhada@gmail.com',
    action: 'PRODUCT_CREATE',
    entity_type: 'product',
    entity_id: '1',
    details: { title: 'Jornada Florescer — 6 Meses', price: 497 },
    ip_address: '127.0.0.1',
    created_at: new Date(Date.now() - 3600000 * 24).toISOString(),
  },
  {
    id: 3,
    actor_id: 1,
    actor_name: 'Poli Felicidade (Admin)',
    actor_email: 'viveravidasonhada@gmail.com',
    action: 'GATEWAY_TEST',
    entity_type: 'payment_gateway',
    entity_id: 'rede',
    details: { environment: 'sandbox', result: 'success' },
    ip_address: '127.0.0.1',
    created_at: new Date(Date.now() - 3600000 * 4).toISOString(),
  }
];

let lastInMemoryAuditId = 100;

export async function logAuditEvent(
  sb: any,
  params: {
    actor?: { id: number; name: string; email: string } | null;
    action: string;
    entityType: string;
    entityId?: string | number;
    details?: Record<string, any>;
    ipAddress?: string;
  }
): Promise<AuditLog> {
  lastInMemoryAuditId = Math.max(Date.now(), lastInMemoryAuditId + 1);
  const newLog: AuditLog = {
    id: lastInMemoryAuditId,
    actor_id: params.actor?.id || null,
    actor_name: params.actor?.name || 'Sistema',
    actor_email: params.actor?.email || 'system@polifelicidade.com.br',
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ? String(params.entityId) : undefined,
    details: params.details || {},
    ip_address: params.ipAddress || '127.0.0.1',
    created_at: new Date().toISOString(),
  };

  IN_MEMORY_AUDIT_LOGS.unshift(newLog);

  if (sb) {
    try {
      await sb.from('audit_logs').insert([{
        actor_id: newLog.actor_id,
        actor_name: newLog.actor_name,
        actor_email: newLog.actor_email,
        action: newLog.action,
        entity_type: newLog.entity_type,
        entity_id: newLog.entity_id,
        details: newLog.details,
        ip_address: newLog.ip_address,
      }]);
    } catch (err) {
      console.warn('Erro ao persistir audit_log no Supabase:', err);
    }
  }

  return newLog;
}

export function getInMemoryAuditLogs(): AuditLog[] {
  return IN_MEMORY_AUDIT_LOGS;
}
