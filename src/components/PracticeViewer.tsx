import React, { useState, useEffect } from 'react';
import { CheckCircle2, Circle, Heart, Sparkles, BookOpen, Save } from 'lucide-react';
import Markdown from 'react-markdown';
import { motion } from 'motion/react';

interface PracticeViewerProps {
  title: string;
  content: string;
  lessonId: number;
  onCompletePractice?: () => void;
  isCompleted?: boolean;
}

export default function PracticeViewer({
  title,
  content,
  lessonId,
  onCompletePractice,
  isCompleted = false,
}: PracticeViewerProps) {
  const [reflectionNote, setReflectionNote] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  // Recupera reflexões salvas no localStorage para esta lição
  useEffect(() => {
    const savedNote = localStorage.getItem(`poli_reflection_${lessonId}`);
    if (savedNote) {
      setReflectionNote(savedNote);
    }
    const savedChecks = localStorage.getItem(`poli_checks_${lessonId}`);
    if (savedChecks) {
      try {
        setCheckedItems(JSON.parse(savedChecks));
      } catch {
        setCheckedItems({});
      }
    }
  }, [lessonId]);

  const handleSaveReflection = () => {
    localStorage.setItem(`poli_reflection_${lessonId}`, reflectionNote);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2500);
  };

  const toggleCheck = (idx: number) => {
    const next = { ...checkedItems, [idx]: !checkedItems[idx] };
    setCheckedItems(next);
    localStorage.setItem(`poli_checks_${lessonId}`, JSON.stringify(next));
  };

  return (
    <div className="space-y-8">
      {/* Practice Header Banner */}
      <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-r from-amber-50 via-rose-50 to-orange-50 p-8 md:p-10 border border-amber-200/60 shadow-sm">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-bold uppercase tracking-wider mb-3">
              <Sparkles size={14} />
              <span>Guia de Prática & Ativação Interior</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-bold text-slate-900 font-display">
              {title}
            </h2>
            <p className="text-slate-600 mt-2 text-sm max-w-xl">
              Dedique este momento a você. Leia com calma, realize os passos com presença e registre seus sentimentos.
            </p>
          </div>

          <button
            onClick={onCompletePractice}
            disabled={isCompleted}
            className={`px-8 py-4 rounded-2xl font-bold transition-all shadow-lg flex items-center justify-center gap-3 font-display ${
              isCompleted
                ? 'bg-green-100 text-green-700 cursor-default border border-green-200'
                : 'bg-brand-primary text-white hover:bg-brand-primary/90 shadow-brand-primary/20'
            }`}
          >
            <CheckCircle2 size={20} />
            {isCompleted ? 'Prática Concluída' : 'Marcar Prática como Realizada'}
          </button>
        </div>
      </div>

      {/* Main Text / Content */}
      <div className="bg-white rounded-[32px] p-8 md:p-12 border border-slate-200 shadow-sm">
        <div className="prose prose-slate prose-lg max-w-none prose-headings:font-display prose-headings:text-slate-900 prose-p:text-slate-700 prose-p:leading-relaxed">
          <Markdown>{content}</Markdown>
        </div>

        {/* Step-by-Step checklist interactive block */}
        <div className="mt-10 pt-8 border-t border-slate-100 space-y-4">
          <h3 className="text-lg font-bold text-slate-900 font-display flex items-center gap-2">
            <BookOpen size={20} className="text-brand-secondary" />
            Checklist de Ativação Diária
          </h3>
          <p className="text-xs text-slate-500">Marque cada etapa ao longo da realização da sua prática:</p>

          <div className="space-y-3 pt-2">
            {[
              'Prepare um ambiente calmo, sem distrações e com luz suave',
              'Faça 3 respirações profundas trazendo a atenção para o momento presente',
              'Realize a reflexão proposta e anote seus sentimentos no caderno abaixo',
              'Agradeça a si mesma por esse momento de dedicação e amor próprio'
            ].map((stepText, idx) => {
              const isChecked = !!checkedItems[idx];
              return (
                <button
                  key={idx}
                  onClick={() => toggleCheck(idx)}
                  className={`w-full flex items-start gap-4 p-4 rounded-2xl border text-left transition-all ${
                    isChecked
                      ? 'bg-teal-50/60 border-teal-200 text-teal-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="mt-0.5">
                    {isChecked ? (
                      <CheckCircle2 size={20} className="text-brand-secondary" />
                    ) : (
                      <Circle size={20} className="text-slate-400" />
                    )}
                  </div>
                  <span className={`text-sm font-medium ${isChecked ? 'line-through opacity-80' : ''}`}>
                    {stepText}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Journaling / Reflection Box */}
        <div className="mt-10 pt-8 border-t border-slate-100 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-slate-900 font-display flex items-center gap-2">
              <Heart size={20} className="text-brand-primary" />
              Meu Diário de Transformação
            </h3>
            {isSaved && (
              <motion.span
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-xs font-bold text-green-600 bg-green-50 px-3 py-1 rounded-full border border-green-200"
              >
                Reflexão salva com sucesso!
              </motion.span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Escreva o que sentiu durante a prática. Suas anotações são pessoais e ficam guardadas no seu dispositivo.
          </p>

          <textarea
            rows={5}
            value={reflectionNote}
            onChange={(e) => setReflectionNote(e.target.value)}
            placeholder="O que veio à tona hoje? Quais insights e sensações você deseja registrar..."
            className="w-full p-5 bg-amber-50/30 border border-amber-200/80 rounded-2xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/40 focus:border-brand-primary transition-all resize-y leading-relaxed font-sans"
          />

          <div className="flex justify-end">
            <button
              onClick={handleSaveReflection}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-brand-secondary text-white font-bold text-xs hover:bg-brand-secondary/90 transition-all shadow-md shadow-brand-secondary/10"
            >
              <Save size={16} />
              Salvar Anotação Pessoal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
