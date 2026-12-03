/**
 * ==============================================================================
 * SERVIÇO OFICIAL DE CONCILIAÇÃO & WEBHOOK PIX e.Rede v2
 * ==============================================================================
 * Centraliza:
 *  - Validação do webhook oficial Rede (`PV.UPDATE_TRANSACTION_PIX`)
 *  - Consulta de contingência / polling por TID ou reference (`ORD-{orderId}`)
 *  - Confirmação idempotente de liquidação PIX + liberação atômica de acessos
 *  - Tratamento completo de ciclo de vida: Pending, Approved, Expired, Cancelled,
 *    Denied, Refunded e Erro de Comunicação
 *  - Trava distribuída via Upstash Redis para evitar duplicidade
 * ==============================================================================
 */

import crypto from 'node:crypto';
import type { Request } from 'express';
import {
  buildOrderReference,
  isLiveProductionFinancialApproval,
  type RedePaymentService,
  type RedeTransactionResult,
} from './rede.js';
import type { DistributedLockHandle, PaymentIdempotencyService } from './idempotency.js';
import {
  IN_MEMORY_ORDERS,
  grantAccessForPaidOrder,
  revokeGrantsForOrder,
} from '../commercial.js';
import { logAuditEvent } from '../audit.js';

export type PixLifecycleStatus =
  | 'pending'
  | 'approved'
  | 'expired'
  | 'cancelled'
  | 'denied'
  | 'refunded'
  | 'communication_error';

export interface PixTimelineEvent {
  type: 'created' | 'webhook' | 'checkout_poll' | 'admin_sync';
  event: string;
  status: string;
  returnCode?: string | null;
  returnMessage?: string | null;
  tid?: string | null;
  txId?: string | null;
  e2eId?: string | null;
  reference?: string | null;
  timestamp: string;
}

export interface ParsedRedePixWebhook {
  isValid: boolean;
  companyNumber?: string;
  events: string[];
  eventName: string;
  tid?: string;
  txId?: string;
  reference?: string;
  orderId?: number | null;
}

export interface ReconcilePixParams {
  sb: any;
  redeService: RedePaymentService;
  idempotencyService: PaymentIdempotencyService;
  orderId?: number | null;
  paymentId?: number | null;
  tid?: string | null;
  txId?: string | null;
  reference?: string | null;
  source: 'webhook' | 'checkout_poll' | 'admin_sync';
  eventName?: string;
  getFallbackExperiences?: () => Promise<any[]>;
}

export interface ReconcilePixOutcome {
  ok: boolean;
  httpStatus: number;
  code?: string;
  message: string;
  orderId?: number;
  paymentId?: number;
  reference?: string;
  orderStatus?: string;
  paymentStatus?: string;
  pixStatus: PixLifecycleStatus;
  alreadyConfirmed?: boolean;
  locallyExpired?: boolean;
  tid?: string;
  txId?: string;
  e2eId?: string;
  returnCode?: string;
  returnMessage?: string;
  refundId?: string;
  amount?: number;
  pixQrCode?: string;
  pixQrCodeText?: string;
  pixExpiresAt?: string;
  gatewayEnvironment?: 'sandbox' | 'production';
  isSandbox?: boolean;
  financialMode?: string;
  liveProductionSettlement?: boolean;
  grantedExperiences?: Array<{ id: number; title: string; type: string }>;
  grantsRevoked?: number;
  pixEvents?: PixTimelineEvent[];
}

