import React, { useState, useEffect } from 'react';
import { Lock, RefreshCw, CheckCircle2, AlertCircle, Save, Zap, X } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';

export default function AdminSettingsRede() {
  const [config, setConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const [form, setForm] = useState({
    environment: 'sandbox',
    merchantId: '60000001',
    clientId: '',
    clientSecret: '',
  });

  const loadConfig = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<any>('/api/admin/settings/rede');
      setConfig(data);
      setForm({
        environment: data.environment || 'sandbox',
        merchantId: data.merchantId || '60000001',
        clientId: data.clientId || '',
        clientSecret: '',
      });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar configurações da Rede.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch('/api/admin/settings/rede', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setFeedback({ type: 'success', message: 'Configurações da Rede salvas com sucesso.' });
      await loadConfig();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao salvar configurações.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const data = await apiFetch('/api/admin/settings/rede/test-connection', {
        method: 'POST',
      });
      setTestResult(data);
    } catch (err: any) {
      setTestResult({ success: false, message: err?.message || 'Falha ao testar conexão com o servidor.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm space-y-2">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center font-bold">
            <Zap size={24} />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 font-display text-xl">Integração com a Rede (e.Rede)</h3>
            <p className="text-xs text-slate-500">Configurações de processamento de pagamentos, OAuth 2.0 e Sandbox.</p>
          </div>
        </div>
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

      {/* Settings Form */}
      <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm space-y-6">
        {loading ? (
          <div className="py-8 text-center">
            <div className="w-8 h-8 border-4 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                  Ambiente de Execução
                </label>
                <select
                  value={form.environment}
                  onChange={e => setForm({ ...form, environment: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                >
                  <option value="sandbox">Sandbox (Ambiente de Testes / Homologação)</option>
                  <option value="production">Produção (Transações Reais)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                  PV / Merchant ID (Identificador do Estabelecimento)
                </label>
                <input
                  type="text"
                  required
                  value={form.merchantId}
                  onChange={e => setForm({ ...form, merchantId: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                  Client ID (OAuth 2.0)
                </label>
                <input
                  type="text"
                  placeholder="Ex: 8839210-client-id"
                  value={form.clientId}
                  onChange={e => setForm({ ...form, clientId: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                  Client Secret (Chave Segura)
                </label>
                <input
                  type="password"
                  placeholder={config?.clientSecretConfigured ? '•••••••••••••••• (Configurado)' : 'Informe a chave secreta...'}
                  value={form.clientSecret}
                  onChange={e => setForm({ ...form, clientSecret: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm font-mono"
                />
                <p className="text-[10px] text-slate-400 mt-1 font-medium flex items-center gap-1">
                  <Lock size={10} /> O Client Secret é armazenado exclusivamente no servidor e nunca é exposto ao frontend.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-6 border-t border-slate-100">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing}
                className="px-6 py-3 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-2xl text-xs font-bold font-display transition-all flex items-center gap-2 whitespace-nowrap"
              >
                <RefreshCw size={14} className={testing ? 'animate-spin' : ''} />
                {testing ? 'Testando Conectividade...' : 'Testar Conexão Sandbox'}
              </button>

              <button
                type="submit"
                disabled={saving}
                className="px-8 py-3 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 hover:bg-brand-primary/90 transition-all flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <Save size={16} /> {saving ? 'Salvando...' : 'Salvar Configurações'}
              </button>
            </div>
          </form>
        )}

        {/* Test Result Box */}
        {testResult && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`p-5 rounded-3xl border flex items-start gap-4 ${
              testResult.success
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {testResult.success ? (
              <CheckCircle2 size={24} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={24} className="text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <div className="font-bold text-sm font-display">
                {testResult.success ? 'Teste de Conexão Bem-Sucedido' : 'Falha no Teste de Conexão'}
              </div>
              <p className="text-xs leading-relaxed opacity-90">{testResult.message}</p>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
