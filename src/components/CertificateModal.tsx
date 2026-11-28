import React, { useRef } from 'react';
import { Award, CheckCircle2, Download, Printer, Share2, Sparkles, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface CertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentName: string;
  experienceTitle: string;
  experienceType?: string;
  certificateCode: string;
  issuedAt?: string;
}

export default function CertificateModal({
  isOpen,
  onClose,
  studentName,
  experienceTitle,
  experienceType = 'Jornada de Desenvolvimento',
  certificateCode,
  issuedAt = new Date().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }),
}: CertificateModalProps) {
  const certificateRef = useRef<HTMLDivElement | null>(null);

  if (!isOpen) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/80 backdrop-blur-md overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 20 }}
          className="relative w-full max-w-4xl bg-white rounded-[40px] shadow-2xl overflow-hidden border border-slate-200 my-8"
        >
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-6 right-6 z-20 p-3 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition-all"
          >
            <X size={20} />
          </button>

          {/* Certificate Printable Canvas */}
          <div
            ref={certificateRef}
            className="p-8 sm:p-14 bg-gradient-to-br from-[#FAF9F6] via-white to-[#F3EDE2] relative overflow-hidden border-[12px] border-[#D8B4A0]/40 m-4 sm:m-6 rounded-[32px] shadow-inner text-center"
          >
            {/* Elegant Corner Ornaments */}
            <div className="absolute top-4 left-4 w-12 h-12 border-t-2 border-l-2 border-[#D8B4A0]" />
            <div className="absolute top-4 right-4 w-12 h-12 border-t-2 border-r-2 border-[#D8B4A0]" />
            <div className="absolute bottom-4 left-4 w-12 h-12 border-b-2 border-l-2 border-[#D8B4A0]" />
            <div className="absolute bottom-4 right-4 w-12 h-12 border-b-2 border-r-2 border-[#D8B4A0]" />

            {/* Seal / Emblem */}
            <div className="flex justify-center mb-6">
              <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#E29578] to-[#D88A6E] text-white flex items-center justify-center shadow-xl shadow-brand-primary/20 border-4 border-white">
                <Award size={40} />
              </div>
            </div>

            <p className="text-xs font-bold text-[#006D77] uppercase tracking-[0.3em] mb-2 font-display">
              Poli Felicidade • Ecossistema de Transformação
            </p>

            <h1 className="text-3xl sm:text-5xl font-bold text-slate-900 font-display tracking-tight mb-6">
              Certificado de Conclusão
            </h1>

            <p className="text-slate-600 text-sm sm:text-base max-w-xl mx-auto leading-relaxed mb-6">
              Certificamos com alegria e honra que
            </p>

            <div className="my-6 inline-block">
              <span className="text-2xl sm:text-4xl font-bold text-[#006D77] font-display border-b-2 border-[#E29578] pb-2 px-6">
                {studentName}
              </span>
            </div>

            <p className="text-slate-600 text-sm sm:text-base max-w-2xl mx-auto leading-relaxed mt-4 mb-8">
              concluiu com êxito todas as aulas, meditações e práticas da experiência:
              <br />
              <strong className="text-slate-900 text-lg sm:text-xl font-bold block mt-2">
                « {experienceTitle} »
              </strong>
            </p>

            {/* Footer details */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 border-t border-[#E29578]/20 items-end max-w-2xl mx-auto">
              <div>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">
                  Data de Emissão
                </p>
                <p className="text-sm font-semibold text-slate-800">{issuedAt}</p>
              </div>

              <div className="flex flex-col items-center">
                <div className="w-32 border-b border-slate-400 mb-1" />
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  Poli Felicidade
                </p>
                <p className="text-[9px] text-slate-400">Direção Educacional</p>
              </div>

              <div>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">
                  Código de Autenticidade
                </p>
                <span className="font-mono text-xs font-bold text-[#006D77] bg-teal-50 px-2 py-1 rounded border border-teal-200">
                  {certificateCode}
                </span>
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <CheckCircle2 size={16} className="text-green-500" />
              <span>Certificado oficial autenticado e registrado com sucesso.</span>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={handlePrint}
                className="px-6 py-3 rounded-2xl bg-brand-secondary text-white font-bold text-sm hover:bg-brand-secondary/90 transition-all flex items-center gap-2 shadow-lg shadow-brand-secondary/20"
              >
                <Printer size={18} />
                Imprimir / Salvar PDF
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
