import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  RedePaymentService,
  RedeGatewayError,
  buildOrderReference,
  isLiveProductionFinancialApproval,
} from '../server/services/payment/rede.js';
import { createApp, resetServerInitializationForTests } from '../server/app.js';
import { pedagogicalStore } from '../server/services/pedagogicalStore.js';
import {
  RECONCILIATION_ACTIONS,
  handlePostApprovalConfirmationFailure,
} from '../server/services/payment/reconciliation.js';
import {
  PaymentIdempotencyService,
  IdempotencyStoreUnavailableError,
  type PaymentIdempotencyOptions,
} from '../server/services/payment/idempotency.js';
import {
  InMemoryRedisExecutor,
  UpstashRedisRestClient,
} from '../server/services/payment/upstashRedis.js';
import { createCommercialRouter, validateCreditCardInput } from '../server/routes/commercialRoutes.js';
import { createAdminRouter } from '../server/routes/adminRoutes.js';
import { checkUserEntitlement } from '../server/services/commercial.js';
import {
  clearSensitiveCardFields,
  createSubmitGuard,
  executeProtectedCardSubmit,
  filterEnabledPaymentMethods,
} from '../src/lib/checkoutCardSecurity.js';
import {
  computeSeparatedPaymentKpis,
  filterAdminPayments,
  isPaymentRefundEligible,
  normalizePaymentStatus,
  resolvePaymentEnvironment,
} from '../src/lib/adminPaymentsUtils.js';

function createTestIdempotency(overrides: Partial<PaymentIdempotencyOptions> = {}) {
  const executor = overrides.executor || new InMemoryRedisExecutor({ nowProvider: overrides.nowProvider });
  const service = new PaymentIdempotencyService({
    executor,
    lookupIntervalMs: 5,
    unknownRetryGraceMs: 0,
    ...overrides,
  });
  return { executor: executor as InMemoryRedisExecutor, service };
}

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createValidCard(overrides: Record<string, any> = {}) {
  const futureYear = new Date().getFullYear() + 2;
  return {
    cardNumber: '5448 2800 0000 0007',
    cardHolderName: 'MARIANA SILVA',
    expirationMonth: '12',
    expirationYear: String(futureYear),
    securityCode: '123',
    installments: 1,
    ...overrides,
  };
}

interface MockSupabaseState {
  order: any | null;
  ordersList?: any[];
  orderError?: { message: string } | null;
  completedPayments?: any[];
  paymentRecords?: any[];
  paymentsQueryError?: { message: string } | null;
  confirmRpcError?: { message: string } | null;
  confirmRpcThrow?: Error | null;
  confirmRpcResult?: any;
  confirmRpcCalls: any[];
  refundRpcError?: { message: string } | null;
  refundRpcCalls: any[];
  paymentInserts: any[];
  auditInserts: any[];
  grantedAccesses: any[];
}

function createMockSupabase(initial: Partial<MockSupabaseState> = {}) {
  const state: MockSupabaseState = {
    order: {
      id: 101,
      user_id: 42,
      status: 'pending',
      total_amount: 497,
      installments_chosen: 1,
      max_installments_snapshot: 12,
      access_conditions_snapshot: {
        allow_cash_payment: true,
        accepted_payment_methods: ['credit_card', 'pix'],
      },
      coupon_code: null,
    },
    completedPayments: [],
    confirmRpcResult: {
      order_id: 101,
      status: 'paid',
      access_grants: [{ id: 901, experience_id: 1, user_id: 42, status: 'active' }],
    },
    confirmRpcCalls: [],
    refundRpcCalls: [],
    paymentInserts: [],
    auditInserts: [],
    grantedAccesses: [],
    ...initial,
  };

  const client = {
    from(table: string) {
      if (table === 'orders') {
        return {
          select() {
            return {
              eq(col: string, val: any) {
                return {
                  async maybeSingle() {
                    if (state.orderError) return { data: null, error: state.orderError };
                    if (Array.isArray(state.ordersList)) {
                      const found = state.ordersList.find(o => String(o[col]) === String(val)) || null;
                      return { data: found, error: null };
                    }
                    return { data: state.order, error: null };
                  },
                };
              },
            };
          },
        };
      }

      if (table === 'payments') {
        const hasManagedRecords = Array.isArray(state.paymentRecords);
        const buildManagedChain = () => {
          const filters: Array<(row: any) => boolean> = [];
          let limitCount: number | null = null;
          let sortAsc = true;
          const runQuery = () => {
            if (state.paymentsQueryError) {
              return { data: null, error: state.paymentsQueryError };
            }
            let rows = (state.paymentRecords || []).filter(row => filters.every(fn => fn(row)));
            rows = [...rows].sort((a, b) => (sortAsc ? Number(a.id) - Number(b.id) : Number(b.id) - Number(a.id)));
            if (limitCount !== null) rows = rows.slice(0, limitCount);
            return { data: rows, error: null };
          };
          const chain: any = {
            eq(col: string, val: any) {
              filters.push(row => String(row[col]) === String(val));
              return chain;
            },
            order(_col: string, opts?: { ascending?: boolean }) {
              sortAsc = opts?.ascending !== false;
              return chain;
            },
            limit(n: number) {
              limitCount = n;
              return chain;
            },
            async maybeSingle() {
              const res = runQuery();
              if (res.error) return { data: null, error: res.error };
              return { data: (res.data || [])[0] || null, error: null };
            },
            then(resolve: any, reject?: any) {
              return Promise.resolve(runQuery()).then(resolve, reject);
            },
          };
          return chain;
        };

        return {
          select() {
            if (hasManagedRecords) {
              return buildManagedChain();
            }
            return {
              eq() {
                return {
                  eq() {
                    return {
                      async limit() {
                        if (state.paymentsQueryError) {
                          return { data: null, error: state.paymentsQueryError };
                        }
                        return { data: state.completedPayments || [], error: null };
                      },
                    };
                  },
                };
              },
            };
          },
          async insert(rows: any[]) {
            state.paymentInserts.push(...rows);
            return { data: rows, error: null };
          },
        };
      }

      if (table === 'access_grants') {
        const filters: Array<(row: any) => boolean> = [];
        const chain: any = {
          select() {
            return chain;
          },
          eq(col: string, val: any) {
            filters.push(row => String(row[col]) === String(val));
            return chain;
          },
          order() {
            return chain;
          },
          then(resolve: any, reject?: any) {
            const matched = state.grantedAccesses.filter(row => filters.every(fn => fn(row)));
            return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
          },
        };
        return chain;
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
          const filters: Array<(row: any) => boolean> = [];
          const chain: any = {
            eq(col: string, val: any) {
              filters.push(row => String(row[col]) === String(val));
              return chain;
            },
            in(col: string, vals: any[]) {
              const set = new Set(vals.map(String));
              filters.push(row => set.has(String(row[col])));
              return chain;
            },
            order() {
              return chain;
            },
            limit() {
              return chain;
            },
            then(resolve: any, reject?: any) {
              const matched = state.auditInserts.filter(row => filters.every(fn => fn(row)));
              return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
            },
          };
          return chain;
        };

        return {
          select() {
            return buildSelectChain();
          },
          async insert(rows: any[]) {
            for (const row of rows) {
              state.auditInserts.push({
                id: state.auditInserts.length + 1,
                created_at: new Date().toISOString(),
                ...row,
              });
            }
            return { data: rows, error: null };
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
      if (fnName === 'confirm_order_payment') {
        state.confirmRpcCalls.push(args);
        if (state.confirmRpcThrow) {
          throw state.confirmRpcThrow;
        }
        if (state.confirmRpcError) {
          return { data: null, error: state.confirmRpcError };
        }
        const payload = args?.p_payload || {};
        const orderId = Number(payload.order_id || state.order?.id || 101);
        const targetOrder = Array.isArray(state.ordersList)
          ? state.ordersList.find(o => Number(o.id) === orderId)
          : state.order;
        if (targetOrder) {
          targetOrder.status = 'paid';
        }
        if (Array.isArray(state.paymentRecords)) {
          const paymentId = state.paymentRecords.reduce((m, p) => Math.max(m, Number(p.id || 0)), 0) + 1;
          state.paymentRecords.push({
            id: paymentId,
            order_id: orderId,
            payment_method: payload.payment_method || 'credit_card',
            status: 'completed',
            amount: Number(payload.amount || targetOrder?.total_amount || 497),
            gateway_transaction_id: payload.gateway_transaction_id || null,
            gateway_response: payload.gateway_response || null,
            paid_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
          });
        }
        if (Array.isArray(state.confirmRpcResult?.access_grants)) {
          state.grantedAccesses.push(...state.confirmRpcResult.access_grants);
        }
        return { data: state.confirmRpcResult, error: null };
      }
      if (fnName === 'refund_order_payment') {
        state.refundRpcCalls.push(args);
        if (state.refundRpcError) {
          return { data: null, error: state.refundRpcError };
        }
        const payload = args?.p_payload || {};
        const paymentId = Number(payload.payment_id);
        const payment = (state.paymentRecords || []).find(p => Number(p.id) === paymentId);
        if (!payment) {
          return { data: null, error: { message: 'Pagamento não encontrado na RPC' } };
        }
        payment.status = 'refunded';
        payment.refunded_at = new Date().toISOString();
        payment.gateway_response = payload.gateway_response || payment.gateway_response;

        const targetOrder = Array.isArray(state.ordersList)
          ? state.ordersList.find(o => Number(o.id) === Number(payment.order_id))
          : state.order;
        if (targetOrder) {
          targetOrder.status = 'refunded';
        }

        const affectedExperienceIds: number[] = [];
        let revokedCount = 0;
        for (const g of state.grantedAccesses) {
          if (
            g.origin_type === 'purchase' &&
            Number(g.origin_id) === Number(payment.order_id) &&
            g.status === 'active'
          ) {
            g.status = 'revoked';
            g.revoked_at = new Date().toISOString();
            revokedCount++;
            if (!affectedExperienceIds.includes(Number(g.experience_id))) {
              affectedExperienceIds.push(Number(g.experience_id));
            }
          }
        }

        return {
          data: {
            payment_id: paymentId,
            order_id: payment.order_id,
            status: 'refunded',
            revoked_grants_count: revokedCount,
            affected_experience_ids: affectedExperienceIds,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  return { client, state };
}

async function withTestServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  setup(app);

  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

const fakeAuthMiddleware = (req: any, _res: any, next: any) => {
  req.user = {
    id: 42,
    auth_user_id: '00000000-0000-0000-0000-000000000042',
    name: 'Mariana Aluna',
    email: 'mariana@example.com',
    role: 'student',
  };
  next();
};

const fakeAdminMiddleware = (req: any, _res: any, next: any) => {
  req.user = {
    id: 1,
    auth_user_id: '00000000-0000-0000-0000-000000000001',
    name: 'Admin Poli',
    email: 'viveravidasonhada@gmail.com',
    role: 'admin',
  };
  next();
};

describe('RedePaymentService — Contrato oficial e.Rede v2 (OAuth 2.0)', () => {
  it('1. OAuth 2.0 bem-sucedido em Sandbox e Produção (endpoints oficiais, Basic Auth, cache e testConnection real)', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        access_token: 'real-erede-jwt-token-abc',
        token_type: 'Bearer',
        expires_in: 1440,
      });
    };

    const sandboxService = new RedePaymentService({
      fetchFn: mockFetch,
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'sandbox-client-id-1234',
        REDE_CLIENT_SECRET: 'sandbox-secret-xyz',
      }),
    });

    const token1 = await sandboxService.getAccessToken();
    assert.equal(token1.accessToken, 'real-erede-jwt-token-abc');
    assert.equal(token1.environment, 'sandbox');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://rl7-sandbox-api.useredecloud.com.br/oauth2/token');
    assert.equal(calls[0].init?.method, 'POST');
    assert.equal(calls[0].init?.body, 'grant_type=client_credentials');
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(
      headers.Authorization,
      `Basic ${Buffer.from('sandbox-client-id-1234:sandbox-secret-xyz').toString('base64')}`
    );

    // Segunda chamada usa cache (sem bater na Rede novamente)
    const token2 = await sandboxService.getAccessToken();
    assert.equal(token2.accessToken, 'real-erede-jwt-token-abc');
    assert.equal(calls.length, 1);

    // testConnection força nova validação OAuth real
    const testRes = await sandboxService.testConnection();
    assert.equal(testRes.success, true);
    assert.equal(testRes.authenticated, true);
    assert.equal(testRes.mode, 'real_oauth');
    assert.equal(testRes.code, 'OK');
    assert.equal(calls.length, 2);

    // Verifica URLs oficiais de produção
    const prodService = new RedePaymentService({
      fetchFn: mockFetch,
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '99887766',
        REDE_CLIENT_ID: 'prod-client-id',
        REDE_CLIENT_SECRET: 'prod-secret',
      }),
    });
    const prodSummary = prodService.getConfigSummary();
    assert.equal(prodSummary.environment, 'production');
    assert.equal(prodSummary.authBaseUrl, 'https://api.userede.com.br/redelabs/oauth2/token');
    assert.equal(prodSummary.apiBaseUrl, 'https://api.userede.com.br/erede/v2');
  });

  it('2. OAuth com credenciais inválidas retorna erro real (REDE_AUTH_FAILED), sem token fictício nem falso positivo', async () => {
    const mockFetch: typeof fetch = async () =>
      jsonResponse({ error: 'invalid_client', error_description: 'Client authentication failed' }, 401);

    const service = new RedePaymentService({
      fetchFn: mockFetch,
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'wrong-client',
        REDE_CLIENT_SECRET: 'wrong-secret',
      }),
    });

    await assert.rejects(
      () => service.getAccessToken(),
      (err: any) => err instanceof RedeGatewayError && err.code === 'REDE_AUTH_FAILED' && err.httpStatus === 401
    );

    const connTest = await service.testConnection();
    assert.equal(connTest.success, false);
    assert.equal(connTest.authenticated, false);
    assert.equal(connTest.mode, 'real_oauth');
    assert.equal(connTest.code, 'REDE_AUTH_FAILED');
    assert.equal(connTest.details.httpStatus, 401);

    const cardRes = await service.processCreditCardPayment({
      orderId: 500,
      amount: 199.9,
      ...createValidCard(),
      customer: { name: 'Ana', email: 'ana@example.com' },
    });
    assert.equal(cardRes.success, false);
    assert.equal(cardRes.status, 'Error');
    assert.equal(cardRes.errorCode, 'REDE_AUTH_FAILED');
  });

  it('3. Credenciais ausentes não geram emulação/aprovação e testConnection distingue modo unconfigured', async () => {
    let fetchCalled = 0;
    const service = new RedePaymentService({
      fetchFn: async () => {
        fetchCalled++;
        return jsonResponse({});
      },
      envProvider: () => ({ REDE_ENVIRONMENT: 'sandbox' }),
    });

    const connTest = await service.testConnection();
    assert.equal(connTest.success, false);
    assert.equal(connTest.authenticated, false);
    assert.equal(connTest.mode, 'unconfigured');
    assert.equal(connTest.code, 'REDE_CREDENTIALS_MISSING');
    assert.equal(fetchCalled, 0);

    const cardRes = await service.processCreditCardPayment({
      orderId: 501,
      amount: 100,
      ...createValidCard(),
      customer: { name: 'Ana', email: 'ana@example.com' },
    });
    assert.equal(cardRes.success, false);
    assert.equal(cardRes.status, 'Error');
    assert.equal(cardRes.errorCode, 'REDE_CREDENTIALS_MISSING');
    assert.equal(fetchCalled, 0);
  });

  it('4. Timeout na Rede (AbortController) retorna REDE_TIMEOUT sem aprovar transação', async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });

    const service = new RedePaymentService({
      fetchFn: hangingFetch,
      timeoutMs: 40,
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '99887766',
        REDE_CLIENT_ID: 'prod-id',
        REDE_CLIENT_SECRET: 'prod-secret',
      }),
    });

    const cardRes = await service.processCreditCardPayment({
      orderId: 502,
      amount: 250,
      ...createValidCard(),
      customer: { name: 'Ana', email: 'ana@example.com' },
    });
    assert.equal(cardRes.success, false);
    assert.equal(cardRes.status, 'Error');
    assert.equal(cardRes.errorCode, 'REDE_TIMEOUT');
  });

  it('5. Captura, consulta (bloco authorization) e estorno (códigos 359, 360 e erro) seguem contrato e.Rede v2', async () => {
    let stage = 'capture';
    const service = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-v2', expires_in: 1440 });
        }
        if (init?.method === 'PUT' && url.includes('/transactions/TID123')) {
          return jsonResponse({ tid: 'TID123', nsu: '991122', returnCode: '00', returnMessage: 'Success.', amount: 49700 });
        }
        if (init?.method === 'GET' && url.includes('/transactions/TID123')) {
          return jsonResponse({
            authorization: {
              tid: 'TID123',
              nsu: '991122',
              authorizationCode: 'AUTH99',
              status: 'Approved',
              amount: 49700,
              returnCode: '00',
              returnMessage: 'Success.',
            },
          });
        }
        if (init?.method === 'POST' && url.includes('/transactions/TID123/refunds')) {
          if (stage === 'refund-359') {
            return jsonResponse({ tid: 'TID123', refundId: 'REF1', returnCode: '359', returnMessage: 'Refund successful.' });
          }
          if (stage === 'refund-360') {
            return jsonResponse({ tid: 'TID123', refundId: 'REF2', returnCode: '360', returnMessage: 'Refund request has been successful.' });
          }
          return jsonResponse({ tid: 'TID123', returnCode: '369', returnMessage: 'Refund denied.' }, 422);
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'cid',
        REDE_CLIENT_SECRET: 'csec',
      }),
    });

    const captureRes = await service.captureTransaction('TID123', 497);
    assert.equal(captureRes.success, true);
    assert.equal(captureRes.status, 'Approved');
    assert.equal(captureRes.returnCode, '00');

    const queryRes = await service.getTransaction('TID123');
    assert.equal(queryRes.success, true);
    assert.equal(queryRes.status, 'Approved');
    assert.equal(queryRes.amount, 497);
    assert.equal(queryRes.authorizationCode, 'AUTH99');

    stage = 'refund-359';
    const ref359 = await service.refundTransaction('TID123', 497);
    assert.equal(ref359.success, true);
    assert.equal(ref359.status, 'Refunded');
    assert.equal(ref359.refundId, 'REF1');

    stage = 'refund-360';
    const ref360 = await service.refundTransaction('TID123', 497);
    assert.equal(ref360.success, true);
    assert.equal(ref360.status, 'Pending');
    assert.equal(ref360.refundId, 'REF2');

    stage = 'refund-error';
    const refErr = await service.refundTransaction('TID123', 497);
    assert.equal(refErr.success, false);
    assert.equal(refErr.status, 'Error');
  });
});

