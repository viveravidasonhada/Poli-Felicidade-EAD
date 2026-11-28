import React, { useState, useEffect } from 'react';
import {
  Plus,
  Video,
  Headphones,
  BookOpen,
  FileText,
  Sparkles,
  Edit,
  Trash2,
  Search,
  X,
  Save,
  Radio,
  RotateCcw,
  HelpCircle,
  MessageCircle,
  Clock,
  Layers,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Content, ContentType } from '../../types/ecosystem';
import { apiFetch } from '../../lib/api';

const typeIcons: Record<string, any> = {
  video: Video,
  audio: Headphones,
  meditation: Sparkles,
  practice: BookOpen,
  pdf: FileText,
  text: FileText,
  live: Radio,
  replay: RotateCcw,
  quiz: HelpCircle,
  reflection: MessageCircle,
};

const typeLabels: Record<string, string> = {
  video: 'Vídeo-aula',
  audio: 'Áudio Terapêutico',
  meditation: 'Meditação Guiada',
  practice: 'Prática Reflexiva',
  pdf: 'Caderno / PDF',
  text: 'Texto & Artigo',
  live: 'Encontro ao Vivo',
  replay: 'Gravação / Replay',
  quiz: 'Quiz & Avaliação',
  reflection: 'Reflexão & Diário',
};

const typeColors: Record<string, string> = {
  video: 'bg-rose-50 text-rose-700 border-rose-200',
  audio: 'bg-purple-50 text-purple-700 border-purple-200',
  meditation: 'bg-amber-50 text-amber-700 border-amber-200',
  practice: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pdf: 'bg-blue-50 text-blue-700 border-blue-200',
  text: 'bg-slate-50 text-slate-700 border-slate-200',
  live: 'bg-red-50 text-red-700 border-red-200',
  replay: 'bg-orange-50 text-orange-700 border-orange-200',
  quiz: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  reflection: 'bg-teal-50 text-teal-700 border-teal-200',
};

