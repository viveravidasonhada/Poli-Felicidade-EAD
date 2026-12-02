/**
 * ==============================================================================
 * FASE 1.2 (CORREÇÃO C) — CLIENTE UPSTASH REDIS VIA REST (SERVERLESS VERCEL)
 * ==============================================================================
 * - Lê credenciais exclusivamente das variáveis de ambiente do servidor:
 *     UPSTASH_REDIS_REST_URL
 *     UPSTASH_REDIS_REST_TOKEN
 * - Nunca utiliza prefixo VITE_ e nunca expõe credenciais em logs/respostas.
 * - Utiliza fetch nativo sobre HTTPS com AbortController (ideal para cold start
 *   serverless sem vazamento de conexões TCP).
 * - Em produção / Vercel, qualquer ausência de credencial ou falha de conexão
 *   lança IdempotencyStoreUnavailableError (fail-closed -> HTTP 503).
 * ==============================================================================
 */

export class IdempotencyStoreUnavailableError extends Error {
  public readonly code = 'IDEMPOTENCY_STORE_UNAVAILABLE' as const;
  public readonly httpStatus = 503;

  constructor(message = 'Armazenamento distribuído de idempotência (Upstash Redis) indisponível.') {
    super(message);
    this.name = 'IdempotencyStoreUnavailableError';
  }
}

export interface RedisCommandExecutor {
  readonly mode: 'upstash_rest' | 'local_dev_memory';
  execute<T = any>(command: Array<string | number>): Promise<T>;
}

export interface UpstashRedisClientOptions {
  url: string;
  token: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_REDIS_TIMEOUT_MS = 5_000;

/**
 * Cliente HTTP REST oficial compatível com Upstash Redis (POST / com array de comando).
 */
export class UpstashRedisRestClient implements RedisCommandExecutor {
  public readonly mode = 'upstash_rest' as const;
  private readonly url: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: UpstashRedisClientOptions) {
    this.url = options.url.trim().replace(/\/+$/, '');
    this.token = options.token.trim();
    this.fetchFn = options.fetchFn || globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_REDIS_TIMEOUT_MS;

    if (!this.url || !this.token) {
      throw new IdempotencyStoreUnavailableError(
        'UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN são obrigatórias.'
      );
    }
  }

