export interface SafeUserRecord {
  id: number;
  name: string;
  email: string;
  role: 'student' | 'teacher' | 'admin';
  xp: number;
  level?: number;
  created_at?: string;
}

/**
 * Fallback de exibição somente leitura para cenários sem conectividade com o banco
 * durante desenvolvimento offline. Nenhuma senha, hash ou token próprio é mantido aqui;
 * a autenticação oficial ocorre exclusivamente via Supabase Auth.
 */
export const IN_MEMORY_USERS: SafeUserRecord[] = [
  {
    id: 1,
    name: 'Poli Felicidade (Admin)',
    email: 'viveravidasonhada@gmail.com',
    role: 'admin',
    xp: 1250,
    level: 5,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Mariana Silva',
    email: 'mariana.silva@exemplo.com',
    role: 'student',
    xp: 450,
    level: 2,
    created_at: '2026-02-10T00:00:00.000Z',
  },
  {
    id: 3,
    name: 'Carla Dias',
    email: 'carla.dias@exemplo.com',
    role: 'student',
    xp: 200,
    level: 1,
    created_at: '2026-03-01T00:00:00.000Z',
  },
  {
    id: 4,
    name: 'Juliana Mendes',
    email: 'juliana.mendes@exemplo.com',
    role: 'student',
    xp: 850,
    level: 3,
    created_at: '2026-03-15T00:00:00.000Z',
  },
  {
    id: 5,
    name: 'Luciana Ferreira (Mentora)',
    email: 'luciana@polifelicidade.com.br',
    role: 'teacher',
    xp: 900,
    level: 4,
    created_at: '2026-01-15T00:00:00.000Z',
  },
];

export function toSafeUser(u: SafeUserRecord): SafeUserRecord {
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
