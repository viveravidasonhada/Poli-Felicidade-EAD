import React, { useState, useEffect } from 'react';
import { 
  ArrowLeft, 
  Plus, 
  Edit, 
  Trash2, 
  Eye, 
  Sparkles, 
  CheckCircle2, 
  Clock, 
  Video, 
  Headphones, 
  BookOpen, 
  FileText, 
  Radio, 
  RotateCcw, 
  HelpCircle, 
  MessageCircle, 
  ChevronUp, 
  ChevronDown, 
  GripVertical, 
  Link as LinkIcon, 
  Library, 
  Save, 
  X, 
  Layers, 
  AlertCircle,
  ExternalLink,
  ChevronRight,
  Tag
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Experience, ExperienceModule, Content, ContentType } from '../../types/ecosystem';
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

const formatTypeLabel: Record<string, string> = {
  course: 'Curso',
  journey: 'Jornada',
  immersion: 'Imersão',
  mentorship: 'Mentoria',
  retreat: 'Retiro',
  training: 'Treinamento',
  program: 'Programa',
  library: 'Biblioteca / Acervo',
};

interface ExperienceBuilderProps {
  experienceId: number;
  onBack: () => void;
  onPreview: (experienceId: number) => void;
  onOpenCommercial?: (experienceId: number) => void;
}