describe('POST /api/checkout/pay — Segurança, Validação, Idempotência e Preservação Financeira', () => {
  it('6. Cartão aprovado em Sandbox chama e.Rede v2, executa confirm_order_payment e libera acessos', async () => {
    const redeCalls: Array<{ url: string; body?: string; headers?: Record<string, string> }> = [];
    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        redeCalls.push({
          url,
          body: typeof init?.body === 'string' ? init.body : undefined,
          headers: init?.headers as Record<string, string>,
        });
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'sandbox-real-token', expires_in: 1440 });
        }
        return jsonResponse({
          tid: '10032204221444268457',
          nsu: '881709007',
          authorizationCode: 'F8RNNN',
          returnCode: '00',
          returnMessage: 'Success.',
          amount: 49700,
        });
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'sb-cid',
        REDE_CLIENT_SECRET: 'sb-secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: 101,
            paymentMethod: 'credit_card',
            cardData: createValidCard(),
          }),
        });
        const body = await res.json();

        assert.equal(res.status, 200);
        assert.equal(body.success, true);
        assert.equal(body.status, 'paid');
        assert.equal(body.transaction_id, '10032204221444268457');
        assert.equal(body.granted_experiences.length, 1);
        assert.equal(state.confirmRpcCalls.length, 1);
        assert.equal(state.grantedAccesses.length, 1);

        // Valida cabeçalho oficial Transaction-Response e payload
        const txCall = redeCalls.find(c => c.url.endsWith('/v2/transactions'));
        assert.ok(txCall, 'Deveria chamar /v2/transactions');
        assert.equal(txCall.headers?.['Transaction-Response'], 'brand-return-opened');
        assert.equal(txCall.headers?.Authorization, 'Bearer sandbox-real-token');

        // Nunca expor número de cartão ou CVV no retorno
        const rawText = JSON.stringify(body);
        assert.equal(rawText.includes('5448280000000007'), false);
      }
    );
  });

  it('7. Cartão recusado pela operadora retorna HTTP 400 (PAYMENT_DENIED) e nunca libera acesso', async () => {
    const redeService = new RedePaymentService({
      fetchFn: async input => {
        if (String(input).endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'sandbox-real-token', expires_in: 1440 });
        }
        return jsonResponse(
          {
            tid: '10032204221444268999',
            returnCode: '51',
            returnMessage: 'Insufficient funds.',
          },
          422
        );
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'sb-cid',
        REDE_CLIENT_SECRET: 'sb-secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: 101,
            paymentMethod: 'credit_card',
            cardData: createValidCard(),
          }),
        });
        const body = await res.json();

        assert.equal(res.status, 400);
        assert.equal(body.code, 'PAYMENT_DENIED');
        assert.equal(state.confirmRpcCalls.length, 0);
        assert.equal(state.paymentInserts.length, 0);
        assert.equal(state.grantedAccesses.length, 0);
        assert.equal(state.order.status, 'pending');
      }
    );
  });

  it('8. Dados de cartão ausentes ou inválidos retornam HTTP 400 sem chamar a Rede, sem gravar pagamento e sem conceder acesso', async () => {
    // Validação direta de bordas (mês inválido, cartão expirado, CVV inválido)
    assert.equal(validateCreditCardInput(undefined).valid, false);
    assert.equal(validateCreditCardInput(createValidCard({ expirationMonth: '13' })).valid, false);
    assert.equal(validateCreditCardInput(createValidCard({ expirationYear: '2020' })).valid, false);
    assert.equal(validateCreditCardInput(createValidCard({ securityCode: '12' })).valid, false);
    assert.equal(validateCreditCardInput(createValidCard({ cardNumber: '1234' })).valid, false);

    let redeFetchCalls = 0;
    const redeService = new RedePaymentService({
      fetchFn: async () => {
        redeFetchCalls++;
        return jsonResponse({});
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'sb-cid',
        REDE_CLIENT_SECRET: 'sb-secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const invalidPayloads = [
          { orderId: 101, paymentMethod: 'credit_card' }, // sem cardData
          { orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard({ cardNumber: '' }) },
          { orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard({ securityCode: '' }) },
          { orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard({ cardHolderName: 'A' }) },
        ];

        for (const payload of invalidPayloads) {
          const res = await fetch(`${baseUrl}/api/checkout/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const body = await res.json();
          assert.equal(res.status, 400);
          assert.equal(body.code, 'INVALID_CARD_DATA');
        }

        assert.equal(redeFetchCalls, 0);
        assert.equal(state.confirmRpcCalls.length, 0);
        assert.equal(state.paymentInserts.length, 0);
        assert.equal(state.grantedAccesses.length, 0);
      }
    );
  });

  it('9. Requisição duplicada (concorrente em voo e sequencial já paga) bloqueia cobrança dupla na Rede', async () => {
    let txCalls = 0;
    let releaseTx!: () => void;
    const txBarrier = new Promise<void>(resolve => {
      releaseTx = resolve;
    });

    const redeService = new RedePaymentService({
      fetchFn: async input => {
        const url = String(input);
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-dup', expires_in: 1440 });
        }
        txCalls++;
        await txBarrier;
        return jsonResponse({
          tid: 'TID-DUP-1',
          nsu: '111222',
          authorizationCode: 'AUTH1',
          returnCode: '00',
          returnMessage: 'Success.',
        });
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'sb-cid',
        REDE_CLIENT_SECRET: 'sb-secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const sendPay = () =>
          fetch(`${baseUrl}/api/checkout/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId: 101,
              paymentMethod: 'credit_card',
              cardData: createValidCard(),
            }),
          });

        // 1ª requisição inicia e aguarda barreira na Rede
        const firstPromise = sendPay();
        await new Promise(resolve => setTimeout(resolve, 40));

        // 2ª requisição concorrente para o mesmo pedido -> 409 PAYMENT_IN_PROGRESS
        const concurrentRes = await sendPay();
        const concurrentBody = await concurrentRes.json();
        assert.equal(concurrentRes.status, 409);
        assert.equal(concurrentBody.code, 'PAYMENT_IN_PROGRESS');

        // Libera a 1ª requisição
        releaseTx();
        const firstRes = await firstPromise;
        assert.equal(firstRes.status, 200);
        assert.equal(txCalls, 1);

        // 3ª requisição sequencial após pedido pago -> 409 ORDER_ALREADY_PAID sem chamar Rede
        const afterPaidRes = await sendPay();
        const afterPaidBody = await afterPaidRes.json();
        assert.equal(afterPaidRes.status, 409);
        assert.equal(afterPaidBody.code, 'ORDER_ALREADY_PAID');
        assert.equal(txCalls, 1);

        // 4ª simulação: pedido ainda 'pending', mas já existe pagamento completed em payments
        state.order.status = 'pending';
        state.completedPayments = [{ id: 777, status: 'completed' }];
        const existingPayRes = await sendPay();
        const existingPayBody = await existingPayRes.json();
        assert.equal(existingPayRes.status, 409);
        assert.equal(existingPayBody.code, 'PAYMENT_ALREADY_COMPLETED');
        assert.equal(txCalls, 1);
      }
    );
  });

  it('10. OAuth inválido e timeout no checkout retornam erro real (503/504) sem liberar acesso', async () => {
    const authFailService = new RedePaymentService({
      fetchFn: async () => jsonResponse({ error: 'invalid_client' }, 401),
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '99887766',
        REDE_CLIENT_ID: 'bad',
        REDE_CLIENT_SECRET: 'bad',
      }),
    });

    const { client: mockSb1, state: state1 } = createMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb1, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: authFailService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, 'REDE_AUTH_FAILED');
        assert.equal(state1.confirmRpcCalls.length, 0);
        assert.equal(state1.grantedAccesses.length, 0);
      }
    );

    const timeoutService = new RedePaymentService({
      fetchFn: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        }),
      timeoutMs: 35,
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '99887766',
        REDE_CLIENT_ID: 'prod',
        REDE_CLIENT_SECRET: 'prod',
      }),
    });

    const { client: mockSb2, state: state2 } = createMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb2, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: timeoutService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 504);
        assert.equal(body.code, 'REDE_TIMEOUT');
        assert.equal(state2.confirmRpcCalls.length, 0);
        assert.equal(state2.grantedAccesses.length, 0);
      }
    );
  });

  it('11. Falha de persistência no Supabase e falha na RPC confirm_order_payment nunca confirmam nem liberam acesso', async () => {
    let redeCalls = 0;
    const redeService = new RedePaymentService({
      fetchFn: async input => {
        redeCalls++;
        if (String(input).endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-ok', expires_in: 1440 });
        }
        return jsonResponse({ tid: 'TID-DB-FAIL', returnCode: '00', returnMessage: 'Success.' });
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '99887766',
        REDE_CLIENT_ID: 'cid',
        REDE_CLIENT_SECRET: 'csec',
      }),
    });

    // Caso A: Supabase indisponível (null) em produção -> bloqueia ANTES de chamar a Rede
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => null, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, 'DATABASE_UNAVAILABLE');
        assert.equal(redeCalls, 0);
      }
    );

    // Caso B: Erro de leitura no Supabase antes da Rede -> bloqueia sem chamar a Rede
    const { client: dbReadErrClient } = createMockSupabase({
      orderError: { message: 'connection terminated unexpectedly' },
    });
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => dbReadErrClient, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 500);
        assert.equal(body.code, 'DATABASE_ERROR');
        assert.equal(redeCalls, 0);
      }
    );

    // Caso C: Falha na RPC confirm_order_payment após aprovação na Rede -> HTTP 502 e zero acesso concedido
    const { client: rpcErrClient, state: rpcErrState } = createMockSupabase({
      confirmRpcError: { message: 'deadlock detected in confirm_order_payment' },
    });
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => rpcErrClient, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 502);
        assert.equal(body.code, 'PAYMENT_CONFIRMATION_FAILED');
        assert.equal(body.transaction_id, 'TID-DB-FAIL');
        assert.equal(body.status, undefined);
        assert.equal(body.granted_experiences, undefined);
        assert.equal(rpcErrState.grantedAccesses.length, 0);
        assert.equal(rpcErrState.order.status, 'pending');
      }
    );
  });
});

describe('Rotas Administrativas Rede (/api/admin/settings/rede)', () => {
  it('12. GET retorna somente status mascarado das variáveis de ambiente e PUT é bloqueado (HTTP 405)', async () => {
    const redeService = new RedePaymentService({
      fetchFn: async () => jsonResponse({ access_token: 'real-tok', expires_in: 1440 }),
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '12345678',
        REDE_CLIENT_ID: 'client-id-secret-value-9999',
        REDE_CLIENT_SECRET: 'super-secret-never-expose',
      }),
    });

    await withTestServer(
      app => {
        app.use(
          '/api/admin',
          createAdminRouter(() => null, [], fakeAdminMiddleware, fakeAdminMiddleware, { redeService })
        );
      },
      async baseUrl => {
        const getRes = await fetch(`${baseUrl}/api/admin/settings/rede`);
        const summary = await getRes.json();
        assert.equal(getRes.status, 200);
        assert.equal(summary.readOnly, true);
        assert.equal(summary.configSource, 'environment_variables');
        assert.equal(summary.environment, 'sandbox');
        assert.equal(summary.credentialsComplete, true);
        assert.equal(JSON.stringify(summary).includes('super-secret-never-expose'), false);
        assert.equal(JSON.stringify(summary).includes('client-id-secret-value-9999'), false);

        const putRes = await fetch(`${baseUrl}/api/admin/settings/rede`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            environment: 'production',
            merchantId: '00000000',
            clientId: 'clie••••9999',
            clientSecret: 'hacked',
          }),
        });
        const putBody = await putRes.json();
        assert.equal(putRes.status, 405);
        assert.equal(putBody.code, 'CONFIG_MANAGED_BY_ENV');

        // Confirma que nada foi alterado em memória
        const afterGet = await (await fetch(`${baseUrl}/api/admin/settings/rede`)).json();
        assert.equal(afterGet.environment, 'sandbox');
        assert.equal(afterGet.merchantIdMasked, summary.merchantIdMasked);
      }
    );
  });
});

describe('Fase 1.2 — Correção A: Bloqueio definitivo do PIX em produção', () => {
  it('13. PIX em produção é bloqueado em create-order, pay, processPixPayment e payment-capabilities (zero QR Code fictício)', async () => {
    const prodService = new RedePaymentService({
      fetchFn: async () => jsonResponse({ access_token: 'tok', expires_in: 1440 }),
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'prod-secret',
      }),
    });

    // 1) Serviço direto nunca gera QR Code fictício em produção
    const directPix = await prodService.processPixPayment({
      orderId: 700,
      amount: 497,
      customer: { name: 'Ana', email: 'ana@example.com' },
    });
    assert.equal(directPix.success, false);
    assert.equal(directPix.errorCode, 'PIX_UNAVAILABLE_IN_PRODUCTION');
    assert.equal(directPix.pixQrCode, undefined);
    assert.equal(directPix.pixQrCodeText, undefined);
    assert.equal(directPix.transactionId, '');

    const { client: mockSb, state } = createMockSupabase();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: prodService,
          })
        );
      },
      async baseUrl => {
        // 2) Endpoint de capacidades indica autoridade do backend
        const capRes = await fetch(`${baseUrl}/api/checkout/payment-capabilities`);
        const caps = await capRes.json();
        assert.equal(capRes.status, 200);
        assert.equal(caps.environment, 'production');
        assert.equal(caps.credit_card, true);
        assert.equal(caps.pix, false);
        assert.equal(caps.pix_sandbox_confirmation, false);
        assert.ok(caps.pix_unavailable_reason);

        // 3) POST /api/checkout/pay bloqueia PIX em produção antes de gravar pagamento
        const payRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'pix' }),
        });
        const payBody = await payRes.json();
        assert.equal(payRes.status, 400);
        assert.equal(payBody.code, 'PIX_UNAVAILABLE_IN_PRODUCTION');
        assert.equal(payBody.pix_qr_code, undefined);
        assert.equal(state.paymentInserts.length, 0);
        assert.equal(state.confirmRpcCalls.length, 0);
        assert.equal(state.grantedAccesses.length, 0);

        // 4) POST /api/checkout/create-order bloqueia PIX em produção (usando oferta seed offline)
        const offlineApp = express();
        offlineApp.use(express.json());
        offlineApp.use(
          '/api',
          createCommercialRouter(() => null, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: prodService,
          })
        );
        const srv2 = http.createServer(offlineApp);
        await new Promise<void>(r => srv2.listen(0, '127.0.0.1', r));
        const addr2 = srv2.address();
        const port2 = typeof addr2 === 'object' && addr2 ? addr2.port : 0;
        try {
          const createRes = await fetch(`http://127.0.0.1:${port2}/api/checkout/create-order`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: 1, paymentMethod: 'pix' }),
          });
          const createBody = await createRes.json();
          assert.equal(createRes.status, 400);
          assert.equal(createBody.code, 'PIX_UNAVAILABLE_IN_PRODUCTION');
        } finally {
          await new Promise<void>(r => srv2.close(() => r()));
        }
      }
    );
  });

  it('14. Confirmação manual de PIX sandbox é bloqueada em produção e em sandbox com credenciais reais (HTTP 403)', async () => {
    const prodService = new RedePaymentService({
      fetchFn: async () => jsonResponse({}),
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'prod-secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: prodService,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/orders/101/confirm-sandbox-pix`, {
          method: 'POST',
        });
        const body = await res.json();
        assert.equal(res.status, 403);
        assert.equal(body.code, 'SANDBOX_PIX_DISABLED');
        assert.equal(state.confirmRpcCalls.length, 0);
        assert.equal(state.grantedAccesses.length, 0);
      }
    );
  });
});

