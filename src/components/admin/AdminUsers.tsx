import React, { useState, useEffect } from 'react';
import { Search, Sparkles, ShoppingBag, Shield, X, Save, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';

export default function AdminUsers() {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedUserDetail, setSelectedUserDetail] = useState<any | null>(null);
  const [editingRoleUser, setEditingRoleUser] = useState<any | null>(null);
  const [newRole, setNewRole] = useState<'admin' | 'teacher' | 'student'>('student');

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<any[]>('/api/admin/users');
      setUsers(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar usuárias.');
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleOpenDetails = async (userId: number) => {
    try {
      const data = await apiFetch<any>(`/api/admin/users/${userId}/details`);
      setSelectedUserDetail(data);
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar perfil da usuária.');
    }
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoleUser) return;
    try {
      await apiFetch(`/api/admin/users/${editingRoleUser.id}/role`, {
        method: 'PUT',
        body: JSON.stringify({ role: newRole }),
      });
      setEditingRoleUser(null);
      await loadUsers();
    } catch (err: any) {
      setError(err?.message || 'Erro ao atualizar papel de acesso.');
    }
  };

  const filteredUsers = users.filter(u => {
    if (!search) return true;
    const term = search.toLowerCase();
    return u.name?.toLowerCase().includes(term) || u.email?.toLowerCase().includes(term);
  });

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">Alunas & Gestão de Usuárias</h3>
          <p className="text-xs text-slate-500">Acompanhe perfis, direitos de acesso, histórico de pedidos e papéis.</p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-11 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] border-b border-slate-100">
                <th className="px-8 py-4">Usuária</th>
                <th className="px-6 py-4">Papel / Nível</th>
                <th className="px-6 py-4">Direitos Ativos</th>
                <th className="px-6 py-4">Compras</th>
                <th className="px-8 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {filteredUsers.map(u => (
                <tr key={u.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-5">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-rose-100 text-brand-primary flex items-center justify-center font-bold text-sm">
                        {u.name?.charAt(0) || 'A'}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 text-sm font-display">{u.name}</div>
                        <div className="text-xs text-slate-400">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                      u.role === 'admin' ? 'bg-purple-100 text-purple-800' :
                      u.role === 'teacher' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-700'
                    }`}>
                      {u.role === 'admin' ? 'Coordenação' : u.role === 'teacher' ? 'Mentora / Prof' : 'Aluna'}
                    </span>
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-700 font-semibold tabular-nums">
                    {u.active_grants_count || 0} experiências
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-700 font-semibold tabular-nums">
                    {u.total_orders_count || 0} pedidos
                  </td>
                  <td className="px-8 py-5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleOpenDetails(u.id)}
                        className="px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold transition-all font-display"
                      >
                        Ver Perfil
                      </button>
                      <button
                        onClick={() => {
                          setEditingRoleUser(u);
                          setNewRole(u.role || 'student');
                        }}
                        className="p-1.5 text-slate-400 hover:text-brand-secondary hover:bg-slate-50 rounded-xl transition-all"
                        title="Alterar Papel"
                      >
                        <Shield size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-8 py-12 text-center text-xs text-slate-400">
                    Nenhuma usuária encontrada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Details Modal */}
      <AnimatePresence>
        {selectedUserDetail && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[40px] shadow-2xl border border-slate-200 w-full max-w-2xl p-8 space-y-6 my-8 max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-3xl bg-rose-100 text-brand-primary flex items-center justify-center font-bold text-xl">
                    {selectedUserDetail.user?.name?.charAt(0)}
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 font-display text-xl">{selectedUserDetail.user?.name}</h3>
                    <p className="text-xs text-slate-400">{selectedUserDetail.user?.email}</p>
                  </div>
                </div>
                <button onClick={() => setSelectedUserDetail(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-6 flex-1 overflow-y-auto pr-1">
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest font-display flex items-center gap-1.5">
                    <Sparkles size={14} className="text-amber-500" /> Direitos de Acesso ({selectedUserDetail.grants?.length || 0})
                  </h4>
                  <div className="space-y-2">
                    {(selectedUserDetail.grants || []).map((g: any) => (
                      <div key={g.id} className="p-3 bg-slate-50 border border-slate-100 rounded-2xl flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800 font-display">{g.experience_title}</span>
                        <span className="text-slate-500">{g.origin_type} · {g.status}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest font-display flex items-center gap-1.5">
                    <ShoppingBag size={14} className="text-emerald-500" /> Histórico de Pedidos ({selectedUserDetail.orders?.length || 0})
                  </h4>
                  <div className="space-y-2">
                    {(selectedUserDetail.orders || []).map((o: any) => (
                      <div key={o.id} className="p-3 bg-slate-50 border border-slate-100 rounded-2xl flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-slate-800 tabular-nums">Pedido #{o.id}</div>
                          <div className="text-[10px] text-slate-400">{new Date(o.created_at).toLocaleDateString('pt-BR')}</div>
                        </div>
                        <div className="font-bold text-emerald-700 tabular-nums">R$ {Number(o.total_amount).toFixed(2)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t border-slate-100">
                <button
                  onClick={() => setSelectedUserDetail(null)}
                  className="px-6 py-2.5 bg-slate-100 text-slate-700 rounded-2xl text-xs font-bold font-display"
                >
                  Fechar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Role Modal */}
      <AnimatePresence>
        {editingRoleUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[40px] shadow-2xl border border-slate-200 w-full max-w-md p-8 space-y-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-900 font-display text-lg">Alterar Papel de Acesso</h3>
                  <p className="text-xs text-slate-500">{editingRoleUser.name}</p>
                </div>
                <button onClick={() => setEditingRoleUser(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSaveRole} className="space-y-4">
                <select
                  value={newRole}
                  onChange={e => setNewRole(e.target.value as any)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                >
                  <option value="student">Aluna (Acesso Padrão)</option>
                  <option value="teacher">Mentora / Professora (Acesso Pedagógico)</option>
                  <option value="admin">Coordenação / Administradora Geral</option>
                </select>

                <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setEditingRoleUser(null)} className="px-5 py-2.5 text-xs font-bold text-slate-500">
                    Cancelar
                  </button>
                  <button type="submit" className="px-6 py-2.5 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 flex items-center gap-2">
                    <Save size={16} /> Salvar Papel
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
