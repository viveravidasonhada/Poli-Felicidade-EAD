import crypto from 'node:crypto';

export interface SafeUserRecord {
  id: number;
  name: string;
  email: string;
  role: 'student' | 'teacher' | 'admin';
  xp: number;
  level?: number;
  created_at?: string;
}

interface StoredInMemoryUser extends SafeUserRecord {
  passwordHash: string;
}

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.AUTH_TOKEN_SECRET?.trim() || process.env.JWT_SECRET?.trim() || EPHEMERAL_DEV_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash?: string | null): boolean {
  if (!password || !storedHash) return false;
  if (storedHash === 'supabase_auth_managed') return false;

  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  // Legacy plaintext compatibility for pre-existing database rows (constant-time compare)
  const a = Buffer.from(password, 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface SignedTokenPayload {
  sub: number;
  email: string;
  role: 'student' | 'teacher' | 'admin';
  name: string;
  iat: number;
  exp: number;
}

export function issueAuthToken(user: {
  id: number;
  email: string;
  role: 'student' | 'teacher' | 'admin';
  name: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SignedTokenPayload = {
    sub: Number(user.id),
    email: user.email,
    role: user.role,
    name: user.name,
    iat: nowSec,
    exp: nowSec + 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `pf.${encoded}.${signature}`;
}

export function verifyAuthToken(token: string): SignedTokenPayload | null {
  if (!token || !token.startsWith('pf.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [, encoded, signature] = parts;
  if (!encoded || !signature) return null;

  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedTokenPayload;
    if (!parsed || !parsed.sub || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export const IN_MEMORY_USERS: StoredInMemoryUser[] = [
  {
    id: 1,
    name: 'Poli Felicidade (Admin)',
    email: 'admin@polifelicidade.com.br',
    role: 'admin',
    xp: 1250,
    level: 5,
    created_at: '2026-01-01T00:00:00.000Z',
    passwordHash: hashPassword('PoliAdmin@2026'),
  },
  {
    id: 2,
    name: 'Mariana Silva',
    email: 'mariana.silva@exemplo.com',
    role: 'student',
    xp: 450,
    level: 2,
    created_at: '2026-02-10T00:00:00.000Z',
    passwordHash: hashPassword('Mariana@2026'),
  },
  {
    id: 3,
    name: 'Carla Dias',
    email: 'carla.dias@exemplo.com',
    role: 'student',
    xp: 200,
    level: 1,
    created_at: '2026-03-01T00:00:00.000Z',
    passwordHash: hashPassword('Carla@2026'),
  },
  {
    id: 4,
    name: 'Juliana Mendes',
    email: 'juliana.mendes@exemplo.com',
    role: 'student',
    xp: 850,
    level: 3,
    created_at: '2026-03-15T00:00:00.000Z',
    passwordHash: hashPassword('Juliana@2026'),
  },
  {
    id: 5,
    name: 'Luciana Ferreira (Mentora)',
    email: 'luciana@polifelicidade.com.br',
    role: 'teacher',
    xp: 900,
    level: 4,
    created_at: '2026-01-15T00:00:00.000Z',
    passwordHash: hashPassword('Luciana@2026'),
  },
];

export function toSafeUser(u: StoredInMemoryUser): SafeUserRecord {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    xp: u.xp,
    level: u.level,
    created_at: u.created_at,
  };
}