describe('Fase 1.2 — Correção B: Conciliação, consulta por reference e reversão controlada', () => {
  it('15. Falha em confirm_order_payment após aprovação consulta estado na Rede antes de estornar, registra auditoria e nunca libera acesso', async () => {
    // Subcaso A: Estorno síncrono 359 bem-sucedido
    const callSequenceA: string[] = [];
    const serviceA = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-rev-a', expires_in: 1440 });
        }
        callSequenceA.push(`${method} ${url}`);
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          return jsonResponse({ tid: 'TID-REV-OK', returnCode: '00', returnMessage: 'Success.', amount: 49700 });
        }
        if (method === 'GET' && url.includes('/v2/transactions/TID-REV-OK')) {
          return jsonResponse({
            authorization: { tid: 'TID-REV-OK', status: 'Approved', returnCode: '00', amount: 49700 },
          });
        }
        if (method === 'POST' && url.includes('/v2/transactions/TID-REV-OK/refunds')) {
          return jsonResponse({ tid: 'TID-REV-OK', refundId: 'REF-AUTO-1', returnCode: '359', returnMessage: 'Refund successful.' });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const { client: sbA, state: stateA } = createMockSupabase({
      confirmRpcError: { message: 'deadlock on confirm_order_payment' },
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => sbA, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: serviceA,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();

        assert.equal(res.status, 502);
        assert.equal(body.code, 'PAYMENT_CONFIRMATION_FAILED');
        assert.equal(body.reconciliation.reversed, true);
        assert.equal(body.reconciliation.status, 'refunded');
        assert.equal(body.reconciliation.refundId, 'REF-AUTO-1');
        assert.equal(body.reconciliation.requiresManualAction, false);
        assert.equal(stateA.grantedAccesses.length, 0);
        assert.equal(stateA.order.status, 'pending');

        // Verifica ordem estrita: POST /transactions -> GET /transactions/{tid} -> POST /transactions/{tid}/refunds
        assert.equal(callSequenceA.length, 3);
        assert.ok(callSequenceA[0].startsWith('POST ') && callSequenceA[0].endsWith('/v2/transactions'));
        assert.ok(callSequenceA[1].startsWith('GET ') && callSequenceA[1].includes('/v2/transactions/TID-REV-OK'));
        assert.ok(callSequenceA[2].startsWith('POST ') && callSequenceA[2].includes('/v2/transactions/TID-REV-OK/refunds'));

        const actions = stateA.auditInserts.map(a => a.action);
        assert.ok(actions.includes(RECONCILIATION_ACTIONS.CONFIRMATION_FAILED));
        assert.ok(actions.includes(RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED));
      }
    );

    // Subcaso B: Estorno falha na Rede -> registra PAYMENT_AUTO_REVERSAL_FAILED com requires_manual_action: true
    const serviceB = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-rev-b', expires_in: 1440 });
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          return jsonResponse({ tid: 'TID-REV-FAIL', returnCode: '00', returnMessage: 'Success.', amount: 49700 });
        }
        if (method === 'GET' && url.includes('/v2/transactions/TID-REV-FAIL')) {
          return jsonResponse({
            authorization: { tid: 'TID-REV-FAIL', status: 'Approved', returnCode: '00', amount: 49700 },
          });
        }
        if (method === 'POST' && url.includes('/v2/transactions/TID-REV-FAIL/refunds')) {
          return jsonResponse({ tid: 'TID-REV-FAIL', returnCode: '369', returnMessage: 'Refund denied.' }, 422);
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const { client: sbB, state: stateB } = createMockSupabase({
      confirmRpcError: { message: 'database connection reset' },
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => sbB, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: serviceB,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 502);
        assert.equal(body.reconciliation.reversed, false);
        assert.equal(body.reconciliation.status, 'refund_failed');
        assert.equal(body.reconciliation.requiresManualAction, true);
        assert.equal(stateB.grantedAccesses.length, 0);

        const failAudit = stateB.auditInserts.find(a => a.action === RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED);
        assert.ok(failAudit);
        assert.equal(failAudit.details.requires_manual_action, true);
        assert.equal(failAudit.details.transaction_id, 'TID-REV-FAIL');
      }
    );
  });

  it('16. Timeout registra pendência e bloqueia nova cobrança quando Rede confirma Approved; libera retry apenas com código 78', async () => {
    let phase: 'timeout' | 'lookup-approved' | 'lookup-78' | 'lookup-error' = 'timeout';
    let postChargeCount = 0;

    const redeService = new RedePaymentService({
      timeoutMs: 40,
      fetchFn: (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';

        if (url.endsWith('/oauth2/token')) {
          return Promise.resolve(jsonResponse({ access_token: 'tok-to', expires_in: 1440 }));
        }

        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-101')) {
          if (phase === 'lookup-approved') {
            return Promise.resolve(
              jsonResponse({
                authorization: {
                  tid: 'TID-AFTER-TIMEOUT',
                  status: 'Approved',
                  returnCode: '00',
                  amount: 49700,
                },
              })
            );
          }
          if (phase === 'lookup-78') {
            return Promise.resolve(
              jsonResponse({ returnCode: '78', returnMessage: 'Transaction does not exist.' }, 404)
            );
          }
          return Promise.resolve(jsonResponse({ returnMessage: 'Gateway unavailable' }, 503));
        }

        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          postChargeCount++;
          if (phase === 'timeout') {
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                const e = new Error('aborted');
                e.name = 'AbortError';
                reject(e);
              });
            });
          }
          return Promise.resolve(
            jsonResponse({ tid: 'TID-RETRY-OK', returnCode: '00', returnMessage: 'Success.', amount: 49700 })
          );
        }

        return Promise.resolve(jsonResponse({}, 404));
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase();
    const { service: idemA } = createTestIdempotency();

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idemA,
          })
        );
      },
      async baseUrl => {
        const doPay = () =>
          fetch(`${baseUrl}/api/checkout/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
          });

        // 1) Timeout -> 504 + registra PAYMENT_GATEWAY_TIMEOUT_PENDING
        const r1 = await doPay();
        assert.equal(r1.status, 504);
        assert.equal(postChargeCount, 1);
        assert.ok(state.auditInserts.some(a => a.action === RECONCILIATION_ACTIONS.GATEWAY_TIMEOUT_PENDING));

        // 2) Nova tentativa enquanto consulta retorna erro (503) -> bloqueia (409) sem cobrar
        phase = 'lookup-error';
        const rErr = await doPay();
        const bErr = await rErr.json();
        assert.equal(rErr.status, 409);
        assert.equal(bErr.code, 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED');
        assert.equal(postChargeCount, 1);

        // 3) Nova tentativa quando Rede confirma Approved -> bloqueia (409) em reconciliation_pending sem cobrar novamente
        phase = 'lookup-approved';
        const r2 = await doPay();
        const b2 = await r2.json();
        assert.equal(r2.status, 409);
        assert.equal(b2.code, 'PAYMENT_RECONCILIATION_REQUIRED');
        assert.equal(b2.transaction_id, 'TID-AFTER-TIMEOUT');
        assert.equal(postChargeCount, 1);
      }
    );

    // 4) Em pedido distinto após timeout + janela decorrida + 3 consultas 78 consecutivas -> libera retry com segurança
    phase = 'timeout';
    const { client: mockSbRetry, state: retryState } = createMockSupabase();
    const { service: idemRetry } = createTestIdempotency({ maxLookupAttempts: 3, lookupIntervalMs: 5, unknownRetryGraceMs: 0 });
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSbRetry, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idemRetry,
          })
        );
      },
      async baseUrl => {
        const doPay = () =>
          fetch(`${baseUrl}/api/checkout/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
          });

        const rTimeout = await doPay();
        assert.equal(rTimeout.status, 504);

        phase = 'lookup-78';
        const r3 = await doPay();
        const b3 = await r3.json();
        assert.equal(r3.status, 200);
        assert.equal(b3.status, 'paid');
        assert.equal(b3.transaction_id, 'TID-RETRY-OK');
        assert.ok(retryState.auditInserts.some(a => a.action === RECONCILIATION_ACTIONS.RECONCILIATION_RESOLVED));
      }
    );
  });

  it('17. Consulta por reference (GET /v2/transactions?reference=...) trata encontrada, código 78 e erro de comunicação', async () => {
    let mode: 'found' | 'not-found' | 'server-error' = 'found';
    const capturedUrls: string[] = [];

    const service = new RedePaymentService({
      fetchFn: async input => {
        const url = String(input);
        capturedUrls.push(url);
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-ref', expires_in: 1440 });
        }
        if (mode === 'found') {
          return jsonResponse({
            authorization: {
              tid: 'TID-BY-REF',
              reference: 'ORD-505',
              status: 'Approved',
              returnCode: '00',
              amount: 29900,
            },
          });
        }
        if (mode === 'not-found') {
          return jsonResponse({ returnCode: '78', returnMessage: 'Transaction does not exist.' }, 404);
        }
        return jsonResponse({ returnMessage: 'Internal error' }, 500);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const ref = buildOrderReference(505);
    assert.equal(ref, 'ORD-505');

    mode = 'found';
    const foundRes = await service.getTransactionByReference(ref);
    assert.equal(foundRes.found, true);
    assert.equal(foundRes.notFound, false);
    assert.equal(foundRes.transaction?.transactionId, 'TID-BY-REF');
    assert.equal(foundRes.transaction?.status, 'Approved');
    assert.equal(foundRes.transaction?.amount, 299);
    assert.ok(capturedUrls.some(u => u.endsWith('/v2/transactions?reference=ORD-505')));

    mode = 'not-found';
    const notFoundRes = await service.getTransactionByReference(ref);
    assert.equal(notFoundRes.found, false);
    assert.equal(notFoundRes.notFound, true);
    assert.equal(notFoundRes.returnCode, '78');

    mode = 'server-error';
    const errRes = await service.getTransactionByReference(ref);
    assert.equal(errRes.found, false);
    assert.equal(errRes.notFound, false);
    assert.equal(errRes.errorCode, 'REDE_COMMUNICATION_ERROR');
  });

  it('18. Prevenção de estorno duplicado bloqueia segundo POST /refunds tanto por estado na Rede quanto por audit_logs', async () => {
    let refundPostCalls = 0;

    // Caso A: Transação já consta como Refunded na Rede (via refunds[].status = 'Done')
    const alreadyRefundedService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-dup-ref', expires_in: 1440 });
        }
        if (init?.method === 'GET' && url.includes('/v2/transactions/TID-ALREADY-REF')) {
          return jsonResponse({
            authorization: { tid: 'TID-ALREADY-REF', status: 'Approved', returnCode: '00', amount: 49700 },
            refunds: [{ refundId: 'REF-PREV', status: 'Done', amount: 49700 }],
          });
        }
        if (init?.method === 'POST' && url.includes('/refunds')) {
          refundPostCalls++;
          return jsonResponse({ tid: 'TID-ALREADY-REF', returnCode: '359' });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const { client: sbA } = createMockSupabase();
    const resA = await handlePostApprovalConfirmationFailure({
      sb: sbA,
      redeService: alreadyRefundedService,
      order: { id: 101, user_id: 42, total_amount: 497 },
      paymentResult: {
        success: true,
        provider: 'rede',
        environment: 'production',
        transactionId: 'TID-ALREADY-REF',
        status: 'Approved',
        amount: 497,
      },
      customer: { name: 'Mariana', email: 'mariana@example.com' },
      rpcError: new Error('rpc failed'),
      attemptedReversals: new Set<string>(),
    });

    assert.equal(resA.status, 'already_reversed');
    assert.equal(resA.attempted, false);
    assert.equal(refundPostCalls, 0);

    // Caso B: Segunda tentativa para mesmo TID já registrado em audit_logs -> bloqueada antes de chamar Rede
    const resB = await handlePostApprovalConfirmationFailure({
      sb: sbA,
      redeService: alreadyRefundedService,
      order: { id: 101, user_id: 42, total_amount: 497 },
      paymentResult: {
        success: true,
        provider: 'rede',
        environment: 'production',
        transactionId: 'TID-ALREADY-REF',
        status: 'Approved',
        amount: 497,
      },
      customer: { name: 'Mariana', email: 'mariana@example.com' },
      rpcError: new Error('rpc failed again'),
      attemptedReversals: new Set<string>(),
    });

    assert.equal(resB.status, 'duplicate_prevented');
    assert.equal(resB.attempted, false);
    assert.equal(refundPostCalls, 0);
  });

  it('19. GET /api/admin/payments/reconciliation-pending identifica pendências que exigem ação manual e exclui casos resolvidos', async () => {
    const { client: mockSb, state } = createMockSupabase();
    const baseTime = Date.now() - 60_000;

    state.auditInserts.push(
      // Pedido 201: timeout pendente (EXIGE AÇÃO MANUAL)
      {
        id: 1,
        action: RECONCILIATION_ACTIONS.GATEWAY_TIMEOUT_PENDING,
        entity_type: 'order',
        entity_id: '201',
        details: { order_id: 201, reference: 'ORD-201', amount: 497, requires_manual_action: true },
        created_at: new Date(baseTime + 1000).toISOString(),
      },
      // Pedido 202: falha pós-aprovação + falha na reversão (EXIGE AÇÃO MANUAL)
      {
        id: 2,
        action: RECONCILIATION_ACTIONS.CONFIRMATION_FAILED,
        entity_type: 'order',
        entity_id: '202',
        details: { order_id: 202, reference: 'ORD-202', transaction_id: 'TID-202', amount: 300, requires_manual_action: true },
        created_at: new Date(baseTime + 2000).toISOString(),
      },
      {
        id: 3,
        action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_FAILED,
        entity_type: 'order',
        entity_id: '202',
        details: { order_id: 202, reference: 'ORD-202', transaction_id: 'TID-202', amount: 300, return_message: 'Refund denied', requires_manual_action: true },
        created_at: new Date(baseTime + 3000).toISOString(),
      },
      // Pedido 203: falha pós-aprovação + estorno 359 concluído (RESOLVIDO -> NÃO DEVE APARECER)
      {
        id: 4,
        action: RECONCILIATION_ACTIONS.CONFIRMATION_FAILED,
        entity_type: 'order',
        entity_id: '203',
        details: { order_id: 203, reference: 'ORD-203', transaction_id: 'TID-203', amount: 150, requires_manual_action: true },
        created_at: new Date(baseTime + 4000).toISOString(),
      },
      {
        id: 5,
        action: RECONCILIATION_ACTIONS.AUTO_REVERSAL_SUCCEEDED,
        entity_type: 'order',
        entity_id: '203',
        details: { order_id: 203, reference: 'ORD-203', transaction_id: 'TID-203', refund_id: 'REF-203', return_code: '359', requires_manual_action: false },
        created_at: new Date(baseTime + 5000).toISOString(),
      }
    );

    await withTestServer(
      app => {
        app.use(
          '/api/admin',
          createAdminRouter(() => mockSb, [], fakeAdminMiddleware, fakeAdminMiddleware)
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/admin/payments/reconciliation-pending`);
        const body = await res.json();
        assert.equal(res.status, 200);
        assert.equal(body.pending_count, 2);
        const orderIds = body.items.map((i: any) => i.order_id).sort((a: number, b: number) => a - b);
        assert.deepEqual(orderIds, [201, 202]);

        const item202 = body.items.find((i: any) => i.order_id === 202);
        assert.equal(item202.status, 'confirmation_failed_reversal_failed');
        assert.equal(item202.transaction_id, 'TID-202');
        assert.equal(item202.requires_manual_action, true);
      }
    );
  });
});

describe('Fase 1.2 — Correção D: Limpeza de PAN/CVV e proteção contra duplo envio no frontend', () => {
  it('20. Limpa PAN e CVV em sucesso e em erro, preserva campos não sensíveis, bloqueia duplo clique e filtra PIX em produção', async () => {
    let cardState = {
      cardNumber: '5448 2800 0000 0007',
      cardHolderName: 'MARIANA SILVA',
      expirationMonth: '12',
      expirationYear: '2029',
      securityCode: '987',
      installments: 3,
    };

    const guard = createSubmitGuard();
    let releaseRun!: () => void;
    const barrier = new Promise<void>(r => {
      releaseRun = r;
    });

    // 1) Fluxo bem-sucedido + bloqueio síncrono de duplo clique
    const firstCall = executeProtectedCardSubmit({
      guard,
      isCreditCard: true,
      onClearSensitiveFields: () => {
        cardState = clearSensitiveCardFields(cardState);
      },
      run: async () => {
        await barrier;
        return 'ok';
      },
    });

    // Segundo clique imediato enquanto o primeiro está em voo é bloqueado
    const duplicateClick = await executeProtectedCardSubmit({
      guard,
      isCreditCard: true,
      onClearSensitiveFields: () => {
        cardState = clearSensitiveCardFields(cardState);
      },
      run: async () => 'should-not-run',
    });
    assert.equal(duplicateClick.executed, false);
    assert.equal(guard.isLocked(), true);

    releaseRun();
    const firstResult = await firstCall;
    assert.equal(firstResult.executed, true);
    assert.equal(firstResult.result, 'ok');
    assert.equal(guard.isLocked(), false);
    assert.equal(cardState.cardNumber, '');
    assert.equal(cardState.securityCode, '');
    assert.equal(cardState.cardHolderName, 'MARIANA SILVA');
    assert.equal(cardState.installments, 3);

    // 2) Fluxo com exceção/erro TAMBÉM limpa PAN e CVV no finally e libera o lock
    cardState = {
      ...cardState,
      cardNumber: '5448 2800 0000 0007',
      securityCode: '456',
    };

    await assert.rejects(
      () =>
        executeProtectedCardSubmit({
          guard,
          isCreditCard: true,
          onClearSensitiveFields: () => {
            cardState = clearSensitiveCardFields(cardState);
          },
          run: async () => {
            throw new Error('Gateway 503');
          },
        }),
      /Gateway 503/
    );

    assert.equal(cardState.cardNumber, '');
    assert.equal(cardState.securityCode, '');
    assert.equal(guard.isLocked(), false);

    // 3) Filtro de capacidades oculta PIX em produção
    const prodMethods = filterEnabledPaymentMethods(['credit_card', 'pix'], {
      provider: 'rede',
      environment: 'production',
      credit_card: true,
      pix: false,
      pix_sandbox_confirmation: false,
      pix_unavailable_reason: 'Indisponível em produção',
    });
    assert.deepEqual(prodMethods, ['credit_card']);
  });
});

describe('Fase 1.2 — Correção C: Idempotência distribuída (Upstash Redis REST) e concorrência multi-instância', () => {
  it('21. Múltiplas instâncias Vercel paralelas (3 instâncias independentes) cobram exatamente 1 vez e retornam 409 PAYMENT_IN_PROGRESS às demais', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    const { client: sharedSb, state: sbState } = createMockSupabase();

    let totalRedeChargeCalls = 0;
    let releaseRede!: () => void;
    const redeBarrier = new Promise<void>(resolve => {
      releaseRede = resolve;
    });

    const makeRedeService = () =>
      new RedePaymentService({
        fetchFn: async (input, init) => {
          const url = String(input);
          if (url.endsWith('/oauth2/token')) {
            return jsonResponse({ access_token: 'tok-multi', expires_in: 1440 });
          }
          if (init?.method === 'POST' && url.endsWith('/v2/transactions')) {
            totalRedeChargeCalls++;
            await redeBarrier;
            return jsonResponse({
              tid: 'TID-MULTI-ONLY-ONE',
              returnCode: '00',
              returnMessage: 'Success.',
              amount: 49700,
            });
          }
          return jsonResponse({}, 404);
        },
        envProvider: () => ({
          REDE_ENVIRONMENT: 'production',
          REDE_MERCHANT_ID: '37451853',
          REDE_CLIENT_ID: '37451853',
          REDE_CLIENT_SECRET: 'secret',
        }),
      });

    // Cria 3 servidores Express completamente independentes (simulando 3 containers Vercel paralelos)
    const startInstance = async () => {
      const app = express();
      app.use(express.json());
      const idem = new PaymentIdempotencyService({ executor: sharedRedis, lookupIntervalMs: 5 });
      app.use(
        '/api',
        createCommercialRouter(() => sharedSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
          redeService: makeRedeService(),
          idempotencyService: idem,
        })
      );
      const srv = http.createServer(app);
      await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      return {
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>(r => srv.close(() => r())),
      };
    };

    const [instA, instB, instC] = await Promise.all([startInstance(), startInstance(), startInstance()]);
    try {
      const payload = JSON.stringify({
        orderId: 101,
        paymentMethod: 'credit_card',
        cardData: createValidCard(),
      });
      const fire = (baseUrl: string) =>
        fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        }).then(async r => ({ status: r.status, body: await r.json() }));

      const pA = fire(instA.url);
      await new Promise(r => setTimeout(r, 35));
      const [resB, resC] = await Promise.all([fire(instB.url), fire(instC.url)]);

      // Instâncias concorrentes B e C bloqueadas imediatamente com 409 PAYMENT_IN_PROGRESS
      assert.equal(resB.status, 409);
      assert.equal(resB.body.code, 'PAYMENT_IN_PROGRESS');
      assert.equal(resC.status, 409);
      assert.equal(resC.body.code, 'PAYMENT_IN_PROGRESS');

      releaseRede();
      const resA = await pA;
      assert.equal(resA.status, 200);
      assert.equal(resA.body.status, 'paid');
      assert.equal(resA.body.transaction_id, 'TID-MULTI-ONLY-ONE');

      // Critério obrigatório: EXATAMENTE 1 cobrança enviada à Rede e 1 confirmação no banco
      assert.equal(totalRedeChargeCalls, 1);
      assert.equal(sbState.confirmRpcCalls.length, 1);

      const attempt = await new PaymentIdempotencyService({ executor: sharedRedis }).getAttempt(101, 'production');
      assert.equal(attempt?.status, 'approved');
      assert.equal(attempt?.transactionId, 'TID-MULTI-ONLY-ONE');
    } finally {
      await Promise.all([instA.close(), instB.close(), instC.close()]);
    }
  });

  it('22. Heartbeat renova lock ativo com controle de propriedade e liberação Lua nunca remove lock de outra instância', async () => {
    // Parte A: Heartbeat mantém o lock vivo além do lease inicial
    const liveRedis = new InMemoryRedisExecutor();
    const idemLive = new PaymentIdempotencyService({
      executor: liveRedis,
      leaseMs: 120,
      renewIntervalMs: 35,
    });

    const lockLive = await idemLive.acquireOrderLock(501, 'production');
    assert.ok(lockLive);
    await new Promise(r => setTimeout(r, 200)); // maior que leaseMs (120ms)
    assert.equal(await lockLive.verifyOwnership(), true);
    assert.equal(lockLive.isLost(), false);

    // Enquanto renovado, segunda tentativa não consegue adquirir
    const blockedLock = await idemLive.acquireOrderLock(501, 'production');
    assert.equal(blockedLock, null);
    assert.equal(await lockLive.release(), true);

    // Parte B: Relógio virtual simula expiração do lock A e aquisição legítima por instância B
    let virtualNow = 1_700_000_000_000;
    const clockRedis = new InMemoryRedisExecutor({ nowProvider: () => virtualNow });
    const idemClock = new PaymentIdempotencyService({
      executor: clockRedis,
      leaseMs: 20_000,
      renewIntervalMs: 0, // sem timer real para controle determinístico
      nowProvider: () => virtualNow,
    });

    const lockA = await idemClock.acquireOrderLock(502, 'production');
    assert.ok(lockA);

    // Avança o relógio além do TTL -> lock A expira
    virtualNow += 25_000;
    const lockB = await idemClock.acquireOrderLock(502, 'production');
    assert.ok(lockB);
    assert.notEqual(lockA.ownerToken, lockB.ownerToken);

    // Instância A atrasada tenta renovar e liberar -> ambas operações devem falhar (retornar false)
    assert.equal(await lockA.renewOnce(), false);
    assert.equal(lockA.isLost(), true);
    assert.equal(await lockA.release(), false);

    // Lock de B permanece intacto!
    assert.equal(await lockB.verifyOwnership(), true);
    assert.equal(await lockB.release(), true);
  });

  it('23. Queda de instância durante chamada à Rede e expiração de lock em processamento NUNCA liberam cobrança duplicada (janela de propagação + polling)', async () => {
    let virtualNow = 1_700_000_000_000;
    const sharedRedis = new InMemoryRedisExecutor({ nowProvider: () => virtualNow });
    let redePostCalls = 0;
    let lookupCalls = 0;
    let redeLookupMode: 'approved' | 'not-found' = 'approved';

    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-crash', expires_in: 1440 });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=')) {
          lookupCalls++;
          if (redeLookupMode === 'approved') {
            return jsonResponse({
              authorization: { tid: 'TID-CRASH-APPROVED', status: 'Approved', returnCode: '00', amount: 49700 },
            });
          }
          return jsonResponse({ returnCode: '78', returnMessage: 'Transaction does not exist.' }, 404);
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          redePostCalls++;
          return jsonResponse({ tid: 'TID-SAFE-RETRY', returnCode: '00', returnMessage: 'Success.', amount: 49700 });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const makeIdem = () =>
      new PaymentIdempotencyService({
        executor: sharedRedis,
        leaseMs: 20_000,
        renewIntervalMs: 0,
        unknownRetryGraceMs: 30_000,
        maxLookupAttempts: 3,
        lookupIntervalMs: 0,
        nowProvider: () => virtualNow,
        sleepFn: async () => {},
      });

    // --- Cenário A: Instância 1 adquire lock, persiste `processing`, envia à Rede e CAI sem executar finally ---
    const idemInst1 = makeIdem();
    const crashedLock = await idemInst1.acquireOrderLock(101, 'production');
    assert.ok(crashedLock);
    await idemInst1.markAttemptProcessing({
      orderId: 101,
      amount: 497,
      lock: crashedLock,
      redeEnvironment: 'production',
    });

    // Lock expira após 22s (instância 1 caiu / ou está travada)
    virtualNow += 22_000;

    // Instância 2 chega após expiração do lock e consulta Rede -> Rede já aprovou -> BLOQUEIA sem cobrar!
    redeLookupMode = 'approved';
    const { client: sbA } = createMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => sbA, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: makeIdem(),
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 409);
        assert.equal(body.code, 'PAYMENT_RECONCILIATION_REQUIRED');
        assert.equal(body.transaction_id, 'TID-CRASH-APPROVED');
        assert.equal(redePostCalls, 0);
      }
    );

    // --- Cenário B: Queda/expiração com resposta 78 IMEDIATA dentro da janela de 30s -> NÃO libera ainda! ---
    const lock102 = await idemInst1.acquireOrderLock(102, 'production');
    assert.ok(lock102);
    await idemInst1.markAttemptProcessing({
      orderId: 102,
      amount: 497,
      lock: lock102,
      redeEnvironment: 'production',
    });

    // Avança 22s: lock expirou (>20s), mas ainda dentro da janela de propagação (30s)
    virtualNow += 22_000;
    redeLookupMode = 'not-found';
    lookupCalls = 0;

    const { client: sbB } = createMockSupabase({
      order: {
        id: 102,
        user_id: 42,
        status: 'pending',
        total_amount: 497,
        installments_chosen: 1,
        max_installments_snapshot: 12,
        access_conditions_snapshot: { allow_cash_payment: true, accepted_payment_methods: ['credit_card'] },
        coupon_code: null,
      },
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => sbB, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: makeIdem(),
          })
        );
      },
      async baseUrl => {
        // 1ª tentativa após lock expirar mas ainda em t=22s (< 30s): BLOQUEADA mesmo com 3 consultas 78!
        const resEarly = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 102, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const bodyEarly = await resEarly.json();
        assert.equal(resEarly.status, 409);
        assert.equal(bodyEarly.code, 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED');
        assert.equal(lookupCalls, 3);
        assert.equal(redePostCalls, 0);
        assert.ok(bodyEarly.retry_after_ms > 0);

        // 2ª tentativa após decorrer janela completa (> 30s) + 3 consultas 78 consecutivas: AGORA libera com segurança!
        virtualNow += 15_000; // total 37s desde startedAt
        lookupCalls = 0;
        const resAfterGrace = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 102, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const bodyAfterGrace = await resAfterGrace.json();
        assert.equal(resAfterGrace.status, 200);
        assert.equal(bodyAfterGrace.status, 'paid');
        assert.equal(lookupCalls, 3);
        assert.equal(redePostCalls, 1);
      }
    );
  });

  it('24. Timeout pós-envio detecta transação disponibilizada com atraso na 2ª consulta controlada e impede cobrança dupla', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    let postCalls = 0;
    let getByRefCalls = 0;

    const redeService = new RedePaymentService({
      timeoutMs: 35,
      fetchFn: (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return Promise.resolve(jsonResponse({ access_token: 'tok-delay', expires_in: 1440 }));
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          postCalls++;
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('aborted');
              e.name = 'AbortError';
              reject(e);
            });
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-101')) {
          getByRefCalls++;
          // Simula atraso de indexação na Rede: 1ª consulta retorna 78, 2ª consulta retorna Approved!
          if (getByRefCalls === 1) {
            return Promise.resolve(jsonResponse({ returnCode: '78', returnMessage: 'Not indexed yet.' }, 404));
          }
          return Promise.resolve(
            jsonResponse({
              authorization: {
                tid: 'TID-DELAYED-INDEX',
                status: 'Approved',
                returnCode: '00',
                amount: 49700,
              },
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const { client: mockSb } = createMockSupabase();
    const idem = new PaymentIdempotencyService({
      executor: sharedRedis,
      maxLookupAttempts: 3,
      lookupIntervalMs: 5,
      unknownRetryGraceMs: 0, // mesmo sem grace, o polling repetido captura o atraso de indexação!
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
      },
      async baseUrl => {
        const r1 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        assert.equal(r1.status, 504);
        assert.equal(postCalls, 1);

        const r2 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const b2 = await r2.json();
        assert.equal(r2.status, 409);
        assert.equal(b2.code, 'PAYMENT_RECONCILIATION_REQUIRED');
        assert.equal(b2.transaction_id, 'TID-DELAYED-INDEX');
        assert.equal(getByRefCalls, 2);
        assert.equal(postCalls, 1); // NENHUMA segunda cobrança!
      }
    );
  });

  it('25. Redis não configurado ou indisponível em produção/Vercel bloqueia com HTTP 503 IDEMPOTENCY_STORE_UNAVAILABLE (zero fallback em memória)', async () => {
    let redeCalls = 0;
    const prodRede = new RedePaymentService({
      fetchFn: async () => {
        redeCalls++;
        return jsonResponse({ access_token: 'should-never-call', expires_in: 1440 });
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const { client: mockSb } = createMockSupabase();

    // Caso A: Produção sem UPSTASH_REDIS_REST_URL / TOKEN -> 503
    const unconfiguredIdem = new PaymentIdempotencyService({
      envProvider: () => ({ REDE_ENVIRONMENT: 'production' }),
    });
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: prodRede,
            idempotencyService: unconfiguredIdem,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, 'IDEMPOTENCY_STORE_UNAVAILABLE');
        assert.equal(redeCalls, 0);
      }
    );

    // Caso B: Upstash Redis configurado mas conexão cai / retorna HTTP 500 -> 503
    const brokenRedisIdem = new PaymentIdempotencyService({
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        UPSTASH_REDIS_REST_URL: 'https://redis.upstash.test',
        UPSTASH_REDIS_REST_TOKEN: 'super-secret-upstash-token',
      }),
      fetchFn: async () => {
        throw new Error('ECONNREFUSED');
      },
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: prodRede,
            idempotencyService: brokenRedisIdem,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, 'IDEMPOTENCY_STORE_UNAVAILABLE');
        assert.equal(JSON.stringify(body).includes('super-secret-upstash-token'), false);
        assert.equal(redeCalls, 0);
      }
    );

    // Caso C: Redis fica indisponível no meio do checkout (executor simulado) -> 503
    const flappingRedis = new InMemoryRedisExecutor();
    flappingRedis.setUnavailable('Redis em manutenção');
    const flappingIdem = new PaymentIdempotencyService({ executor: flappingRedis });
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: prodRede,
            idempotencyService: flappingIdem,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, 'IDEMPOTENCY_STORE_UNAVAILABLE');
        assert.equal(redeCalls, 0);
      }
    );
  });

  it('26. Recuperação após cold start: nova instância sem estado em memória recupera estado do Redis e impede cobrança duplicada', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    const { client: sharedSb } = createMockSupabase();
    let redePostCalls = 0;

    const makeRede = (shouldTimeout: boolean) =>
      new RedePaymentService({
        timeoutMs: 35,
        fetchFn: (input, init) => {
          const url = String(input);
          const method = init?.method || 'GET';
          if (url.endsWith('/oauth2/token')) {
            return Promise.resolve(jsonResponse({ access_token: 'tok-cold', expires_in: 1440 }));
          }
          if (method === 'POST' && url.endsWith('/v2/transactions')) {
            redePostCalls++;
            if (shouldTimeout) {
              return new Promise<Response>((_r, reject) => {
                init?.signal?.addEventListener('abort', () => {
                  const e = new Error('aborted');
                  e.name = 'AbortError';
                  reject(e);
                });
              });
            }
            return Promise.resolve(jsonResponse({ tid: 'TID-COLD-SHOULD-NOT-RUN', returnCode: '00' }));
          }
          if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-101')) {
            return Promise.resolve(
              jsonResponse({
                authorization: { tid: 'TID-COLD-APPROVED', status: 'Approved', returnCode: '00', amount: 49700 },
              })
            );
          }
          return Promise.resolve(jsonResponse({}, 404));
        },
        envProvider: () => ({
          REDE_ENVIRONMENT: 'production',
          REDE_MERCHANT_ID: '37451853',
          REDE_CLIENT_ID: '37451853',
          REDE_CLIENT_SECRET: 'secret',
        }),
      });

    // Instância 1 sofre timeout e é encerrada completamente (destruída)
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => sharedSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: makeRede(true),
            idempotencyService: new PaymentIdempotencyService({ executor: sharedRedis, lookupIntervalMs: 5 }),
          })
        );
      },
      async baseUrl => {
        const res1 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        assert.equal(res1.status, 504);
      }
    );

    // Cold Start: Instância 2 completamente nova (memória vazia) sobe conectada ao mesmo Redis
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => sharedSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: makeRede(false),
            idempotencyService: new PaymentIdempotencyService({ executor: sharedRedis, lookupIntervalMs: 5 }),
          })
        );
      },
      async baseUrl => {
        const res2 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body2 = await res2.json();
        assert.equal(res2.status, 409);
        assert.equal(body2.code, 'PAYMENT_RECONCILIATION_REQUIRED');
        assert.equal(body2.transaction_id, 'TID-COLD-APPROVED');
        assert.equal(redePostCalls, 1);
      }
    );
  });

  it('27. Tentativa de pagamento após estorno: bloqueia pedido com status refunded e valida estado real na Rede após reversão automática', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    let redePostCalls = 0;
    let lookupStatusAfterReverse: 'Approved' | 'Refunded' = 'Approved';

    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-post-ref', expires_in: 1440 });
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          redePostCalls++;
          return jsonResponse({
            tid: `TID-POST-REF-${redePostCalls}`,
            returnCode: '00',
            returnMessage: 'Success.',
            amount: 49700,
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions/TID-POST-REF-1')) {
          return jsonResponse({
            authorization: { tid: 'TID-POST-REF-1', status: 'Approved', returnCode: '00', amount: 49700 },
          });
        }
        if (method === 'POST' && url.includes('/v2/transactions/TID-POST-REF-1/refunds')) {
          return jsonResponse({ tid: 'TID-POST-REF-1', refundId: 'REF-1', returnCode: '359', returnMessage: 'Refunded.' });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-101')) {
          return jsonResponse({
            authorization: {
              tid: 'TID-POST-REF-1',
              status: lookupStatusAfterReverse,
              returnCode: '00',
              amount: 49700,
            },
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    // Subcaso A: Pedido já marcado como `refunded` no banco -> bloqueia com 400 ORDER_NOT_PAYABLE, 0 chamadas Rede
    const { client: refundedDb } = createMockSupabase({
      order: {
        id: 205,
        user_id: 42,
        status: 'refunded',
        total_amount: 497,
        installments_chosen: 1,
        max_installments_snapshot: 12,
        access_conditions_snapshot: { allow_cash_payment: true, accepted_payment_methods: ['credit_card'] },
        coupon_code: null,
      },
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => refundedDb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: new PaymentIdempotencyService({ executor: sharedRedis }),
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 205, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 400);
        assert.equal(body.code, 'ORDER_NOT_PAYABLE');
        assert.equal(redePostCalls, 0);
      }
    );

    // Subcaso B: Pedido pendente após estorno automático (estado `reversed` no Redis)
    const { client: pendingDb, state: pendingState } = createMockSupabase({
      confirmRpcError: { message: 'temporary rpc failure' },
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => pendingDb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: new PaymentIdempotencyService({ executor: sharedRedis }),
          })
        );
      },
      async baseUrl => {
        // 1) RPC falha -> estorno automático 359 -> Redis grava estado `reversed`
        const r1 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        assert.equal(r1.status, 502);
        const att = await new PaymentIdempotencyService({ executor: sharedRedis }).getAttempt(101, 'production');
        assert.equal(att?.status, 'reversed');
        assert.equal(redePostCalls, 1);

        // 2) Se Rede ainda exibir Approved ao consultar -> bloqueia para evitar dupla cobrança!
        lookupStatusAfterReverse = 'Approved';
        const rBlocked = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const bBlocked = await rBlocked.json();
        assert.equal(rBlocked.status, 409);
        assert.equal(bBlocked.code, 'PAYMENT_RECONCILIATION_REQUIRED');
        assert.equal(redePostCalls, 1);

        // 3) Quando estado está `reversed` e Rede confirma `Refunded` -> nova tentativa é permitida com segurança
        await new PaymentIdempotencyService({ executor: sharedRedis }).updateAttemptStatus({
          attempt: att!,
          status: 'reversed',
          redeEnvironment: 'production',
        });
        pendingState.confirmRpcError = null;
        lookupStatusAfterReverse = 'Refunded';
        const rOk = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const bOk = await rOk.json();
        assert.equal(rOk.status, 200);
        assert.equal(bOk.status, 'paid');
        assert.equal(redePostCalls, 2);
      }
    );
  });

  it('28. UpstashRedisRestClient envia formato REST oficial com Bearer token e falha com IdempotencyStoreUnavailableError sem vazar credenciais', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const client = new UpstashRedisRestClient({
      url: 'https://my-upstash.upstash.io/',
      token: 'upstash-token-secret-xyz',
      fetchFn: async (input, init) => {
        calls.push({
          url: String(input),
          headers: (init?.headers || {}) as Record<string, string>,
          body: String(init?.body || ''),
        });
        return jsonResponse({ result: 'OK' });
      },
    });

    const result = await client.execute<string>(['SET', 'pay:lock:order:999', 'tok-1', 'NX', 'PX', 20000]);
    assert.equal(result, 'OK');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://my-upstash.upstash.io');
    assert.equal(calls[0].headers.Authorization, 'Bearer upstash-token-secret-xyz');
    assert.deepEqual(JSON.parse(calls[0].body), ['SET', 'pay:lock:order:999', 'tok-1', 'NX', 'PX', 20000]);

    const failingClient = new UpstashRedisRestClient({
      url: 'https://my-upstash.upstash.io',
      token: 'upstash-token-secret-xyz',
      fetchFn: async () => jsonResponse({ error: 'ERR unauthorized' }, 401),
    });

    await assert.rejects(
      () => failingClient.execute(['GET', 'pay:lock:order:999']),
      (err: any) =>
        err instanceof IdempotencyStoreUnavailableError &&
        err.httpStatus === 503 &&
        !String(err.message).includes('upstash-token-secret-xyz')
    );
  });
});

describe('Fase 1.3 — Auditoria de atomicidade Lua, heartbeat, event loop, Sandbox em Production e segurança pré-lançamento', () => {
  it('29. Perda do lock entre verificação (gate) e gravação atômica de processing bloqueia com 409 e envia 0 cobranças à Rede', async () => {
    let injectedSteal = false;
    const sharedRedis = new InMemoryRedisExecutor();
    sharedRedis.setBeforeCommandHook(async command => {
      // Exatamente no instante anterior à execução do script Lua PF_LUA_BEGIN_PROCESSING,
      // simula outra instância assumindo o lock no Redis após expiração remota.
      if (
        !injectedSteal &&
        command[0] === 'EVAL' &&
        String(command[1] || '').includes('PF_LUA_BEGIN_PROCESSING')
      ) {
        injectedSteal = true;
        sharedRedis.setBeforeCommandHook(null);
        await sharedRedis.execute(['SET', 'pay:lock:order:101', 'other-instance-owner', 'PX', 20000]);
      }
    });

    let redePostCalls = 0;
    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-steal', expires_in: 1440 });
        }
        if (init?.method === 'POST' && url.endsWith('/v2/transactions')) {
          redePostCalls++;
          return jsonResponse({ tid: 'TID-SHOULD-NOT-CHARGE', returnCode: '00' });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        VERCEL_ENV: 'production',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    const { client: mockSb } = createMockSupabase();
    const idem = new PaymentIdempotencyService({ executor: sharedRedis, renewIntervalMs: 0 });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 409);
        assert.equal(body.code, 'PAYMENT_IN_PROGRESS');
        assert.equal(redePostCalls, 0);

        // Confirma que o estado processing NÃO foi gravado e o lock da outra instância permaneceu intacto
        const attempt = await idem.getAttempt(101, 'sandbox');
        assert.equal(attempt, null);
        const lockVal = await sharedRedis.execute<string | null>(['GET', 'pay:lock:order:101']);
        assert.equal(lockVal, 'other-instance-owner');
      }
    );
  });

  it('30. Duas instâncias tentando gravar processing simultaneamente via script Lua atômico: apenas 1 vence e a outra é bloqueada', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    const idemA = new PaymentIdempotencyService({ executor: sharedRedis, renewIntervalMs: 0 });
    const idemB = new PaymentIdempotencyService({ executor: sharedRedis, renewIntervalMs: 0 });

    const lockA = await idemA.acquireOrderLock(701, 'production');
    assert.ok(lockA);

    // Simula instância B com handle stale/fictício tentando disputar beginAttemptProcessingAtomically em paralelo
    const fakeStaleLockB = {
      ...lockA,
      ownerToken: 'stale-owner-b',
      isLost: () => false,
      hasLeaseExpiredLocally: () => false,
      markLost: () => {},
    };

    const [resA, resB] = await Promise.all([
      idemA.beginAttemptProcessingAtomically({
        orderId: 701,
        amount: 497,
        lock: lockA,
        redeEnvironment: 'production',
      }),
      idemB.beginAttemptProcessingAtomically({
        orderId: 701,
        amount: 497,
        lock: fakeStaleLockB,
        redeEnvironment: 'production',
      }),
    ]);

    assert.equal(resA.ok, true);
    assert.equal(resA.attempt?.status, 'processing');
    assert.equal(resA.attempt?.reference, 'ORD-701');
    assert.equal(resB.ok, false);
    assert.equal(resB.reason, 'lock_lost');

    // Mesmo que a própria detentora do lock tente gravar processing novamente enquanto já está `processing`, o Lua bloqueia!
    const resSecond = await idemA.beginAttemptProcessingAtomically({
      orderId: 701,
      amount: 497,
      lock: lockA,
      redeEnvironment: 'production',
    });
    assert.equal(resSecond.ok, false);
    assert.equal(resSecond.reason, 'attempt_blocked');
    assert.equal(resSecond.blockingStatus, 'processing');
  });

  it('31. Instância antiga tentando sobrescrever estado novo é rejeitada atomicamente (stale_attempt e terminal_state_protected)', async () => {
    let virtualNow = 1_700_000_000_000;
    const sharedRedis = new InMemoryRedisExecutor({ nowProvider: () => virtualNow });
    const idem = new PaymentIdempotencyService({
      executor: sharedRedis,
      leaseMs: 20_000,
      renewIntervalMs: 0,
      nowProvider: () => virtualNow,
    });

    // Tentativa 1 (Instância A) grava processing e é negada
    const lockA = await idem.acquireOrderLock(702, 'production');
    assert.ok(lockA);
    const beginA = await idem.beginAttemptProcessingAtomically({
      orderId: 702,
      amount: 497,
      lock: lockA,
      redeEnvironment: 'production',
    });
    assert.equal(beginA.ok, true);
    const attemptA = beginA.attempt!;
    const deniedA = await idem.updateAttemptStatus({
      attempt: attemptA,
      status: 'denied',
      redeEnvironment: 'production',
      returnCode: '51',
    });
    assert.equal(deniedA.updated, true);
    await lockA.release();

    // Tentativa 2 (Instância B) inicia nova tentativa (version 2) e aprova
    const lockB = await idem.acquireOrderLock(702, 'production');
    assert.ok(lockB);
    const beginB = await idem.beginAttemptProcessingAtomically({
      orderId: 702,
      amount: 497,
      lock: lockB,
      redeEnvironment: 'production',
      expectedPrevAttemptId: attemptA.attemptId,
      previousVersion: attemptA.version,
    });
    assert.equal(beginB.ok, true);
    const attemptB = beginB.attempt!;
    assert.equal(attemptB.version, 2);

    const approvedB = await idem.updateAttemptStatus({
      attempt: attemptB,
      status: 'approved',
      redeEnvironment: 'production',
      transactionId: 'TID-NEW-APPROVED',
      gatewayStatus: 'Approved',
      returnCode: '00',
    });
    assert.equal(approvedB.updated, true);

    // Instância A antiga acorda atrasada e tenta sobrescrever com `timeout_unknown` -> REJEITADA!
    const staleWrite = await idem.updateAttemptStatus({
      attempt: attemptA,
      status: 'timeout_unknown',
      redeEnvironment: 'production',
      returnMessage: 'late stale timeout',
    });
    assert.equal(staleWrite.updated, false);
    assert.equal(staleWrite.reason, 'stale_attempt');

    // Tentativa de rebaixar estado terminal `approved` mesmo com mesmo attemptId -> REJEITADA!
    const downgradeAttempt = await idem.updateAttemptStatus({
      attempt: approvedB.record,
      status: 'denied',
      redeEnvironment: 'production',
    });
    assert.equal(downgradeAttempt.updated, false);
    assert.equal(downgradeAttempt.reason, 'terminal_state_protected');

    // Confirma que o estado `approved` da Instância B permanece intacto no Redis
    const current = await idem.getAttempt(702, 'production');
    assert.equal(current?.attemptId, attemptB.attemptId);
    assert.equal(current?.status, 'approved');
    assert.equal(current?.transactionId, 'TID-NEW-APPROVED');
  });

  it('32. Falha no heartbeat registra falhas consecutivas e marca lock como perdido quando o lease expira sem renovação', async () => {
    let virtualNow = 1_700_000_000_000;
    const sharedRedis = new InMemoryRedisExecutor({ nowProvider: () => virtualNow });
    const heartbeatFailures: Array<{ consecutiveFailures: number; error: string }> = [];
    const lostReasons: string[] = [];

    const idem = new PaymentIdempotencyService({
      executor: sharedRedis,
      leaseMs: 20_000,
      renewIntervalMs: 0,
      nowProvider: () => virtualNow,
      onHeartbeatFailure: info => heartbeatFailures.push(info),
      onLockLost: info => lostReasons.push(info.reason),
    });

    const lock = await idem.acquireOrderLock(703, 'production');
    assert.ok(lock);

    // Simula falha transitória do Redis durante heartbeat (t = +6s, ainda dentro do lease)
    virtualNow += 6_000;
    sharedRedis.setUnavailable('Upstash timeout temporário');
    const r1 = await lock.renewOnce();
    assert.equal(r1, false);
    assert.equal(lock.isLost(), false);
    assert.equal(lock.getHealth().consecutiveRenewFailures, 1);
    assert.equal(heartbeatFailures.length, 1);

    // Redis se recupera em t = +12s -> heartbeat renova com sucesso e zera falhas
    virtualNow += 6_000;
    sharedRedis.setUnavailable(null);
    const r2 = await lock.renewOnce();
    assert.equal(r2, true);
    assert.equal(lock.getHealth().consecutiveRenewFailures, 0);
    assert.equal(lock.getHealth().leaseExpiresAtMs, virtualNow + 20_000);

    // Redis cai novamente e o tempo ultrapassa a validade do lease -> marca lock como perdido
    sharedRedis.setUnavailable('Upstash fora do ar');
    virtualNow += 21_000;
    const r3 = await lock.renewOnce();
    assert.equal(r3, false);
    assert.equal(lock.isLost(), true);
    assert.ok(lostReasons.includes('lease_expired_event_loop_pause'));
  });

  it('33. Event loop pausado além do TTL invalida posse localmente e bloqueia gravação de processing sem chamar a Rede', async () => {
    let virtualNow = 1_700_000_000_000;
    const sharedRedis = new InMemoryRedisExecutor({ nowProvider: () => virtualNow });
    const idem = new PaymentIdempotencyService({
      executor: sharedRedis,
      leaseMs: 20_000,
      renewIntervalMs: 0,
      nowProvider: () => virtualNow,
    });

    const lock = await idem.acquireOrderLock(704, 'production');
    assert.ok(lock);
    assert.equal(lock.hasLeaseExpiredLocally(), false);

    // Simula pausa severa do event loop (GC / freeze de 25s > leaseMs 20s)
    virtualNow += 25_000;

    assert.equal(lock.hasLeaseExpiredLocally(), true);
    assert.equal(await lock.verifyOwnership(), false);
    assert.equal(lock.isLost(), true);

    const beginRes = await idem.beginAttemptProcessingAtomically({
      orderId: 704,
      amount: 497,
      lock,
      redeEnvironment: 'production',
    });
    assert.equal(beginRes.ok, false);
    assert.equal(beginRes.reason, 'lock_lost');
    assert.equal(await idem.getAttempt(704, 'production'), null);
  });

  it('34. Redis indisponível em Vercel Production (mesmo com REDE_ENVIRONMENT=sandbox) bloqueia com HTTP 503 sem fallback em memória', async () => {
    let redeCalls = 0;
    const sandboxOnVercelProd = new RedePaymentService({
      fetchFn: async () => {
        redeCalls++;
        return jsonResponse({ access_token: 'never-called', expires_in: 1440 });
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'production',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    const { client: mockSb } = createMockSupabase();

    // Sem UPSTASH_REDIS_REST_URL / TOKEN em Vercel Production + Sandbox Rede -> fail-closed 503
    const strictIdem = new PaymentIdempotencyService({
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'production',
        REDE_ENVIRONMENT: 'sandbox',
      }),
    });

    assert.equal(strictIdem.isStrictDistributedRequired('sandbox'), true);

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: sandboxOnVercelProd,
            idempotencyService: strictIdem,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const body = await res.json();
        assert.equal(res.status, 503);
        assert.equal(body.code, 'IDEMPOTENCY_STORE_UNAVAILABLE');
        assert.equal(redeCalls, 0);
      }
    );
  });

  it('35. Timeout da Rede seguido de consultas inconclusivas (78 na 1ª e erro 503 na 2ª) mantém bloqueio 409 sem cobrança duplicada', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    let postCalls = 0;
    let lookupCalls = 0;

    const redeService = new RedePaymentService({
      timeoutMs: 35,
      fetchFn: (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return Promise.resolve(jsonResponse({ access_token: 'tok-inc', expires_in: 1440 }));
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          postCalls++;
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('aborted');
              e.name = 'AbortError';
              reject(e);
            });
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-101')) {
          lookupCalls++;
          if (lookupCalls === 1) {
            return Promise.resolve(jsonResponse({ returnCode: '78', returnMessage: 'Not found yet.' }, 404));
          }
          return Promise.resolve(jsonResponse({ returnMessage: 'Upstream gateway error' }, 503));
        }
        return Promise.resolve(jsonResponse({}, 404));
      },
      envProvider: () => ({
        VERCEL_ENV: 'production',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    const { client: mockSb } = createMockSupabase();
    const idem = new PaymentIdempotencyService({
      executor: sharedRedis,
      maxLookupAttempts: 3,
      lookupIntervalMs: 5,
      unknownRetryGraceMs: 0,
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
      },
      async baseUrl => {
        const r1 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        assert.equal(r1.status, 504);
        assert.equal(postCalls, 1);

        const r2 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const b2 = await r2.json();
        assert.equal(r2.status, 409);
        assert.equal(b2.code, 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED');
        assert.equal(lookupCalls, 2);
        assert.equal(postCalls, 1);
      }
    );
  });

  it('36. Resposta 78 imediata seguida de transação Approved (com janela de propagação ativa) encaminha para conciliação e impede duplicidade', async () => {
    let virtualNow = 1_700_000_000_000;
    const sharedRedis = new InMemoryRedisExecutor({ nowProvider: () => virtualNow });
    let postCalls = 0;
    let lookupCalls = 0;
    let lookupPhase: 'early-78' | 'now-approved' = 'early-78';

    const redeService = new RedePaymentService({
      timeoutMs: 35,
      fetchFn: (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return Promise.resolve(jsonResponse({ access_token: 'tok-78-app', expires_in: 1440 }));
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          postCalls++;
          return new Promise<Response>((_r, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('aborted');
              e.name = 'AbortError';
              reject(e);
            });
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-101')) {
          lookupCalls++;
          if (lookupPhase === 'early-78') {
            return Promise.resolve(jsonResponse({ returnCode: '78', returnMessage: 'Not indexed yet.' }, 404));
          }
          return Promise.resolve(
            jsonResponse({
              authorization: { tid: 'TID-78-THEN-APPROVED', status: 'Approved', returnCode: '00', amount: 49700 },
            })
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      },
      envProvider: () => ({
        VERCEL_ENV: 'production',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    const { client: mockSb } = createMockSupabase();
    const idem = new PaymentIdempotencyService({
      executor: sharedRedis,
      maxLookupAttempts: 2,
      lookupIntervalMs: 0,
      unknownRetryGraceMs: 30_000,
      nowProvider: () => virtualNow,
      sleepFn: async () => {},
    });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
      },
      async baseUrl => {
        // 1) Timeout pós-envio
        const r1 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        assert.equal(r1.status, 504);

        // 2) 10s depois: Rede ainda retorna 78 -> janela de 30s bloqueia nova cobrança!
        virtualNow += 10_000;
        const r2 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const b2 = await r2.json();
        assert.equal(r2.status, 409);
        assert.equal(b2.code, 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED');
        assert.equal(postCalls, 1);

        // 3) 25s depois (total 35s): Rede agora retorna Approved -> captura e move para conciliação!
        virtualNow += 25_000;
        lookupPhase = 'now-approved';
        const r3 = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const b3 = await r3.json();
        assert.equal(r3.status, 409);
        assert.equal(b3.code, 'PAYMENT_RECONCILIATION_REQUIRED');
        assert.equal(b3.transaction_id, 'TID-78-THEN-APPROVED');
        assert.equal(postCalls, 1);
        assert.ok(lookupCalls >= 3);
      }
    );
  });

  it('37. PIX permanece definitivamente bloqueado em Vercel Production mesmo quando REDE_ENVIRONMENT=sandbox (homologação)', async () => {
    const vercelProdSandboxRede = new RedePaymentService({
      fetchFn: async () => jsonResponse({ access_token: 'tok-sbx', expires_in: 1440 }),
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'production',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    assert.equal(vercelProdSandboxRede.isPixEnabled(), false);
    assert.equal(vercelProdSandboxRede.isSandboxPixConfirmationEnabled(), false);

    const directPix = await vercelProdSandboxRede.processPixPayment({
      orderId: 777,
      amount: 199,
      customer: { name: 'Ana', email: 'ana@example.com' },
    });
    assert.equal(directPix.success, false);
    assert.equal(directPix.errorCode, 'PIX_UNAVAILABLE_IN_PRODUCTION');
    assert.equal(directPix.pixQrCode, undefined);

    const { client: mockSb, state } = createMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: vercelProdSandboxRede,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const capRes = await fetch(`${baseUrl}/api/checkout/payment-capabilities`);
        const caps = await capRes.json();
        assert.equal(capRes.status, 200);
        assert.equal(caps.environment, 'sandbox');
        assert.equal(caps.deployment_environment, 'production');
        assert.equal(caps.is_sandbox, true);
        assert.equal(caps.financial_mode, 'sandbox_test');
        assert.equal(caps.pix, false);
        assert.equal(caps.pix_sandbox_confirmation, false);

        const payPixRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'pix' }),
        });
        const payPixBody = await payPixRes.json();
        assert.equal(payPixRes.status, 400);
        assert.equal(payPixBody.code, 'PIX_UNAVAILABLE_IN_PRODUCTION');
        assert.equal(state.paymentInserts.length, 0);

        const confirmPixRes = await fetch(`${baseUrl}/api/checkout/orders/101/confirm-sandbox-pix`, {
          method: 'POST',
        });
        const confirmPixBody = await confirmPixRes.json();
        assert.equal(confirmPixRes.status, 403);
        assert.equal(confirmPixBody.code, 'SANDBOX_PIX_DISABLED');
      }
    );
  });

  it('38. Credenciais Sandbox nunca liberam aprovação financeira de produção + rotas sem auth e modo homologação restrito bloqueiam acesso indevido', async () => {
    const calledUrls: string[] = [];
    const sandboxRede = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-sbx-homolog', expires_in: 1440 });
        }
        if (init?.method === 'POST' && url.endsWith('/v2/transactions')) {
          return jsonResponse({
            tid: 'TID-SANDBOX-HOMOLOG-1',
            returnCode: '00',
            returnMessage: 'Success.',
            amount: 49700,
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'production',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    // 1) Serviço Rede em Sandbox aponta exclusivamente para endpoints Sandbox e falha em isLiveProductionFinancialApproval
    const txRes = await sandboxRede.processCreditCardPayment({
      orderId: 888,
      amount: 497,
      cardNumber: createValidCard().cardNumber,
      cardHolderName: createValidCard().cardHolderName,
      expirationMonth: createValidCard().expirationMonth,
      expirationYear: createValidCard().expirationYear,
      securityCode: createValidCard().securityCode,
      customer: { name: 'Ana', email: 'ana@example.com' },
    });
    assert.equal(txRes.success, true);
    assert.equal(txRes.environment, 'sandbox');
    assert.equal(txRes.isSandbox, true);
    assert.equal(txRes.financialMode, 'sandbox_test');
    assert.equal(isLiveProductionFinancialApproval(txRes), false);
    assert.ok(calledUrls.every(u => u.includes('sandbox')));
    assert.equal(calledUrls.some(u => u.includes('api.userede.com.br')), false);

    // 2) POST /api/checkout/pay em Sandbox marca explicitamente is_sandbox=true e live_production_settlement=false
    const { client: mockSb, state } = createMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: sandboxRede,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const payRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const payBody = await payRes.json();
        assert.equal(payRes.status, 200);
        assert.equal(payBody.gateway_environment, 'sandbox');
        assert.equal(payBody.is_sandbox, true);
        assert.equal(payBody.financial_mode, 'sandbox_test');
        assert.equal(payBody.live_production_settlement, false);
        assert.ok(String(payBody.message).toLowerCase().includes('sandbox'));

        const rpcPayload = state.confirmRpcCalls[0]?.p_payload;
        assert.equal(rpcPayload?.gateway_response?.is_sandbox, true);
        assert.equal(rpcPayload?.gateway_response?.financial_mode, 'sandbox_test');
        assert.equal(rpcPayload?.gateway_response?.live_production_settlement, false);
      }
    );

    // 3) Segurança pré-lançamento no app completo:
    //    - GET /api/lessons/1/questions exige autenticação (não expõe dúvidas/nomes de alunas)
    //    - /api/admin/overview e /api/checkout/pay bloqueiam sem autenticação (401)
    //    - HOMOLOGATION_ACCESS_RESTRICTED=true restringe vitrine/catálogo público a contas autenticadas
    const prevRestricted = process.env.HOMOLOGATION_ACCESS_RESTRICTED;
    process.env.HOMOLOGATION_ACCESS_RESTRICTED = 'true';
    try {
      const fullApp = createApp({ getSupabaseFn: () => null, skipAutoInit: true });
      const srv = http.createServer(fullApp);
      await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;
      try {
        const qRes = await fetch(`${base}/api/lessons/1/questions`);
        assert.equal(qRes.status, 401);

        const adminRes = await fetch(`${base}/api/admin/overview`);
        assert.equal(adminRes.status, 401);

        const payUnauth = await fetch(`${base}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card' }),
        });
        assert.equal(payUnauth.status, 401);

        const catalogRes = await fetch(`${base}/api/products`);
        const catalogBody = await catalogRes.json();
        assert.equal(catalogRes.status, 401);
        assert.equal(catalogBody.code, 'HOMOLOGATION_AUTH_REQUIRED');

        const modeRes = await fetch(`${base}/api/platform/access-mode`);
        const modeBody = await modeRes.json();
        assert.equal(modeRes.status, 200);
        assert.equal(modeBody.restricted, true);
      } finally {
        await new Promise<void>(r => srv.close(() => r()));
      }
    } finally {
      if (prevRestricted === undefined) {
        delete process.env.HOMOLOGATION_ACCESS_RESTRICTED;
      } else {
        process.env.HOMOLOGATION_ACCESS_RESTRICTED = prevRestricted;
      }
    }
  });
});

