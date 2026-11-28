import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { User } from '../App';
import { BookOpen, AlertCircle, ArrowRight, CheckCircle2, KeyRound, UserPlus, LogIn, Eye, EyeOff, Mail } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/utils';

interface LoginProps {
  onLogin: (user: User) => void;
}

export default function Login({ onLogin }: LoginProps) {
  const {
    login,
    registerFree,
    resendConfirmationEmail,
    resetPassword,
    updatePassword,
    isPasswordRecovery,
    clearPasswordRecovery,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(() => {
    const params = new URLSearchParams(location.search);
    return params.get('mode') === 'reset' || isPasswordRecovery ? 'reset' : 'login';
  });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(null);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (isPasswordRecovery || params.get('mode') === 'reset') {
      setMode('reset');
      setError('');
    } else if (params.get('confirmed') === '1') {
      setSuccessMsg('E-mail confirmado com sucesso! Sua conta já está pronta para acesso.');
    }
  }, [location.search, isPasswordRecovery]);

  const handleResendConfirmation = async () => {
    const targetEmail = (pendingConfirmEmail || email).trim();
    if (!targetEmail) return;
    setResendingEmail(true);
    setError('');
    try {
      const res = await resendConfirmationEmail(targetEmail);
      if (res.success) {
        setSuccessMsg(res.message || 'Link de confirmação reenviado para o seu e-mail.');
      } else {
        setError(res.error || 'Não foi possível reenviar o link de confirmação.');
      }
    } finally {
      setResendingEmail(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');
    setPendingConfirmEmail(null);

    try {
      if (mode === 'login') {
        const res = await login(email, password);
        if (res.success && res.user) {
          onLogin(res.user);
          navigate(res.user.role === 'admin' || res.user.role === 'teacher' ? '/manage' : '/');
        } else {
          setError(res.error || 'Falha na autenticação');
          if (res.emailNotConfirmed) {
            setPendingConfirmEmail(email.trim());
          }
        }
      } else if (mode === 'register') {
        if (password !== confirmPassword) {
          setError('As senhas não coincidem');
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setError('A senha deve ter pelo menos 6 caracteres');
          setLoading(false);
          return;
        }

        const res = await registerFree(name, email, password);
        if (res.success && res.needsEmailConfirmation) {
          setSuccessMsg(
            res.message ||
              'Cadastro realizado! Confirme seu e-mail pelo link enviado para sua caixa de entrada antes de entrar.'
          );
          setPendingConfirmEmail(email.trim());
          setPassword('');
          setConfirmPassword('');
          setMode('login');
        } else if (res.success && res.user) {
          onLogin(res.user);
          navigate(res.user.role === 'admin' || res.user.role === 'teacher' ? '/manage' : '/');
        } else {
          setError(res.error || 'Falha ao criar conta gratuita');
        }
      } else if (mode === 'forgot') {
        const res = await resetPassword(email);
        if (res.success) {
          setSuccessMsg(res.message || 'Instruções de recuperação enviadas para o seu e-mail!');
        } else {
          setError(res.error || 'Erro ao solicitar recuperação');
        }
      } else if (mode === 'reset') {
        if (password !== confirmPassword) {
          setError('As senhas não coincidem');
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setError('A nova senha deve ter pelo menos 6 caracteres');
          setLoading(false);
          return;
        }

        const res = await updatePassword(password);
        if (res.success) {
          setPassword('');
          setConfirmPassword('');
          if (res.user) {
            onLogin(res.user);
            navigate(res.user.role === 'admin' || res.user.role === 'teacher' ? '/manage' : '/', { replace: true });
          } else {
            setSuccessMsg(res.message || 'Senha atualizada com sucesso! Faça login com sua nova senha.');
            setMode('login');
            navigate('/login', { replace: true });
          }
        } else {
          setError(res.error || 'Não foi possível redefinir sua senha.');
        }
      }
    } catch (err: any) {
      const msg =
        err?.message === 'Failed to fetch'
          ? 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'
          : err?.message || 'Erro inesperado no processamento. Tente novamente.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 font-sans text-slate-900 leading-relaxed">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-white border border-slate-200 p-8 md:p-10 rounded-[40px] shadow-2xl shadow-slate-200/60"
      >
        <div className="text-center mb-8">
          <motion.div
            initial={{ y: -20 }}
            animate={{ y: 0 }}
            className="inline-flex items-center justify-center w-20 h-20 bg-brand-primary text-white rounded-[24px] mb-6 shadow-xl shadow-brand-primary/20"
          >
            <BookOpen size={36} />
          </motion.div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-display">Poli Felicidade</h1>
          <p className="mt-1 text-slate-500 font-medium text-sm">
            {mode === 'reset' ? 'Definir Nova Senha de Acesso' : 'Ecossistema Digital de Desenvolvimento'}
          </p>
        </div>

        {/* Mode Selector Tabs */}
        {mode !== 'reset' && (
          <div className="flex bg-slate-100 p-1.5 rounded-2xl mb-8">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setSuccessMsg('');
              }}
              className={cn(
                'flex-1 py-2.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 font-display',
                mode === 'login' ? 'bg-white text-brand-secondary shadow-sm' : 'text-slate-500 hover:text-slate-800'
              )}
            >
              <LogIn size={14} /> Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setSuccessMsg('');
              }}
              className={cn(
                'flex-1 py-2.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 font-display',
                mode === 'register' ? 'bg-white text-brand-secondary shadow-sm' : 'text-slate-500 hover:text-slate-800'
              )}
            >
              <UserPlus size={14} /> Criar Conta
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="p-4 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-3 text-red-600 text-xs font-semibold"
              >
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </motion.div>
            )}
            {successMsg && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="p-4 bg-green-50 border border-green-100 rounded-2xl flex items-start gap-3 text-green-700 text-xs font-semibold"
              >
                <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-green-600" />
                <span>{successMsg}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {pendingConfirmEmail && (
            <button
              type="button"
              onClick={handleResendConfirmation}
              disabled={resendingEmail}
              className="w-full py-2.5 px-4 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Mail size={14} />
              {resendingEmail ? 'Reenviando link...' : 'Reenviar e-mail de confirmação'}
            </button>
          )}

          <div className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 pl-1 font-display">
                  Nome Completo
                </label>
                <input
                  type="text"
                  required
                  className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-brand-primary/10 focus:border-brand-primary transition-all outline-none font-medium text-slate-700 text-sm"
                  placeholder="Seu nome"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}

            {mode !== 'reset' && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 pl-1 font-display">
                  Email de Acesso
                </label>
                <input
                  type="email"
                  required
                  className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-brand-primary/10 focus:border-brand-primary transition-all outline-none font-medium text-slate-700 text-sm"
                  placeholder="exemplo@polifelicidade.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex justify-between items-center mb-1.5 pl-1">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest font-display">
                    {mode === 'reset' ? 'Nova Senha' : 'Sua Senha'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError('');
                        setSuccessMsg('');
                      }}
                      className="text-[10px] font-bold text-brand-secondary hover:underline"
                    >
                      Esqueceu a senha?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    className="w-full pl-5 pr-12 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-brand-primary/10 focus:border-brand-primary transition-all outline-none font-medium text-slate-700 text-sm"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 transition-colors focus:outline-none rounded-lg"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}

            {(mode === 'register' || mode === 'reset') && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 pl-1 font-display">
                  {mode === 'reset' ? 'Confirmar Nova Senha' : 'Confirmar Senha'}
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    className="w-full pl-5 pr-12 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-brand-primary/10 focus:border-brand-primary transition-all outline-none font-medium text-slate-700 text-sm"
                    placeholder="••••••••"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 transition-colors focus:outline-none rounded-lg"
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-4 bg-brand-primary text-white rounded-2xl font-bold hover:bg-brand-primary/90 transition-all transform active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-brand-primary/20 font-display text-sm mt-6"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Processando...
              </span>
            ) : mode === 'login' ? (
              <>
                Entrar na Plataforma <ArrowRight size={18} />
              </>
            ) : mode === 'register' ? (
              <>
                Criar Conta Gratuita <UserPlus size={18} />
              </>
            ) : mode === 'reset' ? (
              <>
                Salvar Nova Senha <KeyRound size={18} />
              </>
            ) : (
              <>
                Recuperar Senha <KeyRound size={18} />
              </>
            )}
          </button>

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => {
                clearPasswordRecovery();
                setMode('login');
                setError('');
                setSuccessMsg('');
                navigate('/login', { replace: true });
              }}
              className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors pt-2"
            >
              Voltar para o Login
            </button>
          )}
        </form>

        <div className="mt-8 pt-6 border-t border-slate-100 text-center">
          <p className="text-xs text-slate-400">Acesso livre para visitantes • Contas gratuitas protegidas</p>
        </div>
      </motion.div>
    </div>
  );
}
