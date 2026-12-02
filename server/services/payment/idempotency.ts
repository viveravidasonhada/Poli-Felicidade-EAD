/**
 * ==============================================================================
 * FASE 1.2 / 1.3 (CORREÇÃO C + AUDITORIA FINAL) — IDEMPOTÊNCIA DISTRIBUÍDA
 * ==============================================================================
 * Garante proteção contra cobrança dupla mesmo entre múltiplas instâncias Vercel,
 * cold starts, timeouts, quedas de função, pausas de event loop e expiração de lock:
 *
 * 1. Lock distribuído com propriedade exclusiva + heartbeat monitorado:
 *    - Aquisição atômica: SET pay:lock:order:{orderId} <ownerToken> NX PX <leaseMs>
 *    - Renovação periódica via Lua (verifica GET == ownerToken antes de PEXPIRE).
 *    - Monitoramento de falhas consecutivas de heartbeat e expiração local do lease
 *      (proteção contra pausa do event loop além do TTL).
 *    - Liberação segura via Lua (verifica GET == ownerToken antes de DEL).
 *
 * 2. Início atômico indivisível de `processing` via Lua (zero janela de corrida):
 *    - Em uma única operação indivisível no Redis:
 *        (a) confirma GET(lockKey) == ownerToken;
 *        (b) verifica que o registro da tentativa permite nova cobrança;
 *        (c) grava `status: "processing"`, `reference: "ORD-{orderId}"`, `attemptId`,
 *            `ownerToken` e `version` em pay:attempt:order:{orderId}.
 *
 * 3. Transições posteriores atômicas via Lua (impede instância antiga sobrescrever):
 *    - `updateAttemptStatus` verifica `attemptId` e `ownerToken` atomicamente no
 *      Redis e impede rebaixamento do estado terminal `approved`.
 *    - Atualizações de recuperação/conciliação (`evaluateBeforeCharge`) exigem posse
 *      verificada do lock atual (`LUA_RECOVER_ATTEMPT_WITH_LOCK`).
 *
 * 4. Protocolo estrito para resultado desconhecido (`processing` / `timeout_unknown`):
 *    - Nunca libera retry por um único código 78 imediato dentro da janela de
 *      propagação (`unknownRetryGraceMs`).
 *    - Nunca interpreta falha de comunicação, timeout ou resposta inconclusiva
 *      como transação inexistente.
 *    - Em dúvida, mantém bloqueio (HTTP 409) e encaminha para conciliação.
 *
 * 5. Fail-closed em produção / Vercel:
 *    - Em `REDE_ENVIRONMENT=production`, `VERCEL=1` ou `VERCEL_ENV=production|preview`,
 *      ausência ou indisponibilidade do Upstash Redis bloqueia com HTTP 503
 *      `IDEMPOTENCY_STORE_UNAVAILABLE` (zero fallback em memória).
 * ==============================================================================
 */

import crypto from 'node:crypto';
import { logAuditEvent } from '../audit.js';
import {
  buildOrderReference,
  type RedeEnvironment,
  type RedePaymentService,
} from './rede.js';
import {
  RECONCILIATION_ACTIONS,
  getPendingReconciliationForOrder,
} from './reconciliation.js';
import {
  IdempotencyStoreUnavailableError,
  InMemoryRedisExecutor,
  UpstashRedisRestClient,
  readUpstashEnvConfig,
  type RedisCommandExecutor,
} from './upstashRedis.js';

export type PaymentAttemptStatus =
  | 'processing'
  | 'approved'
  | 'denied'
  | 'timeout_unknown'
  | 'reconciliation_pending'
  | 'reversed'
  | 'failed_terminal';

export interface PaymentAttemptRecord {
  orderId: number;
  reference: string;
  attemptId: string;
  ownerToken: string;
  version: number;
  status: PaymentAttemptStatus;
  amount: number;
  transactionId?: string | null;
  gatewayStatus?: string | null;
  returnCode?: string | null;
  returnMessage?: string | null;
  startedAt: string;
  startedAtMs: number;
  updatedAt: string;
  updatedAtMs: number;
}

export interface LockHealthSnapshot {
  lost: boolean;
  leaseMs: number;
  leaseExpiresAtMs: number;
  lastRenewedAtMs: number;
  consecutiveRenewFailures: number;
  lastRenewError: string | null;
}

export interface DistributedLockHandle {
  readonly key: string;
  readonly ownerToken: string;
  isLost: () => boolean;
  hasLeaseExpiredLocally: () => boolean;
  getHealth: () => LockHealthSnapshot;
  markLost: (reason?: string) => void;
  verifyOwnership: () => Promise<boolean>;
  renewOnce: () => Promise<boolean>;
  stopHeartbeat: () => void;
  release: () => Promise<boolean>;
}

export interface BeginAttemptProcessingResult {
  ok: boolean;
  attempt?: PaymentAttemptRecord;
  reason?: 'lock_lost' | 'attempt_blocked' | 'attempt_conflict';
  blockingStatus?: string;
}

export interface AttemptTransitionResult {
  updated: boolean;
  reason: 'ok' | 'stale_attempt' | 'terminal_state_protected' | 'not_found' | 'invalid_payload';
  record: PaymentAttemptRecord;
}

export interface AttemptGateDecision {
  allowed: boolean;
  httpStatus?: number;
  code?:
    | 'ORDER_ALREADY_PAID'
    | 'PAYMENT_RECONCILIATION_REQUIRED'
    | 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED'
    | 'PAYMENT_IN_PROGRESS';
  error?: string;
  reference?: string;
  transactionId?: string;
  gatewayStatus?: string;
  attemptStatus?: PaymentAttemptStatus;
  retryAfterMs?: number;
  resolvedReason?: string;
  pollAttempts?: number;
  previousAttemptId?: string | null;
  previousAttemptVersion?: number;
}

export interface PaymentIdempotencyOptions {
  executor?: RedisCommandExecutor;
  fetchFn?: typeof fetch;
  envProvider?: () => NodeJS.ProcessEnv;
  leaseMs?: number;
  renewIntervalMs?: number;
  attemptTtlMs?: number;
  unknownRetryGraceMs?: number;
  maxLookupAttempts?: number;
  lookupIntervalMs?: number;
  redisTimeoutMs?: number;
  nowProvider?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
  onHeartbeatFailure?: (info: {
    orderId: number;
    ownerToken: string;
    consecutiveFailures: number;
    error: string;
  }) => void;
  onLockLost?: (info: { orderId: number; ownerToken: string; reason: string }) => void;
}

/**
 * Scripts Lua atômicos executados diretamente no Upstash Redis (compatíveis com cjson padrão).
 */
const LUA_OWNER_CHECKED_RENEW = `-- PF_LUA_RENEW
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[2]))
else
  return 0
end`;

const LUA_OWNER_CHECKED_RELEASE = `-- PF_LUA_RELEASE
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end`;

const LUA_BEGIN_ATTEMPT_PROCESSING = `-- PF_LUA_BEGIN_PROCESSING
local currentOwner = redis.call("GET", KEYS[1])
if currentOwner ~= ARGV[1] then
  return "LOCK_LOST"
end
local existing = redis.call("GET", KEYS[2])
if existing then
  local ok, parsed = pcall(cjson.decode, existing)
  if not ok or type(parsed) ~= "table" then
    return "ATTEMPT_CONFLICT:corrupted"
  end
  local st = tostring(parsed["status"] or "unknown")
  if st == "processing" or st == "approved" or st == "reconciliation_pending" or st == "timeout_unknown" then
    return "ATTEMPT_BLOCKED:" .. st
  end
  local existingId = tostring(parsed["attemptId"] or "")
  if ARGV[4] ~= existingId then
    return "ATTEMPT_CONFLICT:" .. st
  end
end
redis.call("SET", KEYS[2], ARGV[2], "PX", tonumber(ARGV[3]))
return "OK"`;

