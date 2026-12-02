/**
 * Worker de processo OS independente para comprovar proteção de idempotência
 * distribuída entre instâncias separadas (zero memória compartilhada).
 *
 * Cada processo instancia seu próprio Express, PaymentIdempotencyService (usando
 * UpstashRedisRestClient real via HTTP com UPSTASH_REDIS_REST_URL / TOKEN) e
 * RedePaymentService apontando via HTTP para o mock da Rede.
 */

import http from 'node:http';
import express from 'express';
import { createCommercialRouter } from '../../server/routes/commercialRoutes.js';
import { PaymentIdempotencyService } from '../../server/services/payment/idempotency.js';
import { RedePaymentService } from '../../server/services/payment/rede.js';

const workerName = process.env.WORKER_NAME || `worker-${process.pid}`;
const mockRedeBaseUrl = (process.env.MOCK_REDE_BASE_URL || '').replace(/\/+$/, '');
const mockStateBaseUrl = (process.env.MOCK_STATE_BASE_URL || '').replace(/\/+$/, '');

function createHttpBackedSupabase(baseUrl: string) {
  async function callState(path: string, payload?: any) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: payload !== undefined ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    });
    return res.json();
  }

  return {
    from(table: string) {
      if (table === 'orders') {
        return {
          select() {
            return {
              eq(_col: string, id: any) {
                return {
                  async maybeSingle() {
                    return callState('/db/orders/get', { id: Number(id) });
                  },
                };
              },
            };
          },
        };
      }

      if (table === 'payments') {
        return {
          select() {
            return {
              eq(_c1: string, orderId: any) {
                return {
                  eq(_c2: string, status: any) {
                    return {
                      async limit() {
                        return callState('/db/payments/query', {
                          order_id: Number(orderId),
                          status: String(status),
                        });
                      },
                    };
                  },
                };
              },
            };
          },
          async insert(rows: any[]) {
            return callState('/db/payments/insert', { rows });
          },
        };
      }

      if (table === 'experiences') {
        return {
          select() {
            return {
              async in() {
                return {
                  data: [{ id: 1, title: 'Jornada Florescer', type: 'journey' }],
                  error: null,
                };
              },
            };
          },
        };
      }

      if (table === 'audit_logs') {
        const buildSelectChain = () => {
          const filters: Array<{ op: 'eq' | 'in'; col: string; val: any }> = [];
          const chain: any = {
            eq(col: string, val: any) {
              filters.push({ op: 'eq', col, val });
              return chain;
            },
            in(col: string, val: any[]) {
              filters.push({ op: 'in', col, val });
              return chain;
            },
            order() {
              return chain;
            },
            limit() {
              return chain;
            },
            then(resolve: any, reject?: any) {
              return callState('/db/audit_logs/query', { filters }).then(resolve, reject);
            },
          };
          return chain;
        };

        return {
          select() {
            return buildSelectChain();
          },
          async insert(rows: any[]) {
            return callState('/db/audit_logs/insert', { rows });
          },
        };
      }

      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return { data: null, error: null };
                },
              };
            },
          };
        },
        async insert(rows: any[]) {
          return { data: rows, error: null };
        },
      };
    },

    async rpc(fnName: string, args: any) {
      return callState('/db/rpc', { fnName, args });
    },
  };
}

const redeFetchOverHttp: typeof fetch = (input, init) => {
  const originalUrl = new URL(String(input));
  const rewritten = `${mockRedeBaseUrl}${originalUrl.pathname}${originalUrl.search}`;
  const headers = new Headers(init?.headers || {});
  headers.set('X-Worker-Name', workerName);
  headers.set('X-Worker-Pid', String(process.pid));
  return globalThis.fetch(rewritten, {
    ...init,
    headers,
  });
};

const redeService = new RedePaymentService({
  fetchFn: redeFetchOverHttp,
  timeoutMs: Number(process.env.REDE_TIMEOUT_MS || 5_000),
});

// IMPORTANTE: sem executor injetado — utiliza UpstashRedisRestClient real sobre HTTP
// lendo UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN do ambiente do servidor!
const idempotencyService = new PaymentIdempotencyService({
  leaseMs: Number(process.env.IDEM_LEASE_MS || 2_000),
  renewIntervalMs: Number(process.env.IDEM_RENEW_INTERVAL_MS || 500),
  unknownRetryGraceMs: Number(process.env.IDEM_UNKNOWN_RETRY_GRACE_MS || 0),
  maxLookupAttempts: Number(process.env.IDEM_MAX_LOOKUP_ATTEMPTS || 3),
  lookupIntervalMs: Number(process.env.IDEM_LOOKUP_INTERVAL_MS || 15),
  redisTimeoutMs: Number(process.env.IDEM_REDIS_TIMEOUT_MS || 3_000),
});

const fakeAuth = (req: any, _res: any, next: any) => {
  req.user = {
    id: 42,
    auth_user_id: '00000000-0000-0000-0000-000000000042',
    name: 'Mariana Aluna',
    email: 'mariana@example.com',
    role: 'student',
  };
  next();
};

const sbClient = createHttpBackedSupabase(mockStateBaseUrl);
const app = express();
app.use(express.json());

app.get('/__worker/info', (_req, res) => {
  res.json({
    workerName,
    pid: process.pid,
    upstashConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
  });
});

app.use(
  '/api',
  createCommercialRouter(() => sbClient, [], fakeAuth, fakeAuth, {
    redeService,
    idempotencyService,
  })
);

const server = http.createServer(app);
server.listen(0, '127.0.0.1', () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  process.stdout.write(`READY ${JSON.stringify({ port, pid: process.pid, workerName })}\n`);
});
