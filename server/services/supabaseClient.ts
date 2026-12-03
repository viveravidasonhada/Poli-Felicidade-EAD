import { createClient, SupabaseClient } from '@supabase/supabase-js';
import dns from 'node:dns/promises';

export interface SupabaseHealthStatus {
  configured: boolean;
  reachable: boolean;
  host?: string;
  reason?: string;
  checkedAt: number;
}

const HEALTH_CHECK_TTL_MS = 60_000;

let supabaseInstance: SupabaseClient | null = null;
let healthStatus: SupabaseHealthStatus = {
  configured: false,
  reachable: false,
  checkedAt: 0,
};
let pendingCheck: Promise<SupabaseHealthStatus> | null = null;
let loggedUnreachableWarning = false;

function cleanEnvValue(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  return cleaned || undefined;
}

function readServerSupabaseEnv(): { url: string | undefined; key: string | undefined } {
  const rawUrl = cleanEnvValue(process.env.SUPABASE_URL);
  const url = rawUrl ? rawUrl.replace(/\/+$/, '') : undefined;
  const key = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return { url, key };
}

export function extractSupabaseProjectRef(rawUrl?: string): string | null {
  const cleaned = cleanEnvValue(rawUrl);
  if (!cleaned) return null;
  try {
    const host = new URL(cleaned).hostname;
    return host.split('.')[0] || host || null;
  } catch {
    return null;
  }
}

export function getSupabaseProjectRef(): string | null {
  const { url } = readServerSupabaseEnv();
  return extractSupabaseProjectRef(url);
}

export function isSupabaseNetworkError(err: any): boolean {
  if (!err) return false;
  const text = [
    err.message,
    err.details,
    err.hint,
    err.code,
    err.cause?.code,
    err.cause?.message,
  ]
    .filter(Boolean)
    .join(' ');

  return /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT|network/i.test(
    text
  );
}

export function markSupabaseUnreachable(reason?: string) {
  healthStatus = {
    ...healthStatus,
    reachable: false,
    reason: reason || 'Supabase host unreachable',
    checkedAt: Date.now(),
  };
  if (!loggedUnreachableWarning) {
    loggedUnreachableWarning = true;
    console.warn(
      `[Supabase] Banco de dados indisponível (${healthStatus.host || 'SUPABASE_URL'}): ${healthStatus.reason}.`
    );
  }
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = readServerSupabaseEnv();
  return Boolean(url && key);
}

export function getSupabaseStatus(): SupabaseHealthStatus {
  return { ...healthStatus };
}

export async function checkSupabaseConnectivity(force = false): Promise<SupabaseHealthStatus> {
  const { url, key } = readServerSupabaseEnv();

  if (!url || !key) {
    healthStatus = {
      configured: false,
      reachable: false,
      reason: 'SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não configurados',
      checkedAt: Date.now(),
    };
    return healthStatus;
  }

  const now = Date.now();
  if (!force && healthStatus.checkedAt > 0 && now - healthStatus.checkedAt < HEALTH_CHECK_TTL_MS) {
    return healthStatus;
  }

  if (pendingCheck) {
    return pendingCheck;
  }

  pendingCheck = (async () => {
    let hostname = '';
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Protocolo inválido');
      }
      hostname = parsed.hostname;
    } catch {
      healthStatus = {
        configured: false,
        reachable: false,
        reason: 'SUPABASE_URL inválida',
        checkedAt: Date.now(),
      };
      return healthStatus;
    }

    // Em ambiente serverless (Vercel), evita latência extra de DNS lookup no cold start quando a URL é válida;
    // eventuais falhas de rede reais são tratadas pelo safeSupabaseFetch com TTL de recuperação.
    if (process.env.VERCEL === '1') {
      healthStatus = {
        configured: true,
        reachable: true,
        host: hostname,
        checkedAt: Date.now(),
      };
      loggedUnreachableWarning = false;
      return healthStatus;
    }

    try {
      await dns.lookup(hostname);
      healthStatus = {
        configured: true,
        reachable: true,
        host: hostname,
        checkedAt: Date.now(),
      };
      loggedUnreachableWarning = false;
    } catch (dnsErr: any) {
      healthStatus = {
        configured: true,
        reachable: false,
        host: hostname,
        reason: `DNS ${dnsErr?.code || 'ENOTFOUND'} para ${hostname}`,
        checkedAt: Date.now(),
      };
      if (!loggedUnreachableWarning) {
        loggedUnreachableWarning = true;
        console.warn(
          `[Supabase] Host ${hostname} não pôde ser resolvido (${dnsErr?.code || 'ENOTFOUND'}). O servidor continuará operando em modo resiliente.`
        );
      }
    }

    return healthStatus;
  })();

  try {
    return await pendingCheck;
  } finally {
    pendingCheck = null;
  }
}

const safeSupabaseFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch (err: any) {
    const code = err?.cause?.code || err?.code || 'NETWORK_ERROR';
    markSupabaseUnreachable(`${code}: falha de conexão de rede`);
    return new Response(
      JSON.stringify({
        code: 'SUPABASE_UNREACHABLE',
        message: 'Banco de dados Supabase indisponível no momento.',
        details: code,
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
};

export async function initSupabaseClient(): Promise<SupabaseClient | null> {
  const status = await checkSupabaseConnectivity(true);
  if (!status.configured || !status.reachable) {
    return null;
  }
  return getSupabase();
}

export function getSupabase(): SupabaseClient | null {
  const { url, key } = readServerSupabaseEnv();

  if (!url || !key) {
    return null;
  }

  const now = Date.now();

  // Serverless cold-start safe: se getSupabase() for chamado antes de initSupabaseClient(),
  // valida a URL de forma síncrona e cria o cliente sob demanda.
  if (healthStatus.checkedAt === 0) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return null;
      }
      healthStatus = {
        configured: true,
        reachable: true,
        host: parsed.hostname,
        checkedAt: now,
      };
    } catch {
      return null;
    }
  } else if (now - healthStatus.checkedAt >= HEALTH_CHECK_TTL_MS) {
    void checkSupabaseConnectivity(false);
  }

  if (!healthStatus.reachable && process.env.VERCEL !== '1') {
    return null;
  }

  if (!supabaseInstance) {
    supabaseInstance = createClient(url, key, {
      global: {
        fetch: safeSupabaseFetch,
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return supabaseInstance;
}
