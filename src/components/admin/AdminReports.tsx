import React, { useState, useEffect } from 'react';
import { TrendingUp, DollarSign, Award, AlertCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api';

export default function AdminReports() {
  const [reportData, setReportData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadReports = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiFetch('/api/admin/reports');
        setReportData(data);
      } catch (err: any) {
        setError(err?.message || 'Erro ao carregar relatórios gerenciais.');
      } finally {
        setLoading(false);
      }
    };
    loadReports();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-28 bg-white rounded-[40px] border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="h-64 bg-white rounded-[40px] border border-slate-200 animate-pulse" />
          <div className="h-64 bg-white rounded-[40px] border border-slate-200 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm">
        <h3 className="font-bold text-slate-900 font-display text-xl mb-1">
          Relatórios Gerenciais & Desempenho
        </h3>
        <p className="text-xs text-slate-500">Métricas comerciais e engajamento pedagógico do ecossistema.</p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Grid of Report Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Sales by Month */}
        <div className="bg-white rounded-[40px] border border-slate-200 shadow-sm p-8 space-y-6">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 font-display text-base flex items-center gap-2">
              <TrendingUp size={18} className="text-brand-primary" /> Faturamento dos Últimos Meses
            </h4>
            <span className="text-[10px] uppercase font-bold text-slate-400">Total Acumulado</span>
          </div>

          <div className="space-y-4">
            {(reportData?.sales_by_month || []).length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma venda registrada no período.</p>
            ) : (
              (reportData?.sales_by_month || []).map((m: any, idx: number) => (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold font-display tabular-nums">
                    <span className="text-slate-700">{m.month}</span>
                    <span className="text-slate-900">
                      R$ {Number(m.revenue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} ({m.orders} vendas)
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-primary rounded-full"
                      style={{ width: `${Math.min(100, (Number(m.revenue || 0) / 20000) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Top Selling Products */}
        <div className="bg-white rounded-[40px] border border-slate-200 shadow-sm p-8 space-y-6">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 font-display text-base flex items-center gap-2">
              <DollarSign size={18} className="text-emerald-600" /> Produtos Mais Vendidos
            </h4>
            <span className="text-[10px] uppercase font-bold text-slate-400">Por Volume</span>
          </div>

          <div className="space-y-3">
            {(reportData?.top_products || []).length === 0 ? (
              <p className="text-xs text-slate-500">Nenhum produto vendido até o momento.</p>
            ) : (
              (reportData?.top_products || []).map((p: any, idx: number) => (
                <div key={idx} className="p-4 bg-slate-50 border border-slate-100 rounded-2xl flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 text-sm font-display truncate">{p.title}</div>
                    <div className="text-xs text-slate-400 tabular-nums">{p.sales_count} alunas matriculadas</div>
                  </div>
                  <div className="font-bold text-emerald-700 text-sm font-display tabular-nums shrink-0">
                    R$ {Number(p.revenue).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Experience Engagement and Completion */}
      <div className="bg-white rounded-[40px] border border-slate-200 shadow-sm p-8 space-y-6">
        <h4 className="font-bold text-slate-900 font-display text-base flex items-center gap-2">
          <Award size={18} className="text-amber-500" /> Engajamento e Taxa de Conclusão por Experiência
        </h4>

        {(reportData?.experiences_engagement || []).length === 0 ? (
          <p className="text-xs text-slate-500">Sem dados de conclusão registrados ainda.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {(reportData?.experiences_engagement || []).map((e: any, idx: number) => (
              <div key={idx} className="p-6 bg-slate-50 border border-slate-100 rounded-3xl space-y-2">
                <div className="text-sm font-bold text-slate-800 font-display">{e.title}</div>
                <div className="text-3xl font-bold text-brand-secondary font-display tabular-nums">{e.avg_completion}</div>
                <div className="text-xs text-slate-400 tabular-nums">
                  Taxa média de conclusão entre as {e.enrolled} inscritas
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
