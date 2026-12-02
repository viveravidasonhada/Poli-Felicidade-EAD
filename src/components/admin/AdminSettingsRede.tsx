import React, { useState, useEffect } from 'react';
import { Lock, RefreshCw, CheckCircle2, AlertCircle, Zap, ShieldCheck, Server, X, Database } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';

interface RedeConfigSummary {
  provider: 'rede';
  environment: 'sandbox' | 'production';
  configSource: 'environment_variables';
  readOnly: true;
  merchantIdConfigured: boolean;
  merchantIdMasked: string;
  clientIdConfigured: boolean;
  clientIdMasked: string;
  clientSecretConfigured: boolean;
  credentialsComplete: boolean;
  missingVariables: string[];
  apiBaseUrl: string;
  authBaseUrl: string;
}

interface RedeConnectionTestResponse {
  success: boolean;
  authenticated: boolean;
  mode: 'real_oauth' | 'unconfigured';
  environment: 'sandbox' | 'production';
  code: string;
  message: string;
  details?: {
    authUrl?: string;
    apiBaseUrl?: string;
    expiresInSeconds?: number;
    httpStatus?: number;
    checkedAt?: string;
  };
}

interface UpstashDiagnosticStepResult {
  name: string;
  ok: boolean;
  durationMs: number;
  detail: string;
}

interface UpstashDiagnosticsResponse {
  ok: boolean;
  code: 'OK' | 'UPSTASH_ENV_MISSING' | 'UPSTASH_DIAGNOSTIC_FAILED';
  mode: 'upstash_rest' | 'local_dev_memory' | 'unconfigured';
  message: string;
  durationMs: number;
  checkedAt: string;
  env?: {
    urlConfigured: boolean;
    urlIsHttps: boolean;
    tokenConfigured: boolean;
    configured: boolean;
    deploymentEnvironment: 'production' | 'preview' | 'development';
    redeEnvironment: 'sandbox' | 'production';
    strictDistributedRequired: boolean;
  };
  steps: UpstashDiagnosticStepResult[];
  cleanupConfirmed: boolean;
}

