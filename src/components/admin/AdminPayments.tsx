import React, { useState, useEffect } from 'react';
import { RefreshCw, RotateCcw, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';

export default function AdminPayments() {
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingRefundId, setProcessingRefundId] = useState<number | null>(null);
  const [confirmPayment, setConfirmPayment] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadPayments = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<any[]>('/api/admin/payments');
      setPayments(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar pagamentos.' });
      setPayments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayments();
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 5000);
  };

  const handleConfirmRefund = async () => {
    if (!confirmPayment) return;
    const paymentId = confirmPayment.id;
    setProcessingRefundId(paymentId);

    try {
      const data = await apiFetch<any>(`/api/admin/payments/${paymentId}/refund`, {
        method: 'POST',
      });
      setConfirmPayment(null);
      showBanner(
        'success',
        `Estorno processado na Rede (${data.grants_revoked ?? 0} direito(s) de acesso vinculado(s) revogado(s)).`
      );
      await loadPayments();
    } catch (err: any) {
      setConfirmPayment(null);
      showBanner('error', err?.message || 'Erro ao processar estorno na Rede.');
    } finally {
      setProcessingRefundId(null);
    }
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
      <div className="flex items-center justify-between bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">Transações & Pagamentos (e.Rede)</h3>
          <p className="text-xs text-slate-500">Histórico de cobranças, autorizações e estornos com revogação seletiva por pedido.</p>
        </div>

        <button
          onClick={loadPayments}
          className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-50 rounded-xl transition-all"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] border-b border-slate-100">
                <th className="px-8 py-4">ID Transação / Gateway</th>
                <th className="px-6 py-4">Aluna</th>
                <th className="px-6 py-4">Valor</th>
                <th className="px-6 py-4">Método</th>
                <th className="px-6 py-4">Status Gateway</th>
                <th className="px-6 py-4">Data</th>
                <th className="px-8 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {payments.map(payment => (
                <tr key={payment.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-5">
                    <div className="font-bold text-slate-800 text-xs font-mono">{payment.gateway_transaction_id || `TID-${payment.id}`}</div>
                    <div className="text-[10px] text-slate-400 uppercase tabular-nums">Pedido #{payment.order_id} · e.Rede</div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="font-bold text-slate-800 text-sm font-display">{payment.user?.name || 'Aluna Poli'}</div>
                    <div className="text-xs text-slate-400">{payment.user?.email}</div>
                  </td>
                  <td className="px-6 py-5 font-bold text-slate-900 text-sm font-display tabular-nums">
                    R$ {Number(payment.amount).toFixed(2)}
                  </td>
                  <td className="px-6 py-5 text-xs font-semibold uppercase text-slate-600 tabular-nums">
                    {payment.payment_method === 'pix'
                      ? 'PIX'
                      : `Cartão · ${payment.installments || 1}x`}
                  </td>
                  <td className="px-6 py-5">
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                      payment.status === 'completed' ? 'bg-emerald-100 text-emerald-800' :
                      payment.status === 'refunded' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {payment.status === 'completed' ? 'Aprovado' : payment.status === 'refunded' ? 'Estornado' : 'Pendente'}
                    </span>
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-400 tabular-nums">
                    {new Date(payment.paid_at || payment.created_at).toLocaleDateString('pt-BR')}
                  </td>
                  <td className="px-8 py-5 text-right">
                    {payment.status === 'completed' && (
                      <button
                        onClick={() => setConfirmPayment(payment)}
                        disabled={processingRefundId === payment.id}
                        className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-xl text-xs font-bold font-display transition-all disabled:opacity-50 flex items-center gap-1.5 ml-auto"
                      >
                        <RotateCcw size={12} /> {processingRefundId === payment.id ? 'Estornando...' : 'Estornar'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && payments.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-8 py-12 text-center text-xs text-slate-400">
                    Nenhuma transação registrada até o momento.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Refund Confirmation Modal */}
      <AnimatePresence>
        {confirmPayment && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4"
            >
              <h4 className="text-base font-bold text-slate-900 font-display">Confirmar Estorno na Rede?</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                O valor de <strong className="tabular-nums">R$ {Number(confirmPayment.amount).toFixed(2)}</strong> (Pedido #{confirmPayment.order_id}) será estornado e apenas os direitos de acesso originados por este pedido serão revogados.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setConfirmPayment(null)}
                  disabled={processingRefundId !== null}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmRefund}
                  disabled={processingRefundId !== null}
                  className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold font-display hover:bg-rose-700 disabled:opacity-50"
                >
                  {processingRefundId !== null ? 'Processando...' : 'Confirmar Estorno'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