describe('Fase 1.5 / 1.8 — Bloqueio definitivo do PIX simulado, capability gating oficial e diagnóstico real do Upstash', () => {
  it('39. Confirmação manual de PIX sandbox (/confirm-sandbox-pix) permanece bloqueada em TODOS os ambientes; PIX oficial respeita gating Sandbox vs Production', async () => {
    const environments: Array<{
      label: string;
      env: Record<string, string | undefined>;
      expectedOfficialPix: boolean;
    }> = [
      {
        label: 'development + sandbox (oficial habilitado)',
        env: { NODE_ENV: 'development', REDE_ENVIRONMENT: 'sandbox' },
        expectedOfficialPix: true,
      },
      {
        label: 'preview + sandbox (oficial habilitado)',
        env: { VERCEL: '1', VERCEL_ENV: 'preview', REDE_ENVIRONMENT: 'sandbox' },
        expectedOfficialPix: true,
      },
      {
        label: 'preview + sandbox com REDE_PIX_ENABLED=false (desabilitado explicitamente)',
        env: { VERCEL: '1', VERCEL_ENV: 'preview', REDE_ENVIRONMENT: 'sandbox', REDE_PIX_ENABLED: 'false' },
        expectedOfficialPix: false,
      },
      {
        label: 'production + sandbox sem opt-in REDE_PIX_ENABLED (bloqueado)',
        env: { VERCEL: '1', VERCEL_ENV: 'production', REDE_ENVIRONMENT: 'sandbox' },
        expectedOfficialPix: false,
      },
      {
        label: 'production + production sem opt-in REDE_PIX_ENABLED (bloqueado)',
        env: { VERCEL: '1', VERCEL_ENV: 'production', REDE_ENVIRONMENT: 'production' },
        expectedOfficialPix: false,
      },
      {
        label: 'production + production com REDE_PIX_ENABLED=true (oficial habilitado explicitamente)',
        env: { VERCEL: '1', VERCEL_ENV: 'production', REDE_ENVIRONMENT: 'production', REDE_PIX_ENABLED: 'true' },
        expectedOfficialPix: true,
      },
    ];

    for (const scenario of environments) {
      const svc = new RedePaymentService({
        fetchFn: async () => jsonResponse({ access_token: 'tok-x', expires_in: 1440 }),
        envProvider: () => ({
          ...scenario.env,
          REDE_MERCHANT_ID: '37451853',
          REDE_CLIENT_ID: '37451853',
          REDE_CLIENT_SECRET: 'secret-test',
        }),
      });

      assert.equal(
        svc.isPixEnabled(),
        scenario.expectedOfficialPix,
        `isPixEnabled mismatch em ${scenario.label}`
      );
      assert.equal(
        svc.isSandboxPixConfirmationEnabled(),
        false,
        `isSandboxPixConfirmationEnabled deve ser sempre false em ${scenario.label}`
      );

      const caps = svc.getPaymentCapabilities();
      assert.equal(caps.pix, scenario.expectedOfficialPix, `capabilities.pix mismatch em ${scenario.label}`);
      assert.equal(
        caps.pix_sandbox_confirmation,
        false,
        `capabilities.pix_sandbox_confirmation deve ser false em ${scenario.label}`
      );
      assert.equal(caps.credit_card, true);

      const filtered = filterEnabledPaymentMethods(['credit_card', 'pix'], {
        provider: caps.provider,
        credit_card: caps.credit_card,
        pix: caps.pix,
        pix_sandbox_confirmation: caps.pix_sandbox_confirmation,
        environment: caps.environment,
        pix_unavailable_reason: caps.pix_unavailable_reason,
      });
      assert.deepEqual(
        filtered,
        scenario.expectedOfficialPix ? ['credit_card', 'pix'] : ['credit_card']
      );

      const { client: mockSb, state } = createMockSupabase();
      await withTestServer(
        app => {
          app.use(
            '/api',
            createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
              redeService: svc,
              idempotencyService: createTestIdempotency().service,
            })
          );
        },
        async baseUrl => {
          const capRes = await fetch(`${baseUrl}/api/checkout/payment-capabilities`);
          const capBody = await capRes.json();
          assert.equal(capRes.status, 200);
          assert.equal(capBody.pix, scenario.expectedOfficialPix);
          assert.equal(capBody.pix_sandbox_confirmation, false);

          if (!scenario.expectedOfficialPix) {
            const directPix = await svc.processPixPayment({
              orderId: 505,
              amount: 299,
              customer: { name: 'Aluna Teste', email: 'aluna@example.com' },
            });
            assert.equal(directPix.success, false);
            assert.equal(directPix.errorCode, 'PIX_UNAVAILABLE_IN_PRODUCTION');
            assert.equal(directPix.requestSent, false);

            const createRes = await fetch(`${baseUrl}/api/checkout/create-order`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ offerId: 1, paymentMethod: 'pix' }),
            });
            const createBody = await createRes.json();
            assert.equal(createRes.status, 400);
            assert.equal(createBody.code, 'PIX_UNAVAILABLE_IN_PRODUCTION');

            const payRes = await fetch(`${baseUrl}/api/checkout/pay`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ orderId: 101, paymentMethod: 'pix' }),
            });
            const payBody = await payRes.json();
            assert.equal(payRes.status, 400);
            assert.equal(payBody.code, 'PIX_UNAVAILABLE_IN_PRODUCTION');
            assert.equal(state.paymentInserts.length, 0);
          }

          // Confirmação simulada de PIX sandbox continua 100% bloqueada (403) em TODOS os cenários
          const confirmRes = await fetch(`${baseUrl}/api/checkout/orders/101/confirm-sandbox-pix`, {
            method: 'POST',
          });
          const confirmBody = await confirmRes.json();
          assert.equal(confirmRes.status, 403);
          assert.equal(confirmBody.code, 'SANDBOX_PIX_DISABLED');
        }
      );
    }
  });

  it('40. POST /api/admin/diagnostics/upstash exige requireAdmin, valida protocolo Upstash completo via HTTP REST, limpa chaves e nunca vaza segredos', async () => {
    const fullApp = createApp({ getSupabaseFn: () => null, skipAutoInit: true });
    const fullSrv = http.createServer(fullApp);
    await new Promise<void>(r => fullSrv.listen(0, '127.0.0.1', r));
    const fullAddr = fullSrv.address();
    const fullPort = typeof fullAddr === 'object' && fullAddr ? fullAddr.port : 0;
    try {
      const unauthRes = await fetch(`http://127.0.0.1:${fullPort}/api/admin/diagnostics/upstash`, {
        method: 'POST',
      });
      assert.equal(unauthRes.status, 401);
    } finally {
      await new Promise<void>(r => fullSrv.close(() => r()));
    }

    const nonAdminMiddleware = (_req: any, res: any) =>
      res.status(403).json({ error: 'Acesso restrito a administradoras.' });
    const { client: mockSb } = createMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api/admin',
          createAdminRouter(() => mockSb, [], nonAdminMiddleware, nonAdminMiddleware)
        );
      },
      async baseUrl => {
        const forbiddenRes = await fetch(`${baseUrl}/api/admin/diagnostics/upstash`, { method: 'POST' });
        assert.equal(forbiddenRes.status, 403);
      }
    );

    const unconfiguredIdem = new PaymentIdempotencyService({
      envProvider: () => ({ VERCEL: '1', VERCEL_ENV: 'production' }),
    });
    const sandboxRede = new RedePaymentService({
      envProvider: () => ({ REDE_ENVIRONMENT: 'sandbox' }),
    });
    await withTestServer(
      app => {
        app.use(
          '/api/admin',
          createAdminRouter(() => mockSb, [], fakeAdminMiddleware, fakeAdminMiddleware, {
            redeService: sandboxRede,
            idempotencyService: unconfiguredIdem,
          })
        );
      },
      async baseUrl => {
        const res = await fetch(`${baseUrl}/api/admin/diagnostics/upstash`, { method: 'POST' });
        const body = await res.json();
        assert.equal(res.status, 200);
        assert.equal(body.ok, false);
        assert.equal(body.code, 'UPSTASH_ENV_MISSING');
        assert.equal(body.mode, 'unconfigured');
        assert.equal(body.env.urlConfigured, false);
        assert.equal(body.env.tokenConfigured, false);
        assert.equal(body.env.configured, false);
      }
    );

    const backingRedis = new InMemoryRedisExecutor();
    const secretToken = 'upstash-super-secret-token-99887766';
    let capturedAuthHeaders = 0;

    const upstashMockSrv = http.createServer(async (req, res) => {
      try {
        if (req.headers.authorization !== `Bearer ${secretToken}`) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        capturedAuthHeaders++;

        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const command = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const result = await backingRedis.execute(command);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ result }));
      } catch (err: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err?.message || 'Redis mock error' }));
      }
    });

    await new Promise<void>(r => upstashMockSrv.listen(0, '127.0.0.1', r));
    const uAddr = upstashMockSrv.address();
    const uPort = typeof uAddr === 'object' && uAddr ? uAddr.port : 0;
    const upstashUrl = `http://127.0.0.1:${uPort}`;

    try {
      const configuredIdem = new PaymentIdempotencyService({
        envProvider: () => ({
          VERCEL: '1',
          VERCEL_ENV: 'production',
          UPSTASH_REDIS_REST_URL: upstashUrl,
          UPSTASH_REDIS_REST_TOKEN: secretToken,
        }),
      });

      const { client: mockSbUnused, state: unusedState } = createMockSupabase();
      await withTestServer(
        app => {
          app.use(
            '/api/admin',
            createAdminRouter(() => mockSbUnused, [], fakeAdminMiddleware, fakeAdminMiddleware, {
              redeService: sandboxRede,
              idempotencyService: configuredIdem,
            })
          );
        },
        async baseUrl => {
          const res = await fetch(`${baseUrl}/api/admin/diagnostics/upstash`, { method: 'POST' });
          const rawText = await res.text();
          const body = JSON.parse(rawText);

          assert.equal(res.status, 200);
          assert.equal(body.ok, true);
          assert.equal(body.code, 'OK');
          assert.equal(body.mode, 'upstash_rest');
          assert.equal(body.cleanupConfirmed, true);
          assert.equal(body.env.urlConfigured, true);
          assert.equal(body.env.tokenConfigured, true);
          assert.equal(body.env.configured, true);
          assert.equal(body.env.redeEnvironment, 'sandbox');
          assert.equal(body.env.strictDistributedRequired, true);

          const expectedSteps = [
            'ping',
            'set_nx_px',
            'lock_acquire_contention',
            'lua_renew_lock',
            'lua_begin_processing',
            'lua_transition_attempt',
            'lua_recover_attempt',
            'lua_release_lock',
            'cleanup_temporary_keys',
          ];
          assert.deepEqual(
            body.steps.map((s: any) => s.name),
            expectedSteps
          );
          assert.ok(body.steps.every((s: any) => s.ok === true && typeof s.durationMs === 'number'));
          assert.ok(capturedAuthHeaders >= 15, 'Deve autenticar cada comando REST via Bearer token');

          assert.equal(rawText.includes(secretToken), false);
          assert.equal(rawText.includes(upstashUrl), false);

          assert.equal(unusedState.paymentInserts.length, 0);
          assert.equal(unusedState.auditInserts.length, 0);
          assert.equal(unusedState.confirmRpcCalls.length, 0);
        }
      );
    } finally {
      await new Promise<void>(r => upstashMockSrv.close(() => r()));
    }
  });
});

