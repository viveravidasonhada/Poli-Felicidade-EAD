import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { setActiveAuthToken } from '../lib/api';
import { User } from '../App';

export interface AuthActionResult {
  success: boolean;
  error?: string;
  message?: string;
  user?: User;
  needsEmailConfirmation?: boolean;
  emailNotConfirmed?: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  isPasswordRecovery: boolean;
  login: (email: string, password: string) => Promise<AuthActionResult>;
  registerFree: (name: string, email: string, password: string) => Promise<AuthActionResult>;
  resendConfirmationEmail: (email: string) => Promise<AuthActionResult>;
  resetPassword: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
  clearPasswordRecovery: () => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function clearLegacyLocalStorage() {
  try {
    localStorage.removeItem('ead_token');
    localStorage.removeItem('sb_auth_token');
    localStorage.removeItem('ead_user');
  } catch {
    // ignore storage errors
  }
}

function translateSupabaseAuthError(message?: string): { message: string; emailNotConfirmed?: boolean } {
  const lower = (message || '').toLowerCase();
  if (lower.includes('email not confirmed')) {
    return {
      message: 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada ou clique abaixo para reenviar o link.',
      emailNotConfirmed: true,
    };
  }
  if (lower.includes('invalid login credentials')) {
    return { message: 'E-mail ou senha inválidos. Verifique suas credenciais e tente novamente.' };
  }
  if (lower.includes('user already registered') || lower.includes('already registered')) {
    return { message: 'Este e-mail já está cadastrado. Faça login ou recupere sua senha para continuar.' };
  }
  if (lower.includes('password should be at least')) {
    return { message: 'A senha deve ter pelo menos 6 caracteres.' };
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return { message: 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.' };
  }
  if (lower.includes('same password')) {
    return { message: 'A nova senha deve ser diferente da senha anterior.' };
  }
  return { message: message || 'Não foi possível concluir a autenticação. Tente novamente.' };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('mode') === 'reset' || window.location.hash.includes('type=recovery');
    } catch {
      return false;
    }
  });

  const clearSessionState = useCallback(() => {
    setActiveAuthToken(null);
    setToken(null);
    setUser(null);
    clearLegacyLocalStorage();
  }, []);

  const syncCurrentUser = useCallback(
    async (
      authToken: string,
      options?: { useSyncEndpoint?: boolean; preferredName?: string }
    ): Promise<{ ok: boolean; user?: User; error?: string; code?: string }> => {
      if (!authToken) {
        setLoading(false);
        return { ok: false, error: 'Sessão não identificada.' };
      }

      try {
        const endpoint = options?.useSyncEndpoint ? '/api/auth/sync-profile' : '/api/auth/me';
        const res = await fetch(endpoint, {
          method: options?.useSyncEndpoint ? 'POST' : 'GET',
          headers: {
            Authorization: `Bearer ${authToken}`,
            ...(options?.useSyncEndpoint ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(options?.useSyncEndpoint ? { body: JSON.stringify({ name: options.preferredName }) } : {}),
        });

        if (res.ok) {
          const data = await res.json();
          const fullUser: User = {
            id: data.user.id,
            name: data.user.name || data.profile?.name,
            email: data.user.email,
            role: data.user.role || 'student',
            xp: data.profile?.xp ?? data.user.xp ?? 0,
            avatar_url: data.profile?.avatar_url || data.user.avatar_url,
          };
          setActiveAuthToken(authToken);
          setToken(authToken);
          setUser(fullUser);
          return { ok: true, user: fullUser };
        }

        const errData = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
          clearSessionState();
          if (isSupabaseConfigured && res.status === 403) {
            await supabase.auth.signOut().catch(() => {});
          }
        }
        return {
          ok: false,
          error: errData.error || 'Não foi possível validar sua sessão.',
          code: errData.code,
        };
      } catch {
        return {
          ok: false,
          error: 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
        };
      } finally {
        setLoading(false);
      }
    },
    [clearSessionState]
  );

  useEffect(() => {
    // Limpa chaves legadas de sessões antigas para manter apenas o gerenciador oficial do Supabase Auth
    clearLegacyLocalStorage();

    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        if (session?.access_token) {
          setActiveAuthToken(session.access_token);
          setToken(session.access_token);
        }
        setLoading(false);
        return;
      }

      if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
        clearSessionState();
        setLoading(false);
        return;
      }

      if (session?.access_token) {
        setActiveAuthToken(session.access_token);
        setToken(session.access_token);
        const recoveryActive =
          window.location.search.includes('mode=reset') || window.location.hash.includes('type=recovery');
        if (!recoveryActive) {
          await syncCurrentUser(session.access_token);
        } else {
          setIsPasswordRecovery(true);
          setLoading(false);
        }
      } else {
        setLoading(false);
      }
    });

    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        if (!mounted) return;
        const recoveryActive =
          window.location.search.includes('mode=reset') || window.location.hash.includes('type=recovery');

        if (session?.access_token) {
          setActiveAuthToken(session.access_token);
          setToken(session.access_token);
          if (recoveryActive) {
            setIsPasswordRecovery(true);
            setLoading(false);
          } else {
            await syncCurrentUser(session.access_token);
          }
        } else {
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [clearSessionState, syncCurrentUser]);

  const login = async (email: string, password: string): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error: 'Supabase Auth não configurado neste ambiente (verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).',
      };
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const { data: sbData, error: sbError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (sbError) {
        const translated = translateSupabaseAuthError(sbError.message);
        setLoading(false);
        return {
          success: false,
          error: translated.message,
          emailNotConfirmed: translated.emailNotConfirmed,
        };
      }

      const accessToken = sbData?.session?.access_token;
      if (!accessToken) {
        setLoading(false);
        return {
          success: false,
          error: 'Não foi possível iniciar sessão autenticada. Verifique se seu e-mail foi confirmado.',
          emailNotConfirmed: true,
        };
      }

      const syncRes = await syncCurrentUser(accessToken);
      if (syncRes.ok && syncRes.user) {
        return { success: true, user: syncRes.user };
      }

      return {
        success: false,
        error: syncRes.error || 'Não foi possível carregar seu perfil.',
        emailNotConfirmed: syncRes.code === 'EMAIL_NOT_VERIFIED',
      };
    } catch {
      setLoading(false);
      return {
        success: false,
        error: 'Não foi possível conectar ao serviço de autenticação. Tente novamente.',
      };
    }
  };

  const registerFree = async (name: string, email: string, password: string): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error: 'Supabase Auth não configurado neste ambiente (verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).',
      };
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = name.trim();
      const redirectUrl = `${window.location.origin}/login?confirmed=1`;

      const { data: sbData, error: sbError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: { name: cleanName },
          emailRedirectTo: redirectUrl,
        },
      });

      if (sbError) {
        const translated = translateSupabaseAuthError(sbError.message);
        setLoading(false);
        return { success: false, error: translated.message };
      }

      // Supabase retorna identities vazio quando o e-mail já existe e a proteção contra enumeração está ativa
      if (sbData?.user && Array.isArray(sbData.user.identities) && sbData.user.identities.length === 0) {
        setLoading(false);
        return {
          success: false,
          error: 'Este e-mail já está cadastrado. Faça login ou utilize "Esqueceu a senha?" para acessar sua conta.',
        };
      }

      const accessToken = sbData?.session?.access_token;
      if (!accessToken) {
        setLoading(false);
        return {
          success: true,
          needsEmailConfirmation: true,
          message:
            'Cadastro realizado! Enviamos um link de confirmação para o seu e-mail. Confirme seu e-mail para liberar seu acesso à plataforma.',
        };
      }

      const syncRes = await syncCurrentUser(accessToken, {
        useSyncEndpoint: true,
        preferredName: cleanName,
      });

      if (syncRes.ok && syncRes.user) {
        return { success: true, user: syncRes.user };
      }

      if (syncRes.code === 'EMAIL_NOT_VERIFIED') {
        return {
          success: true,
          needsEmailConfirmation: true,
          message:
            'Cadastro criado! Confirme seu e-mail através do link enviado para sua caixa de entrada antes de entrar.',
        };
      }

      return {
        success: false,
        error: syncRes.error || 'Não foi possível sincronizar seu perfil neste momento.',
      };
    } catch {
      setLoading(false);
      return {
        success: false,
        error: 'Não foi possível concluir o cadastro. Verifique sua conexão e tente novamente.',
      };
    }
  };

  const resendConfirmationEmail = async (email: string): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error: 'Supabase Auth não configurado neste ambiente.',
      };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'Informe seu e-mail para reenviar a confirmação.' };
    }

    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/login?confirmed=1`,
        },
      });
      if (error) {
        return { success: false, error: translateSupabaseAuthError(error.message).message };
      }
      return {
        success: true,
        message: 'Reenviamos o link de confirmação! Verifique sua caixa de entrada e a pasta de spam.',
      };
    } catch {
      return { success: false, error: 'Erro ao reenviar o e-mail de confirmação. Tente novamente.' };
    }
  };

  const resetPassword = async (email: string): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error: 'Supabase Auth não configurado neste ambiente.',
      };
    }

    try {
      const cleanEmail = email.trim().toLowerCase();
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/login?mode=reset`,
      });
      if (error) {
        return { success: false, error: translateSupabaseAuthError(error.message).message };
      }
      return {
        success: true,
        message: 'Se o e-mail estiver cadastrado, enviamos um link seguro para redefinição da sua senha.',
      };
    } catch {
      return { success: false, error: 'Não foi possível enviar o e-mail de recuperação. Tente novamente.' };
    }
  };

  const updatePassword = async (newPassword: string): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return { success: false, error: 'Supabase Auth não configurado neste ambiente.' };
    }

    try {
      const { data, error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        return { success: false, error: translateSupabaseAuthError(error.message).message };
      }

      setIsPasswordRecovery(false);
      const { data: sessionData } = await supabase.auth.getSession();
      const activeToken = sessionData?.session?.access_token;
      if (activeToken) {
        const syncRes = await syncCurrentUser(activeToken);
        if (syncRes.ok && syncRes.user) {
          return {
            success: true,
            user: syncRes.user,
            message: 'Senha atualizada com sucesso!',
          };
        }
      }

      return {
        success: Boolean(data?.user),
        message: 'Senha atualizada com sucesso! Agora você já pode entrar com sua nova senha.',
      };
    } catch {
      return { success: false, error: 'Erro ao atualizar a senha. Solicite um novo link de recuperação.' };
    }
  };

  const clearPasswordRecovery = () => {
    setIsPasswordRecovery(false);
  };

  const logout = async () => {
    if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore signOut network errors
      }
    }
    setIsPasswordRecovery(false);
    clearSessionState();
  };

  const refreshUser = async () => {
    if (token) {
      await syncCurrentUser(token);
    } else if (isSupabaseConfigured) {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        await syncCurrentUser(data.session.access_token);
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isPasswordRecovery,
        login,
        registerFree,
        resendConfirmationEmail,
        resetPassword,
        updatePassword,
        clearPasswordRecovery,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}
