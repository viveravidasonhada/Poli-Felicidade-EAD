import { useState, useEffect } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  CheckCircle2,
  FileText,
  Video,
  Download,
  MessageSquare,
  Headphones,
  Sparkles,
  Award,
  AlertCircle,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { User } from '../App';
import AudioPlayer from '../components/AudioPlayer';
import PracticeViewer from '../components/PracticeViewer';
import CertificateModal from '../components/CertificateModal';
import { apiFetch } from '../lib/api';

interface Lesson {
  id: number;
  module_id: number;
  title: string;
  content: string;
  content_type?: string;
  video_url?: string;
  media_url?: string;
  attachment_url?: string;
  is_free_preview?: boolean;
  is_locked?: boolean;
  order_index: number;
}

interface Module {
  id: number;
  title: string;
  order_index: number;
}

interface ExperienceData {
  id: number;
  title: string;
  description?: string;
  type?: string;
  has_access?: boolean;
  access_reason?: string;
  is_admin_preview?: boolean;
  modules: Module[];
  lessons: Lesson[];
}

export default function CoursePlayer({ user }: { user: User | null }) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const initialLessonId = searchParams.get('lessonId');

  const [experience, setExperience] = useState<ExperienceData | null>(null);
  const [activeLesson, setActiveLesson] = useState<Lesson | null>(null);
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<any[]>([]);
  const [newQuestion, setNewQuestion] = useState('');
  const [completedLessons, setCompletedLessons] = useState<number[]>([]);
  const [showCertificateModal, setShowCertificateModal] = useState(false);
  const [certificateCode, setCertificateCode] = useState('');
  const [xpAwardedPopup, setXpAwardedPopup] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'content' | 'qa' | 'notes'>('qa');

  useEffect(() => {
    fetchExperienceData();
  }, [id]);

  const fetchExperienceData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await apiFetch<ExperienceData>(`/api/experiences/${id}`);
      if (data && data.lessons) {
        setExperience(data);

        if (initialLessonId) {
          const target = data.lessons.find((l: Lesson) => l.id === Number(initialLessonId));
          setActiveLesson(target || data.lessons[0] || null);
        } else {
          setActiveLesson(data.lessons[0] || null);
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao carregar experiência.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeLesson) {
      apiFetch<any[]>(`/api/lessons/${activeLesson.id}/questions`)
        .then((data) => setQuestions(Array.isArray(data) ? data : []))
        .catch(() => setQuestions([]));
    }
  }, [activeLesson]);

  useEffect(() => {
    if (user) {
      apiFetch<number[]>(`/api/me/progress`)
        .then((data) => setCompletedLessons(Array.isArray(data) ? data : []))
        .catch(() => setCompletedLessons([]));
    }
  }, [user]);

  const handlePostQuestion = async () => {
    if (!newQuestion.trim() || !activeLesson || !user) return;
    setErrorMsg('');
    try {
      const data = await apiFetch<any>('/api/questions', {
        method: 'POST',
        body: JSON.stringify({
          lesson_id: activeLesson.id,
          content: newQuestion,
        }),
      });
      setQuestions([...questions, { ...data, user: { name: user.name } }]);
      setNewQuestion('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível enviar sua pergunta.');
    }
  };

  const handleCompleteLesson = async () => {
    if (!activeLesson || !user) return;
    if (completedLessons.includes(activeLesson.id)) return;

    const isPreview = experience?.is_admin_preview || user.role === 'admin' || user.role === 'teacher';

    try {
      await apiFetch('/api/progress', {
        method: 'POST',
        body: JSON.stringify({
          lesson_id: activeLesson.id,
          experience_id: experience?.id,
        }),
      });

      const nextCompleted = [...completedLessons, activeLesson.id];
      setCompletedLessons(nextCompleted);

      if (!isPreview) {
        setXpAwardedPopup(true);
        setTimeout(() => setXpAwardedPopup(false), 3000);

        const allLessonIds = experience?.lessons.map((l) => l.id) || [];
        const isAllDone = allLessonIds.length > 0 && allLessonIds.every((lid) => nextCompleted.includes(lid));

        if (isAllDone && experience) {
          generateCertificate(experience.id);
          return;
        }
      }

      const currentIndex = experience?.lessons.findIndex((l) => l.id === activeLesson.id) ?? -1;
      if (currentIndex >= 0 && currentIndex < (experience?.lessons.length || 0) - 1) {
        setTimeout(() => {
          if (experience) {
            setActiveLesson(experience.lessons[currentIndex + 1]);
          }
        }, 1200);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao registrar progresso.');
    }
  };

  const generateCertificate = async (experienceId: number) => {
    try {
      const data = await apiFetch<any>('/api/certificates/generate', {
        method: 'POST',
        body: JSON.stringify({ experienceId }),
      });
      setCertificateCode(data.certificate_code);
      setShowCertificateModal(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao gerar certificado.');
    }
  };

  const getEmbedUrl = (url?: string) => {
    if (!url) return null;
    const ytMatch = url.match(/(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}`;
    const vimeoMatch = url.match(/(?:https?:\/\/)?(?:www\.)?(?:vimeo\.com\/)([0-9]+)/);
    if (vimeoMatch) return `https://player.vimeo.com/video/${vimeoMatch[1]}`;
    return url;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-12 h-12 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!experience) {
    return (
      <div className="p-12 text-center bg-white rounded-[36px] border border-slate-200 space-y-3">
        <h2 className="text-xl font-bold text-slate-900 font-display">Experiência não encontrada</h2>
        {errorMsg && <p className="text-xs text-rose-600">{errorMsg}</p>}
        <Link to="/vitrine" className="mt-4 inline-block px-6 py-2.5 bg-brand-primary text-white rounded-xl text-xs font-bold">
          Voltar ao Catálogo
        </Link>
      </div>
    );
  }

  const isCompleted = activeLesson ? completedLessons.includes(activeLesson.id) : false;
  const totalLessonsCount = experience.lessons.length;
  const completedCount = completedLessons.filter((lid) => experience.lessons.some((l) => l.id === lid)).length;
  const progressPercent = totalLessonsCount > 0 ? Math.round((completedCount / totalLessonsCount) * 100) : 0;
  const allCompleted = totalLessonsCount > 0 && progressPercent === 100;

  return (
    <div className="space-y-6 pb-20">
      {/* XP Awarded Floating Notification */}
      <AnimatePresence>
        {xpAwardedPopup && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: -20 }}
            className="fixed top-8 right-8 z-50 bg-gradient-to-r from-amber-500 to-amber-600 text-white px-6 py-3.5 rounded-2xl shadow-2xl font-bold text-sm flex items-center gap-2 border border-amber-300/40"
          >
            <Sparkles size={20} className="text-amber-200" />
            <span>+50 XP Conquistados! Parabéns pela dedicação!</span>
          </motion.div>
        )}
      </AnimatePresence>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Top Breadcrumb & Return */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Link
          to={user?.role === 'admin' || user?.role === 'teacher' ? '/manage' : '/'}
          className="inline-flex items-center gap-2 text-slate-500 hover:text-brand-secondary font-bold text-xs uppercase tracking-wider transition-colors font-display"
        >
          <ChevronLeft size={16} />{' '}
          {user?.role === 'admin' || user?.role === 'teacher' ? 'Voltar ao Painel de Gestão' : 'Voltar para Minhas Jornadas'}
        </Link>

        {experience.is_admin_preview && (
          <div className="px-3 py-1 bg-amber-100/80 text-amber-900 border border-amber-300/60 rounded-full text-[11px] font-bold font-display flex items-center gap-1.5 self-start sm:self-auto">
            <Sparkles size={12} className="text-amber-700" />
            <span>Visualização em Modo de Gestão ({user?.role === 'admin' ? 'Administrador' : 'Professor'})</span>
          </div>
        )}

        {allCompleted && (
          <button
            onClick={() => generateCertificate(experience.id)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-50 text-amber-700 font-bold text-xs border border-amber-200 hover:bg-amber-100 transition-all font-display"
          >
            <Award size={16} />
            Ver Meu Certificado
          </button>
        )}
      </div>

      {/* Main Learning Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          {activeLesson ? (
            <>
              {activeLesson.is_free_preview && !experience.has_access && (
                <div className="p-4 bg-teal-50 border border-teal-200 rounded-3xl flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 text-teal-900 text-xs font-semibold">
                    <Sparkles size={18} className="text-brand-secondary shrink-0" />
                    <span>
                      Você está assistindo à <strong>Degustação Gratuita</strong> desta experiência.
                    </span>
                  </div>
                  <Link
                    to={`/checkout/experience/${experience.id}`}
                    className="px-4 py-2 bg-brand-primary text-white text-xs font-bold rounded-xl hover:bg-brand-primary/90 transition-all font-display shrink-0 shadow-sm"
                  >
                    Liberar Jornada Completa
                  </Link>
                </div>
              )}

              {activeLesson.content_type === 'meditation' || activeLesson.content_type === 'audio' ? (
                <AudioPlayer
                  title={activeLesson.title}
                  audioUrl={activeLesson.media_url || undefined}
                  durationSeconds={600}
                  onCompleted={handleCompleteLesson}
                />
              ) : activeLesson.content_type === 'practice' ? (
                <PracticeViewer
                  title={activeLesson.title}
                  content={activeLesson.content}
                  lessonId={activeLesson.id}
                  isCompleted={isCompleted}
                  onCompletePractice={handleCompleteLesson}
                />
              ) : (
                <div className="aspect-video bg-slate-900 rounded-[36px] overflow-hidden shadow-2xl relative border-4 border-white">
                  {activeLesson.video_url ? (
                    <iframe
                      src={getEmbedUrl(activeLesson.video_url) || undefined}
                      className="w-full h-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-white/50 gap-4">
                      <Video size={48} />
                      <p className="font-bold text-sm">Aula em Vídeo</p>
                    </div>
                  )}
                </div>
              )}

              {activeLesson.content_type !== 'practice' && (
                <div className="bg-white p-8 sm:p-10 rounded-[36px] border border-slate-200 shadow-sm space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-slate-100">
                    <div>
                      <span className="text-[10px] font-bold text-brand-secondary uppercase tracking-widest font-display">
                        Conteúdo Atual
                      </span>
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 font-display mt-1">
                        {activeLesson.title}
                      </h1>
                    </div>

                    <button
                      onClick={handleCompleteLesson}
                      disabled={isCompleted}
                      className={`px-6 py-3.5 rounded-2xl font-bold transition-all shadow-md flex items-center justify-center gap-2 font-display text-xs ${
                        isCompleted
                          ? 'bg-green-100 text-green-700 cursor-default border border-green-200'
                          : 'bg-brand-primary text-white hover:bg-brand-primary/90 shadow-brand-primary/20'
                      }`}
                    >
                      <CheckCircle2 size={18} />
                      {isCompleted ? 'Conteúdo Concluído (+50 XP)' : 'Marcar como Concluído'}
                    </button>
                  </div>

                  {activeLesson.attachment_url && (
                    <a
                      href={activeLesson.attachment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-3 px-6 py-4 bg-slate-50 border border-slate-200 rounded-2xl text-slate-700 font-bold text-xs hover:bg-white hover:border-brand-primary/40 transition-all group font-display"
                    >
                      <Download size={18} className="text-brand-primary" />
                      <span>Caderno de Apoio Complementar (PDF)</span>
                      <FileText size={16} className="text-slate-300 group-hover:text-brand-primary" />
                    </a>
                  )}

                  <div className="prose prose-slate max-w-none prose-headings:font-display prose-headings:text-slate-900">
                    <Markdown>{activeLesson.content}</Markdown>
                  </div>
                </div>
              )}

              {/* Q&A Section */}
              <div className="bg-white p-8 rounded-[36px] border border-slate-200 shadow-sm space-y-6">
                <div className="flex items-center gap-4 border-b border-slate-100 pb-4">
                  <button
                    onClick={() => setActiveTab('qa')}
                    className={`flex items-center gap-2 pb-2 text-sm font-bold font-display border-b-2 transition-all tabular-nums ${
                      activeTab === 'qa'
                        ? 'text-brand-secondary border-brand-secondary'
                        : 'text-slate-400 border-transparent hover:text-slate-600'
                    }`}
                  >
                    <MessageSquare size={18} />
                    <span>Dúvidas & Partilha ({questions.length})</span>
                  </button>
                </div>

                <div className="space-y-6">
                  <div className="space-y-4">
                    {questions.map((q) => (
                      <div key={q.id} className="p-5 bg-slate-50 rounded-2xl border border-slate-100 space-y-3">
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-bold text-slate-900">{q.user?.name || 'Aluna'}</span>
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            {new Date(q.created_at || Date.now()).toLocaleDateString('pt-BR')}
                          </span>
                        </div>
                        <p className="text-slate-700 text-sm leading-relaxed">{q.content}</p>

                        {q.answer && (
                          <div className="p-4 bg-teal-50/70 border border-teal-200 rounded-xl text-xs space-y-1">
                            <p className="font-bold text-brand-secondary">Orientação da Poli Felicidade:</p>
                            <p className="text-slate-700 italic">{q.answer}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {user ? (
                    <div className="relative">
                      <textarea
                        rows={3}
                        placeholder="Escreva sua dúvida ou partilha sobre este conteúdo..."
                        value={newQuestion}
                        onChange={(e) => setNewQuestion(e.target.value)}
                        className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-secondary/30 focus:border-brand-secondary transition-all resize-none"
                      />
                      <button
                        onClick={handlePostQuestion}
                        className="mt-2 px-5 py-2.5 bg-brand-secondary text-white font-bold text-xs rounded-xl hover:bg-brand-secondary/90 transition-all font-display shadow-sm"
                      >
                        Enviar Pergunta
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 bg-slate-50 text-center rounded-2xl text-xs text-slate-500">
                      Faça login para enviar perguntas à Poli.
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="p-12 text-center bg-white rounded-[36px] border border-slate-200">
              Selecione uma aula no menu ao lado para começar.
            </div>
          )}
        </div>

        {/* Right Sidebar: Modules & Curriculum Navigation */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm sticky top-6 overflow-hidden">
            <div className="p-6 sm:p-8 border-b border-slate-100 space-y-4">
              <span className="text-[10px] font-bold text-brand-secondary uppercase tracking-widest font-display">
                Grade da Experiência
              </span>
              <h2 className="text-lg font-bold text-slate-900 font-display">{experience.title}</h2>

              <div className="space-y-2 pt-2">
                <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 uppercase tracking-wider tabular-nums">
                  <span>Progresso Geral</span>
                  <span className="text-brand-primary">{progressPercent}%</span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <motion.div
                    key={progressPercent}
                    initial={{ width: 0 }}
                    animate={{ width: `${progressPercent}%` }}
                    className="h-full bg-gradient-to-r from-brand-primary to-brand-secondary rounded-full"
                  />
                </div>
              </div>
            </div>

            <div className="max-h-[calc(100vh-380px)] overflow-y-auto p-4 space-y-4">
              {experience.modules.map((mod) => {
                const modLessons = experience.lessons.filter((l) => l.module_id === mod.id);
                return (
                  <div key={mod.id} className="space-y-1">
                    <p className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider font-display">
                      {mod.title}
                    </p>

                    <div className="space-y-1">
                      {modLessons.map((l) => {
                        const lessonCompleted = completedLessons.includes(l.id);
                        const isCurrent = activeLesson?.id === l.id;

                        return (
                          <button
                            key={l.id}
                            onClick={() => setActiveLesson(l)}
                            className={`w-full flex items-center gap-3 p-3 rounded-2xl text-left transition-all font-display ${
                              isCurrent
                                ? 'bg-brand-secondary text-white shadow-md shadow-brand-secondary/20'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div
                              className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 text-xs ${
                                isCurrent
                                  ? 'bg-white/20 text-white'
                                  : lessonCompleted
                                  ? 'bg-green-100 text-green-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {lessonCompleted ? (
                                <CheckCircle2 size={14} />
                              ) : l.content_type === 'meditation' || l.content_type === 'audio' ? (
                                <Headphones size={13} />
                              ) : l.content_type === 'practice' ? (
                                <Sparkles size={13} />
                              ) : (
                                <Video size={13} />
                              )}
                            </div>

                            <span
                              className={`flex-1 text-xs font-semibold line-clamp-1 ${
                                lessonCompleted && !isCurrent ? 'text-slate-400 line-through' : ''
                              }`}
                            >
                              {l.title}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-100 text-center">
              {allCompleted ? (
                <button
                  onClick={() => generateCertificate(experience.id)}
                  className="w-full py-3.5 px-4 bg-brand-primary text-white rounded-2xl font-bold text-xs hover:bg-brand-primary/90 transition-all shadow-md shadow-brand-primary/20 flex items-center justify-center gap-2 font-display"
                >
                  <Award size={16} />
                  <span>Emitir Certificado Oficial</span>
                </button>
              ) : (
                <p className="text-[11px] text-slate-400 font-medium">
                  Conclua 100% dos conteúdos para desbloquear seu certificado oficial.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Certificate Modal */}
      <CertificateModal
        isOpen={showCertificateModal}
        onClose={() => setShowCertificateModal(false)}
        studentName={user?.name || 'Aluna Poli'}
        experienceTitle={experience.title}
        certificateCode={certificateCode || `POLI-CERT-${experience.id}-2026`}
      />
    </div>
  );
}