  public async execute<T = any>(command: Array<string | number>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: any = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = null;
        }
      }

      if (!response.ok) {
        const reason = parsed?.error || `HTTP ${response.status}`;
        throw new IdempotencyStoreUnavailableError(
          `Falha ao comunicar com Upstash Redis (${reason}).`
        );
      }

      if (!parsed || typeof parsed !== 'object' || 'error' in parsed) {
        throw new IdempotencyStoreUnavailableError(
          `Resposta inválida ou erro do Upstash Redis: ${parsed?.error || 'formato inesperado'}.`
        );
      }

      return parsed.result as T;
    } catch (err: any) {
      if (err instanceof IdempotencyStoreUnavailableError) {
        throw err;
      }
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        throw new IdempotencyStoreUnavailableError(
          `Tempo limite excedido (${this.timeoutMs}ms) na comunicação com o Upstash Redis.`
        );
      }
      throw new IdempotencyStoreUnavailableError(
        `Erro de conexão com o Upstash Redis: ${err?.message || 'falha de rede'}.`
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Executor compatível com comandos Redis em memória para desenvolvimento local
 * (fora de produção/Vercel) e simulação compartilhada entre múltiplas instâncias em testes.
 * Nunca utilizado como fallback em produção.
 */
export class InMemoryRedisExecutor implements RedisCommandExecutor {
  public readonly mode = 'local_dev_memory' as const;
  private readonly store = new Map<string, { value: string; expiresAt: number | null }>();
  private readonly nowProvider: () => number;
  private unavailableError: string | null = null;
  private beforeCommandHook: ((command: Array<string | number>) => void | Promise<void>) | null = null;

  constructor(options?: {
    nowProvider?: () => number;
    beforeCommandHook?: (command: Array<string | number>) => void | Promise<void>;
  }) {
    this.nowProvider = options?.nowProvider || (() => Date.now());
    this.beforeCommandHook = options?.beforeCommandHook || null;
  }

  public setBeforeCommandHook(
    hook: ((command: Array<string | number>) => void | Promise<void>) | null
  ): void {
    this.beforeCommandHook = hook;
  }

  public setUnavailable(reason: string | null): void {
    this.unavailableError = reason;
  }

  public clear(): void {
    this.store.clear();
  }

  private purgeIfExpired(key: string): { value: string; expiresAt: number | null } | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= this.nowProvider()) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  public async execute<T = any>(command: Array<string | number>): Promise<T> {
    if (this.beforeCommandHook) {
      await this.beforeCommandHook(command);
    }

    if (this.unavailableError) {
      throw new IdempotencyStoreUnavailableError(this.unavailableError);
    }

    const op = String(command[0] || '').toUpperCase();

    if (op === 'PING') {
      return 'PONG' as T;
    }

    if (op === 'GET') {
      const key = String(command[1]);
      const entry = this.purgeIfExpired(key);
      return (entry ? entry.value : null) as T;
    }

    if (op === 'DEL') {
      let deleted = 0;
      for (let i = 1; i < command.length; i++) {
        const key = String(command[i]);
        this.purgeIfExpired(key);
        if (this.store.delete(key)) deleted++;
      }
      return deleted as T;
    }

    if (op === 'PTTL') {
      const key = String(command[1]);
      const entry = this.purgeIfExpired(key);
      if (!entry) return -2 as T;
      if (entry.expiresAt === null) return -1 as T;
      return Math.max(0, entry.expiresAt - this.nowProvider()) as T;
    }

    if (op === 'PEXPIRE') {
      const key = String(command[1]);
      const ttlMs = Number(command[2]);
      const entry = this.purgeIfExpired(key);
      if (!entry) return 0 as T;
      entry.expiresAt = this.nowProvider() + ttlMs;
      return 1 as T;
    }

    if (op === 'SET') {
      const key = String(command[1]);
      const value = String(command[2]);
      const existing = this.purgeIfExpired(key);

      let nx = false;
      let px: number | null = null;

      for (let i = 3; i < command.length; i++) {
        const token = String(command[i]).toUpperCase();
        if (token === 'NX') {
          nx = true;
        } else if (token === 'PX' && i + 1 < command.length) {
          px = Number(command[i + 1]);
          i++;
        }
      }

      if (nx && existing) {
        return null as T;
      }

      this.store.set(key, {
        value,
        expiresAt: px !== null && Number.isFinite(px) && px > 0 ? this.nowProvider() + px : null,
      });
      return 'OK' as T;
    }

    if (op === 'EVAL') {
      const script = String(command[1] || '');
      const numKeys = Number(command[2] || 0);
      const keys: string[] = [];
      for (let i = 0; i < numKeys; i++) {
        keys.push(String(command[3 + i] ?? ''));
      }
      const args: string[] = [];
      for (let i = 3 + numKeys; i < command.length; i++) {
        args.push(String(command[i] ?? ''));
      }

      // 1) Início atômico de tentativa `processing`: verifica lock owner + elegibilidade + grava processing
      if (script.includes('PF_LUA_BEGIN_PROCESSING')) {
        const lockKey = keys[0];
        const attemptKey = keys[1];
        const ownerToken = args[0] || '';
        const newAttemptJson = args[1] || '';
        const ttlMs = Number(args[2] || 0);
        const expectedPrevAttemptId = args[3] || '';

        const lockEntry = this.purgeIfExpired(lockKey);
        if (!lockEntry || lockEntry.value !== ownerToken) {
          return 'LOCK_LOST' as T;
        }

        const existingEntry = this.purgeIfExpired(attemptKey);
        if (existingEntry) {
          let parsed: any = null;
          try {
            parsed = JSON.parse(existingEntry.value);
          } catch {
            return 'ATTEMPT_CONFLICT:corrupted' as T;
          }
          const st = String(parsed?.status || 'unknown');
          if (
            st === 'processing' ||
            st === 'approved' ||
            st === 'reconciliation_pending' ||
            st === 'timeout_unknown'
          ) {
            return `ATTEMPT_BLOCKED:${st}` as T;
          }
          const existingId = String(parsed?.attemptId || '');
          if (expectedPrevAttemptId !== existingId) {
            return `ATTEMPT_CONFLICT:${st}` as T;
          }
        } else if (expectedPrevAttemptId !== '') {
          // Registro esperado expirou entre gate e begin: ainda seguro gravar, mas só se nenhum outro surgiu
        }

        this.store.set(attemptKey, {
          value: newAttemptJson,
          expiresAt: Number.isFinite(ttlMs) && ttlMs > 0 ? this.nowProvider() + ttlMs : null,
        });
        return 'OK' as T;
      }

      // 2) Transição atômica de estado da tentativa verificando attemptId + ownerToken (impede sobrescrita por instância antiga)
      if (script.includes('PF_LUA_TRANSITION_ATTEMPT')) {
        const attemptKey = keys[0];
        const expectedAttemptId = args[0] || '';
        const expectedOwnerToken = args[1] || '';
        const newAttemptJson = args[2] || '';
        const ttlMs = Number(args[3] || 0);
        const allowCreate = args[4] === '1';

        let nextParsed: any = null;
        try {
          nextParsed = JSON.parse(newAttemptJson);
        } catch {
          return 'INVALID_PAYLOAD' as T;
        }

        const existingEntry = this.purgeIfExpired(attemptKey);
        if (!existingEntry) {
          if (!allowCreate) {
            return 'ATTEMPT_NOT_FOUND' as T;
          }
        } else {
          let parsed: any = null;
          try {
            parsed = JSON.parse(existingEntry.value);
          } catch {
            return 'STALE_ATTEMPT' as T;
          }
          if (
            String(parsed?.attemptId || '') !== expectedAttemptId ||
            String(parsed?.ownerToken || '') !== expectedOwnerToken
          ) {
            return 'STALE_ATTEMPT' as T;
          }
          if (
            parsed?.status === 'approved' &&
            nextParsed?.status !== 'approved' &&
            nextParsed?.status !== 'reversed'
          ) {
            return 'TERMINAL_STATE_PROTECTED' as T;
          }
        }

        this.store.set(attemptKey, {
          value: newAttemptJson,
          expiresAt: Number.isFinite(ttlMs) && ttlMs > 0 ? this.nowProvider() + ttlMs : null,
        });
        return 'OK' as T;
      }

      // 3) Atualização de recuperação/conciliação sob posse verificada do lock atual
      if (script.includes('PF_LUA_RECOVER_ATTEMPT')) {
        const lockKey = keys[0];
        const attemptKey = keys[1];
        const lockOwnerToken = args[0] || '';
        const expectedAttemptId = args[1] || '';
        const newAttemptJson = args[2] || '';
        const ttlMs = Number(args[3] || 0);

        const lockEntry = this.purgeIfExpired(lockKey);
        if (!lockEntry || lockEntry.value !== lockOwnerToken) {
          return 'LOCK_LOST' as T;
        }

        const existingEntry = this.purgeIfExpired(attemptKey);
        if (existingEntry) {
          let parsed: any = null;
          try {
            parsed = JSON.parse(existingEntry.value);
          } catch {
            return 'STALE_ATTEMPT' as T;
          }
          if (parsed?.status === 'approved') {
            return 'ATTEMPT_BLOCKED:approved' as T;
          }
          if (expectedAttemptId && String(parsed?.attemptId || '') !== expectedAttemptId) {
            return 'STALE_ATTEMPT' as T;
          }
        }

        this.store.set(attemptKey, {
          value: newAttemptJson,
          expiresAt: Number.isFinite(ttlMs) && ttlMs > 0 ? this.nowProvider() + ttlMs : null,
        });
        return 'OK' as T;
      }

      // 4) Script atômico de renovação condicional (owner-checked PEXPIRE)
      const key = keys[0] || '';
      const arg1 = args[0] || '';
      const arg2 = Number(args[1] || 0);
      const entry = this.purgeIfExpired(key);

      if (script.includes('PF_LUA_RENEW') || script.includes('PEXPIRE')) {
        if (entry && entry.value === arg1) {
          entry.expiresAt = this.nowProvider() + arg2;
          return 1 as T;
        }
        return 0 as T;
      }

      // 5) Script atômico de liberação condicional (owner-checked DEL)
      if (script.includes('PF_LUA_RELEASE') || script.includes('DEL')) {
        if (entry && entry.value === arg1) {
          this.store.delete(key);
          return 1 as T;
        }
        return 0 as T;
      }

      throw new IdempotencyStoreUnavailableError('Script Lua não suportado no executor em memória.');
    }

    throw new IdempotencyStoreUnavailableError(`Comando Redis não suportado: ${op}`);
  }
}

export interface UpstashConfigSummary {
  configured: boolean;
  urlConfigured: boolean;
  tokenConfigured: boolean;
}

export function readUpstashEnvConfig(env: NodeJS.ProcessEnv = process.env): {
  url: string;
  token: string;
  summary: UpstashConfigSummary;
} {
  const url = (env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return {
    url,
    token,
    summary: {
      configured: Boolean(url && token),
      urlConfigured: Boolean(url),
      tokenConfigured: Boolean(token),
    },
  };
}
