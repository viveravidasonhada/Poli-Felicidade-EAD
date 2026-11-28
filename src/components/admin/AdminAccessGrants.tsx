import React, { useState, useEffect } from 'react';
import { Plus, Sparkles, X, Save, AlertCircle, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';

export default function AdminAccessGrants() {
  const [grants, setGrants] = useState<any[]>([]);
  const [experiences, setExperiences] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Manual Grant Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState({
    userId: '',
    experienceId: '',
    durationDays: '',
    reason: '',
  });

  // Inline Revoke Modal (replaces window.prompt)
  const [revokeTarget, setRevokeTarget] = useState<any | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [grantsData, expsData, usersData] = await Promise.all([
        apiFetch<any[]>('/api/admin/access-grants'),
        apiFetch<any[]>('/api/admin/experiences'),
        apiFetch<any[]>('/api/admin/users'),
      ]);
      setGrants(Array.isArray(grantsData) ? grantsData : []);
      setExperiences(Array.isArray(expsData) ? expsData : []);
      setUsers(Array.isArray(usersData) ? usersData : []);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar direitos de acesso.' });
      setGrants([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4500);
  };

  const handleManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/access-grants/manual', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setIsModalOpen(false);
      setForm({ userId: '', experienceId: '', durationDays: '', reason: '' });
      showBanner('success', 'Direito de acesso concedido com sucesso.');
      await loadData();
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao conceder acesso manual.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget || !revokeReason.trim()) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/admin/access-grants/${revokeTarget.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: revokeReason.trim() }),
      });
      setRevokeTarget(null);
      setRevokeReason('');
      showBanner('success', 'Direito de acesso revogado e registrado em auditoria.');
      await loadData();
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao revogar acesso.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReactivate = async (grantId: number) => {
    try {
      await apiFetch(`/api/admin/access-grants/${grantId}/reactivate`, {
        method: 'POST',
      });
      showBanner('success', 'Direito de acesso reativado.');
      await loadData();
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao reativar direito de acesso.');
    }
  };

  const originLabel = (origin: string) => {
    if (origin === 'purchase') return 'Compra Comercial';
    if (origin === 'free_tier') return 'Acesso Gratuito';
    if (origin === 'legacy_enrollment') return 'Matrícula Migrada';
    return 'Concessão Manual';
  };

  return (
    <div className="space-y-6">
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`p-4 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-700">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">Direitos de Acesso das Alunas (Access Grants)</h3>
          <p className="text-xs text-slate-500">Cada direito preserva sua própria origem (compra, concessão manual ou gratuito) sem interferir nos demais.</p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="px-6 py-3 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display"
        >
          <Plus size={16} /> Conceder Acesso Manual
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] border-b border-slate-100">
                <th className="px-8 py-4">Aluna</th>
                <th className="px-6 py-4">Experiência Liberada</th>
                <th className="px-6 py-4">Origem do Direito</th>
                <th className="px-6 py-4">Validade</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-8 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {grants.map(grant => (
                <tr key={grant.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-5">
                    <div className="font-bold text-slate-800 text-sm font-display">{grant.user_name}</div>
                    <div className="text-xs text-slate-400">{grant.user_email}</div>
                  </td>
                  <td className="px-6 py-5">
                    <span className="font-bold text-slate-800 text-sm font-display flex items-center gap-1.5">
                      <Sparkles size={14} className="text-amber-500 shrink-0" />
                      {grant.experience_title}
                    </span>
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-600 font-semibold uppercase tabular-nums">
                    {originLabel(grant.origin_type)}
                    {grant.origin_id ? ` · #${grant.origin_id}` : ''}
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-500 font-medium tabular-nums">
                    {grant.valid_until ? new Date(grant.valid_until).toLocaleDateString('pt-BR') : 'Vitalício'}
                  </td>
                  <td className="px-6 py-5">
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                      grant.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {grant.status === 'active' ? 'Ativo' : grant.status === 'expired' ? 'Expirado' : 'Revogado'}
                    </span>
                  </td>
                  <td className="px-8 py-5 text-right">
                    {grant.status === 'active' ? (
                      <button
                        onClick={() => {
                          setRevokeTarget(grant);
                          setRevokeReason('');
                        }}
                        className="px-3 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-xl text-xs font-bold font-display transition-all"
                      >
                        Revogar
                      </button>
                    ) : (
                      <button
                        onClick={() => handleReactivate(grant.id)}
                        className="px-3 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-xl text-xs font-bold font-display transition-all"
                      >
                        Reativar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && grants.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-8 py-12 text-center text-xs text-slate-400">
                    Nenhum direito de acesso registrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Revoke Modal */}
      <AnimatePresence>
        {revokeTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 font-display text-base">Revogar Direito de Acesso</h4>
                <button onClick={() => setRevokeTarget(null)} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full">
                  <X size={16} />
                </button>
              </div>
              <p className="text-xs text-slate-600">
                Aluna: <strong>{revokeTarget.user_name}</strong> · Experiência: <strong>{revokeTarget.experience_title}</strong>
              </p>
              <form onSubmit={handleConfirmRevoke} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Motivo da Revogação (Auditoria)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Solicitação de cancelamento ou ajuste administrativo"
                    value={revokeReason}
                    onChange={e => setRevokeReason(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRevokeTarget(null)}
                    className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold font-display hover:bg-rose-700 disabled:opacity-50"
                  >
                    {submitting ? 'Revogando...' : 'Confirmar Revogação'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manual Grant Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[40px] shadow-2xl border border-slate-200 w-full max-w-lg p-8 space-y-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-900 font-display text-lg">Conceder Acesso Manual</h3>
                  <p className="text-xs text-slate-500">Gera um registro em access_grants com trilha de auditoria.</p>
                </div>
                <button onClick={() => setIsModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleManualGrant} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Selecione a Aluna
                  </label>
                  <select
                    required
                    value={form.userId}
                    onChange={e => setForm({ ...form, userId: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                  >
                    <option value="">Selecione...</option>
                    {users.map(u => (
                      <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Experiência a ser Liberada
                  </label>
                  <select
                    required
                    value={form.experienceId}
                    onChange={e => setForm({ ...form, experienceId: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                  >
                    <option value="">Selecione...</option>
                    {experiences.map(e => (
                      <option key={e.id} value={e.id}>{e.title}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Validade em Dias (Vazio = Vitalício)
                  </label>
                  <input
                    type="number"
                    placeholder="Ex: 180 (para 6 meses)"
                    value={form.durationDays}
                    onChange={e => setForm({ ...form, durationDays: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Motivo da Concessão Manual (Auditoria)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Bônus de mentoria, cortesia, suporte"
                    value={form.reason}
                    onChange={e => setForm({ ...form, reason: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-xs font-bold text-slate-500">
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save size={16} /> {submitting ? 'Confirmando...' : 'Confirmar Concessão'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