describe('Fase 1.6 — Ciclo completo de cartão no Sandbox da Rede (aprovação, recusa, consulta TID/ORD, estorno e acessos EAD)', () => {
  it('41. Transação aprovada vs recusada no Sandbox e consulta real por TID e referência ORD-{orderId}', async () => {
    const sharedRedis = new InMemoryRedisExecutor();
    const transactionsByTid = new Map<string, any>();
    const transactionsByRef = new Map<string, any>();
    const redeRequestedUrls: string[] = [];

    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        redeRequestedUrls.push(`${method} ${url}`);

        if (url.endsWith('/oauth2/token')) {
          assert.ok(url.startsWith('https://rl7-sandbox-api.useredecloud.com.br'));
          return jsonResponse({ access_token: 'tok-sbx-f16', expires_in: 1440 });
        }

        assert.ok(url.startsWith('https://sandbox-erede.useredecloud.com.br'));

        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          const body = JSON.parse(String(init?.body || '{}'));
          const cardNumber = String(body.cardNumber || '');
          // Cartão terminado em 0007 -> aprovado (00); cartão terminado em 0015 -> recusado (51 - Saldo insuficiente)
          if (cardNumber.endsWith('0015')) {
            const deniedTx = {
              tid: '100124000000000002',
              reference: body.reference,
              status: 'Denied',
              returnCode: '51',
              returnMessage: 'Insufficient funds.',
              amount: body.amount,
            };
            transactionsByTid.set(deniedTx.tid, deniedTx);
            transactionsByRef.set(body.reference, deniedTx);
            return jsonResponse(deniedTx, 422);
          }

          const approvedTx = {
            tid: '100124000000000001',
            reference: body.reference,
            status: 'Approved',
            returnCode: '00',
            returnMessage: 'Success.',
            authorizationCode: '842109',
            nsu: '900112233',
            amount: body.amount,
          };
          transactionsByTid.set(approvedTx.tid, approvedTx);
          transactionsByRef.set(body.reference, approvedTx);
          return jsonResponse(approvedTx, 200);
        }

        if (method === 'GET' && url.includes('/v2/transactions?reference=')) {
          const ref = decodeURIComponent(url.split('reference=')[1] || '');
          const tx = transactionsByRef.get(ref);
          if (!tx) {
            return jsonResponse({ returnCode: '78', returnMessage: 'Transaction not found.' }, 404);
          }
          return jsonResponse({ authorization: tx }, 200);
        }

        if (method === 'GET' && url.includes('/v2/transactions/')) {
          const tid = decodeURIComponent(url.split('/v2/transactions/')[1] || '');
          const tx = transactionsByTid.get(tid);
          if (!tx) {
            return jsonResponse({ returnCode: '78', returnMessage: 'Transaction not found.' }, 404);
          }
          return jsonResponse({ authorization: tx }, 200);
        }

        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret-not-exposed',
      }),
    });

    const { client: mockSb, state } = createMockSupabase({
      ordersList: [
        {
          id: 101,
          user_id: 42,
          status: 'pending',
          total_amount: 497,
          installments_chosen: 1,
          max_installments_snapshot: 12,
          access_conditions_snapshot: { allow_cash_payment: true, accepted_payment_methods: ['credit_card'] },
          coupon_code: null,
        },
        {
          id: 102,
          user_id: 42,
          status: 'pending',
          total_amount: 497,
          installments_chosen: 1,
          max_installments_snapshot: 12,
          access_conditions_snapshot: { allow_cash_payment: true, accepted_payment_methods: ['credit_card'] },
          coupon_code: null,
        },
      ],
      paymentRecords: [],
      confirmRpcResult: {
        order_id: 101,
        status: 'paid',
        access_grants: [
          {
            id: 901,
            experience_id: 1,
            user_id: 42,
            status: 'active',
            origin_type: 'purchase',
            origin_id: 101,
          },
        ],
      },
    });

    const idem = new PaymentIdempotencyService({ executor: sharedRedis, renewIntervalMs: 0 });
    const nonAdminMiddleware = (_req: any, res: any) =>
      res.status(403).json({ error: 'Acesso restrito a administradoras.' });

    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mockSb, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
        app.use(
          '/api/admin',
          createAdminRouter(() => mockSb, [], fakeAdminMiddleware, fakeAdminMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
        app.use(
          '/api/admin-forbidden',
          createAdminRouter(() => mockSb, [], nonAdminMiddleware, nonAdminMiddleware, {
            redeService,
            idempotencyService: idem,
          })
        );
      },
      async baseUrl => {
        // 1) Transação aprovada no Sandbox
        const approvedRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 101, paymentMethod: 'credit_card', cardData: createValidCard() }),
        });
        const approvedBody = await approvedRes.json();
        assert.equal(approvedRes.status, 200);
        assert.equal(approvedBody.status, 'paid');
        assert.equal(approvedBody.transaction_id, '100124000000000001');
        assert.equal(approvedBody.is_sandbox, true);
        assert.equal(approvedBody.live_production_settlement, false);
        assert.equal(state.paymentRecords?.length, 1);
        assert.equal(state.paymentRecords?.[0].status, 'completed');
        assert.equal(state.ordersList?.[0].status, 'paid');

        // Confirma liberação real do acesso no EAD para a aluna 42 na experiência 1
        const entAfterApprove = await checkUserEntitlement(mockSb, 42, 1);
        assert.equal(entAfterApprove.hasValidOrigin, true);
        assert.equal(entAfterApprove.activeGrants.length, 1);

        // 2) Transação recusada no Sandbox (código 51) em outro pedido (102)
        const declinedCard = createValidCard({ cardNumber: '5448 2800 0000 0015' });
        const declinedRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 102, paymentMethod: 'credit_card', cardData: declinedCard }),
        });
        const declinedRaw = await declinedRes.text();
        const declinedBody = JSON.parse(declinedRaw);
        assert.equal(declinedRes.status, 400);
        assert.equal(declinedBody.code, 'PAYMENT_DENIED');
        assert.equal(declinedBody.details?.returnCode, '51');
        assert.equal(declinedBody.details?.status, 'Denied');
        assert.equal(declinedBody.details?.transactionId, '100124000000000002');
        assert.equal(state.paymentRecords?.length, 1, 'Recusa não pode criar pagamento completed');
        assert.equal(state.ordersList?.[1].status, 'pending');
        assert.equal(declinedRaw.includes('5448280000000015'), false);
        assert.equal(declinedRaw.includes('sandbox-secret-not-exposed'), false);

        // 3) Consulta administrativa na Rede por TID e referência ORD-101
        const forbiddenLookup = await fetch(`${baseUrl}/api/admin-forbidden/payments/rede/lookup?tid=100124000000000001`);
        assert.equal(forbiddenLookup.status, 403);

        const lookupRes = await fetch(
          `${baseUrl}/api/admin/payments/rede/lookup?tid=100124000000000001&reference=ORD-101`
        );
        const lookupRaw = await lookupRes.text();
        const lookupBody = JSON.parse(lookupRaw);
        assert.equal(lookupRes.status, 200);
        assert.equal(lookupBody.environment, 'sandbox');
        assert.equal(lookupBody.isSandbox, true);
        assert.equal(lookupBody.byTid?.status, 'Approved');
        assert.equal(lookupBody.byTid?.returnCode, '00');
        assert.equal(lookupBody.byTid?.authorizationCode, '842109');
        assert.equal(lookupBody.byReference?.found, true);
        assert.equal(lookupBody.byReference?.transaction?.transactionId, '100124000000000001');
        assert.equal(lookupBody.localRecord?.order_id, 101);
        assert.equal(lookupBody.localRecord?.order_status, 'paid');
        assert.equal(lookupBody.localRecord?.payment_status, 'completed');
        assert.equal(lookupBody.localRecord?.active_grants_count, 1);
        assert.equal(lookupBody.localRecord?.revoked_grants_count, 0);
        assert.equal(lookupRaw.includes('sandbox-secret-not-exposed'), false);
        assert.ok(state.auditInserts.some(a => a.action === 'GATEWAY_TRANSACTION_LOOKUP'));
        assert.ok(redeRequestedUrls.every(u => u.includes('sandbox-')));
      }
    );
  });

  it('42. Estorno administrativo no Sandbox valida pré-condições, consulta Rede antes de estornar, revoga apenas o acesso do pedido e sincroniza estado já estornado', async () => {
    let refundPostCalls = 0;
    let gatewayTxState: any = {
      tid: '100124000000000099',
      reference: 'ORD-501',
      status: 'Approved',
      returnCode: '00',
      returnMessage: 'Success.',
      amount: 49700,
    };

    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-sbx-refund', expires_in: 1440 });
        }
        if (method === 'GET' && url.includes('/v2/transactions/100124000000000099')) {
          return jsonResponse({ authorization: gatewayTxState }, 200);
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-501')) {
          return jsonResponse({ authorization: gatewayTxState }, 200);
        }
        if (method === 'POST' && url.includes('/v2/transactions/100124000000000099/refunds')) {
          refundPostCalls++;
          gatewayTxState = {
            ...gatewayTxState,
            status: 'Refunded',
            returnCode: '359',
            returnMessage: 'Refunded.',
            refunds: [{ refundId: 'REF-SBX-501', amount: 49700, status: 'Done' }],
          };
          return jsonResponse({
            tid: '100124000000000099',
            refundId: 'REF-SBX-501',
            returnCode: '359',
            returnMessage: 'Refunded.',
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions/100124000000000100')) {
          return jsonResponse({
            authorization: {
              tid: '100124000000000100',
              reference: 'ORD-502',
              status: 'Refunded',
              returnCode: '359',
              amount: 29700,
              refunds: [{ refundId: 'REF-PRE-EXISTING' }],
            },
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sandbox-secret',
      }),
    });

    const { client: mockSb, state } = createMockSupabase({
      ordersList: [
        { id: 501, user_id: 42, status: 'paid', total_amount: 497 },
        { id: 502, user_id: 42, status: 'paid', total_amount: 297 },
        { id: 503, user_id: 42, status: 'paid', total_amount: 197 },
      ],
      paymentRecords: [
        {
          id: 81,
          order_id: 501,
          status: 'completed',
          amount: 497,
          gateway_transaction_id: '100124000000000099',
        },
        {
          id: 82,
          order_id: 502,
          status: 'completed',
          amount: 297,
          gateway_transaction_id: '100124000000000100',
        },
        {
          id: 83,
          order_id: 503,
          status: 'completed',
          amount: 197,
          gateway_transaction_id: '',
        },
      ],
      grantedAccesses: [
        { id: 910, user_id: 42, experience_id: 1, status: 'active', origin_type: 'purchase', origin_id: 501 },
        { id: 911, user_id: 42, experience_id: 2, status: 'active', origin_type: 'manual_grant', origin_id: null },
      ],
    });

    await withTestServer(
      app => {
        app.use(
          '/api/admin',
          createAdminRouter(() => mockSb, [], fakeAdminMiddleware, fakeAdminMiddleware, {
            redeService,
          })
        );
      },
      async baseUrl => {
        // 1) Bloqueia estorno se gateway_transaction_id estiver ausente (não fabrica TID-${id})
        const missingTidRes = await fetch(`${baseUrl}/api/admin/payments/83/refund`, { method: 'POST' });
        const missingTidBody = await missingTidRes.json();
        assert.equal(missingTidRes.status, 400);
        assert.equal(missingTidBody.code, 'MISSING_TRANSACTION_ID');
        assert.equal(refundPostCalls, 0);

        // 2) Antes do estorno, aluna tem acesso ativo às experiências 1 e 2
        assert.equal((await checkUserEntitlement(mockSb, 42, 1)).hasValidOrigin, true);
        assert.equal((await checkUserEntitlement(mockSb, 42, 2)).hasValidOrigin, true);

        // 3) Estorno real do pagamento 81 (pedido 501) -> Rede retorna 359 + REF-SBX-501 e revoga acesso da exp 1
        const refundRes = await fetch(`${baseUrl}/api/admin/payments/81/refund`, { method: 'POST' });
        const refundBody = await refundRes.json();
        assert.equal(refundRes.status, 200);
        assert.equal(refundBody.success, true);
        assert.equal(refundBody.refund?.returnCode, '359');
        assert.equal(refundBody.refund?.refundId, 'REF-SBX-501');
        assert.equal(refundBody.grants_revoked, 1);
        assert.equal(refundPostCalls, 1);
        assert.equal(state.ordersList?.[0].status, 'refunded');
        assert.equal(state.paymentRecords?.[0].status, 'refunded');

        // Experiência 1 (compra estornada) revogada; experiência 2 (grant manual) preservada
        assert.equal((await checkUserEntitlement(mockSb, 42, 1)).hasValidOrigin, false);
        assert.equal((await checkUserEntitlement(mockSb, 42, 2)).hasValidOrigin, true);

        // 4) Consulta após estorno reflete Refunded na Rede e 1 grant revogado localmente
        const postLookupRes = await fetch(
          `${baseUrl}/api/admin/payments/rede/lookup?tid=100124000000000099&reference=ORD-501`
        );
        const postLookupBody = await postLookupRes.json();
        assert.equal(postLookupRes.status, 200);
        assert.equal(postLookupBody.byTid?.status, 'Refunded');
        assert.equal(postLookupBody.byTid?.refundId, 'REF-SBX-501');
        assert.equal(postLookupBody.localRecord?.order_status, 'refunded');
        assert.equal(postLookupBody.localRecord?.payment_status, 'refunded');
        assert.equal(postLookupBody.localRecord?.active_grants_count, 0);
        assert.equal(postLookupBody.localRecord?.revoked_grants_count, 1);

        // 5) Se o pagamento 82 já constar Refunded na Rede, apenas sincroniza DB sem novo POST /refunds
        const syncRes = await fetch(`${baseUrl}/api/admin/payments/82/refund`, { method: 'POST' });
        const syncBody = await syncRes.json();
        assert.equal(syncRes.status, 200);
        assert.equal(syncBody.refund?.alreadyReversedOnGateway, true);
        assert.equal(syncBody.refund?.refundId, 'REF-PRE-EXISTING');
        assert.equal(refundPostCalls, 1, 'Não deve disparar novo POST /refunds se Rede já reporta Refunded');
      }
    );
  });
});

