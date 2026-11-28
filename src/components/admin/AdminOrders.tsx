import React, { useState, useEffect } from 'react';
import { RefreshCw, X, Lock, Sparkles, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';

export default function AdminOrders() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);

  const loadOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<any[]>('/api/admin/orders');
      setOrders(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Erro ao consultar pedidos.');
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const filteredOrders = orders.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center justify-between bg-white p-6 rounded-[32px] border border-slate-200">
        <div className="flex items-center gap-3">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none font-display"
          >
            <option value="all">Todos os Status de Pedidos</option>
            <option value="paid">Pagos & Concluídos</option>
            <option value="pending">Pendentes de Pagamento</option>
            <option value="refunded">Estornados</option>
            <option value="cancelled">Cancelados</option>
          </select>
        </div>

        <button
          onClick={loadOrders}
          className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-50 rounded-xl transition-all"
          title="Recarregar"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] border-b border-slate-100">
                <th className="px-8 py-4">Nº Pedido</th>
                <th className="px-6 py-4">Aluna</th>
                <th className="px-6 py-4">Produto / Oferta</th>
                <th className="px-6 py-4">Total</th>
                <th className="px-6 py-4">Parcelas / Método</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Data</th>
                <th className="px-8 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {filteredOrders.map(order => (
                <tr key={order.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-5 font-bold text-slate-900 font-display text-sm tabular-nums">
                    #{order.id}
                  </td>
                  <td className="px-6 py-5">
                    <div className="font-bold text-slate-800 text-sm font-display">{order.user?.name || `Aluna #${order.user_id}`}</div>
                    <div className="text-xs text-slate-400">{order.user?.email}</div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="font-semibold text-slate-800 text-xs">{order.product_title_snapshot || 'Produto Comercial'}</div>
                    <div className="text-[11px] text-slate-400">{order.offer_title_snapshot || 'Oferta padrão'}</div>
                  </td>
                  <td className="px-6 py-5 font-bold text-slate-900 text-sm font-display tabular-nums">
                    R$ {Number(order.total_amount).toFixed(2)}
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-600 font-semibold tabular-nums">
                    {(order.payment?.payment_method || order.metadata?.payment_method || 'credit_card') === 'pix'
                      ? 'PIX'
                      : `Cartão · ${order.installments_chosen || order.payment?.installments || 1}x`}
                  </td>
                  <td className="px-6 py-5">
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                      order.status === 'paid' ? 'bg-emerald-100 text-emerald-800' :
                      order.status === 'pending' ? 'bg-amber-100 text-amber-800' :
                      order.status === 'refunded' ? 'bg-purple-100 text-purple-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {order.status === 'paid' ? 'Pago' : order.status === 'pending' ? 'Pendente' : order.status === 'refunded' ? 'Estornado' : 'Cancelado'}
                    </span>
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-400 tabular-nums">
                    {new Date(order.created_at).toLocaleDateString('pt-BR')}
                  </td>
                  <td className="px-8 py-5 text-right">
                    <button
                      onClick={() => setSelectedOrder(order)}
                      className="px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold transition-all font-display"
                    >
                      Detalhes
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-8 py-12 text-center text-xs text-slate-400">
                    Nenhum pedido encontrado para o filtro selecionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Order Details Modal */}
      <AnimatePresence>
        {selectedOrder && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-lg p-8 space-y-6 my-8"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="font-bold text-slate-900 font-display text-lg tabular-nums">
                    Detalhes do Pedido #{selectedOrder.id}
                  </h3>
                  <p className="text-xs text-slate-400">{new Date(selectedOrder.created_at).toLocaleString('pt-BR')}</p>
                </div>
                <button onClick={() => setSelectedOrder(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-4">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
                  <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-display">Dados da Aluna</div>
                  <div className="font-bold text-sm text-slate-800">{selectedOrder.user?.name || `Aluna #${selectedOrder.user_id}`}</div>
                  <div className="text-xs text-slate-500">{selectedOrder.user?.email}</div>
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-1.5 text-xs">
                  <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-display flex items-center gap-1">
                    <Lock size={11} /> Snapshot Comercial Imutável
                  </div>
                  <div>Produto: <strong className="text-slate-800">{selectedOrder.product_title_snapshot || '—'}</strong></div>
                  <div>Oferta: <strong className="text-slate-800">{selectedOrder.offer_title_snapshot || '—'}</strong></div>
                  <div className="tabular-nums">
                    Parcelamento: <strong className="text-slate-800">{selectedOrder.installments_chosen || 1}x</strong>
                    {selectedOrder.coupon_code ? ` · Cupom ${selectedOrder.coupon_code}` : ''}
                  </div>
                </div>

                {Array.isArray(selectedOrder.granted_experiences_snapshot) && selectedOrder.granted_experiences_snapshot.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-display">
                      Experiências Contempladas na Compra
                    </div>
                    {selectedOrder.granted_experiences_snapshot.map((ge: any, idx: number) => (
                      <div key={idx} className="p-3 bg-white border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800 flex items-center gap-1.5">
                          <Sparkles size={12} className="text-brand-primary" />
                          {ge.title || `Experiência #${ge.experience_id}`}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {ge.access_duration_days ? `${ge.access_duration_days} dias` : 'Vitalício'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-display">Itens Registrados</div>
                  {(selectedOrder.items || []).map((item: any) => (
                    <div key={item.id} className="p-3 bg-white border border-slate-100 rounded-xl flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-slate-800 font-display">
                          {item.offer_title_snapshot || item.product_title_snapshot || item.product?.title || 'Produto Comercial'}
                        </div>
                      </div>
                      <span className="text-xs font-bold text-brand-primary tabular-nums">
                        R$ {Number(item.unit_price).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-between">
                  <span className="font-bold text-xs text-emerald-900 font-display">Valor Total do Pedido</span>
                  <span className="font-bold text-xl text-emerald-900 font-display tabular-nums">
                    R$ {Number(selectedOrder.total_amount).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setSelectedOrder(null)}
                  className="px-5 py-2.5 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold font-display"
                >
                  Fechar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