export function parseOrderIdFromReference(reference?: string | null): number | null {
  if (!reference || typeof reference !== 'string') return null;
  const cleaned = reference.trim();
  const match = cleaned.match(/^ORD-(\d+)(?:-[A-Z0-9]+)?$/i);
  if (match) {
    const n = Number(match[1]);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  return null;
}

export function buildPixAttemptReference(orderId: number, existingPixAttemptsCount: number): string {
  const base = buildOrderReference(orderId);
  if (existingPixAttemptsCount <= 0) return base;
  return `${base}-P${existingPixAttemptsCount + 1}`.slice(0, 50);
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyRedeWebhookAuthorization(
  req: Request,
  configuredToken: string
): { authorized: boolean; mode: 'token_verified' | 'token_rejected' | 'unconfigured_token_live_recheck' } {
  const secret = (configuredToken || '').trim();
  if (!secret) {
    return { authorized: true, mode: 'unconfigured_token_live_recheck' };
  }

  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const customHeader =
    typeof req.headers['x-rede-webhook-token'] === 'string'
      ? req.headers['x-rede-webhook-token'].trim()
      : '';

  const candidates: string[] = [];
  if (authHeader) {
    candidates.push(authHeader);
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch) candidates.push(bearerMatch[1].trim());
    const basicMatch = authHeader.match(/^Basic\s+(.+)$/i);
    if (basicMatch) candidates.push(basicMatch[1].trim());
  }
  if (customHeader) {
    candidates.push(customHeader);
  }

  for (const candidate of candidates) {
    if (candidate && timingSafeStringMatch(candidate, secret)) {
      return { authorized: true, mode: 'token_verified' };
    }
  }

  return { authorized: false, mode: 'token_rejected' };
}

export function parseRedePixWebhookPayload(body: any): ParsedRedePixWebhook {
  if (!body || typeof body !== 'object') {
    return { isValid: false, events: [], eventName: '' };
  }

  const dataBlock = body.data && typeof body.data === 'object' ? body.data : body;
  const rawCompanyNumber = body.companyNumber ?? dataBlock.companyNumber;
  const companyNumber =
    rawCompanyNumber !== undefined && rawCompanyNumber !== null
      ? String(rawCompanyNumber).trim() || undefined
      : undefined;

  const events: string[] = Array.isArray(body.events)
    ? body.events.map((e: any) => String(e || '').trim()).filter(Boolean)
    : typeof body.event === 'string' && body.event.trim()
      ? [body.event.trim()]
      : [];

  const tid =
    String(dataBlock.id || dataBlock.tid || body.tid || '').trim() || undefined;
  const txId =
    String(dataBlock.txId || body.txId || '').trim() || undefined;
  const reference =
    String(dataBlock.reference || body.reference || '').trim() || undefined;
  const explicitOrderId =
    dataBlock.orderId || body.orderId ? Number(dataBlock.orderId || body.orderId) : null;
  const orderId =
    explicitOrderId && Number.isInteger(explicitOrderId) && explicitOrderId > 0
      ? explicitOrderId
      : parseOrderIdFromReference(reference);

  const eventName = events[0] || 'PV.UPDATE_TRANSACTION_PIX';
  const isValid = Boolean(tid || txId || reference || orderId);

  return {
    isValid,
    companyNumber,
    events,
    eventName,
    tid,
    txId,
    reference,
    orderId,
  };
}

export function appendPixTimelineEvent(
  existingEvents: unknown,
  nextEvent: PixTimelineEvent
): PixTimelineEvent[] {
  const list: PixTimelineEvent[] = Array.isArray(existingEvents)
    ? existingEvents.filter((e: any) => e && typeof e === 'object')
    : [];
  const merged = [...list, nextEvent];
  return merged.slice(-25);
}

export function mapRedeStatusToPixLifecycle(
  status: RedeTransactionResult['status'] | string | undefined,
  locallyExpired = false
): PixLifecycleStatus {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'approved' || s === 'completed' || s === 'paid') return 'approved';
  if (s === 'expired') return 'expired';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'denied' || s === 'declined' || s === 'failed') return 'denied';
  if (s === 'refunded') return 'refunded';
  if (s === 'pending') return locallyExpired ? 'expired' : 'pending';
  return 'communication_error';
}

