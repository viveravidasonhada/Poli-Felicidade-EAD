/**
 * ==============================================================================
 * FASE 1.2 — CONCILIAÇÃO E REVERSÃO CONTROLADA DE PAGAMENTOS (e.Rede v2)
 * ==============================================================================
 * Sem alterações de schema ou migrations no banco de dados:
 *  - Utiliza exclusivamente a tabela `audit_logs` existente (e fallback em memória
 *    apenas fora de Supabase) para registrar pendências, timeouts e reversões.
 *  - Consulta o estado real na Rede por `tid` (GET /v2/transactions/{tid}) antes
 *    de tentar qualquer estorno.
 *  - Consulta por `reference` (GET /v2/transactions?reference=ORD-{id}) antes de
 *    permitir nova cobrança quando houver tentativa anterior com resultado
 *    desconhecido (timeout ou falha pós-aprovação).
 *  - Impede estornos duplicados via verificação em `audit_logs`, estado vivo na
 *    Rede e guarda de processo.
 *  - Nunca libera `access_grants` sem confirmação válida de `confirm_order_payment`.
 * ==============================================================================
 */

import { logAuditEvent, getInMemoryAuditLogs } from '../audit.js';
import {
  buildOrderReference,
  type RedePaymentService,
  type RedeTransactionResult,
} from './rede.js';

export const RECONCILIATION_ACTIONS = {
  CONFIRMATION_FAILED: 'PAYMENT_CONFIRMATION_FAILED_RECONCILIATION',
  AUTO_REVERSAL_SUCCEEDED: 'PAYMENT_AUTO_REVERSAL_SUCCEEDED',
  AUTO_REVERSAL_FAILED: 'PAYMENT_AUTO_REVERSAL_FAILED',
  GATEWAY_TIMEOUT_PENDING: 'PAYMENT_GATEWAY_TIMEOUT_PENDING',
  RECONCILIATION_RESOLVED: 'PAYMENT_RECONCILIATION_RESOLVED',
} as const;

export const ALL_RECONCILIATION_ACTIONS: string[] = [
  RECONCILIATION_ACTIONS.CONFIRMATION_FAILED,
  RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED,
  RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED,
  RECONCILIATION_ACTIONS.GATEWAY_TIMEOUT_PENDING,
  RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
];

export interface ReconciliationAuditRecord {
  id?: number;
  action: string;
  entity_type?: string;
  entity_id?: string | number;
  details?: Record<string, any>;
  actor_id?: number | null;
  actor_name?: string;
  actor_email?: string;
  created_at?: string;
}

export interface UnknownOutcomeCheckResult {
  allowed: boolean;
  resolvedReason?: string;
  httpStatus?: number;
  code?: 'PAYMENT_RECONCILIATION_REQUIRED' | 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED';
  error?: string;
  reference?: string;
  transactionId?: string;
  gatewayStatus?: string;
}

export interface PostApprovalReversalResult {
  attempted: boolean;
  reversed: boolean;
  status:
    | 'refunded'
    | 'refund_pending_async'
    | 'already_reversed'
    | 'not_charged_denied'
    | 'duplicate_prevented'
    | 'lookup_failed'
    | 'refund_failed'
    | 'failed_missing_tid';
  transactionId: string;
  reference: string;
  refundId?: string;
  returnCode?: string;
  returnMessage?: string;
  requiresManualAction: boolean;
}

export interface PendingReconciliationItem {
  order_id: number;
  reference: string;
  transaction_id: string | null;
  amount: number | null;
  status:
    | 'gateway_timeout_pending'
    | 'confirmation_failed_reversal_failed'
    | 'confirmation_failed_pending'
    | 'reversal_pending_async';
  requires_manual_action: boolean;
  last_action: string;
  last_event_at: string;
  reason: string;
  refund_id?: string | null;
  events_count: number;
}

function sortChronologicallyAsc(logs: ReconciliationAuditRecord[]): ReconciliationAuditRecord[] {
  return [...logs].sort((a, b) => {
    const timeA = a.created_at ? Date.parse(a.created_at) : 0;
    const timeB = b.created_at ? Date.parse(b.created_at) : 0;
    if (timeA !== timeB) return timeA - timeB;
    return Number(a.id || 0) - Number(b.id || 0);
  });
}