function createCatalogMockSupabase(options?: { failFirstExperiencesCheck?: boolean }) {
  let failOnce = Boolean(options?.failFirstExperiencesCheck);
  const users = [
    { id: 1, name: 'Poli Admin', email: 'admin@exemplo.com', role: 'admin' },
    { id: 2, name: 'Aluna Teste', email: 'aluna.teste@exemplo.com', role: 'student' },
    { id: 3, name: 'Outra Aluna', email: 'outra@exemplo.com', role: 'student' },
  ];
  const profiles = [
    { id: 1, user_id: 1, name: 'Poli Admin', metadata: { supabase_auth_id: 'auth-admin-1' } },
    { id: 2, user_id: 2, name: 'Aluna Teste', metadata: { supabase_auth_id: 'auth-student-1' } },
    { id: 3, user_id: 3, name: 'Outra Aluna', metadata: { supabase_auth_id: 'auth-student-2' } },
  ];
  const experiences = [
    {
      id: 11,
      slug: 'jornada-despertar',
      title: 'Jornada Despertar Interior',
      description: 'Experiência completa de autoconhecimento',
      type: 'journey',
      thumbnail_url: '/poli_writing.png',
      access_mode: 'paid',
      access_level: 'paid',
      status: 'published',
      instructor_name: 'Poli Felicidade',
      duration: '8 Semanas',
    },
    {
      id: 12,
      slug: 'meditacoes-abertas',
      title: 'Santuário de Meditações',
      description: 'Acervo gratuito de meditações guiadas',
      type: 'library',
      thumbnail_url: '/poli_laptop.png',
      access_mode: 'free',
      access_level: 'free_registered',
      status: 'published',
      instructor_name: 'Poli Felicidade',
      duration: 'Acesso Contínuo',
    },
    {
      id: 13,
      slug: 'imersao-rascunho',
      title: 'Imersão Em Construção',
      description: 'Rascunho exclusivo da gestão',
      type: 'immersion',
      thumbnail_url: '/poli_writing.png',
      access_mode: 'free',
      access_level: 'free_registered',
      status: 'draft',
      instructor_name: 'Poli Felicidade',
      duration: '2 Dias',
    },
  ];
  const products = [
    { id: 100, slug: 'prod-jornada', title: 'Jornada Despertar', status: 'active', is_active: true, price: 497 },
  ];
  const productExperiences = [{ id: 1, product_id: 100, experience_id: 11 }];
  const offers = [
    {
      id: 200,
      product_id: 100,
      slug: 'oferta-jornada',
      title: 'Oferta Especial',
      price: 497,
      promotional_price: 297,
      is_default: true,
      status: 'active',
      is_indefinite: true,
      max_installments: 6,
      installment_policy: 'no_interest',
    },
  ];
  const tables: Record<string, any[]> = {
    users,
    profiles,
    experiences,
    products,
    product_experiences: productExperiences,
    offers,
    modules: [],
    module_contents: [],
    contents: [],
    access_grants: [],
    enrollments: [],
  };

  const makeChain = (table: string) => {
    const filters: Array<(row: any) => boolean> = [];
    let limitN: number | null = null;
    let selectedCols = '*';

    const exec = async () => {
      if (table === 'experiences' && failOnce && selectedCols === 'id' && limitN === 1) {
        failOnce = false;
        return { data: null, error: { code: '500', message: 'Temporary PostgREST timeout' } };
      }
      const rows = (tables[table] || []).filter((r) => filters.every((fn) => fn(r)));
      const sliced = limitN !== null ? rows.slice(0, limitN) : rows;
      return { data: sliced, error: null };
    };

    const chain: any = {
      select(cols = '*') {
        selectedCols = cols;
        return chain;
      },
      eq(col: string, val: any) {
        if (col === 'metadata->>supabase_auth_id') {
          filters.push((r) => String(r.metadata?.supabase_auth_id || '') === String(val));
        } else {
          filters.push((r) => String(r[col]) === String(val));
        }
        return chain;
      },
      ilike(col: string, pattern: string) {
        const clean = String(pattern).replace(/%/g, '').replace(/\\/g, '').toLowerCase();
        filters.push((r) => String(r[col] || '').toLowerCase().includes(clean));
        return chain;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals.map(String));
        filters.push((r) => set.has(String(r[col])));
        return chain;
      },
      order() {
        return chain;
      },
      limit(n: number) {
        limitN = n;
        return chain;
      },
      async maybeSingle() {
        const res = await exec();
        return { data: res.data?.[0] || null, error: res.error };
      },
      async single() {
        const res = await exec();
        if (!res.data?.[0]) {
          return { data: null, error: { code: 'PGRST116', message: 'Row not found' } };
        }
        return { data: res.data[0], error: null };
      },
      then(resolve: any, reject?: any) {
        return exec().then(resolve, reject);
      },
    };
    return chain;
  };

  return {
    auth: {
      async getUser(token: string) {
        if (token === 'token-admin') {
          return {
            data: { user: { id: 'auth-admin-1', email: 'admin@exemplo.com', email_confirmed_at: '2026-01-01T00:00:00Z' } },
            error: null,
          };
        }
        if (token === 'token-student') {
          return {
            data: { user: { id: 'auth-student-1', email: 'Aluna.Teste@Exemplo.com', email_confirmed_at: '2026-01-01T00:00:00Z' } },
            error: null,
          };
        }
        if (token === 'token-other-student') {
          return {
            data: { user: { id: 'auth-student-2', email: 'outra@exemplo.com', email_confirmed_at: '2026-01-01T00:00:00Z' } },
            error: null,
          };
        }
        return { data: { user: null }, error: { message: 'Invalid JWT' } };
      },
    },
    from(table: string) {
      return makeChain(table);
    },
  };
}

describe('Preview Homologation & Catálogo de Experiências', () => {
  it('43. No Preview da Vercel, catálogo não bloqueia visitantes nem contas de teste mesmo com HOMOLOGATION_ACCESS_RESTRICTED=true; em produção aplica allowlist higienizada', async () => {
    const prevRestricted = process.env.HOMOLOGATION_ACCESS_RESTRICTED;
    const prevAllowed = process.env.HOMOLOGATION_ALLOWED_EMAILS;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevRestrictPreview = process.env.HOMOLOGATION_RESTRICT_PREVIEW;

    pedagogicalStore.resetSchemaCacheForTests();
    resetServerInitializationForTests();

    try {
      const mockSb = createCatalogMockSupabase();
      await pedagogicalStore.initialize(() => mockSb, [], []);
      const app = createApp({ getSupabaseFn: () => mockSb, skipAutoInit: true });
      const srv = http.createServer(app);
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;

      try {
        // 1) Em VERCEL_ENV=preview, mesmo com HOMOLOGATION_ACCESS_RESTRICTED=true e allowlist restrita,
        //    visitante, aluna qualquer e administradora acessam o catálogo sem 401/403.
        process.env.VERCEL_ENV = 'preview';
        process.env.HOMOLOGATION_ACCESS_RESTRICTED = 'true';
        process.env.HOMOLOGATION_ALLOWED_EMAILS = '"aluna.teste@exemplo.com"';
        delete process.env.HOMOLOGATION_RESTRICT_PREVIEW;

        const previewModeRes = await fetch(`${base}/api/platform/access-mode`);
        const previewMode = await previewModeRes.json();
        assert.equal(previewModeRes.status, 200);
        assert.equal(previewMode.restricted, false);
        assert.equal(previewMode.vercel_env, 'preview');

        const visitorPreviewRes = await fetch(`${base}/api/experiences`);
        const visitorPreviewBody = await visitorPreviewRes.json();
        assert.equal(visitorPreviewRes.status, 200);
        assert.equal(visitorPreviewBody.length, 2);

        const otherStudentPreviewRes = await fetch(`${base}/api/experiences`, {
          headers: { Authorization: 'Bearer token-other-student' },
        });
        assert.equal(otherStudentPreviewRes.status, 200);

        // 2) Em VERCEL_ENV=production com HOMOLOGATION_ACCESS_RESTRICTED=true, allowlist com aspas/ponto-e-vírgula
        //    bloqueia visitante (401) e aluna fora da lista (403), mas libera aluna listada e admin (200).
        process.env.VERCEL_ENV = 'production';
        process.env.HOMOLOGATION_ALLOWED_EMAILS = '"aluna.teste@exemplo.com"; outro@teste.com';

        const prodModeRes = await fetch(`${base}/api/platform/access-mode`);
        const prodMode = await prodModeRes.json();
        assert.equal(prodMode.restricted, true);

        const prodVisitorRes = await fetch(`${base}/api/experiences`);
        assert.equal(prodVisitorRes.status, 401);

        const prodUnlistedRes = await fetch(`${base}/api/experiences`, {
          headers: { Authorization: 'Bearer token-other-student' },
        });
        assert.equal(prodUnlistedRes.status, 403);

        const prodListedRes = await fetch(`${base}/api/experiences`, {
          headers: { Authorization: 'Bearer token-student' },
        });
        assert.equal(prodListedRes.status, 200);

        const prodAdminRes = await fetch(`${base}/api/experiences`, {
          headers: { Authorization: 'Bearer token-admin' },
        });
        assert.equal(prodAdminRes.status, 200);
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }
    } finally {
      if (prevRestricted === undefined) delete process.env.HOMOLOGATION_ACCESS_RESTRICTED;
      else process.env.HOMOLOGATION_ACCESS_RESTRICTED = prevRestricted;
      if (prevAllowed === undefined) delete process.env.HOMOLOGATION_ALLOWED_EMAILS;
      else process.env.HOMOLOGATION_ALLOWED_EMAILS = prevAllowed;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevRestrictPreview === undefined) delete process.env.HOMOLOGATION_RESTRICT_PREVIEW;
      else process.env.HOMOLOGATION_RESTRICT_PREVIEW = prevRestrictPreview;
      pedagogicalStore.resetSchemaCacheForTests();
      resetServerInitializationForTests();
    }
  });

  it('44. Catálogo retorna experiências reais para visitante, aluna autenticada e administradora, recuperando de erro transitório na checagem de schema', async () => {
    pedagogicalStore.resetSchemaCacheForTests();
    resetServerInitializationForTests();

    const mockSb = createCatalogMockSupabase({ failFirstExperiencesCheck: true });
    // Simula initialize() com erro transitório na primeira consulta de schema:
    // não deve travar hasExperiencesTable=false para a tabela legacy "courses".
    await pedagogicalStore.initialize(() => mockSb, [], []);

    const app = createApp({ getSupabaseFn: () => mockSb, skipAutoInit: true });
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1) Visitante vê as 2 experiências publicadas com título, capa, categoria e preço da oferta
      const visitorRes = await fetch(`${base}/api/experiences`);
      const visitorList = await visitorRes.json();
      assert.equal(visitorRes.status, 200);
      assert.equal(visitorList.length, 2);
      assert.equal(visitorList[0].title, 'Jornada Despertar Interior');
      assert.equal(visitorList[0].thumbnail_url, '/poli_writing.png');
      assert.equal(visitorList[0].type, 'journey');
      assert.equal(visitorList[0].price, 297);
      assert.equal(visitorList[0].compare_at_price, 497);
      assert.equal(visitorList[1].title, 'Santuário de Meditações');
      assert.equal(visitorList[1].price, 0);

      // 2) Aluna autenticada vê as 2 experiências publicadas (não vê rascunho)
      const studentRes = await fetch(`${base}/api/experiences`, {
        headers: { Authorization: 'Bearer token-student' },
      });
      const studentList = await studentRes.json();
      assert.equal(studentRes.status, 200);
      assert.equal(studentList.length, 2);

      // 3) Administradora vê todas as 3 experiências (incluindo rascunho) e consegue abrir detalhes do rascunho gratuito
      const adminRes = await fetch(`${base}/api/experiences`, {
        headers: { Authorization: 'Bearer token-admin' },
      });
      const adminList = await adminRes.json();
      assert.equal(adminRes.status, 200);
      assert.equal(adminList.length, 3);
      assert.ok(adminList.some((e: any) => e.id === 13 && e.status === 'draft'));

      const adminDraftDetailRes = await fetch(`${base}/api/experiences/13`, {
        headers: { Authorization: 'Bearer token-admin' },
      });
      assert.equal(adminDraftDetailRes.status, 200);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
      pedagogicalStore.resetSchemaCacheForTests();
      resetServerInitializationForTests();
    }
  });

  it('45. Diagnóstico /api/platform/access-mode higieniza URLs com aspas, compara projetos Supabase sem expor segredos e bloqueia fallback seed silencioso na Vercel', async () => {
    const prevVercel = process.env.VERCEL;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevSupaUrl = process.env.SUPABASE_URL;
    const prevSupaKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevViteSupaUrl = process.env.VITE_SUPABASE_URL;

    pedagogicalStore.resetSchemaCacheForTests();
    resetServerInitializationForTests();

    try {
      process.env.VERCEL = '1';
      process.env.VERCEL_ENV = 'production';
      process.env.SUPABASE_URL = '"https://projbackend123.supabase.co/"';
      process.env.SUPABASE_SERVICE_ROLE_KEY = '"sb_secret_test_only"';
      process.env.VITE_SUPABASE_URL = '"https://projbackend123.supabase.co"';

      const mockSb = createCatalogMockSupabase();
      await pedagogicalStore.initialize(() => mockSb, [], []);

      const appConnected = createApp({ getSupabaseFn: () => mockSb, skipAutoInit: true });
      const srvConnected = http.createServer(appConnected);
      await new Promise<void>((r) => srvConnected.listen(0, '127.0.0.1', r));
      const portConnected = (srvConnected.address() as any).port;
      const baseConnected = `http://127.0.0.1:${portConnected}`;

      try {
        const modeRes = await fetch(`${baseConnected}/api/platform/access-mode`);
        const modeBody = await modeRes.json();
        assert.equal(modeRes.status, 200);
        assert.equal(modeBody.supabase_configured, true);
        assert.equal(modeBody.supabase_project_ref, 'projbackend123');
        assert.equal(modeBody.vite_supabase_project_ref, 'projbackend123');
        assert.equal(modeBody.supabase_projects_match, true);
        assert.equal(modeBody.catalog_source, 'experiences');
        assert.ok(!JSON.stringify(modeBody).includes('sb_secret_test_only'));
      } finally {
        await new Promise<void>((r) => srvConnected.close(() => r()));
      }

      // Se Supabase estiver ausente na Vercel (VERCEL=1), não serve SEED_EXPERIENCES/SEED_PRODUCTS silenciosamente
      const appDisconnected = createApp({ getSupabaseFn: () => null, skipAutoInit: true });
      const srvDisconnected = http.createServer(appDisconnected);
      await new Promise<void>((r) => srvDisconnected.listen(0, '127.0.0.1', r));
      const portDisconnected = (srvDisconnected.address() as any).port;
      const baseDisconnected = `http://127.0.0.1:${portDisconnected}`;

      try {
        const expRes = await fetch(`${baseDisconnected}/api/experiences`);
        const expBody = await expRes.json();
        assert.equal(expRes.status, 503);
        assert.equal(expBody.code, 'SUPABASE_NOT_CONFIGURED');

        const prodRes = await fetch(`${baseDisconnected}/api/products`);
        const prodBody = await prodRes.json();
        assert.equal(prodRes.status, 503);
        assert.equal(prodBody.code, 'SUPABASE_NOT_CONFIGURED');
      } finally {
        await new Promise<void>((r) => srvDisconnected.close(() => r()));
      }
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevSupaUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevSupaUrl;
      if (prevSupaKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSupaKey;
      if (prevViteSupaUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = prevViteSupaUrl;
      pedagogicalStore.resetSchemaCacheForTests();
      resetServerInitializationForTests();
    }
  });
});

