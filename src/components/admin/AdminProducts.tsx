import React, { useState, useEffect } from 'react';
import {
  Plus,
  Edit,
  Trash2,
  Sparkles,
  Check,
  X,
  Save,
  AlertCircle,
  CheckCircle2,
  Tag,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { ProductStatus } from '../../types/ecosystem';

const statusLabels: Record<ProductStatus, string> = {
  draft: 'Rascunho',
  active: 'Ativo',
  paused: 'Pausado',
  archived: 'Arquivado',
};

const statusClasses: Record<ProductStatus, string> = {
  draft: 'bg-amber-50 text-amber-800 border-amber-200',
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  paused: 'bg-slate-100 text-slate-700 border-slate-200',
  archived: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function AdminProducts() {
  const [products, setProducts] = useState<any[]>([]);
  const [experiences, setExperiences] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<number | null>(null);
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    slug: '',
    description: '',
    status: 'active' as ProductStatus,
    initial_offer_price: 497,
    experience_ids: [] as number[],
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [prods, exps] = await Promise.all([
        apiFetch<any[]>('/api/admin/products?includeInactive=true'),
        apiFetch<any[]>('/api/admin/experiences'),
      ]);
      setProducts(Array.isArray(prods) ? prods : []);
      setExperiences(Array.isArray(exps) ? exps : []);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar produtos comerciais.' });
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

  const handleEdit = (p: any) => {
    setEditingProduct(p);
    setIsCreating(false);
    setModalError('');
    setForm({
      title: p.title,
      slug: p.slug || '',
      description: p.description || '',
      status: p.status || (p.is_active === false ? 'paused' : 'active'),
      initial_offer_price: Number(p.default_offer?.price || p.price || 497),
      experience_ids: p.experience_ids || p.experiences?.map((e: any) => e.id) || [],
    });
  };

  const handleCreate = () => {
    setEditingProduct({ id: 'new' });
    setIsCreating(true);
    setModalError('');
    setForm({
      title: '',
      slug: '',
      description: '',
      status: 'active',
      initial_offer_price: 497,
      experience_ids: [],
    });
  };

  const handleToggleExperience = (expId: number) => {
    setForm(prev => {
      const exists = prev.experience_ids.includes(expId);
      return {
        ...prev,
        experience_ids: exists
          ? prev.experience_ids.filter(id => id !== expId)
          : [...prev.experience_ids, expId],
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (!form.title.trim()) {
      setModalError('Informe o nome comercial do produto.');
      return;
    }

    setSaving(true);
    try {
      if (isCreating) {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify({
            title: form.title.trim(),
            slug: form.slug || undefined,
            description: form.description,
            status: form.status,
            is_active: form.status === 'active',
            price: Number(form.initial_offer_price) || 497,
            experience_ids: form.experience_ids,
          }),
        });
        showBanner('success', `Produto "${form.title.trim()}" criado com oferta inicial associada.`);
      } else {
        await apiFetch(`/api/admin/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: form.title.trim(),
            description: form.description,
            status: form.status,
            is_active: form.status === 'active',
            experience_ids: form.experience_ids,
          }),
        });
        showBanner('success', `Produto "${form.title.trim()}" atualizado. Preços continuam gerenciados na aba Ofertas.`);
      }
      setEditingProduct(null);
      await loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao salvar produto comercial.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!confirmDeactivateId) return;
    try {
      await apiFetch(`/api/admin/products/${confirmDeactivateId}`, { method: 'DELETE' });
      showBanner('success', 'Produto pausado no catálogo comercial e ofertas vinculadas pausadas.');
      setConfirmDeactivateId(null);
      await loadData();
    } catch (err: any) {
      showBanner('error', err?.message || 'Erro ao pausar produto.');
      setConfirmDeactivateId(null);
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
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">Produtos Comerciais & Pacotes</h3>
          <p className="text-xs text-slate-500">
            Produtos agrupam experiências entregues ao comprador. Preços e parcelamento pertencem às Ofertas vinculadas.
          </p>
        </div>

        <button
          onClick={handleCreate}
          className="px-6 py-3 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display"
        >
          <Plus size={16} /> Novo Produto
        </button>
      </div>

      {/* Products Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-56 bg-white rounded-[32px] border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map(p => {
            const pStatus: ProductStatus = p.status || (p.is_active === false ? 'paused' : 'active');
            const offersCount = Array.isArray(p.offers) ? p.offers.length : (p.default_offer ? 1 : 0);
            const defaultPrice = p.default_offer
              ? Number(p.default_offer.promotional_price ?? p.default_offer.price)
              : Number(p.price || 0);

            return (
              <div
                key={p.id}
                className={`bg-white rounded-[32px] border p-6 flex flex-col justify-between shadow-sm relative overflow-hidden ${
                  pStatus === 'active' ? 'border-slate-200' : 'border-slate-200 opacity-75 bg-slate-50/70'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold uppercase tracking-wider ${statusClasses[pStatus]}`}>
                      {statusLabels[pStatus]}
                    </span>
                    <span className="text-xs font-bold text-brand-secondary flex items-center gap-1 font-display tabular-nums">
                      <Tag size={12} /> {offersCount} oferta(s)
                    </span>
                  </div>

                  <div>
                    <h4 className="font-bold text-slate-900 font-display text-base mb-1">
                      {p.title}
                    </h4>
                    <p className="text-xs text-slate-500 line-clamp-2">
                      {p.description || 'Sem descrição comercial.'}
                    </p>
                  </div>

                  {defaultPrice > 0 && (
                    <div className="text-xs text-slate-600 font-medium tabular-nums">
                      Oferta principal: <strong className="text-slate-900">R$ {defaultPrice.toFixed(2)}</strong>
                    </div>
                  )}

                  {/* Granted Experiences List */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                    <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-display">
                      Experiências Vinculadas ({p.experiences?.length || 0})
                    </div>
                    <div className="space-y-1">
                      {p.experiences && p.experiences.length > 0 ? (
                        p.experiences.map((exp: any) => (
                          <div key={exp.id} className="text-xs font-semibold text-brand-secondary flex items-center gap-1.5">
                            <Sparkles size={12} className="text-amber-500 shrink-0" />
                            <span className="truncate">{exp.title}</span>
                          </div>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400 italic">Nenhuma experiência vinculada</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-5 mt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-400 tabular-nums">ID #{p.id}</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleEdit(p)}
                      className="p-2 text-slate-400 hover:text-brand-secondary hover:bg-slate-50 rounded-xl transition-all"
                      title="Editar Produto Comercial"
                    >
                      <Edit size={16} />
                    </button>
                    {pStatus === 'active' && (
                      <button
                        onClick={() => setConfirmDeactivateId(p.id)}
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                        title="Pausar Produto"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Deactivate Confirmation Modal */}
      <AnimatePresence>
        {confirmDeactivateId !== null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4"
            >
              <h4 className="text-base font-bold text-slate-900 font-display">Pausar Produto Comercial?</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                As ofertas ativas vinculadas a este produto também serão pausadas para novas vendas. Compras já concluídas permanecem intactas.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setConfirmDeactivateId(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmDeactivate}
                  className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold font-display hover:bg-rose-700"
                >
                  Confirmar Pausa
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Product Modal */}
      <AnimatePresence>
        {editingProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[40px] shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden p-8 space-y-6 my-8 max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-bold text-slate-900 font-display">
                    {isCreating ? 'Novo Produto Comercial' : 'Editar Produto Comercial'}
                  </h3>
                  <p className="text-xs text-slate-500">Agrupa experiências educacionais sem acoplar regras pedagógicas.</p>
                </div>
                <button onClick={() => setEditingProduct(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-4 flex-1 overflow-y-auto pr-1">
                {modalError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold">
                    {modalError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Nome Comercial do Produto
                    </label>
                    <input
                      type="text"
                      required
                      value={form.title}
                      onChange={e => setForm({ ...form, title: e.target.value })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Status do Produto
                    </label>
                    <select
                      value={form.status}
                      onChange={e => setForm({ ...form, status: e.target.value as ProductStatus })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                    >
                      <option value="active">Ativo</option>
                      <option value="draft">Rascunho</option>
                      <option value="paused">Pausado</option>
                      <option value="archived">Arquivado</option>
                    </select>
                  </div>
                </div>

                {isCreating && (
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      Preço Inicial da Oferta Principal (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={form.initial_offer_price}
                      onChange={e => setForm({ ...form, initial_offer_price: Number(e.target.value) })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Você poderá criar ofertas adicionais e condições especiais na aba Ofertas.
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Descrição Comercial
                  </label>
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={e => setForm({ ...form, description: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm resize-none"
                  />
                </div>

                <div className="space-y-3 pt-2">
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest font-display">
                    Experiências Concedidas na Compra:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                    {experiences.map(exp => {
                      const isSelected = form.experience_ids.includes(exp.id);
                      return (
                        <div
                          key={exp.id}
                          onClick={() => handleToggleExperience(exp.id)}
                          className={`p-3 rounded-2xl border cursor-pointer flex items-center justify-between transition-all ${
                            isSelected
                              ? 'bg-brand-primary/10 border-brand-primary text-brand-secondary font-bold'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <span className="text-xs truncate">{exp.title}</span>
                          <div className={`w-5 h-5 rounded-lg border flex items-center justify-center ${
                            isSelected ? 'bg-brand-primary text-white border-brand-primary' : 'bg-white border-slate-300'
                          }`}>
                            {isSelected && <Check size={12} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                  <button type="button" onClick={() => setEditingProduct(null)} className="px-5 py-2.5 text-xs font-bold text-slate-500">
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save size={16} /> {saving ? 'Salvando...' : 'Salvar Produto'}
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
