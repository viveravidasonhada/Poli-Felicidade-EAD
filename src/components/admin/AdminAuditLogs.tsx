import React, { useState, useEffect } from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { AuditLog } from '../../types/ecosystem';
import { apiFetch } from '../../lib/api';

export default function AdminAuditLogs() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLogs = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<AuditLog[]>('/api/admin/audit-logs');
      setLogs(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setLogs([]);
      setError(err?.message || 'Erro ao carregar trilha de auditoria.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">
            Trilha de Auditoria Geral (Audit Logs)
          </h3>
          <p className="text-xs text-slate-500">
            Registro histórico e rastreabilidade de todas as ações administrativas sensíveis.
          </p>
        </div>

        <button
          onClick={loadLogs}
          className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-50 rounded-xl transition-all"
          title="Atualizar logs"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center">
            <div className="w-8 h-8 border-4 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            Nenhum evento de auditoria registrado ainda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] border-b border-slate-100">
                  <th className="px-8 py-4">Ação Executada</th>
                  <th className="px-6 py-4">Responsável</th>
                  <th className="px-6 py-4">Entidade Afetada</th>
                  <th className="px-6 py-4">Contexto / Detalhes</th>
                  <th className="px-8 py-4 text-right">Data & Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {logs.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-8 py-5">
                      <span className="font-mono font-bold text-xs text-brand-secondary bg-brand-secondary/10 px-2.5 py-1 rounded-lg">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-6 py-5">
                      <div className="font-bold text-slate-800 text-xs font-display">{log.actor_name || 'Sistema'}</div>
                      <div className="text-[10px] text-slate-400">{log.actor_email}</div>
                    </td>
                    <td className="px-6 py-5 text-xs text-slate-600 font-semibold uppercase tabular-nums">
                      {log.entity_type} {log.entity_id ? `(#${log.entity_id})` : ''}
                    </td>
                    <td className="px-6 py-5 text-xs text-slate-500 font-mono">
                      <span className="truncate max-w-xs block" title={JSON.stringify(log.details)}>
                        {JSON.stringify(log.details)}
                      </span>
                    </td>
                    <td className="px-8 py-5 text-right text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('pt-BR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