export default function AdminSettingsRede() {
  const [config, setConfig] = useState<RedeConfigSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<RedeConnectionTestResponse | null>(null);
  const [testingUpstash, setTestingUpstash] = useState(false);
  const [upstashResult, setUpstashResult] = useState<UpstashDiagnosticsResponse | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const loadConfig = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const data = await apiFetch<RedeConfigSummary>('/api/admin/settings/rede');
      setConfig(data);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar status da integração Rede.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const data = await apiFetch<RedeConnectionTestResponse>('/api/admin/settings/rede/test-connection', {
        method: 'POST',
      });
      setTestResult(data);
    } catch (err: any) {
      setTestResult({
        success: false,
        authenticated: false,
        mode: 'real_oauth',
        environment: config?.environment || 'sandbox',
        code: 'REDE_COMMUNICATION_ERROR',
        message: err?.message || 'Falha ao testar conexão com o servidor.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleRunUpstashDiagnostics = async () => {
    setTestingUpstash(true);
    setUpstashResult(null);
    try {
      const data = await apiFetch<UpstashDiagnosticsResponse>('/api/admin/diagnostics/upstash', {
        method: 'POST',
      });
      setUpstashResult(data);
    } catch (err: any) {
      setUpstashResult({
        ok: false,
        code: 'UPSTASH_DIAGNOSTIC_FAILED',
        mode: 'unconfigured',
        message: err?.message || 'Falha ao executar diagnóstico do Upstash Redis.',
        durationMs: 0,
        checkedAt: new Date().toISOString(),
        steps: [],
        cleanupConfirmed: false,
      });
    } finally {
      setTestingUpstash(false);
    }
  };

  const isProduction = config?.environment === 'production';

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center font-bold">
            <Zap size={24} />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 font-display text-xl">Integração com a Rede (e.Rede v2)</h3>
            <p className="text-xs text-slate-500">
              Status de leitura das variáveis de ambiente do servidor e validação real de OAuth 2.0.
            </p>
          </div>
        </div>

        {config && (
          <div
            className={`px-4 py-2 rounded-2xl border text-xs font-bold font-display flex items-center gap-2 ${
              isProduction
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Server size={14} />
            <span>{isProduction ? 'Ambiente: Produção' : 'Ambiente: Sandbox (Homologação)'}</span>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="p-1 rounded-lg hover:bg-black/5">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Read-only Status Card */}
      <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm space-y-6">
        {loading ? (
          <div className="py-8 text-center">
            <div className="w-8 h-8 border-4 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
          </div>
        ) : config ? (
          <div className="space-y-6">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <Lock size={16} className="text-slate-600 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-600 leading-relaxed">
                <strong className="text-slate-900">Configuração somente leitura:</strong> as credenciais da Rede são lidas
                exclusivamente das variáveis de ambiente do servidor (<span className="font-mono">Vercel → Project → Settings → Environment Variables</span>).
                Nenhuma chave é armazenada em memória temporária ou editada por este painel. Após alterar variáveis na Vercel, execute um novo <strong>Redeploy</strong>.
              </div>
            </div>

            {/* Environment Variables Checklist */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-display">
                  REDE_ENVIRONMENT
                </div>
                <div className="text-sm font-bold text-slate-900 font-mono">{config.environment}</div>
                <div className="text-[11px] text-slate-500">
                  {isProduction ? 'Transações reais na e.Rede v2' : 'Homologação na Sandbox e.Rede v2'}
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-display">
                    REDE_MERCHANT_ID (PV)
                  </span>
                  <span
                    className={`text-[11px] font-bold ${
                      config.merchantIdConfigured ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {config.merchantIdConfigured ? 'Configurado' : 'Ausente'}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 font-mono">
                  {config.merchantIdConfigured ? config.merchantIdMasked : 'Não definido'}
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-display">
                    REDE_CLIENT_ID
                  </span>
                  <span
                    className={`text-[11px] font-bold ${
                      config.clientIdConfigured ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {config.clientIdConfigured ? 'Configurado' : 'Ausente'}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 font-mono">
                  {config.clientIdConfigured ? config.clientIdMasked : 'Não definido'}
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-display">
                    REDE_CLIENT_SECRET
                  </span>
                  <span
                    className={`text-[11px] font-bold ${
                      config.clientSecretConfigured ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {config.clientSecretConfigured ? 'Configurado' : 'Ausente'}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 font-mono">
                  {config.clientSecretConfigured ? '•••••••••••• (protegido no servidor)' : 'Não definido'}
                </div>
              </div>
            </div>

            {/* Active Endpoints */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2">
              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-display">
                Endpoints Oficiais e.Rede v2 Ativos
              </div>
              <div className="grid grid-cols-1 gap-1.5 text-xs font-mono text-slate-700 break-all">
                <div>
                  <span className="font-sans font-semibold text-slate-500 mr-2">OAuth 2.0:</span>
                  {config.authBaseUrl}
                </div>
                <div>
                  <span className="font-sans font-semibold text-slate-500 mr-2">API Transacional:</span>
                  {config.apiBaseUrl}
                </div>
              </div>
            </div>

            {!config.credentialsComplete && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <strong>Variáveis pendentes no servidor:</strong>{' '}
                  <span className="font-mono">{config.missingVariables.join(', ')}</span>. Enquanto as credenciais OAuth
                  estiverem ausentes, pagamentos com cartão de crédito serão recusados com erro real (sem aprovação simulada).
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={loadConfig}
                disabled={loading}
                className="px-5 py-3 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-2xl text-xs font-bold font-display transition-all flex items-center gap-2 whitespace-nowrap"
              >
                <RefreshCw size={14} />
                Atualizar Status
              </button>

              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing}
                className="px-7 py-3 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 hover:bg-brand-primary/90 transition-all flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <ShieldCheck size={16} className={testing ? 'animate-pulse' : ''} />
                {testing ? 'Validando OAuth 2.0 na Rede...' : 'Testar Autenticação OAuth 2.0'}
              </button>
            </div>
          </div>
        ) : null}

        {/* Test Result Box */}
        {testResult && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`p-5 rounded-3xl border flex items-start gap-4 ${
              testResult.success && testResult.authenticated
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {testResult.success && testResult.authenticated ? (
              <CheckCircle2 size={24} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={24} className="text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-sm font-display">
                {testResult.success && testResult.authenticated
                  ? 'Autenticação OAuth 2.0 Real Validada'
                  : testResult.mode === 'unconfigured'
                    ? 'Credenciais Não Configuradas no Servidor'
                    : 'Falha na Autenticação Real com a Rede'}
              </div>
              <p className="leading-relaxed opacity-90">{testResult.message}</p>
              <div className="font-mono text-[11px] opacity-80 flex flex-wrap gap-x-4 gap-y-1 pt-1">
                <span>Ambiente: {testResult.environment}</span>
                <span>Modo: {testResult.mode}</span>
                <span>Código: {testResult.code}</span>
                {testResult.details?.httpStatus ? <span>HTTP: {testResult.details.httpStatus}</span> : null}
                {testResult.details?.expiresInSeconds ? (
                  <span>Validade token: {testResult.details.expiresInSeconds}s</span>
                ) : null}
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* Temporary Upstash Redis Diagnostics Card (Admin-only) */}
      <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <Database size={20} />
            </div>
            <div>
              <h4 className="font-bold text-slate-900 font-display text-base">
                Diagnóstico Temporário — Upstash Redis (Idempotência)
              </h4>
              <p className="text-xs text-slate-500">
                Valida PING, SET NX PX, os 5 scripts Lua de lock/transição e limpeza em chaves efêmeras, sem tocar no banco de dados.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRunUpstashDiagnostics}
            disabled={testingUpstash}
            className="px-6 py-3 bg-slate-900 text-white rounded-2xl text-xs font-bold font-display hover:bg-slate-800 transition-all flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
          >
            <Database size={15} className={testingUpstash ? 'animate-pulse' : ''} />
            {testingUpstash ? 'Executando diagnóstico...' : 'Executar Diagnóstico Upstash'}
          </button>
        </div>

        {upstashResult && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div
              className={`p-5 rounded-3xl border flex items-start gap-4 ${
                upstashResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {upstashResult.ok ? (
                <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={22} className="text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1.5 text-xs">
                <div className="font-bold text-sm font-display">
                  {upstashResult.ok
                    ? 'Upstash Redis Validado em Tempo Real'
                    : upstashResult.code === 'UPSTASH_ENV_MISSING'
                      ? 'Variáveis do Upstash Ausentes no Servidor'
                      : 'Falha no Diagnóstico do Upstash Redis'}
                </div>
                <p className="leading-relaxed opacity-90">{upstashResult.message}</p>
                <div className="font-mono text-[11px] opacity-80 flex flex-wrap gap-x-4 gap-y-1 pt-1">
                  <span>Código: {upstashResult.code}</span>
                  <span>Modo: {upstashResult.mode}</span>
                  <span>Duração: {upstashResult.durationMs}ms</span>
                  <span>Limpeza: {upstashResult.cleanupConfirmed ? 'Confirmada' : 'Pendente'}</span>
                </div>
              </div>
            </div>

            {upstashResult.env && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70">
                  <div className="text-[10px] font-bold text-slate-400 uppercase font-display">REST URL</div>
                  <div className={`font-bold mt-0.5 ${upstashResult.env.urlConfigured ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {upstashResult.env.urlConfigured ? (upstashResult.env.urlIsHttps ? 'HTTPS OK' : 'Sem HTTPS') : 'Ausente'}
                  </div>
                </div>
                <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70">
                  <div className="text-[10px] font-bold text-slate-400 uppercase font-display">REST TOKEN</div>
                  <div className={`font-bold mt-0.5 ${upstashResult.env.tokenConfigured ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {upstashResult.env.tokenConfigured ? 'Configurado' : 'Ausente'}
                  </div>
                </div>
                <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70">
                  <div className="text-[10px] font-bold text-slate-400 uppercase font-display">Deploy</div>
                  <div className="font-bold text-slate-900 font-mono mt-0.5">{upstashResult.env.deploymentEnvironment}</div>
                </div>
                <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70">
                  <div className="text-[10px] font-bold text-slate-400 uppercase font-display">Modo Estrito</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {upstashResult.env.strictDistributedRequired ? 'Ativo (503)' : 'Opcional (Dev)'}
                  </div>
                </div>
              </div>
            )}

            {upstashResult.steps.length > 0 && (
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                {upstashResult.steps.map(step => (
                  <div key={step.name} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs bg-white">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {step.ok ? (
                        <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-slate-800">{step.name}</div>
                        <div className="text-slate-600 break-words">{step.detail}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">{step.durationMs}ms</span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </div>
    </div>
  );
}