function matchesOrderId(log: ReconciliationAuditRecord, orderId: number): boolean {
  const targetStr = String(orderId);
  if (log.entity_id !== undefined && log.entity_id !== null && String(log.entity_id) === targetStr) {
    return true;
  }
  if (log.details?.order_id !== undefined && String(log.details.order_id) === targetStr) {
    return true;
  }
  return false;
}

export async function fetchReconciliationAuditLogs(
  sb: any,
  orderId?: number
): Promise<ReconciliationAuditRecord[]> {
  if (sb) {
    try {
      const table = sb.from('audit_logs');
      if (!table || typeof table.select !== 'function') {
        return [];
      }

      let query = table.select('*');
      if (orderId !== undefined && typeof query.eq === 'function') {
        query = query.eq('entity_type', 'order');
        if (typeof query.eq === 'function') {
          query = query.eq('entity_id', String(orderId));
        }
      } else if (typeof query.in === 'function') {
        query = query.in('action', ALL_RECONCILIATION_ACTIONS);
      }

      if (typeof query.order === 'function') {
        query = query.order('created_at', { ascending: false });
      }
      if (typeof query.limit === 'function') {
        query = query.limit(200);
      }

      const result = await query;
      if (result?.error || !Array.isArray(result?.data)) {
        return [];
      }

      return result.data.filter((row: ReconciliationAuditRecord) => {
        if (!ALL_RECONCILIATION_ACTIONS.includes(row.action)) return false;
        if (orderId !== undefined) return matchesOrderId(row, orderId);
        return true;
      });
    } catch {
      return [];
    }
  }

  return getInMemoryAuditLogs().filter(row => {
    if (!ALL_RECONCILIATION_ACTIONS.includes(row.action)) return false;
    if (orderId !== undefined) return matchesOrderId(row, orderId);
    return true;
  });
}

function evaluateOrderReconciliationState(
  orderId: number,
  logs: ReconciliationAuditRecord[]
): PendingReconciliationItem | null {
  const ordered = sortChronologicallyAsc(logs);
  if (ordered.length === 0) return null;

  let pendingStatus: PendingReconciliationItem['status'] | null = null;
  let requiresManualAction = false;
  let transactionId: string | null = null;
  let reference = buildOrderReference(orderId);
  let amount: number | null = null;
  let reason = '';
  let refundId: string | null = null;
  let lastAction = '';
  let lastEventAt = '';

  for (const log of ordered) {
    const details = log.details || {};
    lastAction = log.action;
    lastEventAt = log.created_at || lastEventAt || new Date().toISOString();
    if (details.transaction_id) transactionId = String(details.transaction_id);
    if (details.reference) reference = String(details.reference);
    if (details.amount !== undefined && details.amount !== null) amount = Number(details.amount);
    if (details.refund_id) refundId = String(details.refund_id);

    if (log.action === RECONCILIATION_ACTIONS.GATEWAY_TIMEOUT_PENDING) {
      pendingStatus = 'gateway_timeout_pending';
      requiresManualAction = true;
      reason = details.return_message || 'Timeout na comunicação com a Rede; resultado da cobrança desconhecido.';
    } else if (log.action === RECONCILIATION_ACTIONS.CONFIRMATION_FAILED) {
      pendingStatus = 'confirmation_failed_pending';
      requiresManualAction = true;
      reason = details.rpc_error || 'Falha em confirm_order_payment após aprovação na Rede.';
    } else if (log.action === RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED) {
      pendingStatus = 'confirmation_failed_reversal_failed';
      requiresManualAction = true;
      reason = details.return_message || details.reason || 'Falha na reversão automática na Rede; ação manual obrigatória.';
    } else if (log.action === RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED) {
      if (details.requires_manual_action === true || details.async_settlement === true) {
        pendingStatus = 'reversal_pending_async';
        requiresManualAction = true;
        reason = 'Estorno assíncrono aceito pela Rede (código 360); acompanhar liquidação D+1.';
      } else {
        pendingStatus = null;
        requiresManualAction = false;
        reason = '';
      }
    } else if (log.action === RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED) {
      pendingStatus = null;
      requiresManualAction = false;
      reason = '';
    }
  }

  if (!pendingStatus || !requiresManualAction) {
    return null;
  }

  return {
    order_id: orderId,
    reference,
    transaction_id: transactionId,
    amount,
    status: pendingStatus,
    requires_manual_action: requiresManualAction,
    last_action: lastAction,
    last_event_at: lastEventAt,
    reason,
    refund_id: refundId,
    events_count: ordered.length,
  };
}