function createAdminPaymentsMockSupabase() {
  const users = [
    { id: 42, name: 'Mariana Silva', email: 'mariana@exemplo.com', role: 'student' },
    { id: 43, name: 'Clara Souza', email: 'clara@exemplo.com', role: 'student' },
  ];
  const orders = [
    {
      id: 701,
      user_id: 42,
      status: 'paid',
      product_title_snapshot: 'Jornada Despertar',
      offer_title_snapshot: 'Oferta Padrão',
      total_amount: 497,
      installments_chosen: 3,
      granted_experiences_snapshot: [{ id: 1, title: 'Jornada Despertar Interior' }],
      created_at: '2026-12-01T14:00:00.000Z',
    },
    {
      id: 702,
      user_id: 43,
      status: 'pending',
      product_title_snapshot: 'Clube Meditação',
      offer_title_snapshot: null,
      total_amount: 197,
      installments_chosen: 1,
      granted_experiences_snapshot: [{ id: 2, title: 'Santuário de Meditações' }],
      created_at: '2026-12-02T10:00:00.000Z',
    },
  ];
  const orderItems = [
    {
      order_id: 701,
      product_id: 100,
      product_title_snapshot: 'Jornada Despertar',
      offer_title_snapshot: 'Oferta Padrão',
      granted_experiences_snapshot: [{ id: 1, title: 'Jornada Despertar Interior' }],
    },
    {
      order_id: 702,
      product_id: 101,
      product_title_snapshot: 'Clube Meditação',
      offer_title_snapshot: null,
      granted_experiences_snapshot: [{ id: 2, title: 'Santuário de Meditações' }],
    },
  ];
  const payments = [
    {
      id: 9001,
      order_id: 701,
      provider: 'rede',
      payment_method: 'credit_card',
      installments: 3,
      status: 'completed',
      amount: 497,
      gateway_transaction_id: '100124000000007701',
      gateway_response: {
        provider: 'rede',
        environment: 'sandbox',
        isSandbox: true,
        returnCode: '00',
        returnMessage: 'Success.',
        authorizationCode: '771122',
        nsu: '009988',
      },
      paid_at: '2026-12-01T14:00:05.000Z',
      refunded_at: null,
      created_at: '2026-12-01T14:00:00.000Z',
    },
    {
      id: 9002,
      order_id: 702,
      provider: 'rede',
      payment_method: 'pix',
      installments: 1,
      status: 'failed',
      amount: 197,
      gateway_transaction_id: '100124000000007702',
      gateway_response: {
        provider: 'rede',
        environment: 'production',
        isSandbox: false,
        returnCode: '51',
        returnMessage: 'Insufficient funds.',
      },
      paid_at: null,
      refunded_at: null,
      created_at: '2026-12-02T10:00:05.000Z',
    },
  ];
  const accessGrants = [
    { id: 1001, user_id: 42, experience_id: 1, origin_type: 'purchase', origin_id: 701, status: 'active' },
    { id: 1002, user_id: 42, experience_id: 2, origin_type: 'manual_grant', origin_id: null, status: 'active' },
  ];
  const auditInserts: any[] = [];

  const tables: Record<string, any[]> = {
    users,
    orders,
    order_items: orderItems,
    payments,
    access_grants: accessGrants,
    audit_logs: auditInserts,
  };

  const makeChain = (table: string) => {
    const filters: Array<(row: any) => boolean> = [];
    let limitN: number | null = null;

    const exec = async () => {
      let rows = (tables[table] || []).filter(r => filters.every(fn => fn(r)));
      if (limitN !== null) rows = rows.slice(0, limitN);
      return { data: rows, error: null };
    };

    const chain: any = {
      select() {
        return chain;
      },
      eq(col: string, val: any) {
        filters.push(r => String(r[col]) === String(val));
        return chain;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals.map(String));
        filters.push(r => set.has(String(r[col])));
        return chain;
      },
      order() {
        return chain;
      },
      limit(n: number) {
        limitN = n;
        return chain;
      },
      async maybeSingle() {
        const res = await exec();
        return { data: res.data[0] || null, error: null };
      },
      async insert(rows: any[]) {
        if (table === 'audit_logs') auditInserts.push(...rows);
        return { data: rows, error: null };
      },
      then(resolve: any, reject?: any) {
        return exec().then(resolve, reject);
      },
    };
    return chain;
  };

  return {
    state: { orders, payments, accessGrants, auditInserts },
    client: {
      from(table: string) {
        return makeChain(table);
      },
      async rpc(fnName: string, args: any) {
        if (fnName !== 'refund_order_payment') return { data: null, error: { message: 'Unknown RPC' } };
        const payload = args?.p_payload || {};
        const payment = payments.find(p => Number(p.id) === Number(payload.payment_id));
        if (!payment) return { data: null, error: { message: 'Payment not found' } };
        payment.status = 'refunded';
        payment.refunded_at = new Date().toISOString();
        payment.gateway_response = payload.gateway_response || payment.gateway_response;

        const order = orders.find(o => Number(o.id) === Number(payment.order_id));
        if (order) order.status = 'refunded';

        const affected: number[] = [];
        let revoked = 0;
        for (const g of accessGrants) {
          if (g.origin_type === 'purchase' && Number(g.origin_id) === Number(payment.order_id) && g.status === 'active') {
            g.status = 'revoked';
            revoked++;
            affected.push(g.experience_id);
          }
        }
        return {
          data: {
            payment_id: payment.id,
            order_id: payment.order_id,
            status: 'refunded',
            revoked_grants_count: revoked,
            affected_experience_ids: affected,
          },
          error: null,
        };
      },
    },
  };
}

describe('Fase 1.7 — Central de Pagamentos no Painel Administrativo (/manage?tab=payments)', () => {
  it('46. GET /api/admin/payments restringe acesso apenas a admin (403 para teacher), retorna metadados enriquecidos e reflete estorno seletivo', async () => {
    const mock = createAdminPaymentsMockSupabase();

    const redeService = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-f17', expires_in: 1440 });
        }
        if (method === 'GET' && url.includes('/v2/transactions/100124000000007701')) {
          return jsonResponse({
            authorization: {
              tid: '100124000000007701',
              reference: 'ORD-701',
              status: 'Approved',
              returnCode: '00',
              returnMessage: 'Success.',
              amount: 49700,
            },
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-701')) {
          return jsonResponse({
            authorization: {
              tid: '100124000000007701',
              reference: 'ORD-701',
              status: 'Approved',
              returnCode: '00',
              amount: 49700,
            },
          });
        }
        if (method === 'POST' && url.includes('/v2/transactions/100124000000007701/refunds')) {
          return jsonResponse({
            tid: '100124000000007701',
            refundId: 'REF-F17-701',
            returnCode: '359',
            returnMessage: 'Refunded.',
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'secret',
      }),
    });

    const teacherForbiddenMiddleware = (_req: any, res: any) =>
      res.status(403).json({ error: 'Acesso restrito a administradoras.' });
    const fakeTeacherMiddleware = (req: any, _res: any, next: any) => {
      req.user = { id: 99, email: 'prof@exemplo.com', role: 'teacher', name: 'Professora' };
      next();
    };

    await withTestServer(
      app => {
        app.use(
          '/api/admin',
          createAdminRouter(() => mock.client, [], fakeAdminMiddleware, fakeAdminMiddleware, { redeService })
        );
        app.use(
          '/api/teacher-admin',
          createAdminRouter(() => mock.client, [], teacherForbiddenMiddleware, fakeTeacherMiddleware, { redeService })
        );
      },
      async baseUrl => {
        // 1) Teacher NÃO pode acessar /payments, /payments/rede/lookup nem /payments/:id/refund
        const teacherPaymentsRes = await fetch(`${baseUrl}/api/teacher-admin/payments`);
        assert.equal(teacherPaymentsRes.status, 403);

        // 2) Admin recebe lista enriquecida com referência ORD-, produto, parcelas, ambiente e grants vinculados
        const listRes = await fetch(`${baseUrl}/api/admin/payments`);
        const listBody = await listRes.json();
        assert.equal(listRes.status, 200);
        assert.equal(listBody.length, 2);

        const p701 = listBody.find((p: any) => p.order_id === 701);
        assert.equal(p701.reference, 'ORD-701');
        assert.equal(p701.product_title, 'Jornada Despertar');
        assert.equal(p701.user.email, 'mariana@exemplo.com');
        assert.equal(p701.installments, 3);
        assert.equal(p701.gateway_environment, 'sandbox');
        assert.equal(p701.is_sandbox, true);
        assert.equal(p701.return_code, '00');
        assert.equal(p701.order_grants.length, 1);
        assert.equal(p701.order_grants[0].status, 'active');
        assert.equal(p701.other_active_grants_count, 1);

        const p702 = listBody.find((p: any) => p.order_id === 702);
        assert.equal(p702.gateway_environment, 'production');
        assert.equal(p702.is_sandbox, false);
        assert.equal(p702.status, 'failed');

        // 3) Estorno administrativo via POST /api/admin/payments/9001/refund revoga apenas grant do pedido 701
        const refundRes = await fetch(`${baseUrl}/api/admin/payments/9001/refund`, { method: 'POST' });
        const refundBody = await refundRes.json();
        assert.equal(refundRes.status, 200);
        assert.equal(refundBody.refund.returnCode, '359');
        assert.equal(refundBody.refund.refundId, 'REF-F17-701');
        assert.equal(refundBody.grants_revoked, 1);

        // Grant manual (1002) permanece ativo
        assert.equal(mock.state.accessGrants.find(g => g.id === 1001)?.status, 'revoked');
        assert.equal(mock.state.accessGrants.find(g => g.id === 1002)?.status, 'active');

        // Listagem atualizada reflete refundId, código 359 e status estornado
        const afterListRes = await fetch(`${baseUrl}/api/admin/payments`);
        const afterList = await afterListRes.json();
        const p701After = afterList.find((p: any) => p.order_id === 701);
        assert.equal(p701After.status, 'refunded');
        assert.equal(p701After.order_status, 'refunded');
        assert.equal(p701After.return_code, '359');
        assert.equal(p701After.refund_id, 'REF-F17-701');
        assert.equal(p701After.order_grants[0].status, 'revoked');
        assert.equal(p701After.other_active_grants_count, 1);
      }
    );
  });

  it('47. Utilitários da Central de Pagamentos separam KPIs Sandbox vs Production, aplicam busca/filtros e validam elegibilidade de estorno', () => {
    const fixedNow = new Date('2026-12-03T12:00:00.000Z');
    const dataset: any[] = [
      {
        id: 1,
        order_id: 10,
        reference: 'ORD-10',
        status: 'completed',
        amount: 500,
        gateway_transaction_id: 'TID-PROD-10',
        gateway_environment: 'production',
        is_sandbox: false,
        product_title: 'Formação Completa',
        user: { name: 'Ana Paula', email: 'ana@prod.com' },
        paid_at: '2026-12-03T10:00:00.000Z',
        created_at: '2026-12-03T10:00:00.000Z',
      },
      {
        id: 2,
        order_id: 11,
        reference: 'ORD-11',
        status: 'refunded',
        amount: 200,
        gateway_transaction_id: 'TID-PROD-11',
        gateway_environment: 'production',
        is_sandbox: false,
        product_title: 'Workshop Ao Vivo',
        user: { name: 'Beatriz Lima', email: 'bia@prod.com' },
        created_at: '2026-11-28T10:00:00.000Z',
      },
      {
        id: 3,
        order_id: 12,
        reference: 'ORD-12',
        status: 'failed',
        amount: 150,
        gateway_transaction_id: 'TID-SBX-12',
        gateway_environment: 'sandbox',
        is_sandbox: true,
        product_title: 'Teste Sandbox Negado',
        user: { name: 'Carla Teste', email: 'carla@sandbox.com' },
        created_at: '2026-12-02T10:00:00.000Z',
      },
      {
        id: 4,
        order_id: 13,
        reference: 'ORD-13',
        status: 'pending',
        amount: 99,
        gateway_transaction_id: 'PIX-SANDBOX-13',
        gateway_environment: 'sandbox',
        is_sandbox: true,
        product_title: 'Teste PIX Pendente',
        user: { name: 'Duda Teste', email: 'duda@sandbox.com' },
        created_at: '2026-10-01T10:00:00.000Z',
      },
    ];

    const kpis = computeSeparatedPaymentKpis(dataset);
    assert.equal(kpis.production.approvedCount, 1);
    assert.equal(kpis.production.approvedAmount, 500);
    assert.equal(kpis.production.refundedCount, 1);
    assert.equal(kpis.production.refundedAmount, 200);
    assert.equal(kpis.production.pendingCount, 0);
    assert.equal(kpis.production.refusedCount, 0);

    assert.equal(kpis.sandbox.approvedCount, 0);
    assert.equal(kpis.sandbox.pendingCount, 1);
    assert.equal(kpis.sandbox.refusedCount, 1);
    assert.equal(kpis.sandbox.refundedAmount, 0);

    // Filtros: busca por TID, referência, aluna, status, ambiente e período
    assert.equal(filterAdminPayments(dataset, { search: 'ORD-10', now: fixedNow }).length, 1);
    assert.equal(filterAdminPayments(dataset, { search: 'TID-SBX-12', now: fixedNow }).length, 1);
    assert.equal(filterAdminPayments(dataset, { search: 'beatriz', now: fixedNow }).length, 1);
    assert.equal(filterAdminPayments(dataset, { environment: 'production', now: fixedNow }).length, 2);
    assert.equal(filterAdminPayments(dataset, { status: 'failed', now: fixedNow }).length, 1);
    assert.equal(filterAdminPayments(dataset, { period: '7d', now: fixedNow }).length, 3);
    assert.equal(filterAdminPayments(dataset, { period: 'today', now: fixedNow }).length, 1);

    // Elegibilidade de estorno
    assert.equal(isPaymentRefundEligible(dataset[0]), true);
    assert.equal(isPaymentRefundEligible(dataset[0], 'Refunded'), false);
    assert.equal(isPaymentRefundEligible(dataset[0], 'Cancelled'), false);
    assert.equal(isPaymentRefundEligible(dataset[1]), false);
    assert.equal(isPaymentRefundEligible(dataset[2]), false);
    assert.equal(isPaymentRefundEligible({ status: 'completed', gateway_transaction_id: '' }), false);
    assert.equal(normalizePaymentStatus('denied'), 'failed');
    assert.equal(resolvePaymentEnvironment({ gateway_response: { environment: 'production' } }), 'production');
  });
});

function createPixLifecycleMockSupabase() {
  const users = [
    { id: 42, name: 'Mariana PIX', email: 'mariana.pix@exemplo.com', role: 'student' },
  ];
  const orders = [
    {
      id: 801,
      user_id: 42,
      product_id: 100,
      offer_id: 200,
      status: 'pending',
      product_title_snapshot: 'Jornada Despertar',
      offer_title_snapshot: 'Oferta PIX',
      total_amount: 297.5,
      installments_chosen: 1,
      max_installments_snapshot: 12,
      access_conditions_snapshot: {
        allow_cash_payment: true,
        accepted_payment_methods: ['credit_card', 'pix'],
      },
      granted_experiences_snapshot: [{ id: 1, title: 'Jornada Despertar Interior' }],
      coupon_code: null,
      created_at: '2026-12-03T10:00:00.000Z',
    },
    {
      id: 802,
      user_id: 42,
      product_id: 100,
      offer_id: 200,
      status: 'pending',
      product_title_snapshot: 'Jornada Despertar',
      offer_title_snapshot: 'Oferta PIX',
      total_amount: 199,
      installments_chosen: 1,
      max_installments_snapshot: 12,
      access_conditions_snapshot: {
        allow_cash_payment: true,
        accepted_payment_methods: ['credit_card', 'pix'],
      },
      granted_experiences_snapshot: [{ id: 1, title: 'Jornada Despertar Interior' }],
      coupon_code: null,
      created_at: '2026-12-03T10:05:00.000Z',
    },
  ];
  const orderItems = [
    {
      order_id: 801,
      product_id: 100,
      product_title_snapshot: 'Jornada Despertar',
      offer_title_snapshot: 'Oferta PIX',
      granted_experiences_snapshot: [{ id: 1, title: 'Jornada Despertar Interior' }],
    },
    {
      order_id: 802,
      product_id: 100,
      product_title_snapshot: 'Jornada Despertar',
      offer_title_snapshot: 'Oferta PIX',
      granted_experiences_snapshot: [{ id: 1, title: 'Jornada Despertar Interior' }],
    },
  ];
  const payments: any[] = [];
  const accessGrants: any[] = [
    { id: 950, user_id: 42, experience_id: 99, origin_type: 'manual_grant', origin_id: null, status: 'active' },
  ];
  const auditLogs: any[] = [];
  const experiences = [{ id: 1, title: 'Jornada Despertar Interior', type: 'journey' }];

  const tables: Record<string, any[]> = {
    users,
    orders,
    order_items: orderItems,
    payments,
    access_grants: accessGrants,
    audit_logs: auditLogs,
    experiences,
  };

  let nextPaymentId = 5001;
  let nextGrantId = 951;

  const makeChain = (table: string) => {
    const filters: Array<(row: any) => boolean> = [];
    let limitN: number | null = null;
    let sortCol: string | null = null;
    let sortAsc = true;
    let pendingUpdate: Record<string, any> | null = null;

    const exec = async () => {
      let rows = (tables[table] || []).filter(r => filters.every(fn => fn(r)));
      if (pendingUpdate) {
        // Simula trigger trg_protect_payment_history do PostgreSQL
        if (table === 'payments') {
          for (const row of rows) {
            if (row.status === 'completed' && pendingUpdate.status !== 'refunded') {
              return {
                data: null,
                error: { message: 'Pagamentos concluídos não podem ser alterados livremente; use estorno.' },
              };
            }
          }
        }
        for (const row of rows) {
          Object.assign(row, pendingUpdate);
        }
        return { data: rows, error: null };
      }
      if (sortCol) {
        rows = [...rows].sort((a, b) => {
          const av = a[sortCol!];
          const bv = b[sortCol!];
          return sortAsc ? (av > bv ? 1 : av < bv ? -1 : 0) : (av < bv ? 1 : av > bv ? -1 : 0);
        });
      }
      if (limitN !== null) rows = rows.slice(0, limitN);
      return { data: rows, error: null };
    };

    const chain: any = {
      select() {
        return chain;
      },
      update(patch: Record<string, any>) {
        pendingUpdate = patch;
        return chain;
      },
      eq(col: string, val: any) {
        filters.push(r => String(r[col]) === String(val));
        return chain;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals.map(String));
        filters.push(r => set.has(String(r[col])));
        return chain;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        sortCol = col;
        sortAsc = opts?.ascending !== false;
        return chain;
      },
      limit(n: number) {
        limitN = n;
        return chain;
      },
      async insert(rows: any[]) {
        const inserted: any[] = [];
        for (const row of rows) {
          const rec = { ...row };
          if (table === 'payments') {
            rec.id = rec.id || nextPaymentId++;
            rec.created_at = rec.created_at || new Date().toISOString();
          } else if (table === 'audit_logs') {
            rec.id = auditLogs.length + 1;
            rec.created_at = new Date().toISOString();
          }
          tables[table].push(rec);
          inserted.push(rec);
        }
        return { data: inserted, error: null };
      },
      async maybeSingle() {
        const res = await exec();
        if (res.error) return { data: null, error: res.error };
        return { data: res.data?.[0] || null, error: null };
      },
      then(resolve: any, reject?: any) {
        return exec().then(resolve, reject);
      },
    };
    return chain;
  };

  return {
    state: { orders, payments, accessGrants, auditLogs },
    client: {
      from(table: string) {
        return makeChain(table);
      },
      async rpc(fnName: string, args: any) {
        const payload = args?.p_payload || {};
        if (fnName === 'confirm_order_payment') {
          const orderId = Number(payload.order_id);
          const order = orders.find(o => Number(o.id) === orderId);
          if (!order) return { data: null, error: { message: 'Order not found' } };

          const existingCompleted = payments.find(p => Number(p.order_id) === orderId && p.status === 'completed');
          if (!existingCompleted) {
            const pendingPix = [...payments]
              .reverse()
              .find(
                p =>
                  Number(p.order_id) === orderId &&
                  p.status === 'pending' &&
                  (!payload.gateway_transaction_id || p.gateway_transaction_id === payload.gateway_transaction_id)
              );
            if (pendingPix) {
              pendingPix.status = 'completed';
              pendingPix.paid_at = new Date().toISOString();
              pendingPix.gateway_response = payload.gateway_response || pendingPix.gateway_response;
            } else {
              payments.push({
                id: nextPaymentId++,
                order_id: orderId,
                provider: payload.provider || 'rede',
                payment_method: payload.payment_method || 'pix',
                installments: payload.installments || 1,
                status: 'completed',
                amount: payload.amount ?? order.total_amount,
                gateway_transaction_id: payload.gateway_transaction_id || null,
                gateway_response: payload.gateway_response || {},
                paid_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
              });
            }
          }

          order.status = 'paid';
          const granted: any[] = [];
          for (const snap of order.granted_experiences_snapshot || []) {
            const expId = Number(snap.id);
            const already = accessGrants.find(
              g => g.user_id === order.user_id && g.experience_id === expId && g.origin_type === 'purchase' && g.origin_id === orderId
            );
            if (!already) {
              const g = {
                id: nextGrantId++,
                user_id: order.user_id,
                experience_id: expId,
                origin_type: 'purchase',
                origin_id: orderId,
                status: 'active',
              };
              accessGrants.push(g);
              granted.push(g);
            } else {
              granted.push(already);
            }
          }
          return { data: { order_id: orderId, status: 'paid', access_grants: granted }, error: null };
        }

        if (fnName === 'refund_order_payment') {
          const payment = payments.find(p => Number(p.id) === Number(payload.payment_id));
          if (!payment) return { data: null, error: { message: 'Payment not found' } };
          payment.status = 'refunded';
          payment.refunded_at = new Date().toISOString();
          payment.gateway_response = payload.gateway_response || payment.gateway_response;
          const order = orders.find(o => Number(o.id) === Number(payment.order_id));
          if (order) order.status = 'refunded';
          const affected: number[] = [];
          let revoked = 0;
          for (const g of accessGrants) {
            if (g.origin_type === 'purchase' && Number(g.origin_id) === Number(payment.order_id) && g.status === 'active') {
              g.status = 'revoked';
              revoked++;
              affected.push(g.experience_id);
            }
          }
          return {
            data: {
              payment_id: payment.id,
              order_id: payment.order_id,
              status: 'refunded',
              revoked_grants_count: revoked,
              affected_experience_ids: affected,
            },
            error: null,
          };
        }

        return { data: null, error: { message: `RPC ${fnName} não implementada no mock` } };
      },
    },
  };
}