const LUA_TRANSITION_ATTEMPT_STATUS = `-- PF_LUA_TRANSITION_ATTEMPT
local okNext, nextParsed = pcall(cjson.decode, ARGV[3])
if not okNext or type(nextParsed) ~= "table" then
  return "INVALID_PAYLOAD"
end
local existing = redis.call("GET", KEYS[1])
if not existing then
  if ARGV[5] ~= "1" then
    return "ATTEMPT_NOT_FOUND"
  end
else
  local okPrev, prevParsed = pcall(cjson.decode, existing)
  if not okPrev or type(prevParsed) ~= "table" then
    return "STALE_ATTEMPT"
  end
  if tostring(prevParsed["attemptId"] or "") ~= ARGV[1] or tostring(prevParsed["ownerToken"] or "") ~= ARGV[2] then
    return "STALE_ATTEMPT"
  end
  local prevStatus = tostring(prevParsed["status"] or "")
  local nextStatus = tostring(nextParsed["status"] or "")
  if prevStatus == "approved" and nextStatus ~= "approved" and nextStatus ~= "reversed" then
    return "TERMINAL_STATE_PROTECTED"
  end
end
redis.call("SET", KEYS[1], ARGV[3], "PX", tonumber(ARGV[4]))
return "OK"`;

const LUA_RECOVER_ATTEMPT_WITH_LOCK = `-- PF_LUA_RECOVER_ATTEMPT
local currentOwner = redis.call("GET", KEYS[1])
if currentOwner ~= ARGV[1] then
  return "LOCK_LOST"
end
local existing = redis.call("GET", KEYS[2])
if existing then
  local okPrev, prevParsed = pcall(cjson.decode, existing)
  if not okPrev or type(prevParsed) ~= "table" then
    return "STALE_ATTEMPT"
  end
  if tostring(prevParsed["status"] or "") == "approved" then
    return "ATTEMPT_BLOCKED:approved"
  end
  if ARGV[2] ~= "" and tostring(prevParsed["attemptId"] or "") ~= ARGV[2] then
    return "STALE_ATTEMPT"
  end
end
redis.call("SET", KEYS[2], ARGV[3], "PX", tonumber(ARGV[4]))
return "OK"`;