export async function getPendingReconciliationForOrder(
  sb: any,
  orderId: number
): Promise<PendingReconciliationItem | null> {
  const logs = await fetchReconciliationAuditLogs(sb, orderId);
  return evaluateOrderReconciliationState(orderId, logs);
}

/**
 * Registra em audit_logs quando a chamada de autorização na Rede sofre timeout
 * (resultado desconhecido — pode ter sido aprovada no adquirente).
 */
export async function recordGatewayTimeoutPending(params: {
  sb: any;
  orderId: number;
  amount: number;
  actor?: { id: number; name: string; email: string } | null;
  returnMessage?: string;
}): Promise<void> {
  const reference = buildOrderReference(params.orderId);
  await logAuditEvent(params.sb, {
    actor: params.actor || null,
    action: RECONCILIATION_ACTIONS.GATEWAY_TIMEOUT_PENDING,
    entityType: 'order',
    entityId: params.orderId,
    details: {
      order_id: params.orderId,
      reference,
      amount: params.amount,
      return_message:
        params.returnMessage || 'Tempo limite excedido na comunicação com a Rede; resultado desconhecido.',
      requires_manual_action: true,
    },
  });
}

/**
 * Antes de autorizar uma nova cobrança de cartão para um pedido, verifica se há
 * pendência de resultado desconhecido (timeout ou falha pós-aprovação) em audit_logs.
 * Se houver, consulta a Rede por `reference` (GET /v2/transactions?reference=ORD-{id}):
 *  - Se a Rede confirmar `78` / 404 (inexistente) ou Denied/Cancelled/Refunded: resolve e libera nova tentativa.
 *  - Se a Rede retornar Approved/Pending: BLOQUEIA nova cobrança (409 PAYMENT_RECONCILIATION_REQUIRED).
 *  - Se a consulta falhar (timeout/auth/5xx): BLOQUEIA nova cobrança (409 PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED).
 */
export async function checkUnknownOutcomeBeforeCharge(params: {
  sb: any;
  redeService: RedePaymentService;
  orderId: number;
  actor?: { id: number; name: string; email: string } | null;
}): Promise<UnknownOutcomeCheckResult> {
  const logs = await fetchReconciliationAuditLogs(params.sb, params.orderId);
  const pending = evaluateOrderReconciliationState(params.orderId, logs);

  if (!pending) {
    return { allowed: true };
  }

  const reference = pending.reference || buildOrderReference(params.orderId);
  const lookup = await params.redeService.getTransactionByReference(reference);

  if (lookup.notFound) {
    await logAuditEvent(params.sb, {
      actor: params.actor || null,
      action: RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
      entityType: 'order',
      entityId: params.orderId,
      details: {
        order_id: params.orderId,
        reference,
        resolution: 'not_found_on_rede_78',
        return_code: lookup.returnCode || '78',
        requires_manual_action: false,
      },
    });
    return { allowed: true, resolvedReason: 'not_found_on_rede_78', reference };
  }

  if (lookup.found && lookup.transaction) {
    const gwStatus = lookup.transaction.status;
    if (gwStatus === 'Denied' || gwStatus === 'Cancelled' || gwStatus === 'Refunded') {
      await logAuditEvent(params.sb, {
        actor: params.actor || null,
        action: RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
        entityType: 'order',
        entityId: params.orderId,
        details: {
          order_id: params.orderId,
          reference,
          transaction_id: lookup.transaction.transactionId || null,
          gateway_status: gwStatus,
          resolution: `gateway_status_${gwStatus.toLowerCase()}`,
          requires_manual_action: false,
        },
      });
      return {
        allowed: true,
        resolvedReason: `gateway_status_${gwStatus.toLowerCase()}`,
        reference,
        transactionId: lookup.transaction.transactionId,
        gatewayStatus: gwStatus,
      };
    }

    return {
      allowed: false,
      httpStatus: 409,
      code: 'PAYMENT_RECONCILIATION_REQUIRED',
      error:
        'Já existe uma transação registrada na Rede para este pedido aguardando conciliação. Nova cobrança bloqueada para evitar duplicidade.',
      reference,
      transactionId: lookup.transaction.transactionId || undefined,
      gatewayStatus: gwStatus,
    };
  }

  return {
    allowed: false,
    httpStatus: 409,
    code: 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED',
    error:
      'Não foi possível confirmar o status da tentativa anterior na Rede. Nova cobrança bloqueada até validação para evitar cobrança duplicada.',
    reference,
  };
}