describe('Fase 1.8 — PIX oficial e.Rede v2 (OAuth 2.0, QR Code, Webhook PV.UPDATE_TRANSACTION_PIX, polling, expiração e estorno)', () => {
  it('48. Geração oficial de cobrança PIX na e.Rede v2 envia valor em centavos, expiração, retorna TID/txId/QR Code/Copia e Cola reais e mantém acesso bloqueado até liquidação', async () => {
    const capturedRequests: Array<{ url: string; method: string; body?: any }> = [];
    const redeSvc = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        const body = init?.body && typeof init.body === 'string' && url.endsWith('/transactions')
          ? JSON.parse(init.body)
          : undefined;
        capturedRequests.push({ url, method, body });

        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-pix-sbx', expires_in: 1440 });
        }

        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          assert.equal(body.kind, 'pix');
          assert.equal(body.amount, 29750);
          assert.equal(body.reference, 'ORD-801');
          assert.match(String(body.qrCode?.dateTimeExpiration), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
          return jsonResponse({
            reference: 'ORD-801',
            tid: '200125000000008011',
            nsu: '908011',
            returnCode: '00',
            returnMessage: 'Success.',
            qrCodeResponse: {
              txId: 'txid-rede-801-abc123',
              qrCodeImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
              qrCodeData: '00020126580014br.gov.bcb.pix0136e-rede-sandbox-8015204000053039865406297.505802BR5915POLI FELICIDADE6009SAO PAULO62070503***6304ABCD',
              dateTimeExpiration: '2026-12-03T18:30:00',
            },
          });
        }

        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sbx-secret-pix',
        REDE_PIX_EXPIRATION_MINUTES: '30',
      }),
    });

    const mock = createPixLifecycleMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mock.client, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: redeSvc,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const payRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 801, paymentMethod: 'pix' }),
        });
        const payBody = await payRes.json();

        assert.equal(payRes.status, 200);
        assert.equal(payBody.status, 'pending');
        assert.equal(payBody.pix_status, 'pending');
        assert.equal(payBody.transaction_id, '200125000000008011');
        assert.equal(payBody.tx_id, 'txid-rede-801-abc123');
        assert.equal(payBody.reference, 'ORD-801');
        assert.ok(String(payBody.pix_qr_code).startsWith('data:image/png;base64,'));
        assert.ok(String(payBody.pix_qr_code_text).includes('br.gov.bcb.pix'));
        assert.ok(payBody.pix_expires_at);
        assert.equal(payBody.is_sandbox, true);
        assert.equal(payBody.granted_experiences.length, 0);

        // Nenhuma confirmação de acesso pode ocorrer antes da liquidação
        assert.equal(mock.state.orders[0].status, 'pending');
        assert.equal(mock.state.payments.length, 1);
        assert.equal(mock.state.payments[0].status, 'pending');
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, false);

        // Chamada repetida com QR ativo reutiliza a mesma cobrança sem duplicar na Rede
        const retryRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 801, paymentMethod: 'pix' }),
        });
        const retryBody = await retryRes.json();
        assert.equal(retryRes.status, 200);
        assert.equal(retryBody.reused, true);
        assert.equal(retryBody.transaction_id, '200125000000008011');
        assert.equal(
          capturedRequests.filter(r => r.method === 'POST' && r.url.endsWith('/v2/transactions')).length,
          1
        );
      }
    );
  });

  it('49. Webhook oficial PV.UPDATE_TRANSACTION_PIX valida token, companyNumber, confere transação na e.Rede v2, confere valor e libera acesso de forma idempotente', async () => {
    let liveTxStatus = 'Pending';
    let liveAmount = 29750;
    let liveE2eId: string | undefined;
    let lookupCount = 0;

    const redeSvc = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-pix-wh', expires_in: 1440 });
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          return jsonResponse({
            reference: 'ORD-801',
            tid: '200125000000008012',
            returnCode: '00',
            returnMessage: 'Success.',
            qrCodeResponse: {
              txId: 'txid-wh-801',
              qrCodeImage: 'base64qrimg',
              qrCodeData: '000201PIXWEBHOOK801',
              dateTimeExpiration: '2026-12-03T19:00:00',
            },
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions/200125000000008012')) {
          lookupCount++;
          return jsonResponse({
            authorization: {
              kind: 'pix',
              tid: '200125000000008012',
              reference: 'ORD-801',
              status: liveTxStatus,
              returnCode: '00',
              returnMessage: 'Success.',
              amount: liveAmount,
              qrCodeResponse: {
                txId: 'txid-wh-801',
                endToEndId: liveE2eId,
                dateTimeExpiration: '2026-12-03T19:00:00',
              },
            },
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sbx-secret-wh',
        REDE_WEBHOOK_AUTH_TOKEN: 'wh-token-seguro-2026',
      }),
    });

    const mock = createPixLifecycleMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mock.client, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: redeSvc,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        const payRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 801, paymentMethod: 'pix' }),
        });
        assert.equal(payRes.status, 200);

        // 1) Token ausente/inválido -> 401
        const unauthWh = await fetch(`${baseUrl}/api/webhooks/rede/pix`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            events: ['PV.UPDATE_TRANSACTION_PIX'],
            data: { tid: '200125000000008012', reference: 'ORD-801', companyNumber: '37451853' },
          }),
        });
        assert.equal(unauthWh.status, 401);

        // 2) Estabelecimento diferente -> 403
        const wrongPvWh = await fetch(`${baseUrl}/api/webhooks/rede/pix`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer wh-token-seguro-2026',
          },
          body: JSON.stringify({
            events: ['PV.UPDATE_TRANSACTION_PIX'],
            data: { tid: '200125000000008012', reference: 'ORD-801', companyNumber: '99999999' },
          }),
        });
        assert.equal(wrongPvWh.status, 403);

        // 3) Divergência de valor retornada pela Rede -> 409 e acesso permanece bloqueado
        liveTxStatus = 'Approved';
        liveAmount = 100; // R$ 1,00 != R$ 297,50
        liveE2eId = 'E123456782026120319000000000001';
        const mismatchWh = await fetch(`${baseUrl}/api/webhooks/rede/pix`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer wh-token-seguro-2026',
          },
          body: JSON.stringify({
            events: ['PV.UPDATE_TRANSACTION_PIX'],
            data: { tid: '200125000000008012', txId: 'txid-wh-801', reference: 'ORD-801', companyNumber: '37451853' },
          }),
        });
        const mismatchBody = await mismatchWh.json();
        assert.equal(mismatchWh.status, 409);
        assert.equal(mismatchBody.code, 'PIX_AMOUNT_MISMATCH');
        assert.equal(mock.state.orders[0].status, 'pending');
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, false);

        // 4) Liquidação real confirmada com valor exato -> confirma pedido, libera acesso e registra histórico
        liveAmount = 29750;
        const okWh = await fetch(`${baseUrl}/api/webhooks/rede/pix`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer wh-token-seguro-2026',
          },
          body: JSON.stringify({
            events: ['PV.UPDATE_TRANSACTION_PIX'],
            data: {
              tid: '200125000000008012',
              txId: 'txid-wh-801',
              reference: 'ORD-801',
              companyNumber: '37451853',
            },
          }),
        });
        const okBody = await okWh.json();
        assert.equal(okWh.status, 200);
        assert.equal(okBody.ok, true);
        assert.equal(okBody.order_status, 'paid');
        assert.equal(okBody.pix_status, 'approved');
        assert.equal(okBody.e2e_id, 'E123456782026120319000000000001');
        assert.equal(okBody.already_confirmed, false);
        assert.equal(mock.state.orders[0].status, 'paid');
        assert.equal(mock.state.payments[0].status, 'completed');
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, true);
        assert.ok(lookupCount >= 2, 'Webhook nunca confia cegamente no payload e consulta e.Rede v2');

        // 5) Webhook duplicado -> resposta idempotente 200 sem duplicar pagamento nem acessos nem violar imutabilidade
        const dupWh = await fetch(`${baseUrl}/api/webhooks/rede/pix`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer wh-token-seguro-2026',
          },
          body: JSON.stringify({
            events: ['PV.UPDATE_TRANSACTION_PIX'],
            data: {
              tid: '200125000000008012',
              txId: 'txid-wh-801',
              reference: 'ORD-801',
              companyNumber: '37451853',
            },
          }),
        });
        const dupBody = await dupWh.json();
        assert.equal(dupWh.status, 200);
        assert.equal(dupBody.already_confirmed, true);
        assert.equal(mock.state.payments.length, 1);
        assert.equal(
          mock.state.accessGrants.filter(g => g.origin_type === 'purchase' && g.origin_id === 801).length,
          1
        );
        assert.ok(mock.state.auditLogs.some(a => a.action === 'PIX_WEBHOOK_DUPLICATE_IGNORED'));
      }
    );
  });

  it('50. Polling e verificação manual (/pix-status e /sync-pix) funcionam em contingência ao webhook e liberam acesso somente após Rede reportar Approved', async () => {
    let liveStatus = 'Pending';
    const redeSvc = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-poll', expires_in: 1440 });
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          return jsonResponse({
            reference: 'ORD-801',
            tid: '200125000000008013',
            returnCode: '00',
            qrCodeResponse: {
              txId: 'txid-poll-801',
              qrCodeImage: 'imgpoll',
              qrCodeData: '000201PIXPOLL801',
              dateTimeExpiration: '2026-12-03T19:30:00',
            },
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions/200125000000008013')) {
          return jsonResponse({
            authorization: {
              kind: 'pix',
              tid: '200125000000008013',
              reference: 'ORD-801',
              status: liveStatus,
              returnCode: '00',
              amount: 29750,
              qrCodeResponse: {
                txId: 'txid-poll-801',
                endToEndId: liveStatus === 'Approved' ? 'E999999992026120319300000000002' : undefined,
                dateTimeExpiration: '2026-12-03T19:30:00',
              },
            },
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sbx-secret-poll',
      }),
    });

    const mock = createPixLifecycleMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mock.client, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: redeSvc,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 801, paymentMethod: 'pix' }),
        });

        // Enquanto Pending: polling mantém pedido pendente e acesso bloqueado
        const poll1 = await fetch(`${baseUrl}/api/checkout/orders/801/pix-status`);
        const body1 = await poll1.json();
        assert.equal(poll1.status, 200);
        assert.equal(body1.status, 'pending');
        assert.equal(body1.pix_status, 'pending');
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, false);

        // Banco liquida o PIX e o webhook ainda não chegou -> sync manual libera na hora
        liveStatus = 'Approved';
        const syncRes = await fetch(`${baseUrl}/api/checkout/orders/801/sync-pix`, { method: 'POST' });
        const syncBody = await syncRes.json();
        assert.equal(syncRes.status, 200);
        assert.equal(syncBody.status, 'paid');
        assert.equal(syncBody.pix_status, 'approved');
        assert.equal(syncBody.e2e_id, 'E999999992026120319300000000002');
        assert.equal(syncBody.granted_experiences.length, 1);
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, true);
      }
    );
  });

  it('51. PIX expirado ou cancelado mantém acesso bloqueado e permite gerar novo QR Code no mesmo pedido (ORD-{id}-P2); erro de comunicação retorna 503 sem QR falso', async () => {
    let attemptIndex = 0;
    let currentRedeStatus = 'Expired';
    let simulateOutage = false;

    const redeSvc = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-exp', expires_in: 1440 });
        }
        if (simulateOutage) {
          return jsonResponse({ returnMessage: 'Gateway temporariamente indisponível' }, 503);
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          const body = JSON.parse(String(init?.body || '{}'));
          attemptIndex++;
          return jsonResponse({
            reference: body.reference,
            tid: attemptIndex === 1 ? '200125000000008021' : '200125000000008022',
            returnCode: '00',
            qrCodeResponse: {
              txId: attemptIndex === 1 ? 'txid-exp-1' : 'txid-exp-2',
              qrCodeImage: `img-${attemptIndex}`,
              qrCodeData: `000201PIX-${attemptIndex}`,
              dateTimeExpiration: '2026-12-03T18:00:00',
            },
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions/200125000000008021')) {
          return jsonResponse({
            authorization: {
              kind: 'pix',
              tid: '200125000000008021',
              reference: 'ORD-802',
              status: currentRedeStatus,
              returnCode: currentRedeStatus === 'Expired' ? '101' : '359',
              amount: 19900,
              qrCodeResponse: { txId: 'txid-exp-1' },
            },
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sbx-secret-exp',
      }),
    });

    const mock = createPixLifecycleMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mock.client, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: redeSvc,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        // 1) Gera primeiro QR Code para pedido 802
        const firstRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 802, paymentMethod: 'pix' }),
        });
        assert.equal(firstRes.status, 200);

        // 2) Rede informa Expired -> pagamento marcado failed/expired, pedido segue pending e sem acesso
        currentRedeStatus = 'Expired';
        const pollExp = await fetch(`${baseUrl}/api/checkout/orders/802/pix-status`);
        const pollExpBody = await pollExp.json();
        assert.equal(pollExp.status, 200);
        assert.equal(pollExpBody.pix_status, 'expired');
        assert.equal(pollExpBody.payment_status, 'failed');
        assert.equal(mock.state.orders[1].status, 'pending');
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, false);

        // 3) Aluna solicita novo QR Code no mesmo pedido -> referência única ORD-802-P2
        const regenRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 802, paymentMethod: 'pix', forceNewQr: true }),
        });
        const regenBody = await regenRes.json();
        assert.equal(regenRes.status, 200);
        assert.equal(regenBody.transaction_id, '200125000000008022');
        assert.equal(regenBody.reference, 'ORD-802-P2');
        assert.equal(regenBody.pix_status, 'pending');

        // 4) Erro de comunicação ao gerar PIX no pedido 801 -> retorna 503 sem gravar QR Code fictício
        simulateOutage = true;
        const errRes = await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 801, paymentMethod: 'pix' }),
        });
        const errBody = await errRes.json();
        assert.equal(errRes.status, 503);
        assert.equal(errBody.code, 'REDE_COMMUNICATION_ERROR');
        assert.equal(mock.state.payments.filter(p => p.order_id === 801).length, 0);
      }
    );
  });

  it('52. Central Admin exibe detalhes PIX (txId, E2E, pix_expires_at, pix_events), consulta por TID/ORD, sincroniza PIX e realiza estorno seletivo', async () => {
    let txStatus = 'Pending';
    let e2eId: string | undefined;

    const redeSvc = new RedePaymentService({
      fetchFn: async (input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/oauth2/token')) {
          return jsonResponse({ access_token: 'tok-adm-pix', expires_in: 1440 });
        }
        if (method === 'POST' && url.endsWith('/v2/transactions')) {
          return jsonResponse({
            reference: 'ORD-801',
            tid: '200125000000008014',
            returnCode: '00',
            qrCodeResponse: {
              txId: 'txid-adm-801',
              qrCodeImage: 'imgadm',
              qrCodeData: '000201PIXADM801',
              dateTimeExpiration: '2026-12-03T20:00:00',
            },
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions/200125000000008014')) {
          return jsonResponse({
            authorization: {
              kind: 'pix',
              tid: '200125000000008014',
              reference: 'ORD-801',
              status: txStatus,
              returnCode: txStatus === 'Refunded' ? '359' : '00',
              amount: 29750,
              refunds: txStatus === 'Refunded' ? [{ refundId: 'REF-PIX-801' }] : undefined,
              qrCodeResponse: {
                txId: 'txid-adm-801',
                endToEndId: e2eId,
                dateTimeExpiration: '2026-12-03T20:00:00',
              },
            },
          });
        }
        if (method === 'GET' && url.includes('/v2/transactions?reference=ORD-801')) {
          return jsonResponse({
            authorization: {
              kind: 'pix',
              tid: '200125000000008014',
              reference: 'ORD-801',
              status: txStatus,
              returnCode: txStatus === 'Refunded' ? '359' : '00',
              amount: 29750,
              qrCodeResponse: {
                txId: 'txid-adm-801',
                endToEndId: e2eId,
                dateTimeExpiration: '2026-12-03T20:00:00',
              },
            },
          });
        }
        if (method === 'POST' && url.includes('/v2/transactions/200125000000008014/refunds')) {
          txStatus = 'Refunded';
          return jsonResponse({
            tid: '200125000000008014',
            refundId: 'REF-PIX-801',
            returnCode: '359',
            returnMessage: 'PIX refunded.',
          });
        }
        return jsonResponse({}, 404);
      },
      envProvider: () => ({
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        REDE_ENVIRONMENT: 'sandbox',
        REDE_MERCHANT_ID: '37451853',
        REDE_CLIENT_ID: '37451853',
        REDE_CLIENT_SECRET: 'sbx-secret-adm',
      }),
    });

    const mock = createPixLifecycleMockSupabase();
    await withTestServer(
      app => {
        app.use(
          '/api',
          createCommercialRouter(() => mock.client, [], fakeAuthMiddleware, fakeAuthMiddleware, {
            redeService: redeSvc,
            idempotencyService: createTestIdempotency().service,
          })
        );
        app.use(
          '/api/admin',
          createAdminRouter(() => mock.client, [], fakeAdminMiddleware, fakeAdminMiddleware, {
            redeService: redeSvc,
            idempotencyService: createTestIdempotency().service,
          })
        );
      },
      async baseUrl => {
        await fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 801, paymentMethod: 'pix' }),
        });

        const paymentId = mock.state.payments[0].id;
        txStatus = 'Approved';
        e2eId = 'E888888882026120320000000000003';

        // 1) Admin sincroniza PIX pendente via POST /api/admin/payments/:id/sync-pix
        const syncRes = await fetch(`${baseUrl}/api/admin/payments/${paymentId}/sync-pix`, {
          method: 'POST',
        });
        const syncBody = await syncRes.json();
        assert.equal(syncRes.status, 200);
        assert.equal(syncBody.pix_status, 'approved');
        assert.equal(syncBody.e2e_id, e2eId);
        assert.equal(syncBody.granted_experiences.length, 1);

        // 2) Listagem admin retorna metadados PIX e busca por txId/E2E funciona
        const listRes = await fetch(`${baseUrl}/api/admin/payments`);
        const listBody = await listRes.json();
        assert.equal(listRes.status, 200);
        assert.equal(listBody[0].payment_method, 'pix');
        assert.equal(listBody[0].pix_tx_id, 'txid-adm-801');
        assert.equal(listBody[0].pix_e2e_id, e2eId);
        assert.ok(Array.isArray(listBody[0].pix_events) && listBody[0].pix_events.length >= 2);
        assert.equal(filterAdminPayments(listBody, { search: 'txid-adm-801' }).length, 1);
        assert.equal(filterAdminPayments(listBody, { search: e2eId }).length, 1);

        // 3) Lookup por TID e ORD-801 retorna campos PIX ao vivo e registro local
        const lookupRes = await fetch(
          `${baseUrl}/api/admin/payments/rede/lookup?tid=200125000000008014&reference=ORD-801`
        );
        const lookupBody = await lookupRes.json();
        assert.equal(lookupRes.status, 200);
        assert.equal(lookupBody.byTid?.kind, 'pix');
        assert.equal(lookupBody.byTid?.pixTxId, 'txid-adm-801');
        assert.equal(lookupBody.byTid?.pixE2eId, e2eId);
        assert.equal(lookupBody.localRecord?.pix_tx_id, 'txid-adm-801');

        // 4) Estorno administrativo do PIX revoga apenas o acesso da compra e preserva grant manual (exp 99)
        const refundRes = await fetch(`${baseUrl}/api/admin/payments/${paymentId}/refund`, {
          method: 'POST',
        });
        const refundBody = await refundRes.json();
        assert.equal(refundRes.status, 200);
        assert.equal(refundBody.refund.refundId, 'REF-PIX-801');
        assert.equal(refundBody.grants_revoked, 1);
        assert.equal((await checkUserEntitlement(mock.client, 42, 1)).hasValidOrigin, false);
        assert.equal((await checkUserEntitlement(mock.client, 42, 99)).hasValidOrigin, true);
      }
    );
  });
});