const DEFAULT_LEASE_MS = 20_000; // 20s com renovação periódica ativa (heartbeat)
const DEFAULT_RENEW_INTERVAL_MS = 6_000; // Renova a cada 6s enquanto a execução for legítima
const DEFAULT_ATTEMPT_TTL_MS = 24 * 60 * 60 * 1000; // 24h de retenção de estado da tentativa
const DEFAULT_UNKNOWN_RETRY_GRACE_MS = 30_000; // Janela mínima de propagação/processamento na Rede
const DEFAULT_MAX_LOOKUP_ATTEMPTS = 3; // Consultas controladas antes de concluir inexistência
const DEFAULT_LOOKUP_INTERVAL_MS = 1_500; // Intervalo entre consultas controladas

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class PaymentIdempotencyService {
  private readonly injectedExecutor?: RedisCommandExecutor;
  private readonly fetchFn?: typeof fetch;
  private readonly envProvider: () => NodeJS.ProcessEnv;
  private readonly leaseMs: number;
  private readonly renewIntervalMs: number;
  private readonly attemptTtlMs: number;
  private readonly unknownRetryGraceMs: number;
  private readonly maxLookupAttempts: number;
  private readonly lookupIntervalMs: number;
  private readonly redisTimeoutMs?: number;
  private readonly nowProvider: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly onHeartbeatFailure?: PaymentIdempotencyOptions['onHeartbeatFailure'];
  private readonly onLockLost?: PaymentIdempotencyOptions['onLockLost'];

  private localDevExecutor: InMemoryRedisExecutor | null = null;
  private cachedUpstashClient: { cacheKey: string; client: UpstashRedisRestClient } | null = null;

  constructor(options: PaymentIdempotencyOptions = {}) {
    this.injectedExecutor = options.executor;
    this.fetchFn = options.fetchFn;
    this.envProvider = options.envProvider || (() => process.env);
    this.leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    this.renewIntervalMs = options.renewIntervalMs ?? DEFAULT_RENEW_INTERVAL_MS;
    this.attemptTtlMs = options.attemptTtlMs ?? DEFAULT_ATTEMPT_TTL_MS;
    this.unknownRetryGraceMs = options.unknownRetryGraceMs ?? DEFAULT_UNKNOWN_RETRY_GRACE_MS;
    this.maxLookupAttempts = Math.max(1, options.maxLookupAttempts ?? DEFAULT_MAX_LOOKUP_ATTEMPTS);
    this.lookupIntervalMs = Math.max(0, options.lookupIntervalMs ?? DEFAULT_LOOKUP_INTERVAL_MS);
    this.redisTimeoutMs = options.redisTimeoutMs;
    this.nowProvider = options.nowProvider || (() => Date.now());
    this.sleepFn = options.sleepFn || defaultSleep;
    this.onHeartbeatFailure = options.onHeartbeatFailure;
    this.onLockLost = options.onLockLost;
  }

  public static lockKey(orderId: number): string {
    return `pay:lock:order:${orderId}`;
  }

  public static attemptKey(orderId: number): string {
    return `pay:attempt:order:${orderId}`;
  }

  /**
   * Exige Upstash Redis distribuído (fail-closed -> HTTP 503, zero fallback em memória)
   * sempre que:
   *  - REDE_ENVIRONMENT === 'production', OU
   *  - deploy rodando na Vercel (VERCEL === '1' ou VERCEL_ENV === 'production' | 'preview'),
   *    mesmo quando REDE_ENVIRONMENT === 'sandbox' durante homologação!
   */
  public isStrictDistributedRequired(redeEnvironment: RedeEnvironment): boolean {
    const env = this.envProvider();
    const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
    return (
      redeEnvironment === 'production' ||
      env.VERCEL === '1' ||
      vercelEnv === 'production' ||
      vercelEnv === 'preview'
    );
  }

  /**
   * Resolve o executor Redis:
   *  - Se injetado (testes multi-instância / DI), utiliza o executor fornecido.
   *  - Se UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN existirem, usa Upstash REST.
   *  - Em produção / Vercel sem credenciais: FAIL-CLOSED (IdempotencyStoreUnavailableError -> HTTP 503).
   *  - Em desenvolvimento local fora da Vercel/produção: executor em memória apenas para dev.
   */
  public resolveExecutor(redeEnvironment: RedeEnvironment): RedisCommandExecutor {
    if (this.injectedExecutor) {
      return this.injectedExecutor;
    }

    const env = this.envProvider();
    const { url, token, summary } = readUpstashEnvConfig(env);

    if (summary.configured) {
      const cacheKey = `${url}::${token.length}`;
      if (!this.cachedUpstashClient || this.cachedUpstashClient.cacheKey !== cacheKey) {
        this.cachedUpstashClient = {
          cacheKey,
          client: new UpstashRedisRestClient({
            url,
            token,
            fetchFn: this.fetchFn,
            timeoutMs: this.redisTimeoutMs,
          }),
        };
      }
      return this.cachedUpstashClient.client;
    }

    if (this.isStrictDistributedRequired(redeEnvironment)) {
      throw new IdempotencyStoreUnavailableError(
        'Upstash Redis não configurado (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) para ambiente de produção/Vercel. Pagamento bloqueado por segurança.'
      );
    }

    if (!this.localDevExecutor) {
      this.localDevExecutor = new InMemoryRedisExecutor({ nowProvider: this.nowProvider });
    }
    return this.localDevExecutor;
  }

  /**
   * Adquire lock distribuído atomicamente (SET NX PX) com identificador exclusivo
   * e inicia heartbeat periódico com monitoramento de falhas e pausa de event loop.
   */
  public async acquireOrderLock(
    orderId: number,
    redeEnvironment: RedeEnvironment
  ): Promise<DistributedLockHandle | null> {
    const executor = this.resolveExecutor(redeEnvironment);
    const key = PaymentIdempotencyService.lockKey(orderId);
    const ownerToken = crypto.randomUUID();
    const acquiredAtMs = this.nowProvider();

    const acquired = await executor.execute<string | null>([
      'SET',
      key,
      ownerToken,
      'NX',
      'PX',
      this.leaseMs,
    ]);

    if (acquired !== 'OK') {
      return null;
    }

    let lost = false;
    let renewInFlight = false;
    let lastRenewedAtMs = acquiredAtMs;
    let leaseExpiresAtMs = acquiredAtMs + this.leaseMs;
    let consecutiveRenewFailures = 0;
    let lastRenewError: string | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const stopHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const markLost = (reason = 'ownership_lost') => {
      if (lost) return;
      lost = true;
      stopHeartbeat();
      this.onLockLost?.({ orderId, ownerToken, reason });
    };

    const hasLeaseExpiredLocally = (): boolean => {
      return this.nowProvider() >= leaseExpiresAtMs;
    };

    const renewOnce = async (): Promise<boolean> => {
      if (lost || renewInFlight) return false;

      // Proteção contra pausa do event loop além do TTL:
      // se o relógio local já ultrapassou a validade do lease antes de renovar,
      // consideramos a posse perdida imediatamente.
      if (hasLeaseExpiredLocally()) {
        markLost('lease_expired_event_loop_pause');
        return false;
      }

      renewInFlight = true;
      try {
        const renewStartMs = this.nowProvider();
        const res = await executor.execute<number>([
          'EVAL',
          LUA_OWNER_CHECKED_RENEW,
          1,
          key,
          ownerToken,
          this.leaseMs,
        ]);
        if (Number(res) !== 1) {
          markLost('ownership_lost_in_redis');
          return false;
        }
        lastRenewedAtMs = renewStartMs;
        leaseExpiresAtMs = renewStartMs + this.leaseMs;
        consecutiveRenewFailures = 0;
        lastRenewError = null;
        return true;
      } catch (err: any) {
        consecutiveRenewFailures++;
        lastRenewError = err?.message || 'falha no heartbeat do lock';
        this.onHeartbeatFailure?.({
          orderId,
          ownerToken,
          consecutiveFailures: consecutiveRenewFailures,
          error: lastRenewError,
        });
        if (hasLeaseExpiredLocally()) {
          markLost('heartbeat_failed_until_expiry');
        }
        return false;
      } finally {
        renewInFlight = false;
      }
    };

    if (this.renewIntervalMs > 0 && this.renewIntervalMs < this.leaseMs) {
      heartbeatTimer = setInterval(() => {
        void renewOnce();
      }, this.renewIntervalMs);
      if (typeof (heartbeatTimer as any)?.unref === 'function') {
        (heartbeatTimer as any).unref();
      }
    }

    const verifyOwnership = async (): Promise<boolean> => {
      if (lost) return false;
      if (hasLeaseExpiredLocally()) {
        markLost('lease_expired_event_loop_pause');
        return false;
      }
      const current = await executor.execute<string | null>(['GET', key]);
      if (current !== ownerToken) {
        markLost('ownership_mismatch_in_redis');
        return false;
      }
      return true;
    };

    const release = async (): Promise<boolean> => {
      stopHeartbeat();
      try {
        const deleted = await executor.execute<number>([
          'EVAL',
          LUA_OWNER_CHECKED_RELEASE,
          1,
          key,
          ownerToken,
        ]);
        return Number(deleted) === 1;
      } catch {
        return false;
      }
    };

    return {
      key,
      ownerToken,
      isLost: () => lost,
      hasLeaseExpiredLocally,
      getHealth: () => ({
        lost,
        leaseMs: this.leaseMs,
        leaseExpiresAtMs,
        lastRenewedAtMs,
        consecutiveRenewFailures,
        lastRenewError,
      }),
      markLost,
      verifyOwnership,
      renewOnce,
      stopHeartbeat,
      release,
    };
  }

  public async getAttempt(
    orderId: number,
    redeEnvironment: RedeEnvironment
  ): Promise<PaymentAttemptRecord | null> {
    const executor = this.resolveExecutor(redeEnvironment);
    const raw = await executor.execute<string | null>([
      'GET',
      PaymentIdempotencyService.attemptKey(orderId),
    ]);
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as PaymentAttemptRecord) : null;
    } catch {
      return null;
    }
  }

  /**
   * OPERAÇÃO ATÔMICA INDIVISÍVEL (Lua):
   * 1. Confirma localmente que o lock não expirou por pausa do event loop.
   * 2. No Redis, em script Lua único:
   *    - Confirma GET(lockKey) == lock.ownerToken;
   *    - Verifica que a tentativa atual permite nova cobrança (não está em
   *      processing/approved/reconciliation_pending/timeout_unknown e não sofreu
   *      conflito concorrente com outro attemptId);
   *    - Grava `status: "processing"` e `reference: "ORD-{orderId}"` com TTL 24h.
   * Elimina totalmente a janela de corrida entre verificação de lock e gravação.
   */
  public async beginAttemptProcessingAtomically(params: {
    orderId: number;
    amount: number;
    lock: DistributedLockHandle;
    redeEnvironment: RedeEnvironment;
    expectedPrevAttemptId?: string | null;
    previousVersion?: number;
  }): Promise<BeginAttemptProcessingResult> {
    if (params.lock.isLost() || params.lock.hasLeaseExpiredLocally()) {
      params.lock.markLost('lease_expired_before_atomic_begin');
      return { ok: false, reason: 'lock_lost' };
    }

    const executor = this.resolveExecutor(params.redeEnvironment);
    const lockKey = PaymentIdempotencyService.lockKey(params.orderId);
    const attemptKey = PaymentIdempotencyService.attemptKey(params.orderId);
    const nowMs = this.nowProvider();
    const nowIso = new Date(nowMs).toISOString();

    const record: PaymentAttemptRecord = {
      orderId: params.orderId,
      reference: buildOrderReference(params.orderId),
      attemptId: crypto.randomUUID(),
      ownerToken: params.lock.ownerToken,
      version: Math.max(1, Number(params.previousVersion || 0) + 1),
      status: 'processing',
      amount: params.amount,
      startedAt: nowIso,
      startedAtMs: nowMs,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };

    const result = await executor.execute<string>([
      'EVAL',
      LUA_BEGIN_ATTEMPT_PROCESSING,
      2,
      lockKey,
      attemptKey,
      params.lock.ownerToken,
      JSON.stringify(record),
      this.attemptTtlMs,
      params.expectedPrevAttemptId || '',
    ]);

    if (result === 'OK') {
      return { ok: true, attempt: record };
    }

    if (result === 'LOCK_LOST') {
      params.lock.markLost('lock_lost_at_atomic_begin');
      return { ok: false, reason: 'lock_lost' };
    }

    if (typeof result === 'string' && result.startsWith('ATTEMPT_BLOCKED:')) {
      return {
        ok: false,
        reason: 'attempt_blocked',
        blockingStatus: result.slice('ATTEMPT_BLOCKED:'.length),
      };
    }

    const conflictStatus =
      typeof result === 'string' && result.startsWith('ATTEMPT_CONFLICT:')
        ? result.slice('ATTEMPT_CONFLICT:'.length)
        : 'unknown';

    return {
      ok: false,
      reason: 'attempt_conflict',
      blockingStatus: conflictStatus,
    };
  }

  /**
   * Transição atômica de estado da tentativa via Lua:
   * verifica `attemptId` e `ownerToken`, impedindo que uma instância antiga
   * ou atrasada sobrescreva uma tentativa mais recente ou rebaixe `approved`.
   */
  public async updateAttemptStatus(params: {
    attempt: PaymentAttemptRecord;
    status: PaymentAttemptStatus;
    redeEnvironment: RedeEnvironment;
    transactionId?: string | null;
    gatewayStatus?: string | null;
    returnCode?: string | null;
    returnMessage?: string | null;
  }): Promise<AttemptTransitionResult> {
    const executor = this.resolveExecutor(params.redeEnvironment);
    const nowMs = this.nowProvider();
    const updated: PaymentAttemptRecord = {
      ...params.attempt,
      status: params.status,
      transactionId:
        params.transactionId !== undefined ? params.transactionId : params.attempt.transactionId,
      gatewayStatus:
        params.gatewayStatus !== undefined ? params.gatewayStatus : params.attempt.gatewayStatus,
      returnCode: params.returnCode !== undefined ? params.returnCode : params.attempt.returnCode,
      returnMessage:
        params.returnMessage !== undefined ? params.returnMessage : params.attempt.returnMessage,
      updatedAt: new Date(nowMs).toISOString(),
      updatedAtMs: nowMs,
    };

    const res = await executor.execute<string>([
      'EVAL',
      LUA_TRANSITION_ATTEMPT_STATUS,
      1,
      PaymentIdempotencyService.attemptKey(updated.orderId),
      params.attempt.attemptId,
      params.attempt.ownerToken,
      JSON.stringify(updated),
      this.attemptTtlMs,
      '0',
    ]);

    if (res === 'OK') {
      return { updated: true, reason: 'ok', record: updated };
    }
    if (res === 'TERMINAL_STATE_PROTECTED') {
      return { updated: false, reason: 'terminal_state_protected', record: params.attempt };
    }
    if (res === 'ATTEMPT_NOT_FOUND') {
      return { updated: false, reason: 'not_found', record: params.attempt };
    }
    if (res === 'INVALID_PAYLOAD') {
      return { updated: false, reason: 'invalid_payload', record: params.attempt };
    }
    return { updated: false, reason: 'stale_attempt', record: params.attempt };
  }

  /**
   * Atualiza o registro de uma tentativa anterior durante recuperação/conciliação
   * sob posse verificada do lock da instância atual (Lua atômico).
   */
  private async recoverAttemptUnderLock(params: {
    lock: DistributedLockHandle;
    attempt: PaymentAttemptRecord;
    expectedAttemptId: string;
    status: PaymentAttemptStatus;
    redeEnvironment: RedeEnvironment;
    transactionId?: string | null;
    gatewayStatus?: string | null;
    returnCode?: string | null;
    returnMessage?: string | null;
  }): Promise<{ ok: boolean; reason: string; record: PaymentAttemptRecord }> {
    if (params.lock.isLost() || params.lock.hasLeaseExpiredLocally()) {
      params.lock.markLost('lease_expired_during_recovery');
      return { ok: false, reason: 'LOCK_LOST', record: params.attempt };
    }

    const executor = this.resolveExecutor(params.redeEnvironment);
    const nowMs = this.nowProvider();
    const updated: PaymentAttemptRecord = {
      ...params.attempt,
      status: params.status,
      transactionId:
        params.transactionId !== undefined ? params.transactionId : params.attempt.transactionId,
      gatewayStatus:
        params.gatewayStatus !== undefined ? params.gatewayStatus : params.attempt.gatewayStatus,
      returnCode: params.returnCode !== undefined ? params.returnCode : params.attempt.returnCode,
      returnMessage:
        params.returnMessage !== undefined ? params.returnMessage : params.attempt.returnMessage,
      updatedAt: new Date(nowMs).toISOString(),
      updatedAtMs: nowMs,
    };

    const res = await executor.execute<string>([
      'EVAL',
      LUA_RECOVER_ATTEMPT_WITH_LOCK,
      2,
      PaymentIdempotencyService.lockKey(updated.orderId),
      PaymentIdempotencyService.attemptKey(updated.orderId),
      params.lock.ownerToken,
      params.expectedAttemptId,
      JSON.stringify(updated),
      this.attemptTtlMs,
    ]);

    if (res === 'LOCK_LOST') {
      params.lock.markLost('lock_lost_during_recovery');
    }

    return { ok: res === 'OK', reason: String(res), record: updated };
  }

  /**
   * Compatibilidade controlada para testes/diagnóstico que precisam semear um estado
   * inicial sob posse de lock legítimo.
   */
  public async markAttemptProcessing(params: {
    orderId: number;
    amount: number;
    lock: DistributedLockHandle;
    redeEnvironment: RedeEnvironment;
    expectedPrevAttemptId?: string | null;
    previousVersion?: number;
  }): Promise<PaymentAttemptRecord> {
    const res = await this.beginAttemptProcessingAtomically(params);
    if (!res.ok || !res.attempt) {
      throw new Error(
        `Não foi possível iniciar tentativa processing atomicamente (${res.reason || 'erro'}).`
      );
    }
    return res.attempt;
  }

  /**
   * Porta de proteção distribuída executada com o lock adquirido ANTES de iniciar
   * atomicamente uma nova cobrança na Rede.
   */
  public async evaluateBeforeCharge(params: {
    orderId: number;
    amount: number;
    lock: DistributedLockHandle;
    redeService: RedePaymentService;
    sb: any;
    actor?: { id: number; name: string; email: string } | null;
  }): Promise<AttemptGateDecision> {
    if (params.lock.isLost() || params.lock.hasLeaseExpiredLocally()) {
      params.lock.markLost('lease_expired_before_gate');
      return {
        allowed: false,
        httpStatus: 409,
        code: 'PAYMENT_IN_PROGRESS',
        error: 'Lock de execução expirado antes da verificação do pedido. Tente novamente.',
        reference: buildOrderReference(params.orderId),
      };
    }

    const redeEnv = params.redeService.getConfigSummary().environment;
    const reference = buildOrderReference(params.orderId);
    const attempt = await this.getAttempt(params.orderId, redeEnv);
    const auditPending = await getPendingReconciliationForOrder(params.sb, params.orderId);

    // 1. Tentativa já aprovada no Redis
    if (attempt?.status === 'approved') {
      return {
        allowed: false,
        httpStatus: 409,
        code: 'ORDER_ALREADY_PAID',
        error: 'Este pedido já possui pagamento aprovado registrado.',
        reference,
        transactionId: attempt.transactionId || undefined,
        attemptStatus: 'approved',
      };
    }

    // 2. Conciliação pendente (ex.: falha de RPC + falha de reversão ou estorno 360)
    if (attempt?.status === 'reconciliation_pending') {
      return {
        allowed: false,
        httpStatus: 409,
        code: 'PAYMENT_RECONCILIATION_REQUIRED',
        error:
          'Este pedido possui uma transação pendente de conciliação/reversão na Rede. Nova cobrança bloqueada para evitar duplicidade.',
        reference,
        transactionId: attempt.transactionId || undefined,
        gatewayStatus: attempt.gatewayStatus || undefined,
        attemptStatus: 'reconciliation_pending',
      };
    }

    // 2b. Pendência pós-aprovação registrada em audit_logs (mesmo após TTL do Redis expirar)
    if (
      auditPending &&
      auditPending.status !== 'gateway_timeout_pending'
    ) {
      if (auditPending.transaction_id) {
        const txCheck = await params.redeService.getTransaction(auditPending.transaction_id);
        if (
          txCheck.success &&
          (txCheck.status === 'Refunded' || txCheck.status === 'Cancelled' || txCheck.status === 'Denied')
        ) {
          await logAuditEvent(params.sb, {
            actor: params.actor || null,
            action: RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
            entityType: 'order',
            entityId: params.orderId,
            details: {
              order_id: params.orderId,
              reference,
              transaction_id: auditPending.transaction_id,
              gateway_status: txCheck.status,
              resolution: `audit_tid_verified_${txCheck.status.toLowerCase()}`,
              requires_manual_action: false,
            },
          });
          return {
            allowed: true,
            reference,
            previousAttemptId: attempt?.attemptId || null,
            previousAttemptVersion: attempt?.version || 0,
            resolvedReason: `audit_tid_verified_${txCheck.status.toLowerCase()}`,
          };
        }
      }

      return {
        allowed: false,
        httpStatus: 409,
        code: 'PAYMENT_RECONCILIATION_REQUIRED',
        error:
          'Existe uma pendência de conciliação pós-aprovação para este pedido. Nova cobrança bloqueada até resolução.',
        reference,
        transactionId: auditPending.transaction_id || undefined,
        attemptStatus: 'reconciliation_pending',
      };
    }

    // 3. Estado `reversed`: confirmar na Rede que não permanece Approved/Pending antes de aceitar nova tentativa
    if (attempt?.status === 'reversed') {
      const lookup = await params.redeService.getTransactionByReference(reference);
      if (lookup.found && lookup.transaction) {
        const gwStatus = lookup.transaction.status;
        if (gwStatus === 'Approved' || gwStatus === 'Pending') {
          await this.recoverAttemptUnderLock({
            lock: params.lock,
            attempt,
            expectedAttemptId: attempt.attemptId,
            status: 'reconciliation_pending',
            redeEnvironment: redeEnv,
            transactionId: lookup.transaction.transactionId || attempt.transactionId,
            gatewayStatus: gwStatus,
            returnMessage: 'Transação ainda consta como ativa na Rede após registro de estorno.',
          });
          return {
            allowed: false,
            httpStatus: 409,
            code: 'PAYMENT_RECONCILIATION_REQUIRED',
            error:
              'A transação anterior ainda consta como ativa na Rede após o estorno. Nova cobrança bloqueada até confirmação da reversão.',
            reference,
            transactionId: lookup.transaction.transactionId || undefined,
            gatewayStatus: gwStatus,
            attemptStatus: 'reconciliation_pending',
          };
        }
        if (gwStatus === 'Refunded' || gwStatus === 'Cancelled' || gwStatus === 'Denied') {
          return {
            allowed: true,
            reference,
            previousAttemptId: attempt.attemptId,
            previousAttemptVersion: attempt.version || 1,
            resolvedReason: `reversed_verified_${gwStatus.toLowerCase()}`,
          };
        }
      }

      if (lookup.notFound) {
        return {
          allowed: true,
          reference,
          previousAttemptId: attempt.attemptId,
          previousAttemptVersion: attempt.version || 1,
          resolvedReason: 'reversed_verified_not_found',
        };
      }

      return {
        allowed: false,
        httpStatus: 409,
        code: 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED',
        error:
          'Não foi possível confirmar o estorno da transação anterior na Rede. Nova cobrança bloqueada por segurança.',
        reference,
        attemptStatus: 'reversed',
      };
    }

    // 4. Resultado desconhecido: `processing` (ex.: queda/expiração de lock), `timeout_unknown` ou pendência em audit_logs
    const hasUnknownState =
      attempt?.status === 'processing' ||
      attempt?.status === 'timeout_unknown' ||
      Boolean(auditPending);

    // 5. Qualquer nova tentativa após `denied` ou `failed_terminal` também consulta
    //    obrigatoriamente a Rede pela referência determinística ORD-{orderId} antes de cobrar.
    if (!hasUnknownState && (attempt?.status === 'denied' || attempt?.status === 'failed_terminal')) {
      const lookup = await params.redeService.getTransactionByReference(reference);
      if (lookup.found && lookup.transaction) {
        const gwStatus = lookup.transaction.status;
        if (gwStatus === 'Approved' || gwStatus === 'Pending') {
          await this.recoverAttemptUnderLock({
            lock: params.lock,
            attempt,
            expectedAttemptId: attempt.attemptId,
            status: 'reconciliation_pending',
            redeEnvironment: redeEnv,
            transactionId: lookup.transaction.transactionId || attempt.transactionId,
            gatewayStatus: gwStatus,
            returnCode: lookup.returnCode || null,
            returnMessage:
              lookup.returnMessage ||
              'Transação localizada como ativa na Rede ao verificar referência antes de nova tentativa.',
          });
          return {
            allowed: false,
            httpStatus: 409,
            code: 'PAYMENT_RECONCILIATION_REQUIRED',
            error:
              'Já existe uma transação ativa na Rede para este pedido. Nova cobrança bloqueada para evitar duplicidade.',
            reference,
            transactionId: lookup.transaction.transactionId || undefined,
            gatewayStatus: gwStatus,
            attemptStatus: 'reconciliation_pending',
          };
        }

        if (gwStatus === 'Denied' || gwStatus === 'Cancelled' || gwStatus === 'Refunded') {
          return {
            allowed: true,
            reference,
            transactionId: lookup.transaction.transactionId || undefined,
            gatewayStatus: gwStatus,
            previousAttemptId: attempt.attemptId,
            previousAttemptVersion: attempt.version || 1,
            resolvedReason: `retry_verified_${gwStatus.toLowerCase()}`,
          };
        }
      }

      if (lookup.notFound) {
        return {
          allowed: true,
          reference,
          previousAttemptId: attempt.attemptId,
          previousAttemptVersion: attempt.version || 1,
          resolvedReason: 'retry_verified_not_found',
        };
      }

      return {
        allowed: false,
        httpStatus: 409,
        code: 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED',
        error:
          'Não foi possível verificar o estado da tentativa anterior na Rede antes da nova cobrança. Nova tentativa bloqueada por segurança.',
        reference,
        attemptStatus: attempt.status,
      };
    }

    if (!hasUnknownState) {
      return {
        allowed: true,
        reference,
        previousAttemptId: attempt?.attemptId || null,
        previousAttemptVersion: attempt?.version || 0,
      };
    }

    const expectedAttemptId = attempt?.attemptId || '';
    const baseAttempt: PaymentAttemptRecord = attempt || {
      orderId: params.orderId,
      reference,
      attemptId: crypto.randomUUID(),
      ownerToken: params.lock.ownerToken,
      version: 1,
      status: 'timeout_unknown',
      amount: params.amount,
      transactionId: auditPending?.transaction_id || null,
      startedAt: auditPending?.last_event_at || new Date(this.nowProvider()).toISOString(),
      startedAtMs: auditPending?.last_event_at
        ? Date.parse(auditPending.last_event_at) || this.nowProvider()
        : this.nowProvider(),
      updatedAt: new Date(this.nowProvider()).toISOString(),
      updatedAtMs: this.nowProvider(),
    };

    return this.verifyUnknownAttemptWithPolling({
      lock: params.lock,
      attempt: baseAttempt,
      expectedAttemptId,
      redeService: params.redeService,
      redeEnvironment: redeEnv,
      sb: params.sb,
      actor: params.actor,
    });
  }

  private async verifyUnknownAttemptWithPolling(params: {
    lock: DistributedLockHandle;
    attempt: PaymentAttemptRecord;
    expectedAttemptId: string;
    redeService: RedePaymentService;
    redeEnvironment: RedeEnvironment;
    sb: any;
    actor?: { id: number; name: string; email: string } | null;
  }): Promise<AttemptGateDecision> {
    const { lock, attempt, expectedAttemptId, redeService, redeEnvironment, sb, actor } = params;
    const reference = attempt.reference || buildOrderReference(attempt.orderId);

    let consecutiveNotFoundCount = 0;

    for (let poll = 1; poll <= this.maxLookupAttempts; poll++) {
      if (lock.isLost() || lock.hasLeaseExpiredLocally()) {
        lock.markLost('lease_expired_during_polling');
        return {
          allowed: false,
          httpStatus: 409,
          code: 'PAYMENT_IN_PROGRESS',
          error: 'Lock de execução expirado durante verificação da tentativa anterior. Tente novamente.',
          reference,
        };
      }

      const lookup = await redeService.getTransactionByReference(reference);

      // Transação encontrada na Rede
      if (lookup.found && lookup.transaction) {
        const gwStatus = lookup.transaction.status;

        if (gwStatus === 'Approved' || gwStatus === 'Pending') {
          await this.recoverAttemptUnderLock({
            lock,
            attempt,
            expectedAttemptId,
            status: 'reconciliation_pending',
            redeEnvironment,
            transactionId: lookup.transaction.transactionId || null,
            gatewayStatus: gwStatus,
            returnCode: lookup.returnCode || null,
            returnMessage:
              lookup.returnMessage || 'Transação localizada na Rede aguardando conciliação.',
          });

          return {
            allowed: false,
            httpStatus: 409,
            code: 'PAYMENT_RECONCILIATION_REQUIRED',
            error:
              'Já existe uma transação registrada na Rede para este pedido aguardando conciliação. Nova cobrança bloqueada para evitar duplicidade.',
            reference,
            transactionId: lookup.transaction.transactionId || undefined,
            gatewayStatus: gwStatus,
            attemptStatus: 'reconciliation_pending',
            pollAttempts: poll,
          };
        }

        if (gwStatus === 'Denied' || gwStatus === 'Cancelled' || gwStatus === 'Refunded') {
          const nextStatus: PaymentAttemptStatus = gwStatus === 'Denied' ? 'denied' : 'reversed';
          const recovered = await this.recoverAttemptUnderLock({
            lock,
            attempt,
            expectedAttemptId,
            status: nextStatus,
            redeEnvironment,
            transactionId: lookup.transaction.transactionId || null,
            gatewayStatus: gwStatus,
            returnCode: lookup.returnCode || null,
            returnMessage: lookup.returnMessage || null,
          });
          if (!recovered.ok) {
            return {
              allowed: false,
              httpStatus: 409,
              code:
                recovered.reason === 'ATTEMPT_BLOCKED:approved'
                  ? 'ORDER_ALREADY_PAID'
                  : 'PAYMENT_IN_PROGRESS',
              error: 'O estado da tentativa foi alterado concorrentemente. Nova cobrança bloqueada.',
              reference,
            };
          }

          await logAuditEvent(sb, {
            actor: actor || null,
            action: RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
            entityType: 'order',
            entityId: attempt.orderId,
            details: {
              order_id: attempt.orderId,
              reference,
              transaction_id: lookup.transaction.transactionId || null,
              gateway_status: gwStatus,
              resolution: `gateway_status_${gwStatus.toLowerCase()}`,
              poll_attempts: poll,
              requires_manual_action: false,
            },
          });

          return {
            allowed: true,
            reference,
            transactionId: lookup.transaction.transactionId || undefined,
            gatewayStatus: gwStatus,
            resolvedReason: `gateway_status_${gwStatus.toLowerCase()}`,
            pollAttempts: poll,
            previousAttemptId: recovered.record.attemptId,
            previousAttemptVersion: recovered.record.version || 1,
          };
        }
      }

      // Falha de comunicação, timeout ou resposta inconclusiva -> NUNCA tratar como inexistente
      if (!lookup.notFound) {
        await this.recoverAttemptUnderLock({
          lock,
          attempt,
          expectedAttemptId,
          status: 'timeout_unknown',
          redeEnvironment,
          returnCode: lookup.returnCode || null,
          returnMessage: lookup.returnMessage || 'Consulta inconclusiva na Rede.',
        });

        return {
          allowed: false,
          httpStatus: 409,
          code: 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED',
          error:
            'Não foi possível confirmar o status da tentativa anterior na Rede. Nova cobrança bloqueada até confirmação inequívoca para evitar cobrança duplicada.',
          reference,
          attemptStatus: 'timeout_unknown',
          pollAttempts: poll,
        };
      }

      consecutiveNotFoundCount++;

      // Se ainda há consultas previstas no protocolo, aguarda intervalo controlado
      if (poll < this.maxLookupAttempts) {
        await this.sleepFn(this.lookupIntervalMs);
      }
    }

    // Todas as consultas controladas retornaram 78/404, mas verificamos também
    // se a janela mínima de propagação/processamento já decorreu.
    const elapsedMs = this.nowProvider() - attempt.startedAtMs;
    if (elapsedMs < this.unknownRetryGraceMs) {
      const retryAfterMs = Math.max(1, this.unknownRetryGraceMs - elapsedMs);
      await this.recoverAttemptUnderLock({
        lock,
        attempt,
        expectedAttemptId,
        status: 'timeout_unknown',
        redeEnvironment,
        returnCode: '78',
        returnMessage:
          'Tentativa anterior ainda dentro da janela de propagação da Rede; nova cobrança bloqueada preventivamente.',
      });

      return {
        allowed: false,
        httpStatus: 409,
        code: 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED',
        error:
          'A tentativa anterior ainda está na janela de confirmação da operadora. Aguarde alguns instantes antes de tentar novamente para evitar cobrança duplicada.',
        reference,
        attemptStatus: 'timeout_unknown',
        retryAfterMs,
        pollAttempts: consecutiveNotFoundCount,
      };
    }

    // Somente após janela de propagação + múltiplas consultas 78 consecutivas
    const recovered = await this.recoverAttemptUnderLock({
      lock,
      attempt,
      expectedAttemptId,
      status: 'failed_terminal',
      redeEnvironment,
      returnCode: '78',
      returnMessage:
        'Confirmada inexistência na Rede após janela de propagação e consultas controladas.',
    });

    if (!recovered.ok) {
      return {
        allowed: false,
        httpStatus: 409,
        code:
          recovered.reason === 'ATTEMPT_BLOCKED:approved'
            ? 'ORDER_ALREADY_PAID'
            : 'PAYMENT_IN_PROGRESS',
        error: 'Conflito concorrente ao concluir verificação da tentativa anterior. Tente novamente.',
        reference,
      };
    }

    await logAuditEvent(sb, {
      actor: actor || null,
      action: RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED,
      entityType: 'order',
      entityId: attempt.orderId,
      details: {
        order_id: attempt.orderId,
        reference,
        resolution: 'confirmed_not_found_after_polling_and_grace',
        return_code: '78',
        poll_attempts: consecutiveNotFoundCount,
        elapsed_ms: elapsedMs,
        requires_manual_action: false,
      },
    });

    return {
      allowed: true,
      reference,
      resolvedReason: 'confirmed_not_found_after_polling_and_grace',
      pollAttempts: consecutiveNotFoundCount,
      previousAttemptId: recovered.record.attemptId,
      previousAttemptVersion: recovered.record.version || 1,
    };
  }

  /**
   * Diagnóstico temporário e seguro da infraestrutura real do Upstash Redis (Fase 1.5).
   * - Nunca expõe URL, host, token ou qualquer segredo.
   * - Nunca usa fallback em memória (a menos que executor seja explicitamente injetado em teste).
   * - Nunca toca pedidos, pagamentos, usuários ou tabelas comerciais.
   * - Executa PING, SET NX PX, os 5 scripts Lua oficiais do sistema, renovação/liberação
   *   em chaves efêmeras exclusivas de diagnóstico e realiza limpeza garantida em `finally`.
   */
  public async runUpstashDiagnostics(redeEnvironment: RedeEnvironment): Promise<UpstashDiagnosticsReport> {
    const startedAtMs = Date.now();
    const checkedAt = new Date(startedAtMs).toISOString();
    const env = this.envProvider();
    const { url, token, summary } = readUpstashEnvConfig(env);
    const vercelEnvRaw = (env.VERCEL_ENV || '').trim().toLowerCase();
    const deploymentEnvironment: 'production' | 'preview' | 'development' =
      vercelEnvRaw === 'production'
        ? 'production'
        : vercelEnvRaw === 'preview'
          ? 'preview'
          : 'development';

    const envFlags: UpstashDiagnosticsEnvFlags = {
      urlConfigured: summary.urlConfigured,
      urlIsHttps: /^https:\/\//i.test(url),
      tokenConfigured: summary.tokenConfigured,
      configured: summary.configured,
      deploymentEnvironment,
      redeEnvironment,
      strictDistributedRequired: this.isStrictDistributedRequired(redeEnvironment),
    };

    const sanitizeTechnicalMessage = (raw: unknown): string => {
      let msg = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || 'erro desconhecido');
      if (url) msg = msg.split(url).join('[REDACTED_URL]');
      if (token) msg = msg.split(token).join('[REDACTED_TOKEN]');
      msg = msg.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
      msg = msg.replace(/https?:\/\/[^\s"'<>]+/gi, '[REDACTED_URL]');
      return msg.slice(0, 300);
    };

    const steps: UpstashDiagnosticStepResult[] = [];

    if (!this.injectedExecutor && !summary.configured) {
      return {
        ok: false,
        code: 'UPSTASH_ENV_MISSING',
        mode: 'unconfigured',
        message:
          'Variáveis UPSTASH_REDIS_REST_URL e/ou UPSTASH_REDIS_REST_TOKEN não estão configuradas neste runtime. Nenhum fallback em memória foi utilizado.',
        durationMs: Math.max(0, Date.now() - startedAtMs),
        checkedAt,
        env: envFlags,
        steps,
        cleanupConfirmed: true,
      };
    }

    const executor: RedisCommandExecutor = this.injectedExecutor
      ? this.injectedExecutor
      : new UpstashRedisRestClient({
          url,
          token,
          fetchFn: this.fetchFn,
          timeoutMs: this.redisTimeoutMs ?? 8_000,
        });

    const diagId = crypto.randomUUID().slice(0, 12);
    const diagPrefix = `pf:diag:upstash:${diagId}`;
    const kvKey = `${diagPrefix}:kv`;
    const lockKey = `${diagPrefix}:lock`;
    const attemptKey = `${diagPrefix}:attempt`;
    const recoverAttemptKey = `${diagPrefix}:attempt_recover`;
    const diagTtlMs = 15_000;

    const ownerA = `diag-owner-a-${diagId}`;
    const ownerB = `diag-owner-b-${diagId}`;
    const attemptId1 = `diag-att-1-${diagId}`;
    const attemptId2 = `diag-att-2-${diagId}`;
    const nowIso = new Date().toISOString();

    const runStep = async (name: string, fn: () => Promise<string>): Promise<boolean> => {
      const t0 = Date.now();
      try {
        const detail = await fn();
        steps.push({ name, ok: true, durationMs: Math.max(0, Date.now() - t0), detail });
        return true;
      } catch (err: any) {
        steps.push({
          name,
          ok: false,
          durationMs: Math.max(0, Date.now() - t0),
          detail: sanitizeTechnicalMessage(err),
        });
        return false;
      }
    };

    let cleanupConfirmed = false;

    try {
      // 1. PING
      const pingOk = await runStep('ping', async () => {
        const pong = await executor.execute<string>(['PING']);
        if (String(pong).toUpperCase() !== 'PONG') {
          throw new Error(`Resposta inesperada para PING: ${String(pong)}`);
        }
        return 'PONG recebido via HTTPS REST.';
      });

      if (pingOk) {
        // 2. SET NX PX + GET + contenção NX + DEL
        await runStep('set_nx_px', async () => {
          const setOk = await executor.execute<string | null>(['SET', kvKey, 'probe-v1', 'NX', 'PX', diagTtlMs]);
          if (setOk !== 'OK') throw new Error(`SET NX PX retornou ${String(setOk)}`);

          const val = await executor.execute<string | null>(['GET', kvKey]);
          if (val !== 'probe-v1') throw new Error('Leitura GET divergiu do valor gravado.');

          const dup = await executor.execute<string | null>(['SET', kvKey, 'probe-v2', 'NX', 'PX', diagTtlMs]);
          if (dup !== null) throw new Error('SET NX PX permitiu sobrescrita concorrente inesperada.');

          const delCount = await executor.execute<number>(['DEL', kvKey]);
          if (Number(delCount) !== 1) throw new Error(`DEL retornou ${String(delCount)}`);
          return 'SET NX PX, GET, contenção NX e DEL validados.';
        });

        // 3. Aquisição atômica de lock e contenção entre proprietários
        const lockOk = await runStep('lock_acquire_contention', async () => {
          const acqA = await executor.execute<string | null>(['SET', lockKey, ownerA, 'NX', 'PX', diagTtlMs]);
          if (acqA !== 'OK') throw new Error(`Aquisição do lock A falhou (${String(acqA)}).`);

          const acqB = await executor.execute<string | null>(['SET', lockKey, ownerB, 'NX', 'PX', diagTtlMs]);
          if (acqB !== null) throw new Error('Lock concorrente B não foi bloqueado.');
          return 'Lock adquirido por ownerA e contenção de ownerB bloqueada.';
        });

        if (lockOk) {
          // 4. Script Lua 1/5: PF_LUA_RENEW (renovação condicional)
          await runStep('lua_renew_lock', async () => {
            const wrongRenew = await executor.execute<number>([
              'EVAL',
              LUA_OWNER_CHECKED_RENEW,
              1,
              lockKey,
              ownerB,
              diagTtlMs,
            ]);
            if (Number(wrongRenew) !== 0) throw new Error('PF_LUA_RENEW aceitou proprietário incorreto.');

            const rightRenew = await executor.execute<number>([
              'EVAL',
              LUA_OWNER_CHECKED_RENEW,
              1,
              lockKey,
              ownerA,
              diagTtlMs,
            ]);
            if (Number(rightRenew) !== 1) throw new Error('PF_LUA_RENEW falhou para o proprietário legítimo.');
            return 'PF_LUA_RENEW rejeitou ownerB (0) e renovou ownerA (1).';
          });

          // 5. Script Lua 2/5: PF_LUA_BEGIN_PROCESSING (gravação atômica indivisível)
          const initialAttempt: PaymentAttemptRecord = {
            orderId: 0,
            reference: `DIAG-${diagId}`,
            attemptId: attemptId1,
            ownerToken: ownerA,
            version: 1,
            status: 'processing',
            amount: 0,
            startedAt: nowIso,
            startedAtMs: Date.now(),
            updatedAt: nowIso,
            updatedAtMs: Date.now(),
          };

          await runStep('lua_begin_processing', async () => {
            const wrongOwner = await executor.execute<string>([
              'EVAL',
              LUA_BEGIN_ATTEMPT_PROCESSING,
              2,
              lockKey,
              attemptKey,
              ownerB,
              JSON.stringify(initialAttempt),
              diagTtlMs,
              '',
            ]);
            if (wrongOwner !== 'LOCK_LOST') {
              throw new Error(`Esperava LOCK_LOST para ownerB, recebeu ${String(wrongOwner)}`);
            }

            const okBegin = await executor.execute<string>([
              'EVAL',
              LUA_BEGIN_ATTEMPT_PROCESSING,
              2,
              lockKey,
              attemptKey,
              ownerA,
              JSON.stringify(initialAttempt),
              diagTtlMs,
              '',
            ]);
            if (okBegin !== 'OK') {
              throw new Error(`Esperava OK para ownerA, recebeu ${String(okBegin)}`);
            }

            const dupBegin = await executor.execute<string>([
              'EVAL',
              LUA_BEGIN_ATTEMPT_PROCESSING,
              2,
              lockKey,
              attemptKey,
              ownerA,
              JSON.stringify({ ...initialAttempt, attemptId: attemptId2 }),
              diagTtlMs,
              attemptId1,
            ]);
            if (dupBegin !== 'ATTEMPT_BLOCKED:processing') {
              throw new Error(`Esperava ATTEMPT_BLOCKED:processing, recebeu ${String(dupBegin)}`);
            }

            return 'PF_LUA_BEGIN_PROCESSING validou ownerToken, gravou processing e bloqueou duplicidade.';
          });

          // 6. Script Lua 3/5: PF_LUA_TRANSITION_ATTEMPT (proteção contra tentativa antiga e estado terminal)
          await runStep('lua_transition_attempt', async () => {
            const staleRes = await executor.execute<string>([
              'EVAL',
              LUA_TRANSITION_ATTEMPT_STATUS,
              1,
              attemptKey,
              'stale-attempt-id',
              ownerB,
              JSON.stringify({ ...initialAttempt, status: 'denied' }),
              diagTtlMs,
              '0',
            ]);
            if (staleRes !== 'STALE_ATTEMPT') {
              throw new Error(`Esperava STALE_ATTEMPT, recebeu ${String(staleRes)}`);
            }

            const approvedRecord: PaymentAttemptRecord = {
              ...initialAttempt,
              status: 'approved',
              gatewayStatus: 'Approved',
              returnCode: '00',
            };
            const okApproved = await executor.execute<string>([
              'EVAL',
              LUA_TRANSITION_ATTEMPT_STATUS,
              1,
              attemptKey,
              attemptId1,
              ownerA,
              JSON.stringify(approvedRecord),
              diagTtlMs,
              '0',
            ]);
            if (okApproved !== 'OK') {
              throw new Error(`Transição para approved falhou: ${String(okApproved)}`);
            }

            const downgradeRes = await executor.execute<string>([
              'EVAL',
              LUA_TRANSITION_ATTEMPT_STATUS,
              1,
              attemptKey,
              attemptId1,
              ownerA,
              JSON.stringify({ ...approvedRecord, status: 'denied' }),
              diagTtlMs,
              '0',
            ]);
            if (downgradeRes !== 'TERMINAL_STATE_PROTECTED') {
              throw new Error(`Esperava TERMINAL_STATE_PROTECTED, recebeu ${String(downgradeRes)}`);
            }

            return 'PF_LUA_TRANSITION_ATTEMPT bloqueou STALE_ATTEMPT, aprovou transição válida e protegeu approved.';
          });

          // 7. Script Lua 4/5: PF_LUA_RECOVER_ATTEMPT (recuperação sob posse verificada do lock)
          await runStep('lua_recover_attempt', async () => {
            const seedUnknown: PaymentAttemptRecord = {
              ...initialAttempt,
              attemptId: attemptId2,
              status: 'timeout_unknown',
            };
            await executor.execute(['SET', recoverAttemptKey, JSON.stringify(seedUnknown), 'PX', diagTtlMs]);

            const wrongLock = await executor.execute<string>([
              'EVAL',
              LUA_RECOVER_ATTEMPT_WITH_LOCK,
              2,
              lockKey,
              recoverAttemptKey,
              ownerB,
              attemptId2,
              JSON.stringify({ ...seedUnknown, status: 'reconciliation_pending' }),
              diagTtlMs,
            ]);
            if (wrongLock !== 'LOCK_LOST') {
              throw new Error(`Esperava LOCK_LOST para ownerB na recuperação, recebeu ${String(wrongLock)}`);
            }

            const okRecover = await executor.execute<string>([
              'EVAL',
              LUA_RECOVER_ATTEMPT_WITH_LOCK,
              2,
              lockKey,
              recoverAttemptKey,
              ownerA,
              attemptId2,
              JSON.stringify({ ...seedUnknown, status: 'reconciliation_pending' }),
              diagTtlMs,
            ]);
            if (okRecover !== 'OK') {
              throw new Error(`Recuperação sob lock legítimo falhou: ${String(okRecover)}`);
            }

            const blockedApproved = await executor.execute<string>([
              'EVAL',
              LUA_RECOVER_ATTEMPT_WITH_LOCK,
              2,
              lockKey,
              attemptKey,
              ownerA,
              attemptId1,
              JSON.stringify({ ...initialAttempt, status: 'reconciliation_pending' }),
              diagTtlMs,
            ]);
            if (blockedApproved !== 'ATTEMPT_BLOCKED:approved') {
              throw new Error(`Esperava ATTEMPT_BLOCKED:approved, recebeu ${String(blockedApproved)}`);
            }

            return 'PF_LUA_RECOVER_ATTEMPT exigiu posse do lock, atualizou timeout_unknown e protegeu approved.';
          });

          // 8. Script Lua 5/5: PF_LUA_RELEASE (liberação exclusiva pelo proprietário)
          await runStep('lua_release_lock', async () => {
            const wrongRelease = await executor.execute<number>([
              'EVAL',
              LUA_OWNER_CHECKED_RELEASE,
              1,
              lockKey,
              ownerB,
            ]);
            if (Number(wrongRelease) !== 0) {
              throw new Error('PF_LUA_RELEASE permitiu liberação por proprietário incorreto.');
            }

            const rightRelease = await executor.execute<number>([
              'EVAL',
              LUA_OWNER_CHECKED_RELEASE,
              1,
              lockKey,
              ownerA,
            ]);
            if (Number(rightRelease) !== 1) {
              throw new Error('PF_LUA_RELEASE falhou ao liberar lock do proprietário legítimo.');
            }

            const afterGet = await executor.execute<string | null>(['GET', lockKey]);
            if (afterGet !== null) {
              throw new Error('Lock ainda persistiu no Redis após PF_LUA_RELEASE.');
            }
            return 'PF_LUA_RELEASE rejeitou ownerB (0) e liberou lock de ownerA (1).';
          });
        }
      }
    } finally {
      // 9. Limpeza garantida de todas as chaves temporárias de diagnóstico
      const cleanupOk = await runStep('cleanup_temporary_keys', async () => {
        await executor.execute(['DEL', kvKey, lockKey, attemptKey, recoverAttemptKey]);
        const remaining = await Promise.all([
          executor.execute<string | null>(['GET', kvKey]),
          executor.execute<string | null>(['GET', lockKey]),
          executor.execute<string | null>(['GET', attemptKey]),
          executor.execute<string | null>(['GET', recoverAttemptKey]),
        ]);
        if (remaining.some(v => v !== null)) {
          throw new Error('Nem todas as chaves temporárias foram removidas após DEL.');
        }
        return 'Todas as chaves temporárias de diagnóstico foram removidas.';
      });
      cleanupConfirmed = cleanupOk;
    }

    const allOk = steps.length > 0 && steps.every(s => s.ok);
    const totalDurationMs = Math.max(0, Date.now() - startedAtMs);

    return {
      ok: allOk,
      code: allOk ? 'OK' : 'UPSTASH_DIAGNOSTIC_FAILED',
      mode: executor.mode,
      message: allOk
        ? 'Diagnóstico completo do Upstash Redis aprovado (PING, SET NX PX, 5 scripts Lua, renovação/liberação e limpeza).'
        : 'Uma ou mais etapas do diagnóstico do Upstash Redis falharam. Verifique os detalhes técnicos por etapa.',
      durationMs: totalDurationMs,
      checkedAt,
      env: envFlags,
      steps,
      cleanupConfirmed,
    };
  }
}

export interface UpstashDiagnosticsEnvFlags {
  urlConfigured: boolean;
  urlIsHttps: boolean;
  tokenConfigured: boolean;
  configured: boolean;
  deploymentEnvironment: 'production' | 'preview' | 'development';
  redeEnvironment: RedeEnvironment;
  strictDistributedRequired: boolean;
}

export interface UpstashDiagnosticStepResult {
  name: string;
  ok: boolean;
  durationMs: number;
  detail: string;
}

export interface UpstashDiagnosticsReport {
  ok: boolean;
  code: 'OK' | 'UPSTASH_ENV_MISSING' | 'UPSTASH_DIAGNOSTIC_FAILED';
  mode: 'upstash_rest' | 'local_dev_memory' | 'unconfigured';
  message: string;
  durationMs: number;
  checkedAt: string;
  env: UpstashDiagnosticsEnvFlags;
  steps: UpstashDiagnosticStepResult[];
  cleanupConfirmed: boolean;
}

export const defaultIdempotencyService = new PaymentIdempotencyService();
export { IdempotencyStoreUnavailableError };