export async function reconcilePixOrderPayment(params: ReconcilePixParams): Promise<ReconcilePixOutcome> {
  const { sb, redeService, idempotencyService, source } = params;
  const gatewaySummary = redeService.getConfigSummary();

  let resolvedOrderId: number | null =
    params.orderId && Number.isInteger(Number(params.orderId)) && Number(params.orderId) > 0
      ? Number(params.orderId)
      : parseOrderIdFromReference(params.reference);

  // 1. Descobre orderId quando o webhook envia apenas TID / txId
  if (!resolvedOrderId) {
    if (sb) {
      if (params.paymentId) {
        const { data: p } = await sb
          .from('payments')
          .select('id, order_id')
          .eq('id', Number(params.paymentId))
          .maybeSingle();
        if (p?.order_id) resolvedOrderId = Number(p.order_id);
      }
      if (!resolvedOrderId && params.tid) {
        const { data: p } = await sb
          .from('payments')
          .select('id, order_id')
          .eq('gateway_transaction_id', params.tid.trim())
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (p?.order_id) resolvedOrderId = Number(p.order_id);
      }
      if (!resolvedOrderId && params.txId) {
        const { data: recentPix } = await sb
          .from('payments')
          .select('id, order_id, gateway_response')
          .eq('payment_method', 'pix')
          .order('id', { ascending: false })
          .limit(50);
        const match = (recentPix || []).find(
          (row: any) =>
            String(row?.gateway_response?.pix_tx_id || row?.gateway_response?.pixTxId || '').trim() ===
            params.txId!.trim()
        );
        if (match?.order_id) resolvedOrderId = Number(match.order_id);
      }
    } else {
      const memOrder = IN_MEMORY_ORDERS.find((o: any) => {
        const paymentsList: any[] = Array.isArray(o.payments)
          ? o.payments
          : o.payment
            ? [o.payment]
            : [];
        return paymentsList.some(
          p =>
            (params.paymentId && Number(p.id) === Number(params.paymentId)) ||
            (params.tid && String(p.gateway_transaction_id || '').trim() === params.tid.trim()) ||
            (params.txId &&
              String(p?.gateway_response?.pix_tx_id || p?.gateway_response?.pixTxId || '').trim() ===
                params.txId.trim())
        );
      });
      if (memOrder?.id) resolvedOrderId = Number(memOrder.id);
    }
  }

  // Último recurso para descobrir a referência/pedido: consultar o TID direto na Rede
  let preFetchedLiveTx: RedeTransactionResult | null = null;
  if (!resolvedOrderId && params.tid) {
    preFetchedLiveTx = await redeService.getTransaction(params.tid.trim());
    if (preFetchedLiveTx.reference) {
      resolvedOrderId = parseOrderIdFromReference(preFetchedLiveTx.reference);
    }
  }

  if (!resolvedOrderId) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'ORDER_NOT_FOUND',
      pixStatus: 'communication_error',
      message: 'Pedido não identificado para os identificadores PIX informados.',
    };
  }

  let lock: DistributedLockHandle | null = null;
  try {
    lock = await idempotencyService.acquireOrderLock(resolvedOrderId, gatewaySummary.environment);
    if (!lock) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'PAYMENT_IN_PROGRESS',
        orderId: resolvedOrderId,
        pixStatus: 'pending',
        message: 'Sincronização PIX já em andamento para este pedido. Aguarde alguns segundos.',
      };
    }

    let order: any = null;
    let paymentsList: any[] = [];

    if (sb) {
      const [{ data: dbOrder, error: orderErr }, { data: dbPayments, error: payErr }] = await Promise.all([
        sb.from('orders').select('*').eq('id', resolvedOrderId).maybeSingle(),
        sb.from('payments').select('*').eq('order_id', resolvedOrderId).order('id', { ascending: false }),
      ]);
      if (orderErr) {
        return {
          ok: false,
          httpStatus: 500,
          code: 'DATABASE_ERROR',
          orderId: resolvedOrderId,
          pixStatus: 'communication_error',
          message: `Erro ao consultar pedido #${resolvedOrderId}: ${orderErr.message}`,
        };
      }
      if (payErr) {
        return {
          ok: false,
          httpStatus: 500,
          code: 'DATABASE_ERROR',
          orderId: resolvedOrderId,
          pixStatus: 'communication_error',
          message: `Erro ao consultar pagamentos do pedido #${resolvedOrderId}: ${payErr.message}`,
        };
      }
      order = dbOrder;
      paymentsList = Array.isArray(dbPayments) ? dbPayments : [];
    } else {
      order = IN_MEMORY_ORDERS.find((o: any) => Number(o.id) === resolvedOrderId) || null;
      if (order) {
        paymentsList = Array.isArray(order.payments)
          ? [...order.payments].sort((a, b) => Number(b.id) - Number(a.id))
          : order.payment
            ? [order.payment]
            : [];
      }
    }

    if (!order) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'ORDER_NOT_FOUND',
        orderId: resolvedOrderId,
        pixStatus: 'communication_error',
        message: `Pedido #${resolvedOrderId} não encontrado.`,
      };
    }

    const pixPayments = paymentsList.filter(p => p.payment_method === 'pix');
    const targetPayment =
      (params.paymentId
        ? paymentsList.find(p => Number(p.id) === Number(params.paymentId))
        : null) ||
      (params.tid
        ? paymentsList.find(p => String(p.gateway_transaction_id || '').trim() === params.tid!.trim())
        : null) ||
      (params.txId
        ? pixPayments.find(
            p =>
              String(p?.gateway_response?.pix_tx_id || p?.gateway_response?.pixTxId || '').trim() ===
              params.txId!.trim()
          )
        : null) ||
      pixPayments[0] ||
      paymentsList[0] ||
      null;

    const existingGw =
      targetPayment?.gateway_response && typeof targetPayment.gateway_response === 'object'
        ? targetPayment.gateway_response
        : {};
    const targetReference = String(
      params.reference ||
        existingGw.reference ||
        buildOrderReference(resolvedOrderId)
    ).trim();
    const targetTid = String(
      params.tid || targetPayment?.gateway_transaction_id || ''
    ).trim();
    const targetTxId = String(
      params.txId || existingGw.pix_tx_id || existingGw.pixTxId || ''
    ).trim();
    const pixExpiresAtStored: string | undefined =
      existingGw.pix_expires_at || existingGw.pixExpiresAt || undefined;

    const fetchGrantedExperiencesList = async (): Promise<Array<{ id: number; title: string; type: string }>> => {
      if (sb) {
        const { data: grants } = await sb
          .from('access_grants')
          .select('experience_id')
          .eq('origin_type', 'purchase')
          .eq('origin_id', resolvedOrderId!)
          .eq('status', 'active');
        const expIds = (grants || []).map((g: any) => Number(g.experience_id)).filter(Boolean);
        if (expIds.length === 0) return [];
        const { data: exps } = await sb.from('experiences').select('id, title, type').in('id', expIds);
        return expIds.map((id: number) => {
          const exp = (exps || []).find((e: any) => Number(e.id) === id);
          return {
            id,
            title: exp?.title || `Experiência #${id}`,
            type: exp?.type || 'journey',
          };
        });
      }
      const exps = params.getFallbackExperiences ? await params.getFallbackExperiences() : [];
      const snap: any[] = Array.isArray(order.granted_experiences_snapshot)
        ? order.granted_experiences_snapshot
        : [];
      return snap.map((item: any) => {
        const id = Number(item.experience_id ?? item.id);
        const found = exps.find((e: any) => Number(e.id) === id);
        return {
          id,
          title: found?.title || item.title || `Experiência #${id}`,
          type: found?.type || 'journey',
        };
      });
    };

    // Fast-path para polling de checkout se pedido já foi liquidado (por webhook anterior, por exemplo)
    if (order.status === 'paid' && source === 'checkout_poll') {
      const grantedExperiences = await fetchGrantedExperiencesList();
      return {
        ok: true,
        httpStatus: 200,
        message: 'Pagamento PIX confirmado! Seus acessos estão liberados.',
        orderId: resolvedOrderId,
        paymentId: targetPayment?.id,
        reference: targetReference,
        orderStatus: 'paid',
        paymentStatus: 'completed',
        pixStatus: 'approved',
        alreadyConfirmed: true,
        tid: targetTid || undefined,
        txId: targetTxId || undefined,
        e2eId: existingGw.pix_e2e_id || existingGw.pixE2eId || undefined,
        returnCode: existingGw.returnCode || '00',
        returnMessage: existingGw.returnMessage || 'Pagamento confirmado.',
        amount: Number(order.total_amount),
        pixQrCode: existingGw.pix_qr_code || existingGw.pixQrCode,
        pixQrCodeText: existingGw.pix_qr_code_text || existingGw.pixQrCodeText,
        pixExpiresAt: pixExpiresAtStored,
        gatewayEnvironment: existingGw.environment || gatewaySummary.environment,
        isSandbox: existingGw.is_sandbox ?? gatewaySummary.isSandbox,
        financialMode: existingGw.financial_mode || gatewaySummary.financialMode,
        liveProductionSettlement: Boolean(existingGw.live_production_settlement),
        grantedExperiences,
        pixEvents: Array.isArray(existingGw.pix_events) ? existingGw.pix_events : [],
      };
    }

    // Pedido cancelado ou estornado previamente -> não reprocessa pagamento
    if (order.status === 'cancelled' || order.status === 'refunded') {
      return {
        ok: true,
        httpStatus: 200,
        message: `Pedido #${resolvedOrderId} encontra-se ${order.status}.`,
        orderId: resolvedOrderId,
        paymentId: targetPayment?.id,
        reference: targetReference,
        orderStatus: order.status,
        paymentStatus: targetPayment?.status || order.status,
        pixStatus: order.status === 'refunded' ? 'refunded' : 'cancelled',
        alreadyConfirmed: false,
        tid: targetTid || undefined,
        txId: targetTxId || undefined,
        amount: Number(order.total_amount),
        gatewayEnvironment: existingGw.environment || gatewaySummary.environment,
        isSandbox: existingGw.is_sandbox ?? gatewaySummary.isSandbox,
        pixEvents: Array.isArray(existingGw.pix_events) ? existingGw.pix_events : [],
      };
    }

    // 2. Consulta autoritativa ao vivo na API e.Rede v2
    let liveTx: RedeTransactionResult | null = preFetchedLiveTx;
    if (!liveTx && targetTid) {
      liveTx = await redeService.getTransaction(targetTid);
    }
    if ((!liveTx || liveTx.status === 'Error') && targetReference) {
      const byRef = await redeService.getTransactionByReference(targetReference);
      if (byRef.found && byRef.transaction) {
        liveTx = byRef.transaction;
      } else if (!liveTx && byRef.notFound) {
        liveTx = {
          success: false,
          provider: 'rede',
          environment: byRef.environment,
          isSandbox: byRef.environment !== 'production',
          financialMode: byRef.environment === 'production' ? 'live_production' : 'sandbox_test',
          kind: 'pix',
          transactionId: targetTid,
          reference: targetReference,
          status: 'Error',
          amount: 0,
          returnCode: byRef.returnCode || '78',
          returnMessage: byRef.returnMessage || 'Transação não encontrada na Rede.',
          errorCode: 'REDE_COMMUNICATION_ERROR',
          httpStatus: byRef.httpStatus || 404,
        };
      }
    }

    const nowIso = new Date().toISOString();
    const resolvedTid = String(liveTx?.transactionId || targetTid || '').trim();
    const resolvedTxId = String(liveTx?.pixTxId || targetTxId || '').trim() || undefined;
    const resolvedE2eId = String(liveTx?.pixE2eId || existingGw.pix_e2e_id || '').trim() || undefined;
    const effectiveExpiresAt = liveTx?.pixExpiresAt || pixExpiresAtStored;

    const timelineEntry: PixTimelineEvent = {
      type: source,
      event:
        params.eventName ||
        (source === 'webhook'
          ? 'PV.UPDATE_TRANSACTION_PIX'
          : source === 'admin_sync'
            ? 'ADMIN_SYNC_PIX'
            : 'CHECKOUT_POLL_PIX'),
      status: liveTx?.status || 'Error',
      returnCode: liveTx?.returnCode || null,
      returnMessage: liveTx?.returnMessage || null,
      tid: resolvedTid || null,
      txId: resolvedTxId || null,
      e2eId: resolvedE2eId || null,
      reference: targetReference,
      timestamp: nowIso,
    };
    const updatedEvents = appendPixTimelineEvent(existingGw.pix_events, timelineEntry);

    // 3. Se pedido já está pago e chegou webhook/admin_sync: trata idempotência ou estorno tardio
    if (order.status === 'paid') {
      if (liveTx && (liveTx.status === 'Refunded' || liveTx.status === 'Cancelled')) {
        let revokedCount = 0;
        if (sb) {
          const { data: refundRpc, error: refundErr } = await sb.rpc('refund_order_payment', {
            p_payload: {
              order_id: resolvedOrderId,
              reason: `Devolução/Cancelamento PIX confirmado pela e.Rede (${source})`,
              gateway_response: {
                ...existingGw,
                ...liveTx,
                pix_tx_id: resolvedTxId,
                pix_e2e_id: resolvedE2eId,
                pix_status: 'refunded',
                pix_events: updatedEvents,
              },
            },
          });
          if (refundErr) {
            return {
              ok: false,
              httpStatus: 500,
              code: 'REFUND_SYNC_FAILED',
              orderId: resolvedOrderId,
              paymentId: targetPayment?.id,
              pixStatus: 'communication_error',
              message: refundErr.message || 'Falha ao sincronizar devolução PIX.',
            };
          }
          revokedCount = Number(refundRpc?.revoked_grants_count || 0);
        } else {
          order.status = 'refunded';
          order.updated_at = nowIso;
          if (targetPayment) {
            targetPayment.status = 'refunded';
            targetPayment.refunded_at = nowIso;
            targetPayment.gateway_response = {
              ...existingGw,
              ...liveTx,
              pix_status: 'refunded',
              pix_events: updatedEvents,
            };
          }
          const revoked = await revokeGrantsForOrder(
            null,
            resolvedOrderId,
            { id: 0, name: 'Rede PIX Webhook', email: 'webhook@rede.local' },
            `Devolução PIX (${source})`
          );
          revokedCount = revoked.revokedCount;
        }

        await logAuditEvent(sb, {
          actor: { id: order.user_id, name: 'Sistema PIX', email: 'webhook@rede.local' },
          action: 'PIX_PAYMENT_REFUNDED',
          entityType: 'order',
          entityId: resolvedOrderId,
          details: {
            source,
            tid: resolvedTid,
            refund_id: liveTx.refundId || null,
            grants_revoked: revokedCount,
          },
        });

        return {
          ok: true,
          httpStatus: 200,
          message: 'Devolução PIX sincronizada e acessos do pedido revogados.',
          orderId: resolvedOrderId,
          paymentId: targetPayment?.id,
          reference: targetReference,
          orderStatus: 'refunded',
          paymentStatus: 'refunded',
          pixStatus: 'refunded',
          tid: resolvedTid || undefined,
          txId: resolvedTxId,
          e2eId: resolvedE2eId,
          refundId: liveTx.refundId,
          returnCode: liveTx.returnCode,
          returnMessage: liveTx.returnMessage,
          grantsRevoked: revokedCount,
          pixEvents: updatedEvents,
        };
      }

      if (source === 'webhook') {
        await logAuditEvent(sb, {
          actor: { id: order.user_id, name: 'Rede PIX Webhook', email: 'webhook@rede.local' },
          action: 'PIX_WEBHOOK_DUPLICATE_IGNORED',
          entityType: 'order',
          entityId: resolvedOrderId,
          details: {
            event: timelineEntry.event,
            tid: resolvedTid || null,
            tx_id: resolvedTxId || null,
            live_status: liveTx?.status || 'Unknown',
          },
        });
      }

      const grantedExperiences = await fetchGrantedExperiencesList();
      return {
        ok: true,
        httpStatus: 200,
        message: 'Pagamento PIX já confirmado anteriormente (idempotente).',
        orderId: resolvedOrderId,
        paymentId: targetPayment?.id,
        reference: targetReference,
        orderStatus: 'paid',
        paymentStatus: 'completed',
        pixStatus: 'approved',
        alreadyConfirmed: true,
        tid: resolvedTid || undefined,
        txId: resolvedTxId,
        e2eId: resolvedE2eId,
        returnCode: liveTx?.returnCode || existingGw.returnCode || '00',
        returnMessage: liveTx?.returnMessage || existingGw.returnMessage || 'Pagamento já confirmado.',
        amount: Number(order.total_amount),
        pixQrCode: existingGw.pix_qr_code || existingGw.pixQrCode,
        pixQrCodeText: existingGw.pix_qr_code_text || existingGw.pixQrCodeText,
        pixExpiresAt: effectiveExpiresAt,
        gatewayEnvironment: existingGw.environment || gatewaySummary.environment,
        isSandbox: existingGw.is_sandbox ?? gatewaySummary.isSandbox,
        financialMode: existingGw.financial_mode || gatewaySummary.financialMode,
        liveProductionSettlement: Boolean(existingGw.live_production_settlement),
        grantedExperiences,
        pixEvents: Array.isArray(existingGw.pix_events) ? existingGw.pix_events : updatedEvents,
      };
    }

    // 4. Falha de comunicação ao consultar a Rede -> preserva estado pendente sem aprovar nem destruir QR
    if (!liveTx || liveTx.status === 'Error') {
      if (sb && targetPayment && targetPayment.status === 'pending') {
        await sb
          .from('payments')
          .update({
            gateway_response: {
              ...existingGw,
              pix_events: updatedEvents,
            },
          })
          .eq('id', targetPayment.id);
      } else if (targetPayment && targetPayment.status === 'pending') {
        targetPayment.gateway_response = {
          ...existingGw,
          pix_events: updatedEvents,
        };
      }

      const locallyExpired = Boolean(
        effectiveExpiresAt && Date.parse(effectiveExpiresAt) <= Date.now()
      );
      return {
        ok: false,
        httpStatus: liveTx?.httpStatus && liveTx.httpStatus >= 400 ? liveTx.httpStatus : 503,
        code: liveTx?.errorCode || 'REDE_COMMUNICATION_ERROR',
        message:
          liveTx?.returnMessage ||
          'Não foi possível consultar o status do PIX na API e.Rede no momento.',
        orderId: resolvedOrderId,
        paymentId: targetPayment?.id,
        reference: targetReference,
        orderStatus: order.status,
        paymentStatus: targetPayment?.status || 'pending',
        pixStatus: 'communication_error',
        locallyExpired,
        tid: resolvedTid || undefined,
        txId: resolvedTxId,
        returnCode: liveTx?.returnCode,
        returnMessage: liveTx?.returnMessage,
        amount: Number(order.total_amount),
        pixQrCode: existingGw.pix_qr_code || existingGw.pixQrCode,
        pixQrCodeText: existingGw.pix_qr_code_text || existingGw.pixQrCodeText,
        pixExpiresAt: effectiveExpiresAt,
        gatewayEnvironment: existingGw.environment || gatewaySummary.environment,
        isSandbox: existingGw.is_sandbox ?? gatewaySummary.isSandbox,
        pixEvents: updatedEvents,
      };
    }

    const isSandboxTransaction = liveTx.environment !== 'production';
    const liveProductionSettlement = isLiveProductionFinancialApproval(liveTx);
    const financialMode = liveProductionSettlement ? 'live_production' : 'sandbox_test';

    // 5. Pagamento PIX CONFIRMADO na e.Rede -> valida valor, confirma atomicamente e libera acesso
    if (liveTx.status === 'Approved') {
      const expectedCents = Math.round(Number(order.total_amount) * 100);
      const liveCents = Math.round(Number(liveTx.amount || 0) * 100);
      if (liveCents > 0 && liveCents !== expectedCents) {
        await logAuditEvent(sb, {
          actor: { id: order.user_id, name: 'Rede PIX Reconciliation', email: 'webhook@rede.local' },
          action: 'PIX_AMOUNT_MISMATCH_BLOCKED',
          entityType: 'order',
          entityId: resolvedOrderId,
          details: {
            source,
            tid: resolvedTid,
            expected_cents: expectedCents,
            received_cents: liveCents,
          },
        });
        return {
          ok: false,
          httpStatus: 409,
          code: 'PIX_AMOUNT_MISMATCH',
          message: `Valor liquidado na Rede (${(liveCents / 100).toFixed(2)}) diverge do total do pedido (${(expectedCents / 100).toFixed(2)}).`,
          orderId: resolvedOrderId,
          paymentId: targetPayment?.id,
          reference: targetReference,
          orderStatus: order.status,
          paymentStatus: targetPayment?.status || 'pending',
          pixStatus: 'communication_error',
          tid: resolvedTid || undefined,
          txId: resolvedTxId,
          pixEvents: updatedEvents,
        };
      }

      const mergedGatewayResponse = {
        ...existingGw,
        provider: 'rede',
        kind: 'pix',
        environment: liveTx.environment,
        isSandbox: isSandboxTransaction,
        is_sandbox: isSandboxTransaction,
        financialMode,
        financial_mode: financialMode,
        live_production_settlement: liveProductionSettlement,
        transactionId: resolvedTid,
        reference: targetReference,
        status: 'Approved',
        returnCode: liveTx.returnCode || '00',
        returnMessage: liveTx.returnMessage || 'Pagamento PIX liquidado e confirmado pela Rede.',
        nsu: liveTx.nsu || existingGw.nsu || null,
        authorizationCode: liveTx.authorizationCode || existingGw.authorizationCode || null,
        pix_tx_id: resolvedTxId || null,
        pix_e2e_id: resolvedE2eId || null,
        pix_qr_code: existingGw.pix_qr_code || liveTx.pixQrCode || null,
        pix_qr_code_text: existingGw.pix_qr_code_text || liveTx.pixQrCodeText || null,
        pix_expires_at: effectiveExpiresAt || null,
        pix_status: 'approved',
        confirmed_via: source,
        confirmed_at: nowIso,
        pix_events: updatedEvents,
      };

      let grantedExperiences: Array<{ id: number; title: string; type: string }> = [];
      let confirmedPaymentId: number | undefined = targetPayment?.id;

      if (sb) {
        const { data: rpcResult, error: rpcErr } = await sb.rpc('confirm_order_payment', {
          p_payload: {
            order_id: resolvedOrderId,
            payment_method: 'pix',
            installments: 1,
            amount: Number(order.total_amount),
            provider: 'rede',
            gateway_transaction_id: resolvedTid || null,
            gateway_response: mergedGatewayResponse,
          },
        });

        if (rpcErr || !rpcResult) {
          await logAuditEvent(sb, {
            actor: { id: order.user_id, name: 'Rede PIX Reconciliation', email: 'webhook@rede.local' },
            action: 'PIX_CONFIRMATION_DB_FAILED',
            entityType: 'order',
            entityId: resolvedOrderId,
            details: {
              source,
              tid: resolvedTid,
              error: rpcErr?.message || 'confirm_order_payment retornou vazio',
            },
          });
          return {
            ok: false,
            httpStatus: 502,
            code: 'PAYMENT_CONFIRMATION_FAILED',
            message: rpcErr?.message || 'Pagamento PIX liquidado na Rede, mas falhou ao atualizar o banco.',
            orderId: resolvedOrderId,
            paymentId: targetPayment?.id,
            reference: targetReference,
            orderStatus: order.status,
            paymentStatus: targetPayment?.status || 'pending',
            pixStatus: 'communication_error',
            tid: resolvedTid || undefined,
            txId: resolvedTxId,
            e2eId: resolvedE2eId,
            pixEvents: updatedEvents,
          };
        }

        confirmedPaymentId = rpcResult?.payment?.id || confirmedPaymentId;

        if (order.coupon_code) {
          try {
            const { data: couponRow } = await sb
              .from('coupons')
              .select('id, used_count')
              .eq('code', order.coupon_code)
              .maybeSingle();
            if (couponRow) {
              await sb
                .from('coupons')
                .update({ used_count: Number(couponRow.used_count || 0) + 1, updated_at: nowIso })
                .eq('id', couponRow.id);
            }
          } catch {
            // Não bloqueia liberação de acesso já pago
          }
        }

        const grants = Array.isArray(rpcResult?.access_grants) ? rpcResult.access_grants : [];
        const expIds = grants.map((g: any) => Number(g.experience_id)).filter(Boolean);
        if (expIds.length > 0) {
          const { data: exps } = await sb.from('experiences').select('id, title, type').in('id', expIds);
          grantedExperiences = grants.map((g: any) => {
            const exp = (exps || []).find((e: any) => Number(e.id) === Number(g.experience_id));
            return {
              id: Number(g.experience_id),
              title: exp?.title || `Experiência #${g.experience_id}`,
              type: exp?.type || 'journey',
            };
          });
        } else {
          grantedExperiences = await fetchGrantedExperiencesList();
        }
      } else {
        order.status = 'paid';
        order.updated_at = nowIso;
        if (targetPayment) {
          targetPayment.status = 'completed';
          targetPayment.paid_at = nowIso;
          targetPayment.gateway_transaction_id = resolvedTid || targetPayment.gateway_transaction_id;
          targetPayment.gateway_response = mergedGatewayResponse;
          confirmedPaymentId = targetPayment.id;
        } else {
          const newPay = {
            id: Date.now(),
            order_id: resolvedOrderId,
            provider: 'rede',
            payment_method: 'pix',
            installments: 1,
            status: 'completed',
            amount: Number(order.total_amount),
            gateway_transaction_id: resolvedTid || null,
            gateway_response: mergedGatewayResponse,
            paid_at: nowIso,
            created_at: nowIso,
          };
          order.payment = newPay;
          confirmedPaymentId = newPay.id;
        }
        const exps = params.getFallbackExperiences ? await params.getFallbackExperiences() : [];
        const grants = await grantAccessForPaidOrder(null, order);
        grantedExperiences = grants.map(g => {
          const exp = exps.find((e: any) => Number(e.id) === Number(g.experience_id));
          return {
            id: Number(g.experience_id),
            title: exp?.title || `Experiência #${g.experience_id}`,
            type: exp?.type || 'journey',
          };
        });
      }

      // Atualiza tentativa no Redis se houver
      try {
        const existingAttempt = await idempotencyService.getAttempt(
          resolvedOrderId,
          liveTx.environment
        );
        if (existingAttempt) {
          await idempotencyService.updateAttemptStatus({
            attempt: existingAttempt,
            status: 'approved',
            redeEnvironment: liveTx.environment,
            transactionId: resolvedTid || null,
            gatewayStatus: 'Approved',
            returnCode: liveTx.returnCode || '00',
            returnMessage: liveTx.returnMessage || 'PIX liquidado',
          });
        }
      } catch {
        // Atualização auxiliar de Redis não invalida confirmação persistida no banco
      }

      await logAuditEvent(sb, {
        actor: { id: order.user_id, name: 'Sistema PIX', email: 'webhook@rede.local' },
        action: 'PIX_PAYMENT_CONFIRMED',
        entityType: 'order',
        entityId: resolvedOrderId,
        details: {
          order_id: resolvedOrderId,
          payment_id: confirmedPaymentId || null,
          source,
          tid: resolvedTid || null,
          tx_id: resolvedTxId || null,
          e2e_id: resolvedE2eId || null,
          environment: liveTx.environment,
          total_amount: Number(order.total_amount),
          experiences_granted: grantedExperiences.map(e => e.id),
        },
      });

      return {
        ok: true,
        httpStatus: 200,
        message: isSandboxTransaction
          ? 'Pagamento PIX aprovado em ambiente Sandbox! Seus acessos já estão liberados.'
          : 'Pagamento PIX confirmado com sucesso! Seus acessos já estão liberados.',
        orderId: resolvedOrderId,
        paymentId: confirmedPaymentId,
        reference: targetReference,
        orderStatus: 'paid',
        paymentStatus: 'completed',
        pixStatus: 'approved',
        alreadyConfirmed: false,
        tid: resolvedTid || undefined,
        txId: resolvedTxId,
        e2eId: resolvedE2eId,
        returnCode: liveTx.returnCode || '00',
        returnMessage: liveTx.returnMessage || 'Pagamento PIX aprovado.',
        amount: Number(order.total_amount),
        pixQrCode: mergedGatewayResponse.pix_qr_code || undefined,
        pixQrCodeText: mergedGatewayResponse.pix_qr_code_text || undefined,
        pixExpiresAt: effectiveExpiresAt,
        gatewayEnvironment: liveTx.environment,
        isSandbox: isSandboxTransaction,
        financialMode,
        liveProductionSettlement,
        grantedExperiences,
        pixEvents: updatedEvents,
      };
    }

    // 6. PIX Expirado, Cancelado ou Negado -> marca tentativa pendente como failed (sem cancelar pedido para permitir nova tentativa)
    if (liveTx.status === 'Expired' || liveTx.status === 'Cancelled' || liveTx.status === 'Denied') {
      const terminalPixStatus: PixLifecycleStatus =
        liveTx.status === 'Expired'
          ? 'expired'
          : liveTx.status === 'Cancelled'
            ? 'cancelled'
            : 'denied';

      const failedGw = {
        ...existingGw,
        provider: 'rede',
        kind: 'pix',
        environment: liveTx.environment,
        isSandbox: isSandboxTransaction,
        is_sandbox: isSandboxTransaction,
        financialMode,
        financial_mode: financialMode,
        transactionId: resolvedTid || existingGw.transactionId || null,
        reference: targetReference,
        status: liveTx.status,
        returnCode: liveTx.returnCode || existingGw.returnCode || null,
        returnMessage:
          liveTx.returnMessage ||
          (terminalPixStatus === 'expired'
            ? 'QR Code PIX expirado.'
            : terminalPixStatus === 'cancelled'
              ? 'Cobrança PIX cancelada.'
              : 'Cobrança PIX recusada.'),
        pix_tx_id: resolvedTxId || null,
        pix_expires_at: effectiveExpiresAt || null,
        pix_status: terminalPixStatus,
        pix_events: updatedEvents,
      };

      if (targetPayment && targetPayment.status === 'pending') {
        if (sb) {
          await sb
            .from('payments')
            .update({
              status: 'failed',
              gateway_response: failedGw,
            })
            .eq('id', targetPayment.id);
        } else {
          targetPayment.status = 'failed';
          targetPayment.gateway_response = failedGw;
        }
      }

      try {
        const existingAttempt = await idempotencyService.getAttempt(
          resolvedOrderId,
          liveTx.environment
        );
        if (existingAttempt && existingAttempt.status !== 'approved') {
          await idempotencyService.updateAttemptStatus({
            attempt: existingAttempt,
            status: 'denied',
            redeEnvironment: liveTx.environment,
            transactionId: resolvedTid || null,
            gatewayStatus: liveTx.status,
            returnCode: liveTx.returnCode || null,
            returnMessage: failedGw.returnMessage,
          });
        }
      } catch {
        // Ignora erro auxiliar do Redis
      }

      await logAuditEvent(sb, {
        actor: { id: order.user_id, name: 'Sistema PIX', email: 'webhook@rede.local' },
        action:
          terminalPixStatus === 'expired'
            ? 'PIX_PAYMENT_EXPIRED'
            : terminalPixStatus === 'cancelled'
              ? 'PIX_PAYMENT_CANCELLED'
              : 'PIX_PAYMENT_DENIED',
        entityType: 'order',
        entityId: resolvedOrderId,
        details: {
          source,
          tid: resolvedTid || null,
          tx_id: resolvedTxId || null,
          return_code: liveTx.returnCode || null,
        },
      });

      return {
        ok: true,
        httpStatus: 200,
        message: failedGw.returnMessage,
        orderId: resolvedOrderId,
        paymentId: targetPayment?.id,
        reference: targetReference,
        orderStatus: order.status,
        paymentStatus: 'failed',
        pixStatus: terminalPixStatus,
        locallyExpired: terminalPixStatus === 'expired',
        tid: resolvedTid || undefined,
        txId: resolvedTxId,
        returnCode: liveTx.returnCode,
        returnMessage: failedGw.returnMessage,
        amount: Number(order.total_amount),
        pixExpiresAt: effectiveExpiresAt,
        gatewayEnvironment: liveTx.environment,
        isSandbox: isSandboxTransaction,
        financialMode,
        pixEvents: updatedEvents,
      };
    }

    // 7. Ainda Pendente na Rede -> registra evento de consulta/notificação e verifica expiração local
    const locallyExpired = Boolean(
      effectiveExpiresAt && Date.parse(effectiveExpiresAt) <= Date.now()
    );
    const updatedPendingGw = {
      ...existingGw,
      pix_tx_id: resolvedTxId || existingGw.pix_tx_id || null,
      pix_expires_at: effectiveExpiresAt || existingGw.pix_expires_at || null,
      pix_status: locallyExpired ? 'expired' : 'pending',
      pix_events: updatedEvents,
    };

    if (targetPayment && targetPayment.status === 'pending') {
      if (sb) {
        await sb
          .from('payments')
          .update({ gateway_response: updatedPendingGw })
          .eq('id', targetPayment.id);
      } else {
        targetPayment.gateway_response = updatedPendingGw;
      }
    }

    return {
      ok: true,
      httpStatus: 200,
      message: locallyExpired
        ? 'O prazo deste QR Code PIX expirou. Gere um novo QR Code para concluir o pagamento.'
        : 'Aguardando pagamento do PIX no aplicativo bancário.',
      orderId: resolvedOrderId,
      paymentId: targetPayment?.id,
      reference: targetReference,
      orderStatus: order.status,
      paymentStatus: targetPayment?.status || 'pending',
      pixStatus: locallyExpired ? 'expired' : 'pending',
      locallyExpired,
      tid: resolvedTid || undefined,
      txId: resolvedTxId,
      returnCode: liveTx.returnCode || existingGw.returnCode,
      returnMessage: liveTx.returnMessage || existingGw.returnMessage,
      amount: Number(order.total_amount),
      pixQrCode: existingGw.pix_qr_code || liveTx.pixQrCode,
      pixQrCodeText: existingGw.pix_qr_code_text || liveTx.pixQrCodeText,
      pixExpiresAt: effectiveExpiresAt,
      gatewayEnvironment: liveTx.environment,
      isSandbox: isSandboxTransaction,
      financialMode,
      pixEvents: updatedEvents,
    };
  } finally {
    if (lock) {
      await lock.release();
    }
  }
}