export default function ExperienceBuilder({ experienceId, onBack, onPreview, onOpenCommercial }: ExperienceBuilderProps) {
  const [experience, setExperience] = useState<Experience | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<{
    type: 'module' | 'detach';
    moduleId: number;
    contentId?: number;
    title: string;
  } | null>(null);

  // Module Modal
  const [isModuleModalOpen, setIsModuleModalOpen] = useState(false);
  const [editingModule, setEditingModule] = useState<ExperienceModule | null>(null);
  const [moduleForm, setModuleForm] = useState({ title: '', description: '', drip_days: 0, status: 'published' });

  // Add Content Modal (Create New vs Pick from Global Library)
  const [targetModuleId, setTargetModuleId] = useState<number | null>(null);
  const [addContentTab, setAddContentTab] = useState<'create' | 'library'>('create');
  const [isAddContentModalOpen, setIsAddContentModalOpen] = useState(false);

  // Global Library State for Reuse
  const [globalContents, setGlobalContents] = useState<Content[]>([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryTypeFilter, setLibraryTypeFilter] = useState('all');

  // Content Form (Create / Edit)
  const [editingLesson, setEditingLesson] = useState<any | null>(null);
  const [isEditLessonModalOpen, setIsEditLessonModalOpen] = useState(false);
  const [lessonForm, setLessonForm] = useState({
    title: '',
    description: '',
    content_type: 'video' as ContentType,
    media_url: '',
    video_url: '',
    media_duration_seconds: 600,
    text_body: '',
    content: '',
    attachment_url: '',
    is_free_preview: false,
    status: 'published',
  });

  const loadExperienceData = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<Experience>(`/api/admin/experiences/${experienceId}`);
      setExperience(data);
    } catch (err: any) {
      setError(err?.message || 'Não foi possível carregar a experiência.');
    } finally {
      setLoading(false);
    }
  };

  const loadGlobalLibrary = async () => {
    try {
      const data = await apiFetch<Content[]>('/api/admin/contents');
      setGlobalContents(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('Erro ao carregar biblioteca de conteúdos:', err);
    }
  };

  useEffect(() => {
    loadExperienceData();
    loadGlobalLibrary();
  }, [experienceId]);

  const showFeedback = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 3500);
  };

  const showError = (msg: string) => {
    setError(msg);
    setTimeout(() => setError(''), 4500);
  };

  // Status Toggle (draft <-> published)
  const handleToggleStatus = async () => {
    if (!experience) return;
    const newStatus = experience.status === 'published' ? 'draft' : 'published';
    try {
      await apiFetch(`/api/admin/experiences/${experience.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      setExperience(prev => (prev ? { ...prev, status: newStatus } : null));
      showFeedback(`Experiência ${newStatus === 'published' ? 'publicada com sucesso' : 'despublicada (modo rascunho)'}!`);
    } catch (err: any) {
      showError(err?.message || 'Erro ao alterar status da experiência.');
    }
  };

  // Module Management
  const handleOpenCreateModule = () => {
    setEditingModule(null);
    setModuleForm({
      title: `Módulo 0${(experience?.modules?.length || 0) + 1}`,
      description: '',
      drip_days: 0,
      status: 'published',
    });
    setIsModuleModalOpen(true);
  };

  const handleOpenEditModule = (mod: ExperienceModule) => {
    setEditingModule(mod);
    setModuleForm({
      title: mod.title,
      description: mod.description || '',
      drip_days: mod.drip_days || 0,
      status: mod.status || 'published',
    });
    setIsModuleModalOpen(true);
  };

  const handleSaveModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!experience) return;

    try {
      if (editingModule) {
        await apiFetch(`/api/admin/modules/${editingModule.id}`, {
          method: 'PUT',
          body: JSON.stringify(moduleForm),
        });
        showFeedback('Módulo atualizado com sucesso!');
      } else {
        await apiFetch('/api/admin/modules', {
          method: 'POST',
          body: JSON.stringify({
            experience_id: experience.id,
            ...moduleForm,
          }),
        });
        showFeedback('Módulo criado com sucesso!');
      }
      await loadExperienceData();
      setIsModuleModalOpen(false);
    } catch (err: any) {
      showError(err?.message || 'Erro ao salvar módulo.');
    }
  };

  const handleDeleteModule = (moduleId: number) => {
    setConfirmDialog({
      type: 'module',
      moduleId,
      title: 'Excluir módulo e desvincular seus conteúdos?',
    });
  };

  const executeConfirmDialog = async () => {
    if (!confirmDialog) return;
    try {
      if (confirmDialog.type === 'module') {
        await apiFetch(`/api/admin/modules/${confirmDialog.moduleId}`, { method: 'DELETE' });
        showFeedback('Módulo excluído com sucesso!');
      } else if (confirmDialog.type === 'detach' && confirmDialog.contentId) {
        await apiFetch(`/api/admin/modules/${confirmDialog.moduleId}/contents/${confirmDialog.contentId}`, {
          method: 'DELETE',
        });
        showFeedback('Aula desvinculada do módulo!');
      }
      setConfirmDialog(null);
      await loadExperienceData();
    } catch (err: any) {
      setConfirmDialog(null);
      showError(err?.message || 'Erro ao executar ação.');
    }
  };

  // Reorder Modules
  const handleMoveModule = async (index: number, direction: 'up' | 'down') => {
    if (!experience?.modules) return;
    const newModules = [...experience.modules];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newModules.length) return;

    const temp = newModules[index];
    newModules[index] = newModules[targetIndex];
    newModules[targetIndex] = temp;

    const moduleIds = newModules.map(m => m.id);
    setExperience({ ...experience, modules: newModules });

    try {
      await apiFetch(`/api/admin/experiences/${experience.id}/reorder-modules`, {
        method: 'PUT',
        body: JSON.stringify({ moduleIds }),
      });
    } catch (err: any) {
      showError(err?.message || 'Erro ao salvar nova ordem dos módulos.');
      loadExperienceData();
    }
  };

  // Open Add Content Dialog for a specific module
  const handleOpenAddContent = (moduleId: number) => {
    setTargetModuleId(moduleId);
    setAddContentTab('create');
    setLessonForm({
      title: '',
      description: '',
      content_type: 'video',
      media_url: '',
      video_url: '',
      media_duration_seconds: 600,
      text_body: '',
      content: '',
      attachment_url: '',
      is_free_preview: false,
      status: 'published',
    });
    setIsAddContentModalOpen(true);
  };

  // Create and attach new content
  const handleCreateContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetModuleId) return;

    try {
      await apiFetch(`/api/admin/modules/${targetModuleId}/contents`, {
        method: 'POST',
        body: JSON.stringify(lessonForm),
      });
      showFeedback('Conteúdo criado e vinculado ao módulo!');
      await loadExperienceData();
      await loadGlobalLibrary();
      setIsAddContentModalOpen(false);
    } catch (err: any) {
      showError(err?.message || 'Erro ao criar conteúdo.');
    }
  };

  // Attach existing content from global library (Reuse)
  const handleAttachExistingContent = async (contentId: number) => {
    if (!targetModuleId) return;

    try {
      await apiFetch(`/api/admin/modules/${targetModuleId}/attach-content`, {
        method: 'POST',
        body: JSON.stringify({ content_id: contentId }),
      });
      showFeedback('Conteúdo reutilizado e vinculado ao módulo!');
      await loadExperienceData();
      await loadGlobalLibrary();
      setIsAddContentModalOpen(false);
    } catch (err: any) {
      showError(err?.message || 'Erro ao vincular conteúdo.');
    }
  };

  // Detach content from module
  const handleDetachContent = (moduleId: number, contentId: number) => {
    setConfirmDialog({
      type: 'detach',
      moduleId,
      contentId,
      title: 'Desvincular aula deste módulo? (O conteúdo continuará salvo no acervo global)',
    });
  };

  // Move content within module
  const handleMoveLesson = async (moduleId: number, lessonIndex: number, direction: 'up' | 'down') => {
    if (!experience?.modules) return;
    const mod = experience.modules.find(m => m.id === moduleId);
    if (!mod || !mod.lessons) return;

    const newLessons = [...mod.lessons];
    const targetIdx = direction === 'up' ? lessonIndex - 1 : lessonIndex + 1;
    if (targetIdx < 0 || targetIdx >= newLessons.length) return;

    const temp = newLessons[lessonIndex];
    newLessons[lessonIndex] = newLessons[targetIdx];
    newLessons[targetIdx] = temp;

    const contentIds = newLessons.map(l => l.id);

    const updatedModules = experience.modules.map(m => (m.id === moduleId ? { ...m, lessons: newLessons } : m));
    setExperience({ ...experience, modules: updatedModules });

    try {
      await apiFetch(`/api/admin/modules/${moduleId}/reorder-contents`, {
        method: 'PUT',
        body: JSON.stringify({ contentIds }),
      });
    } catch (err: any) {
      showError(err?.message || 'Erro ao reordenar aulas.');
      loadExperienceData();
    }
  };

  // Open Edit Lesson Modal
  const handleOpenEditLesson = (lesson: any) => {
    setEditingLesson(lesson);
    setLessonForm({
      title: lesson.title,
      description: lesson.description || '',
      content_type: lesson.content_type || 'video',
      media_url: lesson.media_url || lesson.video_url || '',
      video_url: lesson.video_url || lesson.media_url || '',
      media_duration_seconds: lesson.media_duration_seconds || 600,
      text_body: lesson.text_body || lesson.content || '',
      content: lesson.content || lesson.text_body || '',
      attachment_url: lesson.attachment_url || '',
      is_free_preview: Boolean(lesson.is_free_preview),
      status: lesson.status || 'published',
    });
    setIsEditLessonModalOpen(true);
  };

  const handleSaveLessonEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLesson) return;

    try {
      await apiFetch(`/api/admin/lessons/${editingLesson.id}`, {
        method: 'PUT',
        body: JSON.stringify(lessonForm),
      });
      showFeedback('Conteúdo atualizado e sincronizado em todo o ecossistema!');
      await loadExperienceData();
      await loadGlobalLibrary();
      setIsEditLessonModalOpen(false);
    } catch (err: any) {
      showError(err?.message || 'Erro ao atualizar conteúdo.');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="w-12 h-12 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!experience) {
    return (
      <div className="p-8 text-center bg-white rounded-[32px] border border-slate-200">
        <p className="text-slate-600 font-bold">Experiência não encontrada.</p>
        <button onClick={onBack} className="mt-4 px-5 py-2.5 bg-brand-primary text-white rounded-xl text-xs font-bold">
          Voltar às Experiências
        </button>
      </div>
    );
  }

  const totalLessons = experience.modules?.reduce((sum, m) => sum + (m.lessons?.length || 0), 0) || 0;
  const freePreviewsCount = experience.modules?.reduce((sum, m) => sum + (m.lessons?.filter((l: any) => l.is_free_preview)?.length || 0), 0) || 0;
  const totalDurationSeconds = experience.modules?.reduce((sum, m) => sum + (m.lessons?.reduce((s: number, l: any) => s + (l.media_duration_seconds || 0), 0) || 0), 0) || 0;
  const totalMinutes = Math.round(totalDurationSeconds / 60);

  // Filter global library items for reuse tab
  const filteredLibrary = globalContents.filter(c => {
    if (libraryTypeFilter !== 'all' && c.content_type !== libraryTypeFilter) return false;
    if (librarySearch) {
      const term = librarySearch.toLowerCase();
      return c.title.toLowerCase().includes(term) || (c.description && c.description.toLowerCase().includes(term));
    }
    return true;
  });

  return (
    <div className="space-y-6 pb-20">
      {/* Toast Feedback */}
      <AnimatePresence>
        {successMsg && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 right-6 z-50 bg-emerald-700 text-white px-6 py-3.5 rounded-2xl shadow-xl font-bold text-xs flex items-center gap-2.5 font-display border border-emerald-500/30"
          >
            <CheckCircle2 size={18} />
            <span>{successMsg}</span>
          </motion.div>
        )}
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 right-6 z-50 bg-rose-700 text-white px-6 py-3.5 rounded-2xl shadow-xl font-bold text-xs flex items-center gap-2.5 font-display border border-rose-500/30"
          >
            <AlertCircle size={18} />
            <span>{error}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Inline Confirmation Modal */}
      <AnimatePresence>
        {confirmDialog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-5"
            >
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 font-display text-lg">Confirmar Ação</h4>
                <p className="text-xs text-slate-600 leading-relaxed">{confirmDialog.title}</p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDialog(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={executeConfirmDialog}
                  className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold hover:bg-rose-700"
                >
                  Confirmar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Top Header Card */}
      <header className="bg-white p-6 sm:p-8 rounded-[36px] border border-slate-200/90 shadow-sm space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <button
              onClick={onBack}
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-brand-secondary transition-colors font-display uppercase tracking-wider"
            >
              <ArrowLeft size={16} /> Voltar para Lista de Experiências
            </button>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-widest px-3 py-1 bg-rose-50 text-brand-secondary rounded-full border border-rose-100 font-display">
                {formatTypeLabel[experience.type] || experience.type}
              </span>
              <span className={`text-[10px] font-bold uppercase tracking-widest px-3 py-1 rounded-full border ${
                experience.status === 'published'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}>
                {experience.status === 'published' ? '● Publicada' : '○ Rascunho Pedagógico'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display tracking-tight">
              {experience.title}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-3xl font-medium">
              {experience.description || 'Estruture os módulos, organize a jornada pedagógica e configure conteúdos reutilizáveis.'}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {onOpenCommercial && (
              <button
                onClick={() => onOpenCommercial(experience.id)}
                className="px-4 py-3 bg-brand-primary/10 hover:bg-brand-primary/15 text-brand-secondary border border-brand-primary/25 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all font-display"
              >
                <Tag size={15} className="text-brand-primary" /> Comercialização & Preço
              </button>
            )}

            <button
              onClick={() => onPreview(experience.id)}
              className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all font-display"
            >
              <Eye size={16} /> Pré-visualizar no Player
            </button>

            <button
              onClick={handleToggleStatus}
              className={`px-6 py-3 rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm font-display ${
                experience.status === 'published'
                  ? 'bg-amber-100 text-amber-900 hover:bg-amber-200 border border-amber-300'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-600/20'
              }`}
            >
              {experience.status === 'published' ? 'Despublicar Experiência' : 'Publicar Experiência'}
            </button>
          </div>
        </div>

        {/* Metrics Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-display">Módulos</span>
            <span className="text-xl font-bold text-slate-800 font-display">{experience.modules?.length || 0}</span>
          </div>
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-display">Conteúdos & Aulas</span>
            <span className="text-xl font-bold text-slate-800 font-display">{totalLessons}</span>
          </div>
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-display">Duração Estimada</span>
            <span className="text-xl font-bold text-slate-800 font-display">{totalMinutes} min</span>
          </div>
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-display">Degustação Livre</span>
            <span className="text-xl font-bold text-brand-primary font-display">{freePreviewsCount} aulas</span>
          </div>
        </div>
      </header>

      {/* Structure Header & Add Module Trigger */}
      <div className="flex items-center justify-between px-2">
        <div className="flex items-center gap-2">
          <Layers size={20} className="text-brand-secondary" />
          <h2 className="text-xl font-bold text-slate-900 font-display">Estrutura Curricular da Experiência</h2>
        </div>
        <button
          onClick={handleOpenCreateModule}
          className="px-5 py-2.5 bg-brand-secondary text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 hover:bg-brand-secondary/90 transition-all shadow-md shadow-brand-secondary/15 font-display"
        >
          <Plus size={16} /> Adicionar Módulo
        </button>
      </div>

      {/* Modules List Tree (Visual Hierarchy) */}
      <div className="space-y-6">
        {experience.modules && experience.modules.length > 0 ? (
          experience.modules.map((mod, modIdx) => (
            <div
              key={mod.id}
              className="bg-white rounded-[32px] border border-slate-200/90 shadow-sm overflow-hidden transition-all"
            >
              {/* Module Header Bar */}
              <div className="p-5 sm:p-6 bg-slate-50/80 border-b border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-brand-primary/10 text-brand-primary font-bold text-sm flex items-center justify-center font-display border border-brand-primary/20 shrink-0">
                    {String(modIdx + 1).padStart(2, '0')}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 font-display">
                        {mod.title}
                      </h3>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700">
                        {mod.lessons?.length || 0} aulas
                      </span>
                    </div>
                    {mod.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{mod.description}</p>
                    )}
                  </div>
                </div>

                {/* Module Action Buttons */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  {/* Reorder Up/Down */}
                  <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <button
                      onClick={() => handleMoveModule(modIdx, 'up')}
                      disabled={modIdx === 0}
                      className="p-2 text-slate-500 hover:text-brand-secondary disabled:opacity-30 disabled:hover:text-slate-500 transition-colors"
                      title="Mover módulo para cima"
                    >
                      <ChevronUp size={16} />
                    </button>
                    <div className="w-px h-4 bg-slate-200" />
                    <button
                      onClick={() => handleMoveModule(modIdx, 'down')}
                      disabled={modIdx === (experience.modules?.length || 0) - 1}
                      className="p-2 text-slate-500 hover:text-brand-secondary disabled:opacity-30 disabled:hover:text-slate-500 transition-colors"
                      title="Mover módulo para baixo"
                    >
                      <ChevronDown size={16} />
                    </button>
                  </div>

                  <button
                    onClick={() => handleOpenAddContent(mod.id)}
                    className="px-3.5 py-2 bg-brand-primary text-white rounded-xl font-bold text-xs flex items-center gap-1.5 hover:bg-brand-primary/90 transition-all font-display shadow-xs"
                  >
                    <Plus size={14} /> Adicionar Conteúdo
                  </button>

                  <button
                    onClick={() => handleOpenEditModule(mod)}
                    className="p-2 text-slate-500 hover:text-brand-secondary hover:bg-white rounded-xl transition-all border border-transparent hover:border-slate-200"
                    title="Editar Módulo"
                  >
                    <Edit size={16} />
                  </button>

                  <button
                    onClick={() => handleDeleteModule(mod.id)}
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                    title="Excluir Módulo"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              {/* Module Content / Lessons List */}
              <div className="p-4 sm:p-6 space-y-3">
                {mod.lessons && mod.lessons.length > 0 ? (
                  mod.lessons.map((lesson: any, lessonIdx: number) => {
                    const Icon = typeIcons[lesson.content_type] || Video;
                    const durationMin = lesson.media_duration_seconds ? Math.round(lesson.media_duration_seconds / 60) : null;

                    return (
                      <div
                        key={lesson.id}
                        className="bg-white border border-slate-200/80 hover:border-brand-primary/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all shadow-xs group"
                      >
                        <div className="flex items-center gap-3.5">
                          <span className="text-xs font-bold text-slate-400 font-display w-6 text-center">
                            #{lessonIdx + 1}
                          </span>
                          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${typeColors[lesson.content_type] || 'bg-slate-50 text-slate-700'}`}>
                            <Icon size={18} />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-bold text-slate-900 font-display">
                                {lesson.title}
                              </h4>
                              <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${typeColors[lesson.content_type] || 'bg-slate-100'}`}>
                                {typeLabels[lesson.content_type] || lesson.content_type}
                              </span>
                              {lesson.is_free_preview && (
                                <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  Degustação Livre
                                </span>
                              )}
                              {lesson.status === 'draft' && (
                                <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                  Rascunho
                                </span>
                              )}
                            </div>
                            {durationMin && (
                              <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1 mt-0.5">
                                <Clock size={12} /> {durationMin} min
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Lesson Action Buttons */}
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                          {/* Reorder Lesson */}
                          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-lg overflow-hidden">
                            <button
                              onClick={() => handleMoveLesson(mod.id, lessonIdx, 'up')}
                              disabled={lessonIdx === 0}
                              className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 transition-colors"
                              title="Mover aula para cima"
                            >
                              <ChevronUp size={14} />
                            </button>
                            <button
                              onClick={() => handleMoveLesson(mod.id, lessonIdx, 'down')}
                              disabled={lessonIdx === (mod.lessons?.length || 0) - 1}
                              className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 transition-colors"
                              title="Mover aula para baixo"
                            >
                              <ChevronDown size={14} />
                            </button>
                          </div>

                          <button
                            onClick={() => handleOpenEditLesson(lesson)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold font-display flex items-center gap-1 transition-all"
                            title="Editar conteúdo da aula"
                          >
                            <Edit size={13} /> Editar
                          </button>

                          <button
                            onClick={() => handleDetachContent(mod.id, lesson.id)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                            title="Remover este conteúdo do módulo"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-8 text-center bg-slate-50/50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                    <p className="text-xs text-slate-500 font-medium">
                      Nenhum conteúdo adicionado a este módulo ainda.
                    </p>
                    <button
                      onClick={() => handleOpenAddContent(mod.id)}
                      className="px-4 py-2 bg-brand-primary text-white rounded-xl text-xs font-bold font-display inline-flex items-center gap-1.5 shadow-xs"
                    >
                      <Plus size={14} /> Adicionar Primeira Aula
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="p-12 text-center bg-white rounded-[32px] border border-dashed border-slate-300 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-teal-50 text-brand-secondary flex items-center justify-center mx-auto">
              <Layers size={32} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 font-display">Comece a construir a experiência</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto font-medium">
              Crie o primeiro módulo para estruturar a grade de aulas, práticas, meditações e rituais desta jornada.
            </p>
            <button
              onClick={handleOpenCreateModule}
              className="px-6 py-3 bg-brand-secondary text-white rounded-2xl font-bold text-xs uppercase tracking-wider inline-flex items-center gap-2 shadow-md shadow-brand-secondary/20 font-display"
            >
              <Plus size={16} /> Criar Módulo 01
            </button>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: CRIAR / EDITAR MÓDULO                                            */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isModuleModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <h3 className="text-lg font-bold text-slate-900 font-display">
                  {editingModule ? 'Editar Módulo' : 'Novo Módulo Curricular'}
                </h3>
                <button onClick={() => setIsModuleModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveModule} className="p-6 space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Título do Módulo
                  </label>
                  <input
                    type="text"
                    required
                    value={moduleForm.title}
                    onChange={e => setModuleForm({ ...moduleForm, title: e.target.value })}
                    placeholder="Ex: Módulo 01 — Fundamentos da Consciência"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Descrição Pedagógica (Opcional)
                  </label>
                  <textarea
                    rows={3}
                    value={moduleForm.description}
                    onChange={e => setModuleForm({ ...moduleForm, description: e.target.value })}
                    placeholder="Explique os objetivos deste módulo para as alunas..."
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsModuleModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-500 hover:bg-slate-100 font-display"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20"
                  >
                    Salvar Módulo
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 2: ADICIONAR CONTEÚDO (CRIAR NOVO OU REUTILIZAR DA BIBLIOTECA)     */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isAddContentModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 font-display">
                    Adicionar Conteúdo ao Módulo
                  </h3>
                  <p className="text-xs text-slate-500">Escolha entre criar um conteúdo inédito ou reutilizar da Biblioteca Central.</p>
                </div>
                <button onClick={() => setIsAddContentModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              {/* Tabs */}
              <div className="flex bg-slate-100 p-1 mx-6 mt-4 rounded-2xl shrink-0 w-fit">
                <button
                  onClick={() => setAddContentTab('create')}
                  className={`px-5 py-2 rounded-xl text-xs font-bold font-display transition-all ${
                    addContentTab === 'create' ? 'bg-white text-brand-secondary shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Plus size={14} className="inline mr-1" /> Criar Novo Conteúdo
                </button>
                <button
                  onClick={() => setAddContentTab('library')}
                  className={`px-5 py-2 rounded-xl text-xs font-bold font-display transition-all ${
                    addContentTab === 'library' ? 'bg-white text-brand-secondary shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Library size={14} className="inline mr-1" /> Reutilizar da Biblioteca ({globalContents.length})
                </button>
              </div>

              {/* Body */}
              <div className="p-6 flex-1 overflow-y-auto">
                {addContentTab === 'create' ? (
                  <form onSubmit={handleCreateContent} className="space-y-4">
                    {/* Content Type Selector */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Tipo do Conteúdo Pedagógico
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {Object.keys(typeLabels).map(typeKey => {
                          const Icon = typeIcons[typeKey] || Video;
                          const isSelected = lessonForm.content_type === typeKey;
                          return (
                            <button
                              key={typeKey}
                              type="button"
                              onClick={() => setLessonForm({ ...lessonForm, content_type: typeKey as ContentType })}
                              className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all font-display text-xs font-bold ${
                                isSelected
                                  ? 'bg-brand-secondary text-white border-brand-secondary shadow-sm'
                                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              <Icon size={16} className={isSelected ? 'text-white' : 'text-brand-primary'} />
                              <span className="truncate">{typeLabels[typeKey]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Título da Aula / Conteúdo
                      </label>
                      <input
                        type="text"
                        required
                        value={lessonForm.title}
                        onChange={e => setLessonForm({ ...lessonForm, title: e.target.value })}
                        placeholder="Ex: Meditação Guiada: Conexão com o Centro"
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                      />
                    </div>

                    {/* Contextual Fields based on Content Type */}
                    {(lessonForm.content_type === 'video' || lessonForm.content_type === 'replay') && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            URL do Vídeo (YouTube, Vimeo, MP4, HLS)
                          </label>
                          <input
                            type="text"
                            value={lessonForm.media_url}
                            onChange={e => setLessonForm({ ...lessonForm, media_url: e.target.value, video_url: e.target.value })}
                            placeholder="https://www.youtube.com/watch?v=..."
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            Duração (Minutos)
                          </label>
                          <input
                            type="number"
                            value={Math.round((lessonForm.media_duration_seconds || 600) / 60)}
                            onChange={e => setLessonForm({ ...lessonForm, media_duration_seconds: (Number(e.target.value) || 10) * 60 })}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                      </div>
                    )}

                    {(lessonForm.content_type === 'audio' || lessonForm.content_type === 'meditation') && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            URL do Áudio / Frequência (MP3, Streaming)
                          </label>
                          <input
                            type="text"
                            value={lessonForm.media_url}
                            onChange={e => setLessonForm({ ...lessonForm, media_url: e.target.value })}
                            placeholder="https://..."
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            Duração (Minutos)
                          </label>
                          <input
                            type="number"
                            value={Math.round((lessonForm.media_duration_seconds || 600) / 60)}
                            onChange={e => setLessonForm({ ...lessonForm, media_duration_seconds: (Number(e.target.value) || 10) * 60 })}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                      </div>
                    )}

                    {lessonForm.content_type === 'pdf' && (
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                          URL do Arquivo PDF / Caderno Terapêutico
                        </label>
                        <input
                          type="text"
                          value={lessonForm.attachment_url}
                          onChange={e => setLessonForm({ ...lessonForm, attachment_url: e.target.value })}
                          placeholder="https://..."
                          className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                        />
                      </div>
                    )}

                    {lessonForm.content_type === 'live' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            Link da Sala de Transmissão
                          </label>
                          <input
                            type="text"
                            value={lessonForm.media_url}
                            onChange={e => setLessonForm({ ...lessonForm, media_url: e.target.value })}
                            placeholder="https://meet.google.com/... ou Zoom"
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                            Duração Prevista (Minutos)
                          </label>
                          <input
                            type="number"
                            value={Math.round((lessonForm.media_duration_seconds || 3600) / 60)}
                            onChange={e => setLessonForm({ ...lessonForm, media_duration_seconds: (Number(e.target.value) || 60) * 60 })}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Conteúdo Textual & Instruções (Suporta Markdown)
                      </label>
                      <textarea
                        rows={4}
                        value={lessonForm.text_body}
                        onChange={e => setLessonForm({ ...lessonForm, text_body: e.target.value, content: e.target.value })}
                        placeholder="Orientações detalhadas para a aluna praticar ou estudar..."
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm resize-none"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <input
                        type="checkbox"
                        id="new_is_free"
                        checked={lessonForm.is_free_preview}
                        onChange={e => setLessonForm({ ...lessonForm, is_free_preview: e.target.checked })}
                        className="w-4 h-4 rounded text-brand-primary focus:ring-brand-primary"
                      />
                      <label htmlFor="new_is_free" className="text-xs font-bold text-slate-700 font-display cursor-pointer">
                        Liberar como Degustação Gratuita (Permite assistir sem compra ativa)
                      </label>
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setIsAddContentModalOpen(false)}
                        className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-500 hover:bg-slate-100 font-display"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20"
                      >
                        Criar e Vincular Aula
                      </button>
                    </div>
                  </form>
                ) : (
                  /* Library Reuse Tab */
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="text"
                        placeholder="Buscar conteúdo existente na biblioteca..."
                        value={librarySearch}
                        onChange={e => setLibrarySearch(e.target.value)}
                        className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                      />
                      <select
                        value={libraryTypeFilter}
                        onChange={e => setLibraryTypeFilter(e.target.value)}
                        className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                      >
                        <option value="all">Todos os Tipos</option>
                        {Object.keys(typeLabels).map(k => (
                          <option key={k} value={k}>{typeLabels[k]}</option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                      {filteredLibrary.length > 0 ? (
                        filteredLibrary.map(item => {
                          const Icon = typeIcons[item.content_type] || Video;
                          const isAlreadyInModule = experience?.modules
                            ?.find(m => m.id === targetModuleId)
                            ?.lessons?.some((l: any) => l.id === item.id);

                          return (
                            <div
                              key={item.id}
                              className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-4 hover:bg-white hover:border-brand-primary/40 transition-all"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${typeColors[item.content_type] || 'bg-white text-slate-700'}`}>
                                  <Icon size={16} />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900 font-display truncate">{item.title}</div>
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {typeLabels[item.content_type]} • {Math.round(item.media_duration_seconds / 60)} min
                                    {item.used_in && item.used_in.length > 0 && ` • Usado em ${item.used_in.length} lugar(es)`}
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={isAlreadyInModule}
                                onClick={() => handleAttachExistingContent(item.id)}
                                className={`px-4 py-2 rounded-xl text-xs font-bold font-display shrink-0 transition-all ${
                                  isAlreadyInModule
                                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                    : 'bg-brand-secondary text-white hover:bg-brand-secondary/90 shadow-xs'
                                }`}
                              >
                                {isAlreadyInModule ? 'Já Vinculado' : '+ Vincular Aula'}
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-slate-500 text-center py-6">Nenhum conteúdo encontrado na biblioteca com esses filtros.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL 3: EDITAR CONTEÚDO / AULA (CONTEXTUAL)                              */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isEditLessonModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[36px] shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 font-display">
                    Editar Conteúdo: {lessonForm.title || 'Aula'}
                  </h3>
                  <p className="text-xs text-slate-500">Tipo: {typeLabels[lessonForm.content_type] || lessonForm.content_type}</p>
                </div>
                <button onClick={() => setIsEditLessonModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveLessonEdit} className="p-6 space-y-4 flex-1 overflow-y-auto">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Título da Aula
                  </label>
                  <input
                    type="text"
                    required
                    value={lessonForm.title}
                    onChange={e => setLessonForm({ ...lessonForm, title: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm focus:border-brand-primary"
                  />
                </div>

                {/* Contextual Fields */}
                {(lessonForm.content_type === 'video' || lessonForm.content_type === 'replay') && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        URL do Vídeo
                      </label>
                      <input
                        type="text"
                        value={lessonForm.media_url}
                        onChange={e => setLessonForm({ ...lessonForm, media_url: e.target.value, video_url: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Duração (Minutos)
                      </label>
                      <input
                        type="number"
                        value={Math.round((lessonForm.media_duration_seconds || 600) / 60)}
                        onChange={e => setLessonForm({ ...lessonForm, media_duration_seconds: (Number(e.target.value) || 10) * 60 })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                  </div>
                )}

                {(lessonForm.content_type === 'audio' || lessonForm.content_type === 'meditation') && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        URL do Áudio / Streaming
                      </label>
                      <input
                        type="text"
                        value={lessonForm.media_url}
                        onChange={e => setLessonForm({ ...lessonForm, media_url: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                        Duração (Minutos)
                      </label>
                      <input
                        type="number"
                        value={Math.round((lessonForm.media_duration_seconds || 600) / 60)}
                        onChange={e => setLessonForm({ ...lessonForm, media_duration_seconds: (Number(e.target.value) || 10) * 60 })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                      />
                    </div>
                  </div>
                )}

                {lessonForm.content_type === 'pdf' && (
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                      URL do PDF
                    </label>
                    <input
                      type="text"
                      value={lessonForm.attachment_url}
                      onChange={e => setLessonForm({ ...lessonForm, attachment_url: e.target.value })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 font-display">
                    Instruções & Conteúdo Textual (Markdown)
                  </label>
                  <textarea
                    rows={5}
                    value={lessonForm.text_body}
                    onChange={e => setLessonForm({ ...lessonForm, text_body: e.target.value, content: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-sm resize-none"
                  />
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="checkbox"
                    id="edit_is_free"
                    checked={lessonForm.is_free_preview}
                    onChange={e => setLessonForm({ ...lessonForm, is_free_preview: e.target.checked })}
                    className="w-4 h-4 rounded text-brand-primary focus:ring-brand-primary"
                  />
                  <label htmlFor="edit_is_free" className="text-xs font-bold text-slate-700 font-display cursor-pointer">
                    Degustação Gratuita (Acesso livre sem compra)
                  </label>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsEditLessonModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-500 hover:bg-slate-100 font-display"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-brand-primary text-white rounded-xl font-bold text-xs font-display shadow-md shadow-brand-primary/20 flex items-center gap-1.5"
                  >
                    <Save size={14} /> Salvar Alterações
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