export default function AdminContentLibrary() {
  const [contents, setContents] = useState<Content[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedType, setSelectedType] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [modalError, setModalError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingContent, setEditingContent] = useState<Content | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    content_type: 'video' as ContentType,
    media_url: '',
    media_duration_seconds: 600,
    text_body: '',
    attachment_url: '',
    is_free_preview: false,
    status: 'published',
  });

  const loadContents = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<Content[]>('/api/admin/contents');
      setContents(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setContents([]);
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar acervo de conteúdos.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContents();
  }, []);

  const handleEdit = (c: Content) => {
    setModalError('');
    setEditingContent(c);
    setIsCreating(false);
    setForm({
      title: c.title,
      description: c.description || '',
      content_type: c.content_type || 'video',
      media_url: c.media_url || '',
      media_duration_seconds: c.media_duration_seconds || 600,
      text_body: c.text_body || '',
      attachment_url: c.attachment_url || '',
      is_free_preview: Boolean(c.is_free_preview),
      status: c.status || 'published',
    });
  };

  const handleCreate = () => {
    setModalError('');
    setEditingContent({ id: 0 } as any);
    setIsCreating(true);
    setForm({
      title: '',
      description: '',
      content_type: 'video',
      media_url: '',
      media_duration_seconds: 600,
      text_body: '',
      attachment_url: '',
      is_free_preview: false,
      status: 'published',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setSaving(true);
    const url = isCreating ? '/api/admin/contents' : `/api/admin/contents/${editingContent?.id}`;
    const method = isCreating ? 'POST' : 'PUT';

    try {
      await apiFetch(url, {
        method,
        body: JSON.stringify(form),
      });
      setEditingContent(null);
      setFeedback({
        type: 'success',
        message: isCreating ? 'Conteúdo criado no acervo global.' : 'Conteúdo atualizado e sincronizado.',
      });
      await loadContents();
    } catch (err: any) {
      setModalError(err?.message || 'Erro ao salvar conteúdo.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    try {
      await apiFetch(`/api/admin/contents/${confirmDeleteId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', message: 'Conteúdo removido do acervo.' });
      await loadContents();
    } catch (err: any) {
      setConfirmDeleteId(null);
      setFeedback({ type: 'error', message: err?.message || 'Erro ao excluir conteúdo.' });
    }
  };

  const filteredContents = contents.filter(c => {
    if (selectedType !== 'all' && c.content_type !== selectedType) return false;
    if (search) {
      const term = search.toLowerCase();
      return c.title.toLowerCase().includes(term) || (c.description && c.description.toLowerCase().includes(term));
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-6 sm:p-8 rounded-[36px] border border-slate-200/90 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1">
          <span className="text-[10px] font-bold text-brand-secondary uppercase tracking-widest font-display">
            Repositório Central Reutilizável
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display">
            Biblioteca Global de Conteúdos
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Acervo atômico de vídeos, áudios, meditações e práticas que podem ser vinculados a múltiplos módulos e experiências.
          </p>
        </div>

        <button
          onClick={handleCreate}
          className="px-6 py-3.5 bg-brand-primary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 font-display whitespace-nowrap shrink-0"
        >
          <Plus size={16} /> Novo Conteúdo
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

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-[28px] border border-slate-200/80">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por título ou descrição..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-11 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:border-brand-primary"
          />
        </div>

        <select
          value={selectedType}
          onChange={e => setSelectedType(e.target.value)}
          className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none font-display"
        >
          <option value="all">Todos os Tipos</option>
          {Object.keys(typeLabels).map(k => (
            <option key={k} value={k}>
              {typeLabels[k]}
            </option>
          ))}
        </select>
      </div>

      {/* Content Cards */}
      {loading ? (
        <div className="p-12 text-center bg-white rounded-[32px] border border-slate-200">
          <div className="w-10 h-10 border-4 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
        </div>
      ) : filteredContents.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredContents.map(c => {
            const Icon = typeIcons[c.content_type] || Video;
            const durationMin = c.media_duration_seconds ? Math.round(c.media_duration_seconds / 60) : null;
            const usageCount = c.used_in?.length || 0;

            return (
              <div
                key={c.id}
                className="bg-white rounded-[28px] border border-slate-200/90 shadow-sm hover:shadow-md transition-all p-5 flex flex-col justify-between group"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full border ${
                        typeColors[c.content_type] || 'bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Icon size={12} className="inline mr-1" />
                      {typeLabels[c.content_type] || c.content_type}
                    </span>
                    {c.is_free_preview && (
                      <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Degustação
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-slate-900 font-display line-clamp-2">{c.title}</h3>

                  {c.description && <p className="text-xs text-slate-500 line-clamp-2 font-medium">{c.description}</p>}

                  {/* Usage in experiences */}
                  <div className="pt-2 border-t border-slate-100 text-[11px] font-medium text-slate-500 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-slate-700 font-display tabular-nums">
                      <Layers size={13} className="text-brand-secondary" />
                      <span>{usageCount > 0 ? `Vinculado a ${usageCount} experiência(s)` : 'Não vinculado'}</span>
                    </div>
                    {c.used_in && c.used_in.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {c.used_in.map((u, i) => (
                          <span
                            key={i}
                            className="text-[9px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md truncate max-w-full"
                          >
                            {u.experience_title} ({u.module_title})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="pt-4 mt-3 border-t border-slate-100 flex items-center justify-between">
                  {durationMin ? (
                    <span className="text-xs text-slate-400 font-medium flex items-center gap-1 tabular-nums">
                      <Clock size={12} /> {durationMin} min
                    </span>
                  ) : null}

                  <div className="flex items-center gap-1 ml-auto">
                    <button
                      onClick={() => handleEdit(c)}
                      className="p-2 text-slate-400 hover:text-brand-secondary hover:bg-slate-50 rounded-xl transition-all"
                      title="Editar Conteúdo"
                    >
                      <Edit size={16} />
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(c.id)}
                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                      title="Excluir Conteúdo"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-16 text-center bg-white rounded-[32px] border border-slate-200 space-y-3">
          <BookOpen size={32} className="mx-auto text-slate-300" />
          <h3 className="text-lg font-bold text-slate-900 font-display">Nenhum conteúdo no acervo</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Crie novos conteúdos atômicos para reutilizá-los em qualquer jornada ou módulo.
          </p>
        </div>
      )}

      {/* Confirm Delete Modal */}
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
                <h4 className="font-bold text-slate-900 font-display text-lg">Remover Conteúdo do Acervo</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Tem certeza que deseja excluir este conteúdo? Ele será desvinculado de todos os módulos e experiências.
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
                  Excluir Conteúdo
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal: Create / Edit Global Content */}
      <AnimatePresence>
        {editingContent && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 font-display">
                    {isCreating ? 'Novo Conteúdo no Acervo Global' : 'Editar Conteúdo Global'}
                  </h3>
                  <p className="text-xs text-slate-500">Alterações são sincronizadas em todas as experiências vinculadas.</p>
                </div>
                <button onClick={() => setEditingContent(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-6 space-y-4">
                {modalError && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle size={15} />
                    <span>{modalError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Tipo do Conteúdo
                  </label>
                  <select
                    value={form.content_type}
                    onChange={e => setForm({ ...form, content_type: e.target.value as ContentType })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                  >
                    {Object.keys(typeLabels).map(k => (
                      <option key={k} value={k}>
                        {typeLabels[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Título do Conteúdo
                  </label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={e => setForm({ ...form, title: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                  />
                </div>

                {(form.content_type === 'video' ||
                  form.content_type === 'audio' ||
                  form.content_type === 'meditation' ||
                  form.content_type === 'replay' ||
                  form.content_type === 'live') && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        URL da Mídia (Vídeo / Áudio / Live)
                      </label>
                      <input
                        type="text"
                        value={form.media_url}
                        onChange={e => setForm({ ...form, media_url: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Duração (Minutos)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={Math.round((form.media_duration_seconds || 600) / 60)}
                        onChange={e => setForm({ ...form, media_duration_seconds: (Number(e.target.value) || 10) * 60 })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {form.content_type === 'pdf' && (
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      URL do Arquivo PDF
                    </label>
                    <input
                      type="text"
                      value={form.attachment_url}
                      onChange={e => setForm({ ...form, attachment_url: e.target.value })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Instruções & Conteúdo Textual (Markdown)
                  </label>
                  <textarea
                    rows={4}
                    value={form.text_body}
                    onChange={e => setForm({ ...form, text_body: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm resize-none"
                  />
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="checkbox"
                    id="lib_is_free"
                    checked={form.is_free_preview}
                    onChange={e => setForm({ ...form, is_free_preview: e.target.checked })}
                    className="w-4 h-4 rounded text-brand-primary focus:ring-brand-primary"
                  />
                  <label htmlFor="lib_is_free" className="text-xs font-bold text-slate-700 font-display cursor-pointer">
                    Liberar como Degustação Gratuita
                  </label>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingContent(null)}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-500 hover:bg-slate-100 font-display"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Save size={14} /> {saving ? 'Salvando...' : 'Salvar no Acervo'}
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
