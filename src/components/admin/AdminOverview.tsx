import React, { useState, useEffect } from 'react';
import {
  DollarSign,
  TrendingUp,
  Users,
  Sparkles,
  BookOpen,
  Award,
  MessageSquare,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AdminOverviewStats } from '../../types/ecosystem';
import { apiFetch } from '../../lib/api';

export default function AdminOverview({ onNavigateTab }: { onNavigateTab: (tab: string) => void }) {
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<AdminOverviewStats>('/api/admin/overview')
      .then(data => {
        setStats(data);
        setLoading(false);
      })
      .catch((err: any) => {
        setError(err?.message || 'Erro ao carregar visão geral.');
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-32 bg-white rounded-3xl animate-pulse border border-slate-200" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 bg-rose-50 border border-rose-200 rounded-3xl text-xs text-rose-700 font-semibold flex items-center gap-2">
        <AlertCircle size={16} />
        <span>{error}</span>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Receita Total Confirmada',
      value: `R$ ${(stats?.totalRevenue || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      icon: DollarSign,
      color: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      sub: `${stats?.totalSales || 0} pedidos pagos`,
    },
    {
      label: 'Ticket Médio',
      value: `R$ ${(stats?.averageTicket || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      icon: TrendingUp,
      color: 'text-amber-700 bg-amber-50 border-amber-200',
      sub: 'Por transação comercial',
    },
    {
      label: 'Alunas Matriculadas',
      value: stats?.totalStudents || 0,
      icon: Users,
      color: 'text-teal-700 bg-teal-50 border-teal-200',
      sub: `${stats?.activeAccessGrants || 0} direitos de acesso ativos`,
    },
    {
      label: 'Experiências Publicadas',
      value: stats?.publishedExperiences || 0,
      icon: Sparkles,
      color: 'text-rose-700 bg-rose-50 border-rose-200',
      sub: `${stats?.publishedProducts || 0} produtos comerciais ativos`,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Top Banner KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {kpis.map((kpi, index) => (
          <motion.div
            key={index}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className="bg-white rounded-[32px] p-6 border border-slate-200/90 shadow-sm relative overflow-hidden"
          >
            <div className="flex items-center justify-between mb-4">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest font-display">
                {kpi.label}
              </span>
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${kpi.color}`}>
                <kpi.icon size={20} />
              </div>
            </div>
            <div className="text-3xl font-bold text-slate-900 font-display tracking-tight mb-1 tabular-nums">
              {kpi.value}
            </div>
            <div className="text-xs text-slate-500 font-medium tabular-nums">
              {kpi.sub}
            </div>
          </motion.div>
        ))}
      </div>

      {/* Secondary Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('contents')}
          className="bg-white/90 hover:bg-white p-5 rounded-3xl border border-slate-200 flex items-center gap-4 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold">
            <BookOpen size={18} />
          </div>
          <div>
            <div className="text-lg font-bold text-slate-900 font-display tabular-nums">{stats?.totalContents || 0}</div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Conteúdos no Acervo</div>
          </div>
        </button>

        <div className="bg-white/90 p-5 rounded-3xl border border-slate-200 flex items-center gap-4">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
            <Award size={18} />
          </div>
          <div>
            <div className="text-lg font-bold text-slate-900 font-display tabular-nums">{stats?.issuedCertificates || 0}</div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Certificados Emitidos</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('qa')}
          className="bg-white/90 hover:bg-white p-5 rounded-3xl border border-slate-200 flex items-center gap-4 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-2xl bg-orange-50 text-orange-700 flex items-center justify-center font-bold">
            <MessageSquare size={18} />
          </div>
          <div>
            <div className="text-lg font-bold text-slate-900 font-display tabular-nums">{stats?.pendingQuestions || 0}</div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Dúvidas Pendentes</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('settings-rede')}
          className="bg-white/90 hover:bg-white p-5 rounded-3xl border border-slate-200 flex items-center gap-4 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
            <ShieldCheck size={18} />
          </div>
          <div>
            <div className="text-lg font-bold text-slate-900 font-display">e.Rede</div>
            <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Configuração Gateway</div>
          </div>
        </button>
      </div>

      {/* Two-Column Activity Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 bg-white rounded-[36px] border border-slate-200/90 shadow-sm p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-900 font-display">Vendas Recentes do Ecossistema</h3>
              <p className="text-xs text-slate-500">Pedidos gerados e processados pelo domínio comercial</p>
            </div>
            <button
              onClick={() => onNavigateTab('orders')}
              className="text-xs font-bold text-brand-secondary hover:text-brand-primary flex items-center gap-1.5 transition-colors font-display"
            >
              Ver todos <ArrowRight size={14} />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  <th className="pb-3">Pedido / Oferta</th>
                  <th className="pb-3">Valor</th>
                  <th className="pb-3">Status</th>
                  <th className="pb-3 text-right">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {stats?.recentOrders && stats.recentOrders.length > 0 ? (
                  stats.recentOrders.map((order: any) => (
                    <tr key={order.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-4">
                        <div className="font-bold text-sm text-slate-800 font-display">
                          {order.offer_title_snapshot || order.product_title_snapshot || order.user?.name || `Pedido #${order.id}`}
                        </div>
                        <div className="text-xs text-slate-400">
                          {order.user?.email || `Pedido #${order.id}`}
                        </div>
                      </td>
                      <td className="py-4 font-bold text-sm text-slate-900 font-display tabular-nums">
                        R$ {Number(order.total_amount).toFixed(2)}
                      </td>
                      <td className="py-4">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                          order.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : order.status === 'refunded'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {order.status === 'paid' ? 'Aprovado' : order.status === 'refunded' ? 'Estornado' : order.status}
                        </span>
                      </td>
                      <td className="py-4 text-right text-xs text-slate-400 tabular-nums">
                        {new Date(order.created_at).toLocaleDateString('pt-BR')}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-400">Nenhum pedido recente registrado.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Audit Timeline */}
        <div className="lg:col-span-5 bg-white rounded-[36px] border border-slate-200/90 shadow-sm p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-900 font-display">Trilha de Auditoria</h3>
              <p className="text-xs text-slate-500">Últimas ações administrativas e operacionais</p>
            </div>
            <button
              onClick={() => onNavigateTab('audit')}
              className="text-xs font-bold text-brand-secondary hover:text-brand-primary flex items-center gap-1.5 transition-colors font-display"
            >
              Auditoria <ArrowRight size={14} />
            </button>
          </div>

          <div className="space-y-4">
            {stats?.recentAuditLogs && stats.recentAuditLogs.length > 0 ? (
              stats.recentAuditLogs.map((log: any) => (
                <div key={log.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-brand-secondary font-display uppercase tracking-wider">
                      {log.action}
                    </span>
                    <span className="text-[10px] text-slate-400 tabular-nums">
                      {new Date(log.created_at).toLocaleDateString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 font-medium">
                    Por <span className="font-bold">{log.actor_name || 'Sistema'}</span> em <span className="text-slate-500">{log.entity_type}</span>
                  </p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400 text-center py-6">Nenhum evento de auditoria registrado ainda.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
