import React, { useState, useEffect } from 'react';
import { CheckCircle2, Send, User, Sparkles, AlertCircle, X } from 'lucide-react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';

export default function AdminQA() {
  const [questions, setQuestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'solved'>('pending');
  const [answerDraft, setAnswerDraft] = useState<Record<number, string>>({});
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  const loadQuestions = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<any[]>('/api/admin/questions');
      setQuestions(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setQuestions([]);
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar dúvidas.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
  }, []);

  const handleAnswer = async (qId: number) => {
    const answer = answerDraft[qId];
    if (!answer || !answer.trim()) return;

    setSubmittingId(qId);
    try {
      await apiFetch(`/api/admin/questions/${qId}/answer`, {
        method: 'PUT',
        body: JSON.stringify({ answer }),
      });
      setAnswerDraft(prev => ({ ...prev, [qId]: '' }));
      setFeedback({ type: 'success', message: 'Resposta enviada para a aluna.' });
      await loadQuestions();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao enviar resposta.' });
    } finally {
      setSubmittingId(null);
    }
  };

  const pendingQuestions = questions.filter(q => !q.answer);
  const solvedQuestions = questions.filter(q => q.answer);

  const displayedQuestions =
    filter === 'pending' ? pendingQuestions : filter === 'solved' ? solvedQuestions : questions;

  return (
    <div className="space-y-6">
      {/* Header & Filter */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">
            Central de Dúvidas & Suporte Pedagógico (Q&A)
          </h3>
          <p className="text-xs text-slate-500">
            Responda às perguntas enviadas pelas alunas no player das experiências.
          </p>
        </div>

        <div className="flex bg-slate-100 p-1 rounded-2xl tabular-nums">
          <button
            onClick={() => setFilter('pending')}
            className={`px-4 py-2 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap ${
              filter === 'pending' ? 'bg-white text-orange-600 shadow-sm' : 'text-slate-500'
            }`}
          >
            Pendentes ({pendingQuestions.length})
          </button>
          <button
            onClick={() => setFilter('solved')}
            className={`px-4 py-2 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap ${
              filter === 'solved' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500'
            }`}
          >
            Respondidas ({solvedQuestions.length})
          </button>
          <button
            onClick={() => setFilter('all')}
            className={`px-4 py-2 rounded-xl text-xs font-bold font-display transition-all whitespace-nowrap ${
              filter === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'
            }`}
          >
            Todas ({questions.length})
          </button>
        </div>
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

      {/* Questions Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2].map(i => (
            <div key={i} className="h-56 bg-white rounded-[32px] border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : displayedQuestions.length === 0 ? (
        <div className="bg-white rounded-[32px] border border-slate-200 p-12 text-center text-slate-400 font-medium text-sm">
          Nenhuma dúvida encontrada nesta categoria.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {displayedQuestions.map(q => (
            <motion.div
              key={q.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white rounded-[32px] border border-slate-200 p-6 flex flex-col justify-between space-y-4 shadow-sm"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-brand-secondary font-display flex items-center gap-1.5">
                    <Sparkles size={12} className="text-amber-500" />
                    {q.experience_title}
                  </span>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {new Date(q.created_at).toLocaleDateString('pt-BR')}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <User size={14} className="text-slate-400" />
                  {q.user_name || 'Aluna'}
                </div>

                <p className="text-xs text-slate-700 font-medium bg-slate-50 p-4 rounded-2xl border border-slate-100 italic leading-relaxed">
                  "{q.content}"
                </p>

                {q.answer ? (
                  <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl space-y-1">
                    <div className="text-[10px] font-bold uppercase text-emerald-800 tracking-wider flex items-center gap-1">
                      <CheckCircle2 size={12} /> Resposta da Mentora:
                    </div>
                    <p className="text-xs text-emerald-900 leading-relaxed">{q.answer}</p>
                  </div>
                ) : (
                  <div className="space-y-3 pt-2">
                    <textarea
                      rows={3}
                      placeholder="Escreva sua orientação com carinho e clareza..."
                      value={answerDraft[q.id] || ''}
                      onChange={e => setAnswerDraft({ ...answerDraft, [q.id]: e.target.value })}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-medium text-xs resize-none"
                    />
                    <button
                      onClick={() => handleAnswer(q.id)}
                      disabled={submittingId === q.id || !answerDraft[q.id]?.trim()}
                      className="w-full py-3 bg-brand-primary text-white rounded-2xl text-xs font-bold font-display shadow-md shadow-brand-primary/20 hover:bg-brand-primary/90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      <Send size={14} /> {submittingId === q.id ? 'Enviando...' : 'Responder à Aluna'}
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
