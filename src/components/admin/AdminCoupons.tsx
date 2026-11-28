import React, { useState, useEffect } from 'react';
import { Plus, Trash2, X, Save, AlertCircle, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Coupon } from '../../types/ecosystem';
import { apiFetch } from '../../lib/api';

export default function AdminCoupons() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [modalError, setModalError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState({
    code: '',
    description: '',
    discount_type: 'percentage',
    discount_value: 10,
    min_order_value: 0,
    max_uses: 100,
    valid_until: '',
  });

  const loadCoupons = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Coupon[]>('/api/admin/coupons');
      setCoupons(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setCoupons([]);
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar cupons.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCoupons();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setSaving(true);
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setIsModalOpen(false);
      setForm({
        code: '',
        description: '',
        discount_type: 'percentage',
        discount_value: 10,
        min_order_value: 0,
        max_uses: 100,
        valid_until: '',
      });
      setFeedback({ type: 'success', message: 'Cupom criado com sucesso.' });
      await loadCoupons();
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao criar cupom.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    try {
      await apiFetch(`/api/admin/coupons/${confirmDeleteId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', message: 'Cupom desativado com sucesso.' });
      await loadCoupons();
    } catch (err: any) {
      setConfirmDeleteId(null);
      setFeedback({ type: 'error', message: err?.message || 'Erro ao desativar cupom.' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">Cupons de Desconto</h3>
          <p className="text-xs text-slate-500">Crie regras de desconto calculadas e validadas exclusivamente no backend.</p>
        </div>

        <button
          onClick={() => {
            setModalError('');
            setIsModalOpen(true);
          }}
          className="px-6 py-3 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display whitespace-nowrap shrink-0"
        >
          <Plus size={16} /> Novo Cupom
        </button>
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

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-52 bg-white rounded-[32px] border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : coupons.length === 0 ? (
        <div className="bg-white rounded-[32px] border border-slate-200 p-12 text-center space-y-2">
          <p className="font-bold text-slate-800 font-display">Nenhum cupom cadastrado</p>
          <p className="text-xs text-slate-500">Crie cupons promocionais para aplicar descontos seguros no checkout.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {coupons.map(coupon => (
            <motion.div
              key={coupon.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`bg-white rounded-[32px] border p-6 flex flex-col justify-between shadow-sm relative overflow-hidden ${
                coupon.is_active ? 'border-slate-200' : 'border-slate-200 opacity-60'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-lg text-brand-secondary bg-brand-secondary/10 px-3.5 py-1.5 rounded-2xl">
                    {coupon.code}
                  </span>
                  <span className="text-xl font-bold text-emerald-700 font-display tabular-nums">
                    {coupon.discount_type === 'percentage'
                      ? `${coupon.discount_value}% OFF`
                      : `R$ ${Number(coupon.discount_value).toFixed(2)} OFF`}
                  </span>
                </div>

                <p className="text-xs text-slate-600 font-medium">
                  {coupon.description || 'Desconto promocional'}
                </p>

                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 text-xs text-slate-500 space-y-1 tabular-nums">
                  <div>
                    Uso: <span className="font-bold text-slate-800">{coupon.used_count}</span> de{' '}
                    {coupon.max_uses || 'Ilimitado'}
                  </div>
                  {coupon.min_order_value > 0 && (
                    <div>Pedido mínimo: R$ {Number(coupon.min_order_value).toFixed(2)}</div>
                  )}
                </div>
              </div>

              <div className="pt-6 mt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    coupon.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {coupon.is_active ? 'Ativo' : 'Inativo'}
                </span>

                {coupon.is_active && (
                  <button
                    onClick={() => setConfirmDeleteId(coupon.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg transition-colors"
                    title="Desativar cupom"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Confirm Deactivate Modal */}
      <AnimatePresence>
        {confirmDeleteId !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-5"
            >
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 font-display text-lg">Desativar Cupom</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Deseja desativar este cupom de desconto? Ele deixará de ser aceito em novos pedidos no checkout.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold hover:bg-rose-700"
                >
                  Desativar Cupom
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create Modal */}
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
                  <h3 className="font-bold text-slate-900 font-display text-lg">Criar Cupom Promocional</h3>
                  <p className="text-xs text-slate-500">Validação segura calculada no backend.</p>
                </div>
                <button onClick={() => setIsModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={20} />
                </button>
              </div>

              {modalError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={15} />
                  <span>{modalError}</span>
                </div>
              )}

              <form onSubmit={handleSave} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Código do Cupom (Ex: POLI20)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="POLI10"
                    value={form.code}
                    onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-mono font-bold text-sm uppercase"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Tipo de Desconto
                    </label>
                    <select
                      value={form.discount_type}
                      onChange={e => setForm({ ...form, discount_type: e.target.value })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                    >
                      <option value="percentage">Percentual (%)</option>
                      <option value="fixed">Valor Fixo (R$)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Valor do Desconto
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      value={form.discount_value}
                      onChange={e => setForm({ ...form, discount_value: Number(e.target.value) })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Descrição do Benefício
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 10% de boas-vindas"
                    value={form.description}
                    onChange={e => setForm({ ...form, description: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Pedido Mínimo (R$)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.min_order_value}
                      onChange={e => setForm({ ...form, min_order_value: Number(e.target.value) })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Limite de Usos
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={form.max_uses}
                      onChange={e => setForm({ ...form, max_uses: Number(e.target.value) })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 text-xs font-bold text-slate-500"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save size={16} /> {saving ? 'Salvando...' : 'Salvar Cupom'}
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
