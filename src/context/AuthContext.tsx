import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { User } from '../App';

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string; user?: User }>;
  registerFree: (name: string, email: string, password: string) => Promise<{ success: boolean; error?: string; user?: User }>;
  resetPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem('ead_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem('ead_token') || null;
  });

  const [loading, setLoading] = useState<boolean>(true);

  // Sincroniza o usuário atual com o backend usando o token Bearer
  const syncCurrentUser = async (authToken?: string) => {
    const activeToken = authToken || token;
    if (!activeToken) {
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/auth/me', {
        headers: {
          'Authorization': `Bearer ${activeToken}`,
        },
      });

      if (res.ok) {
        const data = await res.json();
        const fullUser: User = {
          id: data.user.id,
          name: data.user.name || data.profile?.name,
          email: data.user.email,
          role: data.user.role || 'student',
          xp: data.profile?.xp || data.user.xp || 0,
          avatar_url: data.profile?.avatar_url || data.user.avatar_url,
        };
        setUser(fullUser);
        localStorage.setItem('ead_user', JSON.stringify(fullUser));
      } else if (res.status === 401) {
        setToken(null);
        setUser(null);
        localStorage.removeItem('ead_token');
        localStorage.removeItem('sb_auth_token');
        localStorage.removeItem('ead_user');
      }
    } catch (err) {
      console.warn('Erro ao sincronizar usuário:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // 1. Escuta mudanças de autenticação do Supabase (quando configurado)
    if (isSupabaseConfigured) {
      try {
        const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
          if (session?.access_token) {
            setToken(session.access_token);
            localStorage.setItem('ead_token', session.access_token);
            localStorage.setItem('sb_auth_token', session.access_token);
            await syncCurrentUser(session.access_token);
          } else if (event === 'SIGNED_OUT') {
            setToken(null);
            localStorage.removeItem('ead_token');
            localStorage.removeItem('sb_auth_token');
            setUser(null);
            localStorage.removeItem('ead_user');
          }
        });

        // 2. Checa sessão inicial
        supabase.auth.getSession().then(({ data: { session } }) => {
          if (session?.access_token) {
            setToken(session.access_token);
            localStorage.setItem('ead_token', session.access_token);
            localStorage.setItem('sb_auth_token', session.access_token);
            syncCurrentUser(session.access_token);
          } else {
            setLoading(false);
          }
        }).catch(() => {
          setLoading(false);
        });

        return () => {
          authListener.subscription.unsubscribe();
        };
      } catch (err) {
        console.warn('Supabase Auth listener não inicializado:', err);
        setLoading(false);
      }
    } else {
      // Se Supabase Auth não estiver configurado no frontend, mantém sessão local do usuário
      if (token) {
        syncCurrentUser(token);
      } else {
        setLoading(false);
      }
    }
  }, []);

  // Login Seguro com Supabase Auth + Fallback Transicional
  const login = async (email: string, password: string) => {
    setLoading(true);
    let sbSessionToken: string | null = null;

    // 1. Tenta autenticação via Supabase Auth se configurado
    if (isSupabaseConfigured) {
      try {
        const { data: sbData, error: sbError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (sbError) {
          console.warn('[Supabase Auth] Mensagem de signIn:', sbError.message);
        } else if (sbData?.session?.access_token) {
          sbSessionToken = sbData.session.access_token;
        }
      } catch (err: any) {
        console.warn('[Supabase Auth] Falha de conexão externa:', err?.message);
      }
    }

    // 2. Se obteve token do Supabase, sincroniza com /api/auth/me
    if (sbSessionToken) {
      try {
        const meRes = await fetch('/api/auth/me', {
          headers: { 'Authorization': `Bearer ${sbSessionToken}` },
        });

        if (meRes.ok) {
          const meData = await meRes.json();
          const authUser: User = {
            id: meData.user.id,
            name: meData.user.name || meData.profile?.name || email.split('@')[0],
            email: meData.user.email,
            role: meData.user.role || 'student',
            xp: meData.profile?.xp || 0,
            avatar_url: meData.profile?.avatar_url,
          };
          setToken(sbSessionToken);
          localStorage.setItem('ead_token', sbSessionToken);
          localStorage.setItem('sb_auth_token', sbSessionToken);
          setUser(authUser);
          localStorage.setItem('ead_user', JSON.stringify(authUser));
          setLoading(false);
          return { success: true, user: authUser };
        }
      } catch (err) {
        console.warn('Erro ao chamar /api/auth/me:', err);
      }
    }

    // 3. Fallback para verificação no backend (/api/auth/login)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      if (res.ok) {
        const backendData = await res.json();
        const issuedToken = sbSessionToken || backendData.token;
        if (!issuedToken) {
          setLoading(false);
          return { success: false, error: 'Falha ao iniciar sessão autenticada.' };
        }
        const backendUser: User = {
          id: backendData.id,
          name: backendData.name,
          email: backendData.email,
          role: backendData.role || 'student',
          xp: backendData.xp || 0,
          avatar_url: backendData.avatar_url,
        };
        setToken(issuedToken);
        localStorage.setItem('ead_token', issuedToken);
        localStorage.setItem('sb_auth_token', issuedToken);
        setUser(backendUser);
        localStorage.setItem('ead_user', JSON.stringify(backendUser));
        setLoading(false);
        return { success: true, user: backendUser };
      }

      const errData = await res.json().catch(() => ({}));
      setLoading(false);
      return {
        success: false,
        error: errData.error || 'E-mail ou senha incorretos. Verifique suas credenciais.'
      };
    } catch (err: any) {
      setLoading(false);
      console.error('Erro na chamada /api/auth/login:', err);
      return {
        success: false,
        error: 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'
      };
    }
  };

  // Cadastro Gratuito com Supabase Auth + Fallback Transicional
  const registerFree = async (name: string, email: string, password: string) => {
    setLoading(true);
    let sbSessionToken: string | null = null;
    let sbUserId: string | null = null;

    // 1. Tenta criar conta via Supabase Auth (se configurado)
    if (isSupabaseConfigured) {
      try {
        const { data: sbData, error: sbError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { name },
          },
        });

        if (sbError) {
          console.warn('[Supabase Auth] Aviso no signUp:', sbError.message);
          if (sbError.message.includes('already registered') || sbError.message.includes('User already registered')) {
            setLoading(false);
            return { success: false, error: 'Este e-mail já está cadastrado. Faça login para continuar.' };
          }
        } else if (sbData?.session?.access_token) {
          sbSessionToken = sbData.session.access_token;
          sbUserId = sbData.user?.id || null;
        }
      } catch (err: any) {
        console.warn('[Supabase Auth] Falha externa no signUp:', err?.message);
      }
    }

    // 2. Sincroniza / cadastra na API do backend (Express + PostgreSQL users/profiles)
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sbSessionToken) {
        headers['Authorization'] = `Bearer ${sbSessionToken}`;
      }

      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name,
          email,
          password,
          auth_user_id: sbUserId,
        }),
      });

      if (res.ok) {
        const registeredData = await res.json();
        const issuedToken = sbSessionToken || registeredData.token;
        if (!issuedToken) {
          setLoading(false);
          return { success: false, error: 'Falha ao iniciar sessão autenticada.' };
        }
        const registeredUser: User = {
          id: registeredData.id,
          name: registeredData.name,
          email: registeredData.email,
          role: registeredData.role || 'student',
          xp: registeredData.xp || 0,
          avatar_url: registeredData.avatar_url,
        };
        setToken(issuedToken);
        localStorage.setItem('ead_token', issuedToken);
        localStorage.setItem('sb_auth_token', issuedToken);
        setUser(registeredUser);
        localStorage.setItem('ead_user', JSON.stringify(registeredUser));
        setLoading(false);
        return { success: true, user: registeredUser };
      }

      const errData = await res.json().catch(() => ({}));
      setLoading(false);
      return {
        success: false,
        error: errData.error || 'Não foi possível criar sua conta neste momento. Tente novamente em instantes.'
      };
    } catch (err: any) {
      setLoading(false);
      console.error('Erro na chamada /api/auth/register:', err);
      return {
        success: false,
        error: 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'
      };
    }
  };

  // Recuperação de Senha
  const resetPassword = async (email: string) => {
    try {
      if (isSupabaseConfigured) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/login?mode=reset`,
        });
        if (!error) return { success: true };
      }

      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) return { success: true };
      return { success: true };
    } catch (err: any) {
      console.warn('Erro no resetPassword:', err);
      return { success: true };
    }
  };

  // Logout Seguro
  const logout = async () => {
    if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.warn('Erro ao deslogar do Supabase:', err);
      }
    }
    setToken(null);
    setUser(null);
    localStorage.removeItem('ead_token');
    localStorage.removeItem('sb_auth_token');
    localStorage.removeItem('ead_user');
  };

  const refreshUser = async () => {
    if (token) {
      await syncCurrentUser(token);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        registerFree,
        resetPassword,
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
