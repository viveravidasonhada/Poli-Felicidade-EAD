/**
 * ==============================================================================
 * FASE 1.3 — PROVA REAL MULTI-PROCESSO (INSTÂNCIAS OS INDEPENDENTES)
 * ==============================================================================
 * Comprova proteção distribuída real entre dois processos Node.js completamente
 * independentes (PIDs distintos, zero memória compartilhada), comunicando-se
 * exclusivamente por HTTP/TCP com:
 *   1. Servidor HTTP compatível com o protocolo REST oficial do Upstash Redis
 *      (Authorization: Bearer <token>, POST / com arrays de comando e scripts Lua).
 *   2. Servidor HTTP simulando os endpoints oficiais e.Rede v2 (OAuth2, POST
 *      /v2/transactions, GET /v2/transactions?reference=ORD-{orderId}).
 *   3. Coordenador HTTP de estado de pedidos/audit_logs (zero memória compartilhada).
 * ==============================================================================
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { InMemoryRedisExecutor, UpstashRedisRestClient } from '../server/services/payment/upstashRedis.js';
import { PaymentIdempotencyService } from '../server/services/payment/idempotency.js';

const UPSTASH_TEST_TOKEN = 'upstash-mp-test-token-9f3a';
const WORKER_SCRIPT = path.resolve('tests/helpers/checkout-instance-worker.ts');

function createValidCard() {
  const futureYear = new Date().getFullYear() + 2;
  return {
    cardNumber: '5448 2800 0000 0007',
    cardHolderName: 'MARIANA SILVA',
    expirationMonth: '12',
    expirationYear: String(futureYear),
    securityCode: '123',
    installments: 1,
  };
}

function readJsonBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(null);
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(raw);
      }
    });
    req.on('error', reject);
  });
}

function writeJson(res: http.ServerResponse, status: number, body: any) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function startUpstashRestMockServer(expectedToken = UPSTASH_TEST_TOKEN) {
  const executor = new InMemoryRedisExecutor();
  const commandLog: Array<{ op: string; scriptTag?: string; key?: string; authValid: boolean }> = [];
  let unavailableMode: { status: number; message: string } | null = null;

  const server = http.createServer(async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const authValid = authHeader === `Bearer ${expectedToken}`;
    if (!authValid) {
      commandLog.push({ op: 'UNAUTHORIZED', authValid: false });
      return writeJson(res, 401, { error: 'ERR unauthorized' });
    }

    if (unavailableMode) {
      return writeJson(res, unavailableMode.status, { error: unavailableMode.message });
    }

    try {
      const command = await readJsonBody(req);
      if (!Array.isArray(command)) {
        return writeJson(res, 400, { error: 'ERR invalid command array' });
      }
      const op = String(command[0] || '').toUpperCase();
      let scriptTag: string | undefined;
      let key: string | undefined;
      if (op === 'EVAL') {
        const script = String(command[1] || '');
        const match = script.match(/PF_LUA_[A-Z_]+/);
        scriptTag = match ? match[0] : 'LUA';
        key = String(command[3] || '');
      } else {
        key = String(command[1] || '');
      }
      commandLog.push({ op, scriptTag, key, authValid: true });

      const result = await executor.execute(command);
      return writeJson(res, 200, { result });
    } catch (err: any) {
      return writeJson(res, 500, { error: err?.message || 'ERR internal' });
    }
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    executor,
    commandLog,
    setUnavailable(mode: { status: number; message: string } | null) {
      unavailableMode = mode;
    },
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

interface RedeMockHandlers {
  onCharge: (
    body: any,
    meta: { workerName: string; workerPid: string; chargeIndex: number }
  ) => Promise<{ status: number; body: any } | 'hang'>;
  onLookupByReference?: (
    reference: string,
    meta: { workerName: string; workerPid: string; lookupIndex: number }
  ) => Promise<{ status: number; body: any }>;
}

async function startRedeHttpMockServer(handlers: RedeMockHandlers) {
  let chargeCount = 0;
  let lookupCount = 0;
  const chargeHistory: Array<{ reference: string; workerName: string; workerPid: string }> = [];
  const lookupHistory: Array<{ reference: string; workerName: string; workerPid: string }> = [];
  const openHangResponses: http.ServerResponse[] = [];

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const workerName = String(req.headers['x-worker-name'] || 'unknown');
    const workerPid = String(req.headers['x-worker-pid'] || '0');

    if (req.method === 'POST' && parsedUrl.pathname.endsWith('/oauth2/token')) {
      return writeJson(res, 200, {
        access_token: 'mp-rede-oauth-token',
        token_type: 'Bearer',
        expires_in: 1440,
      });
    }

    if (req.method === 'POST' && parsedUrl.pathname.endsWith('/v2/transactions')) {
      const body = await readJsonBody(req);
      chargeCount++;
      chargeHistory.push({
        reference: String(body?.reference || ''),
        workerName,
        workerPid,
      });
      const out = await handlers.onCharge(body, {
        workerName,
        workerPid,
        chargeIndex: chargeCount,
      });
      if (out === 'hang') {
        openHangResponses.push(res);
        return; // Mantém socket aberto até timeout ou encerramento
      }
      return writeJson(res, out.status, out.body);
    }

    if (req.method === 'GET' && parsedUrl.pathname.endsWith('/v2/transactions')) {
      const ref = parsedUrl.searchParams.get('reference') || '';
      lookupCount++;
      lookupHistory.push({ reference: ref, workerName, workerPid });
      if (handlers.onLookupByReference) {
        const out = await handlers.onLookupByReference(ref, {
          workerName,
          workerPid,
          lookupIndex: lookupCount,
        });
        return writeJson(res, out.status, out.body);
      }
      return writeJson(res, 404, { returnCode: '78', returnMessage: 'Transaction does not exist.' });
    }

    return writeJson(res, 404, { returnMessage: 'Not found' });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    getChargeCount: () => chargeCount,
    getLookupCount: () => lookupCount,
    chargeHistory,
    lookupHistory,
    close: async () => {
      for (const r of openHangResponses) {
        try {
          r.destroy();
        } catch {
          // ignore
        }
      }
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}

async function startSharedDbStateServer(initialOrderIds: number[]) {
  const orders = new Map<number, any>();
  for (const id of initialOrderIds) {
    orders.set(id, {
      id,
      user_id: 42,
      status: 'pending',
      total_amount: 497,
      installments_chosen: 1,
      max_installments_snapshot: 12,
      access_conditions_snapshot: {
        allow_cash_payment: true,
        accepted_payment_methods: ['credit_card'],
      },
      coupon_code: null,
    });
  }
  const auditLogs: any[] = [];
  const confirmCalls: any[] = [];

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const body = await readJsonBody(req);

    if (parsedUrl.pathname === '/db/orders/get') {
      const order = orders.get(Number(body?.id)) || null;
      return writeJson(res, 200, { data: order, error: null });
    }

    if (parsedUrl.pathname === '/db/payments/query') {
      return writeJson(res, 200, { data: [], error: null });
    }

    if (parsedUrl.pathname === '/db/payments/insert') {
      return writeJson(res, 200, { data: body?.rows || [], error: null });
    }

    if (parsedUrl.pathname === '/db/audit_logs/insert') {
      for (const row of body?.rows || []) {
        auditLogs.push({
          id: auditLogs.length + 1,
          created_at: new Date().toISOString(),
          ...row,
        });
      }
      return writeJson(res, 200, { data: body?.rows || [], error: null });
    }

    if (parsedUrl.pathname === '/db/audit_logs/query') {
      const filters: Array<{ op: 'eq' | 'in'; col: string; val: any }> = body?.filters || [];
      const matched = auditLogs.filter(row =>
        filters.every(f => {
          if (f.op === 'eq') return String(row[f.col]) === String(f.val);
          if (f.op === 'in') return new Set((f.val || []).map(String)).has(String(row[f.col]));
          return true;
        })
      );
      return writeJson(res, 200, { data: matched, error: null });
    }

    if (parsedUrl.pathname === '/db/rpc') {
      if (body?.fnName === 'confirm_order_payment') {
        confirmCalls.push(body.args);
        const orderId = Number(body?.args?.p_payload?.order_id);
        const order = orders.get(orderId);
        if (order) {
          order.status = 'paid';
        }
        return writeJson(res, 200, {
          data: {
            order_id: orderId,
            status: 'paid',
            access_grants: [{ id: 901, experience_id: 1, user_id: 42, status: 'active' }],
          },
          error: null,
        });
      }
      return writeJson(res, 200, { data: null, error: null });
    }

    return writeJson(res, 404, { error: 'unknown db route' });
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    orders,
    auditLogs,
    confirmCalls,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

interface SpawnedWorker {
  name: string;
  pid: number;
  url: string;
  child: ChildProcess;
  killHard: () => Promise<void>;
  stop: () => Promise<void>;
}

async function spawnCheckoutInstance(params: {
  name: string;
  upstashUrl: string;
  upstashToken: string;
  mockRedeBaseUrl: string;
  mockStateBaseUrl: string;
  envOverrides?: Record<string, string>;
}): Promise<SpawnedWorker> {
  const child = spawn(process.execPath, ['--import', 'tsx', WORKER_SCRIPT], {
    env: {
      ...process.env,
      WORKER_NAME: params.name,
      VERCEL: '1',
      VERCEL_ENV: 'production',
      REDE_ENVIRONMENT: 'production',
      REDE_MERCHANT_ID: '37451853',
      REDE_CLIENT_ID: '37451853',
      REDE_CLIENT_SECRET: 'mp-test-secret',
      UPSTASH_REDIS_REST_URL: params.upstashUrl,
      UPSTASH_REDIS_REST_TOKEN: params.upstashToken,
      MOCK_REDE_BASE_URL: params.mockRedeBaseUrl,
      MOCK_STATE_BASE_URL: params.mockStateBaseUrl,
      ...(params.envOverrides || {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr?.on('data', chunk => {
    stderrBuf += chunk.toString('utf8');
  });

  const ready = await new Promise<{ port: number; pid: number }>((resolve, reject) => {
    let stdoutBuf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timeout aguardando inicialização de ${params.name}. stderr=${stderrBuf}`));
    }, 10_000);

    child.stdout?.on('data', chunk => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      for (const line of lines) {
        if (line.startsWith('READY ')) {
          clearTimeout(timer);
          try {
            resolve(JSON.parse(line.slice('READY '.length)));
          } catch (e) {
            reject(e);
          }
          return;
        }
      }
    });

    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Worker ${params.name} encerrou antes de ficar pronto (code=${code}). stderr=${stderrBuf}`));
    });
  });

  const waitForExit = () =>
    new Promise<void>(resolve => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      child.once('exit', () => resolve());
    });

  return {
    name: params.name,
    pid: ready.pid,
    url: `http://127.0.0.1:${ready.port}`,
    child,
    killHard: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      await waitForExit();
    },
    stop: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
      }
      await waitForExit();
    },
  };
}

describe('Fase 1.3 — Prova Real Multi-Processo (Instâncias OS Independentes + Upstash REST HTTP)', () => {
  it('MP-1. Dois processos OS independentes (PIDs distintos, zero memória compartilhada) concorrendo pelo mesmo orderId cobram exatamente 1 vez na Rede', async () => {
    const upstash = await startUpstashRestMockServer();
    const db = await startSharedDbStateServer([101]);

    let releaseCharge!: () => void;
    const chargeBarrier = new Promise<void>(resolve => {
      releaseCharge = resolve;
    });
    let chargeEntered!: () => void;
    const chargeEnteredPromise = new Promise<void>(resolve => {
      chargeEntered = resolve;
    });

    const rede = await startRedeHttpMockServer({
      onCharge: async () => {
        chargeEntered();
        await chargeBarrier;
        return {
          status: 200,
          body: {
            tid: 'TID-MP-CONCURRENT-1',
            nsu: '123456',
            authorizationCode: 'MP0001',
            returnCode: '00',
            returnMessage: 'Success.',
            amount: 49700,
          },
        };
      },
    });

    const [procA, procB] = await Promise.all([
      spawnCheckoutInstance({
        name: 'vercel-instance-A',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
      }),
      spawnCheckoutInstance({
        name: 'vercel-instance-B',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
      }),
    ]);

    try {
      // Prova inequívoca de dois processos OS distintos
      assert.notEqual(procA.pid, procB.pid);
      assert.notEqual(procA.pid, process.pid);
      assert.notEqual(procB.pid, process.pid);

      const pay = (baseUrl: string) =>
        fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: 101,
            paymentMethod: 'credit_card',
            cardData: createValidCard(),
          }),
        }).then(async r => ({ status: r.status, body: await r.json() }));

      // Dispara Processo A e aguarda entrar de fato no endpoint HTTP da Rede
      const pA = pay(procA.url);
      await chargeEnteredPromise;

      // Dispara Processo B (outro PID, outra memória) para o MESMO orderId enquanto A está na Rede
      const resB = await pay(procB.url);
      assert.equal(resB.status, 409);
      assert.equal(resB.body.code, 'PAYMENT_IN_PROGRESS');

      // Libera a resposta da Rede para Processo A
      releaseCharge();
      const resA = await pA;
      assert.equal(resA.status, 200);
      assert.equal(resA.body.status, 'paid');
      assert.equal(resA.body.transaction_id, 'TID-MP-CONCURRENT-1');

      // Critério obrigatório: EXATAMENTE 1 cobrança enviada à Rede e 1 confirmação no banco
      assert.equal(rede.getChargeCount(), 1);
      assert.equal(db.confirmCalls.length, 1);

      // Comprova execução real dos comandos atômicos sobre Upstash REST HTTP
      assert.ok(upstash.commandLog.every(c => c.authValid));
      assert.ok(upstash.commandLog.some(c => c.op === 'SET' && c.key === 'pay:lock:order:101'));
      assert.ok(upstash.commandLog.some(c => c.scriptTag === 'PF_LUA_BEGIN_PROCESSING'));
      assert.ok(upstash.commandLog.some(c => c.scriptTag === 'PF_LUA_TRANSITION_ATTEMPT'));
      assert.ok(upstash.commandLog.some(c => c.scriptTag === 'PF_LUA_RELEASE'));
    } finally {
      await Promise.all([procA.stop(), procB.stop(), rede.close(), db.close(), upstash.close()]);
    }
  });

  it('MP-2. Heartbeat via HTTP Upstash REST renova lock do Processo A além do TTL inicial enquanto Processo B permanece bloqueado', async () => {
    const upstash = await startUpstashRestMockServer();
    const db = await startSharedDbStateServer([102]);

    const rede = await startRedeHttpMockServer({
      onCharge: async () => {
        // Demora 460ms (quase 2x maior que leaseMs=260ms) -> só sobrevive se heartbeat HTTP renovar!
        await new Promise(r => setTimeout(r, 460));
        return {
          status: 200,
          body: {
            tid: 'TID-MP-HEARTBEAT-OK',
            returnCode: '00',
            returnMessage: 'Success.',
            amount: 49700,
          },
        };
      },
    });

    const [procA, procB] = await Promise.all([
      spawnCheckoutInstance({
        name: 'hb-instance-A',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
        envOverrides: {
          IDEM_LEASE_MS: '260',
          IDEM_RENEW_INTERVAL_MS: '70',
        },
      }),
      spawnCheckoutInstance({
        name: 'hb-instance-B',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
        envOverrides: {
          IDEM_LEASE_MS: '260',
          IDEM_RENEW_INTERVAL_MS: '70',
        },
      }),
    ]);

    try {
      const pay = (baseUrl: string) =>
        fetch(`${baseUrl}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: 102,
            paymentMethod: 'credit_card',
            cardData: createValidCard(),
          }),
        }).then(async r => ({ status: r.status, body: await r.json() }));

      const pA = pay(procA.url);

      // Aguarda 330ms (> leaseMs inicial de 260ms!) antes de disparar Processo B
      await new Promise(r => setTimeout(r, 330));
      const resB = await pay(procB.url);
      assert.equal(resB.status, 409);
      assert.equal(resB.body.code, 'PAYMENT_IN_PROGRESS');

      const resA = await pA;
      assert.equal(resA.status, 200);
      assert.equal(resA.body.transaction_id, 'TID-MP-HEARTBEAT-OK');
      assert.equal(rede.getChargeCount(), 1);

      // Confirma renovações reais via Lua PF_LUA_RENEW sobre HTTP
      const renewCalls = upstash.commandLog.filter(c => c.scriptTag === 'PF_LUA_RENEW');
      assert.ok(renewCalls.length >= 2, `Esperava >=2 renovações de heartbeat, recebeu ${renewCalls.length}`);
    } finally {
      await Promise.all([procA.stop(), procB.stop(), rede.close(), db.close(), upstash.close()]);
    }
  });

  it('MP-3. Queda abrupta (SIGKILL) do processo proprietário durante chamada à Rede + expiração do lock: Processo B consulta ORD-{orderId} e impede cobrança duplicada', async () => {
    const upstash = await startUpstashRestMockServer();
    const db = await startSharedDbStateServer([201, 202]);

    let lookupMode201: 'approved' = 'approved';
    let onCharge201Entered!: () => void;
    const charge201EnteredPromise = new Promise<void>(resolve => {
      onCharge201Entered = resolve;
    });
    let onCharge202Entered!: () => void;
    const charge202EnteredPromise = new Promise<void>(resolve => {
      onCharge202Entered = resolve;
    });

    const rede = await startRedeHttpMockServer({
      onCharge: async body => {
        if (body?.reference === 'ORD-201') {
          onCharge201Entered();
          // Simula Rede demorando para responder enquanto o processo A sofre SIGKILL,
          // mas a transação FOI aprovada na Rede!
          await new Promise(r => setTimeout(r, 250));
          return {
            status: 200,
            body: { tid: 'TID-MP-CRASH-APPROVED', returnCode: '00', returnMessage: 'Success.', amount: 49700 },
          };
        }
        if (body?.reference === 'ORD-202') {
          onCharge202Entered();
          if (rede.chargeHistory.filter(h => h.reference === 'ORD-202').length === 1) {
            return 'hang'; // 1ª chamada: processo morre antes da Rede efetivar
          }
          return {
            status: 200,
            body: { tid: 'TID-MP-RETRY-AFTER-GRACE', returnCode: '00', returnMessage: 'Success.', amount: 49700 },
          };
        }
        return { status: 404, body: {} };
      },
      onLookupByReference: async ref => {
        if (ref === 'ORD-201' && lookupMode201 === 'approved') {
          return {
            status: 200,
            body: {
              authorization: {
                tid: 'TID-MP-CRASH-APPROVED',
                reference: 'ORD-201',
                status: 'Approved',
                returnCode: '00',
                amount: 49700,
              },
            },
          };
        }
        return {
          status: 404,
          body: { returnCode: '78', returnMessage: 'Transaction does not exist.' },
        };
      },
    });

    const procA1 = await spawnCheckoutInstance({
      name: 'crash-victim-A1',
      upstashUrl: upstash.url,
      upstashToken: UPSTASH_TEST_TOKEN,
      mockRedeBaseUrl: rede.url,
      mockStateBaseUrl: db.url,
      envOverrides: {
        IDEM_LEASE_MS: '300',
        IDEM_RENEW_INTERVAL_MS: '0',
      },
    });
    const procA2 = await spawnCheckoutInstance({
      name: 'crash-victim-A2',
      upstashUrl: upstash.url,
      upstashToken: UPSTASH_TEST_TOKEN,
      mockRedeBaseUrl: rede.url,
      mockStateBaseUrl: db.url,
      envOverrides: {
        IDEM_LEASE_MS: '250',
        IDEM_RENEW_INTERVAL_MS: '0',
      },
    });
    const procB = await spawnCheckoutInstance({
      name: 'survivor-instance-B',
      upstashUrl: upstash.url,
      upstashToken: UPSTASH_TEST_TOKEN,
      mockRedeBaseUrl: rede.url,
      mockStateBaseUrl: db.url,
      envOverrides: {
        IDEM_LEASE_MS: '1000',
        IDEM_RENEW_INTERVAL_MS: '0',
        IDEM_UNKNOWN_RETRY_GRACE_MS: '650',
        IDEM_MAX_LOOKUP_ATTEMPTS: '3',
        IDEM_LOOKUP_INTERVAL_MS: '10',
      },
    });

    try {
      // --- Subcaso 3a: Processo A1 morre com SIGKILL após enviar ORD-201; Rede aprovou ---
      const victimPromise1 = fetch(`${procA1.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 201, paymentMethod: 'credit_card', cardData: createValidCard() }),
      }).catch(() => null);

      await charge201EnteredPromise;
      await procA1.killHard(); // SIGKILL imediato: zero finally, zero liberação de lock!
      await victimPromise1;

      // Aguarda expiração do lock (300ms)
      await new Promise(r => setTimeout(r, 360));

      // Processo B (independente) tenta pagar pedido 201 -> consulta ORD-201 na Rede -> detecta Approved -> bloqueia 409!
      const resB201 = await fetch(`${procB.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 201, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const bodyB201 = await resB201.json();

      assert.equal(resB201.status, 409);
      assert.equal(bodyB201.code, 'PAYMENT_RECONCILIATION_REQUIRED');
      assert.equal(bodyB201.transaction_id, 'TID-MP-CRASH-APPROVED');
      assert.equal(rede.chargeHistory.filter(h => h.reference === 'ORD-201').length, 1);
      assert.ok(rede.lookupHistory.some(l => l.reference === 'ORD-201' && l.workerName === 'survivor-instance-B'));

      // --- Subcaso 3b: Processo A2 morre com SIGKILL em ORD-202; Rede retorna 78 ---
      const victimPromise2 = fetch(`${procA2.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 202, paymentMethod: 'credit_card', cardData: createValidCard() }),
      }).catch(() => null);

      await charge202EnteredPromise;
      await procA2.killHard();
      await victimPromise2;

      // Aguarda lock expirar (250ms), mas AINDA dentro da janela de propagação (650ms)
      await new Promise(r => setTimeout(r, 310));
      const resEarly = await fetch(`${procB.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 202, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const bodyEarly = await resEarly.json();
      assert.equal(resEarly.status, 409);
      assert.equal(bodyEarly.code, 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED');
      assert.ok(bodyEarly.retry_after_ms > 0);
      assert.equal(rede.chargeHistory.filter(h => h.reference === 'ORD-202').length, 1);

      // Aguarda janela de propagação completar -> 3 consultas 78 consecutivas -> libera retry seguro!
      await new Promise(r => setTimeout(r, 420));
      const resSafe = await fetch(`${procB.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 202, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const bodySafe = await resSafe.json();
      assert.equal(resSafe.status, 200);
      assert.equal(bodySafe.status, 'paid');
      assert.equal(bodySafe.transaction_id, 'TID-MP-RETRY-AFTER-GRACE');
      assert.equal(rede.chargeHistory.filter(h => h.reference === 'ORD-202').length, 2);
    } finally {
      await Promise.all([procA1.stop(), procA2.stop(), procB.stop(), rede.close(), db.close(), upstash.close()]);
    }
  });

  it('MP-4. Timeout da Rede no Processo A + atraso de indexação (78 -> Approved) capturado pelo Processo B impede cobrança dupla', async () => {
    const upstash = await startUpstashRestMockServer();
    const db = await startSharedDbStateServer([301]);
    let lookup301Count = 0;

    const rede = await startRedeHttpMockServer({
      onCharge: async () => 'hang', // Força REDE_TIMEOUT no Processo A
      onLookupByReference: async ref => {
        if (ref === 'ORD-301') {
          lookup301Count++;
          if (lookup301Count === 1) {
            return { status: 404, body: { returnCode: '78', returnMessage: 'Not indexed yet.' } };
          }
          return {
            status: 200,
            body: {
              authorization: {
                tid: 'TID-MP-DELAYED-INDEX',
                reference: 'ORD-301',
                status: 'Approved',
                returnCode: '00',
                amount: 49700,
              },
            },
          };
        }
        return { status: 404, body: { returnCode: '78' } };
      },
    });

    const [procA, procB] = await Promise.all([
      spawnCheckoutInstance({
        name: 'timeout-instance-A',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
        envOverrides: {
          REDE_TIMEOUT_MS: '120',
          IDEM_UNKNOWN_RETRY_GRACE_MS: '0',
        },
      }),
      spawnCheckoutInstance({
        name: 'recovery-instance-B',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
        envOverrides: {
          REDE_TIMEOUT_MS: '2000',
          IDEM_UNKNOWN_RETRY_GRACE_MS: '0',
          IDEM_MAX_LOOKUP_ATTEMPTS: '3',
          IDEM_LOOKUP_INTERVAL_MS: '20',
        },
      }),
    ]);

    try {
      // Processo A sofre timeout na Rede -> 504 REDE_TIMEOUT
      const r1 = await fetch(`${procA.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 301, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const b1 = await r1.json();
      assert.equal(r1.status, 504);
      assert.equal(b1.code, 'REDE_TIMEOUT');
      assert.equal(rede.getChargeCount(), 1);

      // Processo B (independente) recebe retry -> 1ª consulta retorna 78, 2ª consulta retorna Approved!
      const r2 = await fetch(`${procB.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 301, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const b2 = await r2.json();
      assert.equal(r2.status, 409);
      assert.equal(b2.code, 'PAYMENT_RECONCILIATION_REQUIRED');
      assert.equal(b2.transaction_id, 'TID-MP-DELAYED-INDEX');
      assert.equal(lookup301Count, 2);
      assert.equal(rede.getChargeCount(), 1); // Zero cobrança dupla!
    } finally {
      await Promise.all([procA.stop(), procB.stop(), rede.close(), db.close(), upstash.close()]);
    }
  });

  it('MP-5. Critérios 5 e 7 entre processos: nova tentativa após denied consulta ORD-{orderId} antes de cobrar e tentativa antiga nunca sobrescreve estado mais recente', async () => {
    const upstash = await startUpstashRestMockServer();
    const db = await startSharedDbStateServer([401]);
    let lookupStage: 'error-503' | 'confirmed-denied' = 'error-503';

    const rede = await startRedeHttpMockServer({
      onCharge: async (_body, meta) => {
        if (meta.chargeIndex === 1) {
          return {
            status: 422,
            body: { tid: 'TID-MP-DENIED-1', returnCode: '51', returnMessage: 'Insufficient funds.' },
          };
        }
        return {
          status: 200,
          body: { tid: 'TID-MP-APPROVED-2', returnCode: '00', returnMessage: 'Success.', amount: 49700 },
        };
      },
      onLookupByReference: async () => {
        if (lookupStage === 'error-503') {
          return { status: 503, body: { returnMessage: 'Temporary Rede lookup outage' } };
        }
        return {
          status: 200,
          body: {
            authorization: {
              tid: 'TID-MP-DENIED-1',
              reference: 'ORD-401',
              status: 'Denied',
              returnCode: '51',
              amount: 49700,
            },
          },
        };
      },
    });

    const [procA, procB] = await Promise.all([
      spawnCheckoutInstance({
        name: 'retry-instance-A',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
      }),
      spawnCheckoutInstance({
        name: 'retry-instance-B',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
      }),
    ]);

    try {
      const restInspector = new UpstashRedisRestClient({
        url: upstash.url,
        token: UPSTASH_TEST_TOKEN,
      });
      const idemInspector = new PaymentIdempotencyService({ executor: restInspector });

      // 1) Processo A executa tentativa 1 -> Denied (51)
      const r1 = await fetch(`${procA.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 401, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      assert.equal(r1.status, 400);
      assert.equal(rede.getChargeCount(), 1);

      const attempt1 = await idemInspector.getAttempt(401, 'production');
      assert.ok(attempt1);
      assert.equal(attempt1.status, 'denied');
      assert.equal(attempt1.version, 1);

      // 2) Processo B tenta nova cobrança enquanto consulta ORD-401 retorna 503 -> BLOQUEADO (Critério 5)!
      lookupStage = 'error-503';
      const rBlocked = await fetch(`${procB.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 401, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const bBlocked = await rBlocked.json();
      assert.equal(rBlocked.status, 409);
      assert.equal(bBlocked.code, 'PAYMENT_STATUS_UNKNOWN_RETRY_BLOCKED');
      assert.equal(rede.getChargeCount(), 1); // Não cobrou sem confirmar ORD-401!

      // 3) Rede confirma ORD-401 como Denied -> Processo B libera tentativa 2 e aprova
      lookupStage = 'confirmed-denied';
      const r2 = await fetch(`${procB.url}/api/checkout/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 401, paymentMethod: 'credit_card', cardData: createValidCard() }),
      });
      const b2 = await r2.json();
      assert.equal(r2.status, 200);
      assert.equal(b2.transaction_id, 'TID-MP-APPROVED-2');
      assert.equal(rede.getChargeCount(), 2);
      assert.equal(rede.lookupHistory.filter(l => l.reference === 'ORD-401').length, 2);

      // 4) Critério 7: tentativa antiga (attempt1) tentando gravar timeout_unknown via Upstash REST real é REJEITADA!
      const staleResult = await idemInspector.updateAttemptStatus({
        attempt: attempt1,
        status: 'timeout_unknown',
        redeEnvironment: 'production',
        returnMessage: 'late stale write from process A',
      });
      assert.equal(staleResult.updated, false);
      assert.equal(staleResult.reason, 'stale_attempt');

      const latest = await idemInspector.getAttempt(401, 'production');
      assert.equal(latest?.status, 'approved');
      assert.equal(latest?.version, 2);
      assert.equal(latest?.transactionId, 'TID-MP-APPROVED-2');
    } finally {
      await Promise.all([procA.stop(), procB.stop(), rede.close(), db.close(), upstash.close()]);
    }
  });

  it('MP-6. Indisponibilidade do Upstash Redis em produção bloqueia ambos processos independentes com HTTP 503 (zero fallback em memória e 0 chamadas à Rede)', async () => {
    const upstash = await startUpstashRestMockServer();
    const db = await startSharedDbStateServer([501]);
    const rede = await startRedeHttpMockServer({
      onCharge: async () => ({
        status: 200,
        body: { tid: 'TID-SHOULD-NEVER-HAPPEN', returnCode: '00', amount: 49700 },
      }),
    });

    const [procA, procB] = await Promise.all([
      spawnCheckoutInstance({
        name: 'outage-instance-A',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
      }),
      spawnCheckoutInstance({
        name: 'outage-instance-B',
        upstashUrl: upstash.url,
        upstashToken: UPSTASH_TEST_TOKEN,
        mockRedeBaseUrl: rede.url,
        mockStateBaseUrl: db.url,
      }),
    ]);

    try {
      // Simula queda do serviço Upstash REST (HTTP 500)
      upstash.setUnavailable({ status: 500, message: 'ERR upstash backend unavailable' });

      const [rA, rB] = await Promise.all([
        fetch(`${procA.url}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 501, paymentMethod: 'credit_card', cardData: createValidCard() }),
        }).then(async r => ({ status: r.status, body: await r.json() })),
        fetch(`${procB.url}/api/checkout/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: 501, paymentMethod: 'credit_card', cardData: createValidCard() }),
        }).then(async r => ({ status: r.status, body: await r.json() })),
      ]);

      assert.equal(rA.status, 503);
      assert.equal(rA.body.code, 'IDEMPOTENCY_STORE_UNAVAILABLE');
      assert.equal(rB.status, 503);
      assert.equal(rB.body.code, 'IDEMPOTENCY_STORE_UNAVAILABLE');
      assert.equal(rede.getChargeCount(), 0);
      assert.equal(JSON.stringify(rA.body).includes(UPSTASH_TEST_TOKEN), false);
      assert.equal(JSON.stringify(rB.body).includes(UPSTASH_TEST_TOKEN), false);
    } finally {
      await Promise.all([procA.stop(), procB.stop(), rede.close(), db.close(), upstash.close()]);
    }
  });
});