/**
 * Trata falha na confirmação local (`confirm_order_payment`) após aprovação na Rede:
 *  1. Registra `PAYMENT_CONFIRMATION_FAILED_RECONCILIATION` em `audit_logs`.
 *  2. Verifica se já existe estorno registrado/em curso para o mesmo `tid` (anti-duplicidade).
 *  3. Consulta o estado real da transação na Rede (`getTransaction(tid)`) ANTES de estornar.
 *  4. Executa estorno controlado (`refundTransaction(tid, amount)`) apenas se Approved/Pending.
 *  5. Registra sucesso (`PAYMENT_AUTO_REVERSAL_SUCCEEDED`) ou falha (`PAYMENT_AUTO_REVERSAL_FAILED`).
 */
export async function handlePostApprovalConfirmationFailure(params: {
  sb: any;
  redeService: RedePaymentService;
  order: { id: number; user_id: number; total_amount: number };
  paymentResult: RedeTransactionResult;
  customer: { name: string; email: string };
  rpcError: any;
  attemptedReversals?: Set<string>;
}): Promise<PostApprovalReversalResult> {
  const tid = String(params.paymentResult.transactionId || '').trim();
  const reference = buildOrderReference(params.order.id);
  const amount = Number(params.order.total_amount);
  const actor = {
    id: params.order.user_id,
    name: params.customer.name,
    email: params.customer.email,
  };

  await logAuditEvent(params.sb, {
    actor,
    action: RECONCILIATION_ACTIONS.CONFIRMATION_FAILED,
    entityType: 'order',
    entityId: params.order.id,
    details: {
      order_id: params.order.id,
      transaction_id: tid || null,
      reference,
      amount,
      gateway_status: params.paymentResult.status,
      rpc_error: params.rpcError?.message || 'confirm_order_payment retornou resposta vazia',
      requires_manual_action: true,
    },
  });

  if (!tid) {
    await logAuditEvent(params.sb, {
      actor,
      action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED,
      entityType: 'order',
      entityId: params.order.id,
      details: {
        order_id: params.order.id,
        transaction_id: null,
        reference,
        amount,
        reason: 'missing_tid',
        return_message: 'TID ausente na resposta da Rede; impossível acionar reversão automática.',
        requires_manual_action: true,
      },
    });
    return {
      attempted: false,
      reversed: false,
      status: 'failed_missing_tid',
      transactionId: '',
      reference,
      returnMessage: 'TID ausente para reversão automática.',
      requiresManualAction: true,
    };
  }

  // Guarda anti-estorno duplicado: memória do processo + histórico audit_logs
  const existingLogs = await fetchReconciliationAuditLogs(params.sb, params.order.id);
  const alreadyReversedInAudit = existingLogs.some(
    log =>
      log.action === RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED &&
      String(log.details?.transaction_id || '') === tid
  );

  if (params.attemptedReversals?.has(tid) || alreadyReversedInAudit) {
    return {
      attempted: false,
      reversed: false,
      status: 'duplicate_prevented',
      transactionId: tid,
      reference,
      returnMessage: 'Estorno já registrado anteriormente para este TID; duplicação bloqueada.',
      requiresManualAction: false,
    };
  }

  // Obrigatório: consultar o estado atual na Rede ANTES de tentar estorno
  const txLookup = await params.redeService.getTransaction(tid);

  if (!txLookup.success) {
    await logAuditEvent(params.sb, {
      actor,
      action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED,
      entityType: 'order',
      entityId: params.order.id,
      details: {
        order_id: params.order.id,
        transaction_id: tid,
        reference,
        amount,
        stage: 'pre_refund_lookup',
        error_code: txLookup.errorCode || 'REDE_COMMUNICATION_ERROR',
        return_message: txLookup.returnMessage || 'Não foi possível consultar o estado da transação na Rede antes do estorno.',
        requires_manual_action: true,
      },
    });
    return {
      attempted: false,
      reversed: false,
      status: 'lookup_failed',
      transactionId: tid,
      reference,
      returnMessage: txLookup.returnMessage,
      requiresManualAction: true,
    };
  }

  if (txLookup.status === 'Refunded' || txLookup.status === 'Cancelled') {
    params.attemptedReversals?.add(tid);
    await logAuditEvent(params.sb, {
      actor,
      action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED,
      entityType: 'order',
      entityId: params.order.id,
      details: {
        order_id: params.order.id,
        transaction_id: tid,
        reference,
        amount,
        already_reversed: true,
        gateway_status: txLookup.status,
        requires_manual_action: false,
      },
    });
    return {
      attempted: false,
      reversed: true,
      status: 'already_reversed',
      transactionId: tid,
      reference,
      returnMessage: `Transação já constava como ${txLookup.status} na Rede; nenhum novo estorno enviado.`,
      requiresManualAction: false,
    };
  }

  if (txLookup.status === 'Denied') {
    await logAuditEvent(params.sb, {
      actor,
      action: RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
      entityType: 'order',
      entityId: params.order.id,
      details: {
        order_id: params.order.id,
        transaction_id: tid,
        reference,
        amount,
        gateway_status: 'Denied',
        resolution: 'not_charged_denied',
        requires_manual_action: false,
      },
    });
    return {
      attempted: false,
      reversed: true,
      status: 'not_charged_denied',
      transactionId: tid,
      reference,
      returnMessage: 'Transação consta como negada na Rede; nenhum estorno necessário.',
      requiresManualAction: false,
    };
  }

  // Transação confirmada como Approved ou Pending na Rede -> aciona estorno único controlado
  params.attemptedReversals?.add(tid);
  const refundRes = await params.redeService.refundTransaction(tid, amount);

  if (refundRes.success) {
    const isAsyncSettlement = refundRes.returnCode === '360';
    await logAuditEvent(params.sb, {
      actor,
      action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED,
      entityType: 'order',
      entityId: params.order.id,
      details: {
        order_id: params.order.id,
        transaction_id: tid,
        reference,
        amount,
        refund_id: refundRes.refundId || null,
        return_code: refundRes.returnCode || null,
        gateway_status: refundRes.status,
        async_settlement: isAsyncSettlement,
        requires_manual_action: isAsyncSettlement,
      },
    });
    return {
      attempted: true,
      reversed: true,
      status: isAsyncSettlement ? 'refund_pending_async' : 'refunded',
      transactionId: tid,
      reference,
      refundId: refundRes.refundId,
      returnCode: refundRes.returnCode,
      returnMessage: refundRes.returnMessage,
      requiresManualAction: isAsyncSettlement,
    };
  }

  await logAuditEvent(params.sb, {
    actor,
    action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED,
    entityType: 'order',
    entityId: params.order.id,
    details: {
      order_id: params.order.id,
      transaction_id: tid,
      reference,
      amount,
      stage: 'refund_request',
      return_code: refundRes.returnCode || null,
      error_code: refundRes.errorCode || 'REDE_COMMUNICATION_ERROR',
      return_message: refundRes.returnMessage || 'Falha ao estornar transação na Rede.',
      requires_manual_action: true,
    },
  });

  return {
    attempted: true,
    reversed: false,
    status: 'refund_failed',
    transactionId: tid,
    reference,
    returnCode: refundRes.returnCode,
    returnMessage: refundRes.returnMessage,
    requiresManualAction: true,
  };
}

/**
 * Lista todos os pedidos com pendência de conciliação/reversão que exigem
 * acompanhamento ou ação manual, derivados exclusivamente de `audit_logs`.
 */
export async function listPendingReconciliations(sb: any): Promise<{
  pending_count: number;
  items: PendingReconciliationItem[];
}> {
  const logs = await fetchReconciliationAuditLogs(sb);
  const byOrder = new Map<number, ReconciliationAuditRecord[]>();

  for (const log of logs) {
    const rawOrderId = log.details?.order_id ?? log.entity_id;
    const numericId = Number(rawOrderId);
    if (!Number.isInteger(numericId) || numericId <= 0) continue;
    const list = byOrder.get(numericId) || [];
    list.push(log);
    byOrder.set(numericId, list);
  }

  const items: PendingReconciliationItem[] = [];
  for (const [orderId, orderLogs] of byOrder.entries()) {
    const pending = evaluateOrderReconciliationState(orderId, orderLogs);
    if (pending) {
      items.push(pending);
    }
  }

  items.sort((a, b) => Date.parse(b.last_event_at) - Date.parse(a.last_event_at));

  return {
    pending_count: items.length,
    items,
  };
}
