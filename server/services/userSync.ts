import type { SupabaseClient, User as SupabaseAuthUser } from '@supabase/supabase-js';

export type UserRole = 'student' | 'teacher' | 'admin';

export interface ResolvedAuthenticatedUser {
  id: number;
  auth_user_id: string;
  email: string;
  name: string;
  role: UserRole;
  email_verified: boolean;
}

export type IdentityResolutionStatus =
  | 'ok'
  | 'email_unverified'
  | 'identity_conflict'
  | 'missing_email'
  | 'db_error';

export interface IdentityResolutionResult {
  status: IdentityResolutionStatus;
  user: ResolvedAuthenticatedUser | null;
  error?: string;
  code?: string;
}

function normalizeEmail(email?: string | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function isSupabaseAuthEmailVerified(authUser: SupabaseAuthUser): boolean {
  const anyUser = authUser as unknown as {
    email_confirmed_at?: string | null;
    confirmed_at?: string | null;
  };
  return Boolean(anyUser.email_confirmed_at || anyUser.confirmed_at);
}

/**
 * Ensures public.profiles exists for userId without duplicating records and
 * without overwriting existing xp, level, avatar_url, bio, or unrelated metadata.
 * Also guards against an existing profile already bound to a different auth UUID.
 */
interface ProfileBindResult {
  ok: boolean;
  reason?: 'identity_conflict' | 'db_error';
  message?: string;
}

async function ensureProfileBound(
  sb: SupabaseClient,
  dbUser: { id: number; name: string; email: string; role: string },
  authUserId: string
): Promise<ProfileBindResult> {
  const { data: existingProfile, error: profSelectErr } = await sb
    .from('profiles')
    .select('id, user_id, name, metadata')
    .eq('user_id', dbUser.id)
    .maybeSingle();

  if (profSelectErr) {
    return {
      ok: false,
      reason: 'db_error',
      message: 'Erro ao consultar perfil da usuária.',
    };
  }

  if (existingProfile) {
    const currentMeta =
      existingProfile.metadata && typeof existingProfile.metadata === 'object' && !Array.isArray(existingProfile.metadata)
        ? (existingProfile.metadata as Record<string, any>)
        : {};
    const boundAuthId = typeof currentMeta.supabase_auth_id === 'string' ? currentMeta.supabase_auth_id.trim() : '';

    if (boundAuthId && boundAuthId !== authUserId) {
      return {
        ok: false,
        reason: 'identity_conflict',
        message: 'Esta conta já está vinculada a outro identificador de autenticação.',
      };
    }

    const needsMetaUpdate = boundAuthId !== authUserId;
    const needsNameUpdate = !existingProfile.name && Boolean(dbUser.name);

    if (needsMetaUpdate || needsNameUpdate) {
      const updatePayload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (needsMetaUpdate) {
        updatePayload.metadata = {
          ...currentMeta,
          supabase_auth_id: authUserId,
        };
      }
      if (needsNameUpdate) {
        updatePayload.name = dbUser.name;
      }

      const { error: updErr } = await sb
        .from('profiles')
        .update(updatePayload)
        .eq('user_id', dbUser.id);

      if (updErr) {
        return {
          ok: false,
          reason: 'db_error',
          message: 'Erro ao vincular metadados do perfil.',
        };
      }
    }

    return { ok: true };
  }

  const nowIso = new Date().toISOString();
  const { error: upsertErr } = await sb.from('profiles').upsert(
    [
      {
        user_id: dbUser.id,
        name: dbUser.name,
        xp: 0,
        level: 1,
        metadata: { supabase_auth_id: authUserId },
        updated_at: nowIso,
      },
    ],
    { onConflict: 'user_id', ignoreDuplicates: true }
  );

  if (upsertErr) {
    return {
      ok: false,
      reason: 'db_error',
      message: 'Erro ao inicializar perfil da usuária.',
    };
  }

  // Re-read in case of concurrent insert to guarantee metadata.supabase_auth_id is stored consistently
  const { data: postProfile } = await sb
    .from('profiles')
    .select('id, metadata')
    .eq('user_id', dbUser.id)
    .maybeSingle();

  if (postProfile) {
    const meta =
      postProfile.metadata && typeof postProfile.metadata === 'object' && !Array.isArray(postProfile.metadata)
        ? (postProfile.metadata as Record<string, any>)
        : {};
    if (meta.supabase_auth_id && meta.supabase_auth_id !== authUserId) {
      return {
        ok: false,
        reason: 'identity_conflict',
        message: 'Esta conta já está vinculada a outro identificador de autenticação.',
      };
    }
    if (!meta.supabase_auth_id) {
      await sb
        .from('profiles')
        .update({
          metadata: { ...meta, supabase_auth_id: authUserId },
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', dbUser.id);
    }
  }

  return { ok: true };
}

/**
 * Resolves a verified Supabase Auth user (UUID) to the corresponding domain user
 * in public.users (BIGINT) + public.profiles WITHOUT altering existing public.users
 * rows and WITHOUT allowing unverified accounts to assume existing IDs/roles.
 */
export async function resolveSupabaseAuthUser(
  sb: SupabaseClient,
  authUser: SupabaseAuthUser,
  options?: { preferredName?: string }
): Promise<IdentityResolutionResult> {
  const normalizedEmail = normalizeEmail(authUser.email);
  if (!normalizedEmail) {
    return {
      status: 'missing_email',
      user: null,
      error: 'Conta autenticada sem e-mail associado.',
      code: 'AUTH_EMAIL_MISSING',
    };
  }

  const emailVerified = isSupabaseAuthEmailVerified(authUser);

  // 1. Direct lookup via already-established UUID link in public.profiles.metadata
  const { data: linkedProfile, error: linkedProfErr } = await sb
    .from('profiles')
    .select('user_id, metadata')
    .eq('metadata->>supabase_auth_id', authUser.id)
    .maybeSingle();

  if (linkedProfErr) {
    return {
      status: 'db_error',
      user: null,
      error: 'Erro ao consultar vínculo de perfil.',
      code: 'PROFILE_LOOKUP_ERROR',
    };
  }

  if (linkedProfile?.user_id) {
    const { data: boundUser, error: boundUserErr } = await sb
      .from('users')
      .select('id, name, email, role')
      .eq('id', linkedProfile.user_id)
      .maybeSingle();

    if (boundUserErr) {
      return {
        status: 'db_error',
        user: null,
        error: 'Erro ao consultar usuária vinculada.',
        code: 'USER_LOOKUP_ERROR',
      };
    }

    if (boundUser) {
      const boundEmail = normalizeEmail(boundUser.email);
      const role = (boundUser.role || 'student') as UserRole;

      if (boundEmail !== normalizedEmail) {
        return {
          status: 'identity_conflict',
          user: null,
          error: 'Divergência entre o e-mail autenticado e o perfil vinculado.',
          code: 'IDENTITY_CONFLICT',
        };
      }

      if ((role === 'admin' || role === 'teacher') && !emailVerified) {
        return {
          status: 'email_unverified',
          user: null,
          error: 'Confirme seu e-mail antes de acessar esta conta.',
          code: 'EMAIL_NOT_VERIFIED',
        };
      }

      return {
        status: 'ok',
        user: {
          id: Number(boundUser.id),
          auth_user_id: authUser.id,
          email: boundUser.email,
          name: boundUser.name,
          role,
          email_verified: emailVerified,
        },
      };
    }
  }

  // 2. Lookup existing domain user by normalized email (strict read-only on public.users)
  const { data: emailMatches, error: emailLookupErr } = await sb
    .from('users')
    .select('id, name, email, role')
    .ilike('email', escapeLikePattern(normalizedEmail))
    .limit(5);

  if (emailLookupErr) {
    return {
      status: 'db_error',
      user: null,
      error: 'Erro ao localizar conta por e-mail.',
      code: 'USER_LOOKUP_ERROR',
    };
  }

  const existingUser = (emailMatches || []).find((u: any) => normalizeEmail(u.email) === normalizedEmail) || null;

  if (existingUser) {
    // SECURITY GATE: Never allow an unconfirmed auth account to claim an existing public.users row
    // (especially admin or teacher accounts).
    if (!emailVerified) {
      return {
        status: 'email_unverified',
        user: null,
        error: 'Confirme seu e-mail antes de acessar esta conta.',
        code: 'EMAIL_NOT_VERIFIED',
      };
    }

    const bindResult = await ensureProfileBound(sb, existingUser, authUser.id);
    if (!bindResult.ok) {
      return {
        status: bindResult.reason,
        user: null,
        error: bindResult.message,
        code: bindResult.reason === 'identity_conflict' ? 'IDENTITY_CONFLICT' : 'PROFILE_SYNC_ERROR',
      };
    }

    return {
      status: 'ok',
      user: {
        id: Number(existingUser.id),
        auth_user_id: authUser.id,
        email: existingUser.email,
        name: existingUser.name,
        role: (existingUser.role || 'student') as UserRole,
        email_verified: emailVerified,
      },
    };
  }

  // 3. Brand-new user (no existing row in public.users): require verified email before provisioning
  if (!emailVerified) {
    return {
      status: 'email_unverified',
      user: null,
      error: 'Confirme seu e-mail pelo link enviado antes de acessar a plataforma.',
      code: 'EMAIL_NOT_VERIFIED',
    };
  }

  const resolvedName =
    (options?.preferredName && options.preferredName.trim()) ||
    (typeof authUser.user_metadata?.name === 'string' && authUser.user_metadata.name.trim()) ||
    (typeof authUser.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name.trim()) ||
    normalizedEmail.split('@')[0] ||
    'Aluna';

  const { data: createdUser, error: insertErr } = await sb
    .from('users')
    .insert([
      {
        name: resolvedName,
        email: normalizedEmail,
        password: 'supabase_auth_managed',
        role: 'student',
      },
    ])
    .select('id, name, email, role')
    .single();

  if (insertErr) {
    // Handle concurrent first-login insert race condition safely
    if (insertErr.code === '23505') {
      const { data: racedMatches } = await sb
        .from('users')
        .select('id, name, email, role')
        .ilike('email', escapeLikePattern(normalizedEmail))
        .limit(5);
      const racedUser = (racedMatches || []).find((u: any) => normalizeEmail(u.email) === normalizedEmail);
      if (racedUser) {
        const bindResult = await ensureProfileBound(sb, racedUser, authUser.id);
        if (!bindResult.ok) {
          return {
            status: bindResult.reason,
            user: null,
            error: bindResult.message,
            code: bindResult.reason === 'identity_conflict' ? 'IDENTITY_CONFLICT' : 'PROFILE_SYNC_ERROR',
          };
        }
        return {
          status: 'ok',
          user: {
            id: Number(racedUser.id),
            auth_user_id: authUser.id,
            email: racedUser.email,
            name: racedUser.name,
            role: (racedUser.role || 'student') as UserRole,
            email_verified: emailVerified,
          },
        };
      }
    }

    return {
      status: 'db_error',
      user: null,
      error: 'Erro ao criar registro de usuária na plataforma.',
      code: 'USER_CREATE_ERROR',
    };
  }

  const bindResult = await ensureProfileBound(sb, createdUser, authUser.id);
  if (!bindResult.ok) {
    return {
      status: bindResult.reason,
      user: null,
      error: bindResult.message,
      code: bindResult.reason === 'identity_conflict' ? 'IDENTITY_CONFLICT' : 'PROFILE_SYNC_ERROR',
    };
  }

  return {
    status: 'ok',
    user: {
      id: Number(createdUser.id),
      auth_user_id: authUser.id,
      email: createdUser.email,
      name: createdUser.name,
      role: (createdUser.role || 'student') as UserRole,
      email_verified: emailVerified,
    },
  };
}
