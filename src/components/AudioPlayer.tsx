import React, { useState, useRef, useEffect } from 'react';
import { Play, Pause, RotateCcw, RotateCw, Volume2, VolumeX, Sparkles, Wind } from 'lucide-react';
import { motion } from 'motion/react';

interface AudioPlayerProps {
  title: string;
  audioUrl?: string;
  durationSeconds?: number;
  onCompleted?: () => void;
}

export default function AudioPlayer({
  title,
  audioUrl,
  durationSeconds = 600,
  onCompleted,
}: AudioPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationSeconds);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [breatheMode, setBreatheMode] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setCurrentTime(0);
    setIsPlaying(false);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
  }, [audioUrl, title]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPlaying && !audioUrl) {
      // Simulação suave caso áudio real não seja fornecido (ex: mock/degustação)
      interval = setInterval(() => {
        setCurrentTime((prev) => {
          if (prev >= duration) {
            setIsPlaying(false);
            if (onCompleted) onCompleted();
            return duration;
          }
          return prev + 1;
        });
      }, 1000 / playbackRate);
    }
    return () => clearInterval(interval);
  }, [isPlaying, duration, playbackRate, audioUrl, onCompleted]);

  const togglePlay = () => {
    if (audioRef.current && audioUrl) {
      if (isPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play().catch(() => {});
      }
    }
    setIsPlaying(!isPlaying);
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
      if (audioRef.current.duration && !isNaN(audioRef.current.duration)) {
        setDuration(audioRef.current.duration);
      }
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number(e.target.value);
    setCurrentTime(time);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
    }
  };

  const skipTime = (seconds: number) => {
    const newTime = Math.min(Math.max(0, currentTime + seconds), duration);
    setCurrentTime(newTime);
    if (audioRef.current) {
      audioRef.current.currentTime = newTime;
    }
  };

  const cyclePlaybackRate = () => {
    const rates = [0.8, 1, 1.25, 1.5];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const toggleMute = () => {
    if (audioRef.current) {
      audioRef.current.muted = !isMuted;
    }
    setIsMuted(!isMuted);
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remainingSecs = Math.floor(secs % 60);
    return `${mins}:${remainingSecs < 10 ? '0' : ''}${remainingSecs}`;
  };

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="relative overflow-hidden rounded-[36px] bg-gradient-to-br from-[#003B40] via-[#004D53] to-[#002D32] p-8 md:p-12 text-white shadow-2xl border border-teal-500/20">
      {/* Background Animated Atmosphere */}
      <div className="absolute top-0 right-0 -mr-24 -mt-24 h-80 w-80 rounded-full bg-brand-primary/15 blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 -ml-24 -mb-24 h-80 w-80 rounded-full bg-brand-accent/15 blur-3xl pointer-events-none" />

      {/* Hidden Audio element if real URL exists */}
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => {
            setIsPlaying(false);
            if (onCompleted) onCompleted();
          }}
        />
      )}

      {/* Header Info */}
      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-brand-accent text-xs font-bold uppercase tracking-wider mb-2 backdrop-blur-sm border border-white/5">
            <Sparkles size={13} className="text-brand-accent" />
            <span>Meditação & Conexão Sonora</span>
          </div>
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white font-display">
            {title}
          </h2>
        </div>

        <button
          onClick={() => setBreatheMode(!breatheMode)}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold transition-all ${
            breatheMode
              ? 'bg-brand-accent text-slate-900 shadow-lg shadow-brand-accent/20'
              : 'bg-white/5 hover:bg-white/10 text-white/80 border border-white/10'
          }`}
        >
          <Wind size={15} />
          {breatheMode ? 'Modo Respiração Ativo' : 'Ativar Guia de Respiração'}
        </button>
      </div>

      {/* Breathing Guide Animation Circle */}
      {breatheMode && (
        <div className="relative z-10 my-8 flex flex-col items-center justify-center p-6 bg-white/5 rounded-3xl border border-white/10 backdrop-blur-sm">
          <motion.div
            animate={{
              scale: isPlaying ? [1, 1.4, 1.4, 1] : 1,
              opacity: isPlaying ? [0.6, 1, 1, 0.6] : 0.7,
            }}
            transition={{
              duration: 8,
              repeat: Infinity,
              ease: 'easeInOut',
              times: [0, 0.45, 0.55, 1],
            }}
            className="w-28 h-28 rounded-full bg-gradient-to-tr from-brand-primary/40 to-brand-accent/40 border-2 border-brand-accent flex items-center justify-center shadow-[0_0_40px_rgba(131,197,190,0.3)]"
          >
            <motion.span
              animate={{ opacity: [1, 1, 0.8, 1] }}
              transition={{ duration: 8, repeat: Infinity }}
              className="text-xs font-bold uppercase tracking-widest text-white text-center px-2"
            >
              {isPlaying ? 'Inspire • Segure • Expire' : 'Dê o Play'}
            </motion.span>
          </motion.div>
          <p className="text-xs text-brand-accent/80 mt-4 text-center">
            Sincronize sua respiração com a pulsação do círculo.
          </p>
        </div>
      )}

      {/* Waveform / Visualizer bars */}
      <div className="relative z-10 flex items-center justify-center gap-1.5 h-16 my-6 px-4">
        {Array.from({ length: 32 }).map((_, i) => {
          const barHeight = Math.sin(i * 0.4 + currentTime * 2) * 20 + 26;
          const isActive = (i / 32) * 100 <= progressPercent;
          return (
            <motion.div
              key={i}
              animate={{
                height: isPlaying ? `${Math.max(8, barHeight)}px` : '12px',
              }}
              transition={{ duration: 0.2 }}
              className={`w-1.5 rounded-full transition-colors ${
                isActive
                  ? 'bg-gradient-to-t from-brand-primary to-brand-accent'
                  : 'bg-white/15'
              }`}
            />
          );
        })}
      </div>

      {/* Scrubber Range */}
      <div className="relative z-10 space-y-2 mb-8">
        <input
          type="range"
          min={0}
          max={duration}
          value={currentTime}
          onChange={handleSeek}
          className="w-full h-2 bg-white/15 rounded-lg appearance-none cursor-pointer accent-brand-accent focus:outline-none"
        />
        <div className="flex justify-between text-xs font-bold text-white/60">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/10">
        <div className="flex items-center gap-3">
          <button
            onClick={toggleMute}
            className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-all border border-white/5"
            title={isMuted ? 'Desmutar' : 'Mutar'}
          >
            {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button
            onClick={cyclePlaybackRate}
            className="px-3 py-2 rounded-2xl bg-white/5 hover:bg-white/10 text-xs font-bold text-white/80 hover:text-white transition-all border border-white/5"
            title="Velocidade"
          >
            {playbackRate}x
          </button>
        </div>

        {/* Center Main Action */}
        <div className="flex items-center gap-4">
          <button
            onClick={() => skipTime(-15)}
            className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 text-white/80 hover:text-white transition-all border border-white/5 flex items-center gap-1 text-xs font-bold"
            title="Voltar 15 segundos"
          >
            <RotateCcw size={16} />
            <span>15s</span>
          </button>

          <button
            onClick={togglePlay}
            className="w-16 h-16 rounded-3xl bg-brand-primary text-white flex items-center justify-center hover:bg-brand-primary/90 transition-all shadow-xl shadow-brand-primary/30 transform hover:scale-105 active:scale-95"
          >
            {isPlaying ? (
              <Pause size={28} fill="currentColor" />
            ) : (
              <Play size={28} fill="currentColor" className="ml-1" />
            )}
          </button>

          <button
            onClick={() => skipTime(15)}
            className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 text-white/80 hover:text-white transition-all border border-white/5 flex items-center gap-1 text-xs font-bold"
            title="Avançar 15 segundos"
          >
            <span>15s</span>
            <RotateCw size={16} />
          </button>
        </div>

        <div className="hidden md:flex items-center gap-2 text-xs text-brand-accent/70 font-medium">
          <span>🎧 Use fones de ouvido para imersão completa</span>
        </div>
      </div>
    </div>
  );
}
