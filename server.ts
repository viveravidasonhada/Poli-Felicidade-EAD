import dotenv from 'dotenv';
dotenv.config();

import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { createAdminRouter } from './server/routes/adminRoutes';
import { createCommercialRouter } from './server/routes/commercialRoutes';
import {
  IN_MEMORY_ORDERS,
  IN_MEMORY_ACCESS_GRANTS,
  SEED_PRODUCTS,
  SEED_QUESTIONS,
  IN_MEMORY_PROGRESS,
  IN_MEMORY_CERTIFICATES,
  checkUserEntitlement,
  computeOfferEffectivePrice,
  fetchCatalogProducts,
  fetchOffersForExperience,
  isOfferCurrentlyValid,
} from './server/services/commercial';
import {
  IN_MEMORY_USERS,
  toSafeUser,
  hashPassword,
  verifyPassword,
  issueAuthToken,
  verifyAuthToken,
} from './server/services/authService';
import { SEED_CONTENTS } from './server/services/contents';
import { pedagogicalStore } from './server/services/pedagogicalStore';
import { getSupabase, initSupabaseClient } from './server/services/supabaseClient';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json());

// Extend Express Request type to carry user
export interface AuthenticatedUser {
  id: number;
  auth_user_id?: string;
  email: string;
  name: string;
  role: 'student' | 'teacher' | 'admin';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser | null;
    }
  }
}

// ==============================================================================
// 1. DADOS DE SEEDING & FALLBACK DO ECOSSISTEMA POLI FELICIDADE
// ==============================================================================

export const SEED_EXPERIENCES = [
  {
    id: 1,
    slug: 'jornada-florescer',
    title: 'Jornada Florescer — Autoconhecimento, Propósito e Autoestima',
    description: 'Um percurso transformador de autodescoberta e reconexão feminina. Aprenda a honrar sua história, curar velhas feridas e expressar seu verdadeiro potencial no mundo.',
    type: 'journey',
    thumbnail_url: '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    price: 497,
    compare_at_price: 997,
    instructor_name: 'Poli Felicidade',
    duration: '21 Dias de Transformação',
    modules: [
      {
        id: 101,
        title: 'Módulo 1: O Despertar da Consciência Feminina',
        order_index: 1,
        lessons: [
          {
            id: 1001,
            module_id: 101,
            title: 'Vídeo de Abertura: Seja Muito Bem-Vinda à Sua Jornada',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: '## Bem-vinda à sua nova caminhada\n\nNesta primeira aula, vamos alinhar as intenções para os próximos 21 dias. Reserve um caderno de anotações e um copo de água.\n\n* Permita-se vivenciar cada etapa com calma e gentileza.\n* O florescer é um processo natural e contínuo.',
            media_duration_seconds: 720,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 1002,
            module_id: 101,
            title: 'Meditação Guiada: Conexão com Seu Centro & Respiração Serena',
            content_type: 'meditation',
            media_url: '',
            content: 'Uma meditação suave de 10 minutos para acalmar a mente agitada e ancorar a sua presença no momento agora.',
            media_duration_seconds: 600,
            is_free_preview: false,
            order_index: 2,
          },
          {
            id: 1003,
            module_id: 101,
            title: 'Prática Diária: O Caderno das Intenções Claras',
            content_type: 'practice',
            content: '### Exercício de Ativação Diária\n\nHoje você vai escrever três frases poderosas sobre a mulher que você escolhe ser.\n\n1. **Eu sou grata por:** reconhecer minha força hoje.\n2. **Eu me permito:** soltar a necessidade de agradar a todos.\n3. **Minha intenção para hoje é:** respirar com presença antes de reagir.',
            media_duration_seconds: 400,
            is_free_preview: false,
            order_index: 3,
          }
        ]
      },
      {
        id: 102,
        title: 'Módulo 2: Curando Feridas Emocionais e Resgatando o Brilho',
        order_index: 2,
        lessons: [
          {
            id: 1004,
            module_id: 102,
            title: 'Vídeo: Como Desatar os Nós do Passado com Autoamor',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Compreenda a raiz dos medos inconscientes e aprenda a estabelecer limites com carinho e firmeza.',
            media_duration_seconds: 1200,
            is_free_preview: false,
            order_index: 4,
          },
          {
            id: 1005,
            module_id: 102,
            title: 'Caderno Terapêutico: Guia de Autoestima (PDF)',
            content_type: 'pdf',
            attachment_url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
            content: 'Baixe o caderno complementar para realizar as reflexões guiadas em família ou nos seus momentos a sós.',
            media_duration_seconds: 300,
            is_free_preview: false,
            order_index: 5,
          }
        ]
      }
    ]
  },
  {
    id: 2,
    slug: 'santuario-meditacoes',
    title: 'Santuário de Meditações Guiadas & Frequências Sonoras',
    description: 'Coleção completa e contínua de meditações em áudio para alívio do estresse, sono reparador, alinhamento dos chakras e frequências terapêuticas (432Hz e 528Hz).',
    type: 'library',
    thumbnail_url: '/poli_laptop.png',
    access_level: 'free_registered',
    status: 'published',
    price: 0,
    instructor_name: 'Poli Felicidade',
    duration: 'Acesso Livre para Membros',
    modules: [
      {
        id: 201,
        title: 'Meditações Matinais de Ativação e Calmaria',
        order_index: 1,
        lessons: [
          {
            id: 2001,
            module_id: 201,
            title: 'Meditação da Manhã Serena: Começando o Dia em Paz',
            content_type: 'meditation',
            content: 'Respire fundo e visualize uma luz dourada banhando cada célula do seu corpo antes de levantar da cama.',
            media_duration_seconds: 480,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 2002,
            module_id: 201,
            title: 'Frequência 528Hz: Cura Emocional e Amor Incondicional',
            content_type: 'audio',
            content: 'Frequência pura sintonizada para restauração do bem-estar e expansão da energia cardíaca.',
            media_duration_seconds: 900,
            is_free_preview: true,
            order_index: 2,
          }
        ]
      },
      {
        id: 202,
        title: 'Meditações Noturnas para Sono Profundo',
        order_index: 2,
        lessons: [
          {
            id: 2003,
            module_id: 202,
            title: 'Soltando as Cargas do Dia & Relaxamento Muscular',
            content_type: 'meditation',
            content: 'Entregue o dia que passou com gratidão e relaxe todo o corpo da cabeça aos pés.',
            media_duration_seconds: 720,
            is_free_preview: true,
            order_index: 3,
          }
        ]
      }
    ]
  },
  {
    id: 3,
    slug: 'imersao-mulher-plena',
    title: 'Imersão Mulher Plena — 7 Dias de Desintoxicação Mental',
    description: 'Uma imersão intensiva e prática para esvaziar a mente da sobrecarga invisível e renovar suas energias para viver com leveza e clareza.',
    type: 'immersion',
    thumbnail_url: '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    price: 297,
    compare_at_price: 597,
    instructor_name: 'Poli Felicidade',
    duration: '7 Dias Intensivos',
    modules: [
      {
        id: 301,
        title: 'Ciclo de Desaceleração e Presença',
        order_index: 1,
        lessons: [
          {
            id: 3001,
            module_id: 301,
            title: 'Aula 1: A Sobrecarga Invisível da Mulher Moderna',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Entenda por que você se sente cansada mesmo dormindo e como quebrar o ciclo da pressa constante.',
            media_duration_seconds: 900,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 3002,
            module_id: 301,
            title: 'Prática: O Ritual da Desconexão Consciente',
            content_type: 'practice',
            content: 'Técnica de 15 minutos para desligar estímulos digitais e reconectar com seus sentidos.',
            media_duration_seconds: 600,
            is_free_preview: false,
            order_index: 2,
          }
        ]
      }
    ]
  },
  {
    id: 4,
    slug: 'mentoria-despertar',
    title: 'Mentoria Despertar Feminino — Encontros e Direcionamento',
    description: 'Acompanhamento próximo com encontros ao vivo, estudo de casos reais, direcionamento pessoal e comunidade de apoio mútuo.',
    type: 'mentorship',
    thumbnail_url: '/poli_laptop.png',
    access_level: 'paid',
    status: 'published',
    price: 997,
    compare_at_price: 1800,
    instructor_name: 'Poli Felicidade',
    duration: '6 Meses de Acompanhamento',
    modules: [
      {
        id: 401,
        title: 'Gravações dos Encontros de Mentoria',
        order_index: 1,
        lessons: [
          {
            id: 4001,
            module_id: 401,
            title: 'Encontro 01: Identidade, Posicionamento e Autoestima',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Replay do encontro de alinhamento com as mentoradas da turma.',
            media_duration_seconds: 3600,
            is_free_preview: false,
            order_index: 1,
          },
          {
            id: 4002,
            module_id: 401,
            title: 'Guia de Exercícios e Metas da Mentoria (PDF)',
            content_type: 'pdf',
            attachment_url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
            content: 'Plano de ação e metas para o semestre.',
            media_duration_seconds: 300,
            is_free_preview: false,
            order_index: 2,
          }
        ]
      }
    ]
  },
  {
    id: 5,
    slug: 'retiro-digital-calmaria',
    title: 'Retiro Digital da Calmaria Interior & Presença',
    description: 'Um final de semana de imersão no silêncio, nutrição da alma e conexão consigo mesma, no conforto da sua própria casa.',
    type: 'retreat',
    thumbnail_url: '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    price: 397,
    compare_at_price: 797,
    instructor_name: 'Poli Felicidade',
    duration: 'Fim de Semana Imersivo',
    modules: [
      {
        id: 501,
        title: 'Sábado: O Silêncio Restaurador',
        order_index: 1,
        lessons: [
          {
            id: 5001,
            module_id: 501,
            title: 'Boas-Vindas ao Retiro: Preparando o Seu Santuário em Casa',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Como organizar seu espaço, chás, incensos e momentos de pausa.',
            media_duration_seconds: 900,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 5002,
            module_id: 501,
            title: 'Meditação Guiada: Aterramento e Soltura de Tensões',
            content_type: 'meditation',
            content: 'Sintonize a paz profunda e permita que o cansaço acumulado se dissipe.',
            media_duration_seconds: 900,
            is_free_preview: false,
            order_index: 2,
          }
        ]
      }
    ]
  },
  {
    id: 6,
    slug: 'curso-autocuidado-limites',
    title: 'Curso Prático: Autocuidado Sem Culpa e Limites Saudáveis',
    description: 'Aprenda a dizer não sem sentir que está sendo egoísta e aprenda a priorizar sua energia emocional nas relações diárias.',
    type: 'course',
    thumbnail_url: '/poli_laptop.png',
    access_level: 'free_registered',
    status: 'published',
    price: 0,
    instructor_name: 'Poli Felicidade',
    duration: '4 Aulas Práticas',
    modules: [
      {
        id: 601,
        title: 'Módulo Único: A Força do Posicionamento Amoroso',
        order_index: 1,
        lessons: [
          {
            id: 6001,
            module_id: 601,
            title: 'Aula 1: A Diferença entre Autoestima e Egoísmo',
            content_type: 'video',
            video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            content: 'Uma aula fundamental para todas as mulheres que se cobram demais.',
            media_duration_seconds: 1100,
            is_free_preview: true,
            order_index: 1,
          },
          {
            id: 6002,
            module_id: 601,
            title: 'Prática: Os 3 Círculos de Energia Pessoal',
            content_type: 'practice',
            content: 'Identifique onde sua energia está vazando e trace limites saudáveis hoje.',
            media_duration_seconds: 500,
            is_free_preview: true,
            order_index: 2,
          }
        ]
      }
    ]
  }
];

// ==============================================================================
// 2. MIDDLEWARES DE AUTENTICAÇÃO E SESSÃO SEGURA
// ==============================================================================

export const optionalAuth = async (req: Request, res: Response, next: NextFunction) => {
  const sb = getSupabase();
  req.user = null;

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.split(' ')[1];
  if (!token) return next();

  try {
    // 1. Tentar validação como token Supabase Auth JWT
    if (sb) {
      try {
        const { data: { user: authUser }, error } = await sb.auth.getUser(token);
        if (!error && authUser) {
          let { data: dbUser } = await sb
            .from('users')
            .select('id, name, email, role')
            .eq('email', authUser.email)
            .single();

          if (!dbUser) {
            const { data: newUser } = await sb
              .from('users')
              .insert([{
                name: authUser.user_metadata?.name || authUser.email?.split('@')[0] || 'Usuária',
                email: authUser.email,
                password: 'supabase_auth_managed',
                role: 'student'
              }])
              .select('id, name, email, role')
              .single();
            dbUser = newUser;
            if (dbUser) {
              try {
                await sb.from('profiles').upsert([{
                  user_id: dbUser.id,
                  name: dbUser.name,
                  xp: 0,
                  level: 1,
                }], { onConflict: 'user_id' });
              } catch {
                // ignore non-critical profile sync
              }
            }
          }

          if (dbUser) {
            req.user = {
              id: dbUser.id,
              auth_user_id: authUser.id,
              email: dbUser.email,
              name: dbUser.name,
              role: dbUser.role || 'student',
            };
            return next();
          }
        }
      } catch (sbAuthErr) {
        // Fallback para outros tipos de tokens se Supabase Auth falhar
      }
    }

    // 2. Tentar validação de token HMAC assinado da plataforma (pf.<payload>.<sig>)
    const payload = verifyAuthToken(token);
    if (payload) {
      if (sb) {
        const { data: dbUser } = await sb
          .from('users')
          .select('id, name, email, role')
          .eq('id', payload.sub)
          .single();

        if (dbUser) {
          req.user = {
            id: dbUser.id,
            auth_user_id: String(dbUser.id),
            email: dbUser.email,
            name: dbUser.name,
            role: (dbUser.role || 'student') as AuthenticatedUser['role'],
          };
          return next();
        }
      } else {
        const memUser = IN_MEMORY_USERS.find(u => u.id === payload.sub);
        if (memUser) {
          req.user = {
            id: memUser.id,
            auth_user_id: String(memUser.id),
            email: memUser.email,
            name: memUser.name,
            role: memUser.role,
          };
          return next();
        }
      }
    }
  } catch (err) {
    console.warn('Erro na validação do token opcional:', err);
  }

  next();
};

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  await optionalAuth(req, res, () => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Autenticação necessária para acessar este recurso',
        code: 'UNAUTHORIZED'
      });
    }
    next();
  });
};

export const requireAdmin = async (req: Request, res: Response, next: NextFunction) => {
  await optionalAuth(req, res, () => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Autenticação necessária para acessar este recurso.',
        code: 'UNAUTHORIZED'
      });
    }
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        error: 'Você não tem permissão para realizar esta ação administrativa.',
        code: 'FORBIDDEN_ADMIN_ONLY'
      });
    }
    next();
  });
};

export const requireTeacherOrAdmin = async (req: Request, res: Response, next: NextFunction) => {
  await optionalAuth(req, res, () => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Autenticação necessária para acessar este recurso.',
        code: 'UNAUTHORIZED'
      });
    }
    if (req.user.role !== 'admin' && req.user.role !== 'teacher') {
      return res.status(403).json({
        error: 'Acesso restrito à equipe pedagógica e administrativa.',
        code: 'FORBIDDEN'
      });
    }
    next();
  });
};


// A inicialização do Supabase e do PedagogicalStore ocorre de forma ordenada em bootstrap()

// ==============================================================================
// 3. MOTOR DE DIREITOS DE ACESSO (ENTITLEMENTS ENGINE)
// ==============================================================================

export async function canUserAccessExperience(
  userId: number | null,
  experienceId: number,
  options?: { allowAdminPreview?: boolean }
): Promise<{
  hasAccess: boolean;
  accessLevel: string;
  reason: string;
  validUntil?: string | null;
  isAdminPreview?: boolean;
}> {
  const exp = await pedagogicalStore.getExperienceById(experienceId);
  const expAccessLevel = exp?.access_level || 'paid';
  const expAccessMode = exp?.access_mode || (expAccessLevel === 'public' || expAccessLevel === 'free_registered' ? 'free' : expAccessLevel === 'restricted' ? 'restricted' : 'paid');

  if (expAccessLevel === 'public') {
    return { hasAccess: true, accessLevel: 'public', reason: 'Conteúdo público e aberto', isAdminPreview: false };
  }

  if (expAccessMode === 'free' || expAccessLevel === 'free_registered') {
    if (userId) {
      return { hasAccess: true, accessLevel: 'free_registered', reason: 'Acesso liberado para membro cadastrado', isAdminPreview: false };
    }
    return { hasAccess: false, accessLevel: 'free_registered', reason: 'Requer cadastro gratuito', isAdminPreview: false };
  }

  const blockedLevel = expAccessMode === 'restricted' ? 'restricted' : 'paid';

  if (!userId) {
    return {
      hasAccess: false,
      accessLevel: blockedLevel,
      reason: blockedLevel === 'restricted' ? 'Experiência restrita a alunas autorizadas' : 'Requer login e direito de acesso',
      isAdminPreview: false,
    };
  }

  const sb = getSupabase();

  // 1. Consulta motor de Entitlements (Múltiplas origens de direito: compras independentes, concessões manuais, etc.)
  const entitlement = await checkUserEntitlement(sb, userId, experienceId);
  if (entitlement.hasValidOrigin && entitlement.primaryOrigin) {
    const origin = entitlement.primaryOrigin;
    const originDesc = origin.origin_type === 'purchase'
      ? `Compra ativa (Pedido #${origin.origin_id})`
      : origin.origin_type === 'manual_grant'
      ? 'Concessão manual administrativa'
      : origin.origin_type === 'free_tier'
      ? 'Acesso livre'
      : origin.origin_type;

    return {
      hasAccess: true,
      accessLevel: 'paid',
      reason: `Acesso concedido via ${originDesc}`,
      validUntil: origin.valid_until,
      isAdminPreview: false,
    };
  }

  // 2. Fallback enrollments legadas (se houver migração em andamento)
  if (sb) {
    try {
      const { data: legacyEnrollment } = await sb
        .from('enrollments')
        .select('id, status')
        .eq('user_id', userId)
        .eq('course_id', experienceId)
        .eq('status', 'active')
        .single();

      if (legacyEnrollment) {
        return { hasAccess: true, accessLevel: 'paid', reason: 'Acesso concedido via matrícula anterior', isAdminPreview: false };
      }
    } catch (err) {
      console.warn('Erro ao consultar enrollments legadas:', err);
    }
  }

  // 3. Pré-visualização pedagógica / administrativa explícita (somente quando solicitado pelo visualizador de conteúdo)
  if (options?.allowAdminPreview) {
    if (sb) {
      try {
        const { data: user } = await sb.from('users').select('role').eq('id', userId).single();
        if (user && (user.role === 'admin' || user.role === 'teacher')) {
          return { 
            hasAccess: true, 
            accessLevel: 'admin_preview', 
            reason: 'Visualização de Gestão Administrativa / Pedagógica', 
            isAdminPreview: true 
          };
        }
      } catch (err) {
        console.warn('Erro ao checar role no Supabase:', err);
      }
    } else {
      const memUser = IN_MEMORY_USERS.find(u => u.id === userId);
      if (memUser && (memUser.role === 'admin' || memUser.role === 'teacher')) {
        return {
          hasAccess: true,
          accessLevel: 'admin_preview',
          reason: 'Visualização de Gestão Administrativa / Pedagógica',
          isAdminPreview: true,
        };
      }
    }
  }

  return { hasAccess: false, accessLevel: blockedLevel, reason: 'Usuária não possui direito de acesso ativo para esta experiência', isAdminPreview: false };
}

export async function canUserAccessContent(
  userId: number | null, 
  contentId: number, 
  experienceId?: number,
  options?: { allowAdminPreview?: boolean }
): Promise<{
  hasAccess: boolean;
  reason: string;
  isFreePreview: boolean;
  isAdminPreview?: boolean;
}> {
  const content = await pedagogicalStore.getContentById(contentId);
  if (content) {
    if (content.is_free_preview) {
      return { hasAccess: true, reason: 'Degustação livre aberta', isFreePreview: true };
    }
    if (Array.isArray(content.used_in) && content.used_in.length > 0) {
      const targetExpId = experienceId || content.used_in[0].experience_id;
      const expAccess = await canUserAccessExperience(userId, targetExpId, options);
      return {
        hasAccess: expAccess.hasAccess,
        reason: expAccess.reason,
        isFreePreview: false,
        isAdminPreview: expAccess.isAdminPreview
      };
    }
  }

  if (experienceId) {
    const expAccess = await canUserAccessExperience(userId, experienceId, options);
    return { hasAccess: expAccess.hasAccess, reason: expAccess.reason, isFreePreview: false, isAdminPreview: expAccess.isAdminPreview };
  }

  return { hasAccess: false, reason: 'Conteúdo restrito', isFreePreview: false };
}

// ==============================================================================
// 4. ROTAS DO ECOSSISTEMA POLI FELICIDADE (FASE 2)
// ==============================================================================

/**
 * GET /api/auth/me
 */
app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const sb = getSupabase();
    if (!req.user) return res.status(401).json({ error: 'Não autorizado' });

    const now = new Date();
    let profile = { xp: 0, level: 1 };
    let activeEntitlementsCount = 0;

    if (sb) {
      const [{ data: dbProfile }, { data: grants }] = await Promise.all([
        sb.from('profiles').select('*').eq('user_id', req.user.id).maybeSingle(),
        sb.from('access_grants').select('id, experience_id, status, starts_at, valid_until').eq('user_id', req.user.id).eq('status', 'active'),
      ]);
      if (dbProfile) profile = dbProfile;
      const activeExpIds = new Set<number>();
      for (const g of grants || []) {
        const startsOk = !g.starts_at || new Date(g.starts_at) <= now;
        const expiresOk = !g.valid_until || new Date(g.valid_until) > now;
        if (startsOk && expiresOk) activeExpIds.add(Number(g.experience_id));
      }
      activeEntitlementsCount = activeExpIds.size;
    } else {
      const memUser = IN_MEMORY_USERS.find(u => u.id === req.user!.id);
      if (memUser) {
        profile = {
          xp: memUser.xp,
          level: memUser.level || Math.max(1, Math.floor(memUser.xp / 250) + 1),
        };
      }
      const activeExpIds = new Set<number>();
      for (const g of IN_MEMORY_ACCESS_GRANTS) {
        if (g.user_id !== req.user.id || g.status !== 'active') continue;
        const startsOk = !g.starts_at || new Date(g.starts_at) <= now;
        const expiresOk = !g.valid_until || new Date(g.valid_until) > now;
        if (startsOk && expiresOk) activeExpIds.add(Number(g.experience_id));
      }
      activeEntitlementsCount = activeExpIds.size;
    }

    res.json({
      user: { ...req.user, xp: profile.xp, level: profile.level },
      profile,
      active_entitlements_count: activeEntitlementsCount,
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar perfil da usuária' });
  }
});

/**
 * POST /api/auth/register
 * Cadastro seguro de usuária no ecossistema (role sempre 'student', senha com hash scrypt).
 */
app.post('/api/auth/register', optionalAuth, async (req, res) => {
  const { name, email, password } = req.body;
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ error: 'E-mail válido é obrigatório' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanName = (name && typeof name === 'string' ? name.trim() : '') || cleanEmail.split('@')[0] || 'Usuária';
  const isAuthenticatedSync = Boolean(req.user && req.user.email.toLowerCase() === cleanEmail);

  if (!isAuthenticatedSync && (!password || typeof password !== 'string' || password.length < 6)) {
    return res.status(400).json({ error: 'Defina uma senha com pelo menos 6 caracteres.' });
  }

  const passwordToStore = isAuthenticatedSync ? 'supabase_auth_managed' : hashPassword(password);
  const sb = getSupabase();

  if (sb) {
    try {
      const { data: existing, error: findErr } = await sb
        .from('users')
        .select('id, name, email, role')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (findErr) {
        console.error('Erro ao consultar usuária no registro:', findErr.message);
        return res.status(500).json({ error: 'Erro ao verificar cadastro existente' });
      }

      if (existing) {
        if (isAuthenticatedSync) {
          const { data: prof } = await sb
            .from('profiles')
            .select('xp, level')
            .eq('user_id', existing.id)
            .maybeSingle();
          const safeExisting = {
            ...existing,
            xp: Number(prof?.xp || 0),
            level: Number(prof?.level || 1),
          };
          const token = issueAuthToken(safeExisting);
          return res.json({ ...safeExisting, token });
        }
        return res.status(409).json({ error: 'Este e-mail já está cadastrado. Faça login para continuar.' });
      }

      const { data: newUser, error: insertError } = await sb
        .from('users')
        .insert([{
          name: cleanName,
          email: cleanEmail,
          password: passwordToStore,
          role: 'student',
        }])
        .select('id, name, email, role')
        .single();

      if (insertError) {
        console.error('Erro ao inserir em users:', insertError);
        return res.status(500).json({ error: 'Erro ao registrar usuária no banco de dados' });
      }

      if (newUser) {
        try {
          await sb.from('profiles').upsert([{
            user_id: newUser.id,
            name: newUser.name,
            xp: 0,
            level: 1,
          }], { onConflict: 'user_id' });
        } catch (profileErr) {
          console.warn('Perfil já existente ou erro ao criar perfil:', profileErr);
        }

        const safeCreated = { ...newUser, xp: 0, level: 1 };
        const token = issueAuthToken(safeCreated);
        return res.json({ ...safeCreated, token });
      }
    } catch (err: any) {
      console.error('Exceção no registro:', err);
      return res.status(500).json({ error: err.message || 'Erro interno no cadastro' });
    }
  }

  const existingMem = IN_MEMORY_USERS.find(u => u.email.toLowerCase() === cleanEmail);
  if (existingMem) {
    if (isAuthenticatedSync) {
      const safe = toSafeUser(existingMem);
      return res.json({ ...safe, token: issueAuthToken(safe) });
    }
    return res.status(409).json({ error: 'Este e-mail já está cadastrado. Faça login para continuar.' });
  }

  const nextId = IN_MEMORY_USERS.reduce((max, u) => Math.max(max, Number(u.id) || 0), 0) + 1;
  const createdUser = {
    id: nextId,
    name: cleanName,
    email: cleanEmail,
    role: 'student' as const,
    xp: 0,
    level: 1,
    created_at: new Date().toISOString(),
    passwordHash: passwordToStore,
  };
  IN_MEMORY_USERS.push(createdUser);

  const safe = toSafeUser(createdUser);
  return res.json({ ...safe, token: issueAuthToken(safe) });
});

/**
 * POST /api/auth/login
 * Autenticação segura com validação de senha e token HMAC assinado.
 */
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    return res.status(400).json({ error: 'E-mail e senha são obrigatórios' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const sb = getSupabase();

  if (sb) {
    try {
      const { data: dbUser, error } = await sb
        .from('users')
        .select('id, name, email, role, password')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (error) {
        console.error('Erro ao consultar credenciais em users:', error.message);
        return res.status(500).json({ error: 'Erro ao consultar credenciais' });
      }

      if (!dbUser || !verifyPassword(password, dbUser.password)) {
        return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      }

      const { data: dbProfile } = await sb
        .from('profiles')
        .select('xp, level')
        .eq('user_id', dbUser.id)
        .maybeSingle();

      const xp = Number(dbProfile?.xp || 0);
      const level = Number(dbProfile?.level || Math.max(1, Math.floor(xp / 250) + 1));

      const safeUser = {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: (dbUser.role || 'student') as AuthenticatedUser['role'],
        xp,
        level,
      };
      const token = issueAuthToken(safeUser);
      return res.json({ ...safeUser, token });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erro ao autenticar usuária' });
    }
  }

  const memUser = IN_MEMORY_USERS.find(u => u.email.toLowerCase() === cleanEmail);
  if (!memUser || !verifyPassword(password, memUser.passwordHash)) {
    return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
  }

  const safe = toSafeUser(memUser);
  return res.json({ ...safe, token: issueAuthToken(safe) });
});

/**
 * POST /api/auth/reset-password
 */
app.post('/api/auth/reset-password', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'E-mail é obrigatório' });
  res.json({ success: true, message: 'Instruções enviadas com sucesso para o e-mail informado.' });
});

/**
 * GET /api/experiences
 * Catálogo público e unificado do ecossistema, enriquecido com ofertas comerciais vigentes.
 */
app.get('/api/experiences', optionalAuth, async (req, res) => {
  try {
    const sb = getSupabase();
    const { type, access_level, search } = req.query;
    const isPrivileged = req.user && (req.user.role === 'admin' || req.user.role === 'teacher');

    const list = await pedagogicalStore.getAllExperiences({
      includeUnpublished: Boolean(isPrivileged),
      type: typeof type === 'string' ? type : undefined,
      access_level: typeof access_level === 'string' ? access_level : undefined,
      search: typeof search === 'string' ? search : undefined,
    });

    let catalogProducts: any[] = [];
    try {
      catalogProducts = await fetchCatalogProducts(sb, list, { includeInactive: false });
    } catch (catErr) {
      console.warn('Falha não crítica ao enriquecer ofertas do catálogo:', catErr);
    }

    const mapped = list.map((e: any) => {
      const accessMode =
        e.access_mode ||
        (e.access_level === 'public' || e.access_level === 'free_registered'
          ? 'free'
          : e.access_level === 'restricted'
          ? 'restricted'
          : 'paid');

      const matchingOffers: any[] = [];
      for (const prod of catalogProducts) {
        const linkedIds = Array.isArray(prod.experience_ids) ? prod.experience_ids.map(Number) : [];
        if (!linkedIds.includes(Number(e.id))) continue;
        for (const offer of prod.offers || []) {
          if (isOfferCurrentlyValid(offer)) {
            matchingOffers.push({
              ...offer,
              product_title: prod.title,
              product_slug: prod.slug,
              experiences: prod.experiences || [],
            });
          }
        }
      }
      matchingOffers.sort((a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));
      const defaultOffer = matchingOffers[0] || null;
      const pricing = defaultOffer ? computeOfferEffectivePrice(defaultOffer) : null;

      return {
        id: e.id,
        slug: e.slug,
        title: e.title,
        description: e.description,
        type: e.type,
        thumbnail_url: e.thumbnail_url,
        access_mode: accessMode,
        access_level: e.access_level,
        status: e.status,
        price: accessMode === 'free' ? 0 : (pricing?.effectivePrice ?? e.price ?? 0),
        compare_at_price:
          accessMode === 'free'
            ? undefined
            : pricing && pricing.originalPrice > pricing.effectivePrice
            ? pricing.originalPrice
            : e.compare_at_price,
        default_offer: accessMode === 'paid' ? defaultOffer : null,
        offers: accessMode === 'paid' ? matchingOffers : [],
        instructor_name: e.instructor_name,
        duration: e.duration,
        modules_count: e.modules_count,
        contents_count: e.contents_count,
      };
    });

    res.json(mapped);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar experiências', ...(err?.code ? { code: err.code } : {}) });
  }
});

/**
 * GET /api/experiences/:id
 * Detalhes completos da experiência com sanitização baseada em direitos de acesso + ofertas ativas.
 */
app.get('/api/experiences/:id', optionalAuth, async (req, res) => {
  try {
    const sb = getSupabase();
    const expId = parseInt(req.params.id, 10);
    if (isNaN(expId)) return res.status(400).json({ error: 'ID inválido' });

    const exp = await pedagogicalStore.getExperienceById(expId);
    if (!exp) return res.status(404).json({ error: 'Experiência não encontrada' });

    const entitlement = await canUserAccessExperience(req.user?.id || null, expId, { allowAdminPreview: true });

    if (exp.status !== 'published' && !entitlement.isAdminPreview) {
      return res.status(404).json({ error: 'Experiência não publicada ou indisponível' });
    }

    const sanitizedModules = (exp.modules || []).map((m: any) => ({
      id: m.id,
      title: m.title,
      order_index: m.order_index,
    }));

    const allLessons: any[] = [];
    (exp.modules || []).forEach((m: any) => {
      (m.lessons || []).forEach((l: any) => {
        if (l.status === 'draft' && !entitlement.isAdminPreview) {
          return;
        }

        if (entitlement.hasAccess || l.is_free_preview) {
          allLessons.push({ ...l, is_locked: false });
        } else {
          allLessons.push({
            id: l.id,
            module_id: l.module_id,
            title: l.title,
            content_type: l.content_type,
            is_free_preview: false,
            is_locked: true,
            media_duration_seconds: l.media_duration_seconds,
            order_index: l.order_index,
            content: 'Conteúdo exclusivo para alunas inscritas.',
            video_url: null,
            media_url: null,
            attachment_url: null,
          });
        }
      });
    });

    let activeOffers: any[] = [];
    const accessMode =
      exp.access_mode ||
      (exp.access_level === 'public' || exp.access_level === 'free_registered'
        ? 'free'
        : exp.access_level === 'restricted'
        ? 'restricted'
        : 'paid');

    if (accessMode === 'paid') {
      try {
        activeOffers = await fetchOffersForExperience(sb, expId, SEED_EXPERIENCES);
      } catch (offerErr) {
        console.warn('Erro ao carregar ofertas da experiência:', offerErr);
      }
    }

    const defaultOffer = activeOffers[0] || null;
    const pricing = defaultOffer ? computeOfferEffectivePrice(defaultOffer) : null;

    res.json({
      id: exp.id,
      slug: exp.slug,
      title: exp.title,
      description: exp.description,
      type: exp.type,
      thumbnail_url: exp.thumbnail_url,
      access_mode: accessMode,
      access_level: exp.access_level,
      status: exp.status,
      price: accessMode === 'free' ? 0 : (pricing?.effectivePrice ?? exp.price ?? 0),
      compare_at_price:
        accessMode === 'free'
          ? undefined
          : pricing && pricing.originalPrice > pricing.effectivePrice
          ? pricing.originalPrice
          : exp.compare_at_price,
      default_offer: defaultOffer,
      offers: activeOffers,
      instructor_name: exp.instructor_name,
      duration: exp.duration,
      has_access: entitlement.hasAccess,
      access_reason: entitlement.reason,
      valid_until: entitlement.validUntil || null,
      is_admin_preview: entitlement.isAdminPreview || false,
      modules: sanitizedModules,
      lessons: allLessons,
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao carregar experiência', ...(err?.code ? { code: err.code } : {}) });
  }
});

/**
 * POST /api/experiences/free-enroll
 * Inscrição instantânea exclusiva para experiências abertas ou gratuitas.
 */
app.post('/api/experiences/free-enroll', requireAuth, async (req, res) => {
  try {
    const { experienceId } = req.body;
    const expId = Number(experienceId);
    if (!expId) return res.status(400).json({ error: 'ID de experiência obrigatório' });

    const exp = await pedagogicalStore.getExperienceById(expId);
    if (!exp) return res.status(404).json({ error: 'Experiência não encontrada' });

    const isFreeExp = exp.access_mode === 'free' || exp.access_level === 'public' || exp.access_level === 'free_registered';
    if (!isFreeExp) {
      return res.status(403).json({
        error: 'Esta experiência não é gratuita e exige direito de acesso pago ou concessão autorizada.',
        code: 'FORBIDDEN_FREE_ENROLL',
      });
    }

    const sb = getSupabase();
    if (sb && req.user) {
      const { data: existingFreeGrant, error: findErr } = await sb
        .from('access_grants')
        .select('id, status')
        .eq('user_id', req.user.id)
        .eq('experience_id', expId)
        .eq('origin_type', 'free_tier')
        .maybeSingle();

      if (findErr) {
        return res.status(500).json({ error: `Erro ao verificar inscrição existente: ${findErr.message}` });
      }

      if (existingFreeGrant) {
        if (existingFreeGrant.status !== 'active') {
          const { error: updErr } = await sb
            .from('access_grants')
            .update({ status: 'active', updated_at: new Date().toISOString() })
            .eq('id', existingFreeGrant.id);
          if (updErr) {
            return res.status(400).json({ error: `Erro ao reativar inscrição gratuita: ${updErr.message}` });
          }
        }
      } else {
        const { error: insErr } = await sb.from('access_grants').insert([{
          user_id: req.user.id,
          experience_id: expId,
          origin_type: 'free_tier',
          origin_id: null,
          legacy_enrollment_id: null,
          status: 'active',
          valid_until: null,
        }]);
        if (insErr) {
          return res.status(400).json({ error: `Erro ao registrar inscrição gratuita: ${insErr.message}` });
        }
      }

      const { data: existingLegacy } = await sb
        .from('enrollments')
        .select('id')
        .eq('user_id', req.user.id)
        .eq('course_id', expId)
        .maybeSingle();

      if (!existingLegacy) {
        await sb.from('enrollments').insert([{
          user_id: req.user.id,
          course_id: expId,
          price_paid: 0,
          status: 'active',
        }]);
      }
    } else if (req.user) {
      const nowIso = new Date().toISOString();
      const existing = IN_MEMORY_ACCESS_GRANTS.find(
        g => g.user_id === req.user!.id && g.experience_id === expId && g.origin_type === 'free_tier'
      );
      if (existing) {
        existing.status = 'active';
        existing.updated_at = nowIso;
      } else {
        IN_MEMORY_ACCESS_GRANTS.push({
          id: Date.now(),
          user_id: req.user.id,
          experience_id: expId,
          origin_type: 'free_tier',
          origin_id: null,
          status: 'active',
          valid_until: null,
          created_at: nowIso,
          updated_at: nowIso,
        });
      }
    }

    res.json({ success: true, message: 'Inscrição gratuita realizada com sucesso!' });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao realizar inscrição gratuita' });
  }
});

/**
 * GET /api/me/experiences
 * Lista experiências com direito de acesso ativo + experiências gratuitas disponíveis da usuária autenticada.
 */
app.get('/api/me/experiences', requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const sb = getSupabase();
    let completedLessonIds: number[] = [];
    let userGrants: any[] = [];

    if (sb) {
      const [{ data: legacyProg }, { data: newProg }, { data: dbGrants }] = await Promise.all([
        sb.from('lesson_progress').select('lesson_id').eq('user_id', userId),
        sb.from('content_progress').select('content_id').eq('user_id', userId).eq('completed', true),
        sb.from('access_grants').select('*').eq('user_id', userId),
      ]);
      const merged = new Set<number>([
        ...(legacyProg || []).map((p: any) => Number(p.lesson_id)),
        ...(newProg || []).map((p: any) => Number(p.content_id)),
      ]);
      completedLessonIds = Array.from(merged);
      userGrants = dbGrants || [];
    } else {
      completedLessonIds = Array.from(IN_MEMORY_PROGRESS.get(userId) || []);
      userGrants = IN_MEMORY_ACCESS_GRANTS.filter(g => g.user_id === userId);
    }

    const now = new Date();
    const activeGrantsByExp = new Map<number, any>();
    for (const g of userGrants) {
      if (g.status !== 'active') continue;
      const startsOk = !g.starts_at || new Date(g.starts_at) <= now;
      const expiresOk = !g.valid_until || new Date(g.valid_until) > now;
      if (startsOk && expiresOk && !activeGrantsByExp.has(Number(g.experience_id))) {
        activeGrantsByExp.set(Number(g.experience_id), g);
      }
    }

    const accessibleExperiences: any[] = [];
    const publishedExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: false });

    for (const expSummary of publishedExps) {
      const accessCheck = await canUserAccessExperience(userId, expSummary.id);
      const activeGrant = activeGrantsByExp.get(Number(expSummary.id));
      const accessMode =
        expSummary.access_mode ||
        (expSummary.access_level === 'public' || expSummary.access_level === 'free_registered'
          ? 'free'
          : expSummary.access_level === 'restricted'
          ? 'restricted'
          : 'paid');

      if (accessCheck.hasAccess || accessMode === 'free') {
        const fullExp = await pedagogicalStore.getExperienceById(expSummary.id);
        const totalLessons = fullExp?.contents_count || 0;
        let completedCount = 0;

        if (fullExp && Array.isArray(fullExp.modules)) {
          completedCount = fullExp.modules.reduce((sum: number, m: any) => {
            return sum + (m.lessons || []).filter((l: any) => completedLessonIds.includes(l.id)).length;
          }, 0);
        }

        const progressPercentage = totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0;
        const isEnrolled = Boolean(activeGrant) || (accessCheck.hasAccess && accessMode !== 'free') || completedCount > 0;

        accessibleExperiences.push({
          id: expSummary.id,
          slug: expSummary.slug,
          title: expSummary.title,
          description: expSummary.description,
          type: expSummary.type,
          thumbnail_url: expSummary.thumbnail_url,
          access_mode: accessMode,
          access_level: expSummary.access_level,
          price: expSummary.price,
          instructor_name: expSummary.instructor_name,
          duration: expSummary.duration,
          is_enrolled: isEnrolled,
          has_access: accessCheck.hasAccess,
          grant_status: activeGrant?.status || (accessMode === 'free' ? 'free_available' : 'active'),
          origin_type: activeGrant?.origin_type || (accessMode === 'free' ? 'free_tier' : null),
          progress_percentage: progressPercentage,
          total_contents: totalLessons,
          completed_contents: completedCount,
          valid_until: accessCheck.validUntil || null,
          access_reason: accessCheck.reason,
        });
      }
    }

    res.json(accessibleExperiences);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar experiências da usuária' });
  }
});

/**
 * GET /api/me/access-history
 * Histórico completo de concessões de acesso (ativas, expiradas, revogadas) e pedidos da aluna.
 */
app.get('/api/me/access-history', requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const sb = getSupabase();
    const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
    const expMap = new Map<number, any>(allExps.map((e: any) => [Number(e.id), e]));

    if (sb) {
      const [{ data: grants, error: grantErr }, { data: orders, error: orderErr }] = await Promise.all([
        sb.from('access_grants').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
        sb.from('orders').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      ]);

      if (grantErr) return res.status(500).json({ error: grantErr.message });
      if (orderErr) return res.status(500).json({ error: orderErr.message });

      const orderIds = (orders || []).map((o: any) => o.id);
      let items: any[] = [];
      let payments: any[] = [];
      if (orderIds.length > 0) {
        const [{ data: dbItems }, { data: dbPayments }] = await Promise.all([
          sb.from('order_items').select('*').in('order_id', orderIds),
          sb.from('payments').select('*').in('order_id', orderIds),
        ]);
        items = dbItems || [];
        payments = dbPayments || [];
      }

      const enrichedGrants = (grants || []).map((g: any) => {
        const exp = expMap.get(Number(g.experience_id));
        return {
          ...g,
          experience_title: exp?.title || `Experiência #${g.experience_id}`,
          experience_type: exp?.type || 'journey',
          experience_slug: exp?.slug,
        };
      });

      const enrichedOrders = (orders || []).map((o: any) => ({
        ...o,
        items: items.filter((it: any) => Number(it.order_id) === Number(o.id)),
        payment: payments.find((p: any) => Number(p.order_id) === Number(o.id)) || null,
      }));

      return res.json({ grants: enrichedGrants, orders: enrichedOrders });
    }

    const enrichedGrants = IN_MEMORY_ACCESS_GRANTS
      .filter(g => g.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map(g => {
        const exp = expMap.get(Number(g.experience_id));
        return {
          ...g,
          experience_title: exp?.title || `Experiência #${g.experience_id}`,
          experience_type: exp?.type || 'journey',
          experience_slug: exp?.slug,
        };
      });

    const enrichedOrders = IN_MEMORY_ORDERS
      .filter(o => o.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    res.json({ grants: enrichedGrants, orders: enrichedOrders });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar histórico de acessos' });
  }
});

/**
 * POST /api/certificates/generate
 * Valida autorização E 100% de conclusão antes de emitir certificado oficial (com idempotência).
 */
app.post('/api/certificates/generate', requireAuth, async (req, res) => {
  try {
    const { experienceId } = req.body;
    if (!experienceId || !req.user) return res.status(400).json({ error: 'Dados incompletos' });

    const expId = Number(experienceId);
    const exp = await pedagogicalStore.getExperienceById(expId);
    if (!exp) return res.status(404).json({ error: 'Experiência não encontrada' });

    const accessCheck = await canUserAccessExperience(req.user.id, expId);
    if (!accessCheck.hasAccess) {
      return res.status(403).json({
        error: 'Você não possui direito de acesso a esta experiência para emitir certificado.',
        code: 'FORBIDDEN',
      });
    }

    const sb = getSupabase();
    let completedLessonIds: number[] = [];
    if (sb) {
      const [{ data: legacyProg }, { data: newProg }] = await Promise.all([
        sb.from('lesson_progress').select('lesson_id').eq('user_id', req.user.id),
        sb.from('content_progress').select('content_id').eq('user_id', req.user.id).eq('completed', true),
      ]);
      completedLessonIds = Array.from(new Set<number>([
        ...(legacyProg || []).map((p: any) => Number(p.lesson_id)),
        ...(newProg || []).map((p: any) => Number(p.content_id)),
      ]));
    } else {
      completedLessonIds = Array.from(IN_MEMORY_PROGRESS.get(req.user.id) || []);
    }

    const allLessonIds = (exp.modules || []).flatMap((m: any) => (m.lessons || []).map((l: any) => l.id));
    const isAllCompleted = allLessonIds.length > 0 && allLessonIds.every((id: number) => completedLessonIds.includes(id));

    if (!isAllCompleted) {
      return res.status(400).json({
        error: 'Progresso incompleto. Conclua 100% dos conteúdos antes de emitir o certificado.',
        code: 'PROGRESS_INCOMPLETE',
      });
    }

    if (sb) {
      const { data: existingCert } = await sb
        .from('certificates')
        .select('*')
        .eq('user_id', req.user.id)
        .eq('experience_id', exp.id)
        .maybeSingle();

      if (existingCert) {
        return res.json({
          success: true,
          certificate_code: existingCert.certificate_code,
          student_name: req.user.name,
          experience_title: exp.title,
          experience_type: exp.type,
          issued_at: new Date(existingCert.issued_at || existingCert.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }),
          is_reissued: true,
        });
      }
    } else {
      const existingMem = IN_MEMORY_CERTIFICATES.find(
        c => c.user_id === req.user!.id && c.experience_id === exp.id
      );
      if (existingMem) {
        return res.json({
          success: true,
          certificate_code: existingMem.certificate_code,
          student_name: existingMem.student_name,
          experience_title: existingMem.experience_title,
          experience_type: exp.type,
          issued_at: new Date(existingMem.issued_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }),
          is_reissued: true,
        });
      }
    }

    const certCode = `POLI-${exp.slug.toUpperCase().slice(0, 4)}-${req.user.id}-${Math.floor(1000 + Math.random() * 9000)}`;

    if (sb) {
      try {
        await sb.from('certificates').insert([{
          user_id: req.user.id,
          experience_id: exp.id,
          certificate_code: certCode,
          metadata: { student_name: req.user.name, experience_title: exp.title },
        }]);
      } catch (certErr) {
        console.warn('Erro ao registrar certificado no Supabase:', certErr);
      }
    } else {
      IN_MEMORY_CERTIFICATES.push({
        id: Date.now(),
        user_id: req.user.id,
        experience_id: exp.id,
        certificate_code: certCode,
        student_name: req.user.name,
        experience_title: exp.title,
        issued_at: new Date().toISOString(),
      });
    }

    res.json({
      success: true,
      certificate_code: certCode,
      student_name: req.user.name,
      experience_title: exp.title,
      experience_type: exp.type,
      issued_at: new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }),
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao emitir certificado' });
  }
});

/**
 * GET /api/certificates/:code
 */
app.get('/api/certificates/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const sb = getSupabase();

    if (sb) {
      const { data: cert } = await sb
        .from('certificates')
        .select('*, users(name), experiences(title)')
        .eq('certificate_code', code)
        .maybeSingle();
      if (cert) {
        return res.json({
          valid: true,
          certificate_code: cert.certificate_code,
          student_name: cert.users?.name || cert.metadata?.student_name || 'Aluna',
          experience_title: cert.experiences?.title || cert.metadata?.experience_title || 'Jornada',
          issuer: 'Poli Felicidade EAD',
          issued_at: cert.issued_at || cert.created_at,
          status: 'Autenticado Oficialmente',
        });
      }
      return res.status(404).json({ valid: false, error: 'Certificado não encontrado' });
    }

    const memCert = IN_MEMORY_CERTIFICATES.find(c => c.certificate_code === code);
    if (!memCert) {
      return res.status(404).json({ valid: false, error: 'Certificado não encontrado' });
    }

    res.json({
      valid: true,
      certificate_code: memCert.certificate_code,
      student_name: memCert.student_name,
      experience_title: memCert.experience_title,
      issuer: 'Poli Felicidade EAD',
      issued_at: memCert.issued_at,
      status: 'Autenticado Oficialmente',
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao validar certificado' });
  }
});

// ==============================================================================
// 5. ROTAS COMPATÍVEIS (LEGADO & PROGRESSO)
// ==============================================================================

app.get('/api/courses', async (req, res) => {
  try {
    const sb = getSupabase();
    if (sb) {
      const { data } = await sb.from('courses').select('*, users!teacher_id(name)');
      if (data && data.length > 0) {
        return res.json(data.map((c: any) => ({ ...c, teacher_name: c.users?.name || 'Poli Felicidade' })));
      }
    }

    const list = await pedagogicalStore.getAllExperiences({ includeUnpublished: false });
    const mapped = list.map((e: any) => ({
      id: e.id,
      title: e.title,
      description: e.description,
      teacher_name: e.instructor_name,
      thumbnail: e.thumbnail_url,
      price: e.price
    }));
    res.json(mapped);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao listar cursos' });
  }
});

app.get('/api/courses/:id', optionalAuth, async (req, res) => {
  try {
    const expId = parseInt(req.params.id, 10);
    if (isNaN(expId)) return res.status(400).json({ error: 'ID inválido' });

    const exp = await pedagogicalStore.getExperienceById(expId);
    if (!exp) return res.status(404).json({ error: 'Não encontrado' });

    const entitlement = await canUserAccessExperience(req.user?.id || null, expId, { allowAdminPreview: true });
    if (exp.status !== 'published' && !entitlement.isAdminPreview) {
      return res.status(404).json({ error: 'Experiência indisponível' });
    }

    const allLessons: any[] = [];
    (exp.modules || []).forEach((m: any) => {
      (m.lessons || []).forEach((l: any) => {
        if (l.status === 'draft' && !entitlement.isAdminPreview) return;
        if (entitlement.hasAccess || l.is_free_preview) {
          allLessons.push({
            id: l.id,
            module_id: l.module_id,
            title: l.title,
            content: l.content,
            video_url: l.video_url || '',
            media_url: l.media_url || '',
            content_type: l.content_type,
            attachment_url: l.attachment_url,
            order_index: l.order_index,
            is_free_preview: l.is_free_preview,
            is_locked: false,
          });
        } else {
          allLessons.push({
            id: l.id,
            module_id: l.module_id,
            title: l.title,
            content: 'Conteúdo exclusivo para alunas inscritas.',
            video_url: null,
            media_url: null,
            content_type: l.content_type,
            attachment_url: null,
            order_index: l.order_index,
            is_free_preview: false,
            is_locked: true,
          });
        }
      });
    });

    res.json({
      id: exp.id,
      title: exp.title,
      description: exp.description,
      thumbnail: exp.thumbnail_url,
      price: exp.price,
      has_access: entitlement.hasAccess,
      modules: (exp.modules || []).map((m: any) => ({ id: m.id, title: m.title, order_index: m.order_index })),
      lessons: allLessons,
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar curso' });
  }
});

app.get('/api/me/courses', requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const sb = getSupabase();
    let completedLessonIds: number[] = [];
    if (sb) {
      const [{ data: legacyProg }, { data: newProg }] = await Promise.all([
        sb.from('lesson_progress').select('lesson_id').eq('user_id', userId),
        sb.from('content_progress').select('content_id').eq('user_id', userId).eq('completed', true),
      ]);
      completedLessonIds = Array.from(new Set<number>([
        ...(legacyProg || []).map((p: any) => Number(p.lesson_id)),
        ...(newProg || []).map((p: any) => Number(p.content_id)),
      ]));
    } else {
      completedLessonIds = Array.from(IN_MEMORY_PROGRESS.get(userId) || []);
    }

    const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: false });
    const list: any[] = [];
    for (const expSummary of allExps) {
      const accessCheck = await canUserAccessExperience(userId, expSummary.id);
      if (!accessCheck.hasAccess) continue;
      const fullExp = await pedagogicalStore.getExperienceById(expSummary.id);
      const total = fullExp?.contents_count || 0;
      let completed = 0;
      if (fullExp && Array.isArray(fullExp.modules)) {
        completed = fullExp.modules.reduce((sum: number, m: any) => {
          return sum + (m.lessons || []).filter((l: any) => completedLessonIds.includes(l.id)).length;
        }, 0);
      }
      const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
      list.push({
        id: expSummary.id,
        title: expSummary.title,
        description: expSummary.description,
        teacher_name: expSummary.instructor_name,
        thumbnail: expSummary.thumbnail_url,
        price: expSummary.price,
        progress,
        total_lessons: total,
        completed_lessons: completed,
      });
    }

    res.json(list);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao listar cursos da usuária' });
  }
});

app.post('/api/progress', requireAuth, async (req, res) => {
  try {
    const sb = getSupabase();
    const targetUserId = req.user!.id;
    const lessonId = Number(req.body.lesson_id);
    const experienceId = req.body.experience_id ? Number(req.body.experience_id) : null;

    if (!lessonId) {
      return res.status(400).json({ error: 'lesson_id é obrigatório' });
    }

    const accessCheck = await canUserAccessContent(targetUserId, lessonId, experienceId || undefined, {
      allowAdminPreview: true,
    });
    if (!accessCheck.hasAccess) {
      return res.status(403).json({
        error: 'Você não possui acesso ativo a este conteúdo.',
        code: 'FORBIDDEN',
      });
    }

    if (req.user && (req.user.role === 'admin' || req.user.role === 'teacher')) {
      return res.json({
        success: true,
        xp_awarded: 0,
        is_preview: true,
        is_first_completion: false,
        message: 'Visualização em modo administrativo: progresso e XP não persistidos.',
      });
    }

    let xpAwarded = 0;

    if (sb) {
      let existingCpQuery = sb
        .from('content_progress')
        .select('id, completed, xp_awarded')
        .eq('user_id', targetUserId)
        .eq('content_id', lessonId);

      existingCpQuery = experienceId !== null
        ? existingCpQuery.eq('experience_id', experienceId)
        : existingCpQuery.is('experience_id', null);

      const [{ data: existingLegacy }, { data: existingCp, error: cpFindErr }] = await Promise.all([
        sb.from('lesson_progress').select('id').eq('user_id', targetUserId).eq('lesson_id', lessonId).maybeSingle(),
        existingCpQuery.maybeSingle(),
      ]);

      if (cpFindErr) {
        return res.status(500).json({ error: `Erro ao verificar progresso: ${cpFindErr.message}` });
      }

      const alreadyCompleted = Boolean(existingLegacy) || Boolean(existingCp?.completed);
      const nowIso = new Date().toISOString();

      if (existingCp) {
        const { error: cpUpdErr } = await sb
          .from('content_progress')
          .update({
            completed: true,
            completed_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', existingCp.id);
        if (cpUpdErr) {
          return res.status(400).json({ error: `Erro ao atualizar content_progress: ${cpUpdErr.message}` });
        }
      } else {
        const { error: cpInsErr } = await sb
          .from('content_progress')
          .insert([{
            user_id: targetUserId,
            content_id: lessonId,
            experience_id: experienceId,
            completed: true,
            xp_awarded: alreadyCompleted ? 0 : 50,
            completed_at: nowIso,
          }]);
        if (cpInsErr) {
          return res.status(400).json({ error: `Erro ao inserir content_progress: ${cpInsErr.message}` });
        }
      }

      if (!existingLegacy) {
        try {
          await sb.from('lesson_progress').insert([{ user_id: targetUserId, lesson_id: lessonId }]);
        } catch (err) {
          console.warn('Erro ao salvar lesson_progress legado:', err);
        }
      }

      if (!alreadyCompleted) {
        xpAwarded = 50;
        const { data: prof } = await sb.from('profiles').select('xp, level').eq('user_id', targetUserId).maybeSingle();
        const currentXP = Number(prof?.xp || 0);
        const nextXP = currentXP + 50;
        const nextLevel = Math.max(1, Math.floor(nextXP / 250) + 1);
        try {
          if (prof) {
            await sb.from('profiles').update({ xp: nextXP, level: nextLevel, updated_at: nowIso }).eq('user_id', targetUserId);
          } else {
            await sb.from('profiles').upsert([{
              user_id: targetUserId,
              name: req.user?.name || 'Aluna',
              xp: nextXP,
              level: nextLevel,
              updated_at: nowIso,
            }], { onConflict: 'user_id' });
          }
        } catch (err) {
          console.warn('Erro ao atualizar profiles.xp:', err);
        }
      }
    } else {
      let userSet = IN_MEMORY_PROGRESS.get(targetUserId);
      if (!userSet) {
        userSet = new Set<number>();
        IN_MEMORY_PROGRESS.set(targetUserId, userSet);
      }
      const alreadyCompleted = userSet.has(lessonId);
      userSet.add(lessonId);
      if (!alreadyCompleted) {
        xpAwarded = 50;
        const memUser = IN_MEMORY_USERS.find(u => u.id === targetUserId);
        if (memUser) {
          memUser.xp += 50;
          memUser.level = Math.max(1, Math.floor(memUser.xp / 250) + 1);
        }
      }
    }

    res.json({
      success: true,
      xp_awarded: xpAwarded,
      is_first_completion: xpAwarded > 0,
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao registrar progresso' });
  }
});

app.get('/api/me/progress', requireAuth, async (req, res) => {
  try {
    const sb = getSupabase();
    const userId = req.user!.id;

    if (req.user && (req.user.role === 'admin' || req.user.role === 'teacher')) {
      return res.json([]);
    }

    if (sb) {
      const [{ data: legacyProg }, { data: newProg }] = await Promise.all([
        sb.from('lesson_progress').select('lesson_id').eq('user_id', userId),
        sb.from('content_progress').select('content_id').eq('user_id', userId).eq('completed', true),
      ]);
      const merged = Array.from(new Set<number>([
        ...(legacyProg || []).map((p: any) => Number(p.lesson_id)),
        ...(newProg || []).map((p: any) => Number(p.content_id)),
      ]));
      return res.json(merged);
    }

    res.json(Array.from(IN_MEMORY_PROGRESS.get(userId) || []));
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar progresso' });
  }
});

app.get('/api/users/:id', requireAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) return res.status(400).json({ error: 'ID inválido' });

    const sb = getSupabase();
    if (sb) {
      const [{ data: userData }, { data: profData }] = await Promise.all([
        sb.from('users').select('id, name, email, role, created_at').eq('id', userId).maybeSingle(),
        sb.from('profiles').select('xp, level, avatar_url, bio').eq('user_id', userId).maybeSingle(),
      ]);
      if (!userData) return res.status(404).json({ error: 'Usuária não encontrada' });
      return res.json({
        ...userData,
        xp: Number(profData?.xp || 0),
        level: Number(profData?.level || 1),
        avatar_url: profData?.avatar_url || null,
        bio: profData?.bio || null,
      });
    }
    const memUser = IN_MEMORY_USERS.find(u => u.id === userId);
    if (!memUser) return res.status(404).json({ error: 'Usuária não encontrada' });
    res.json(toSafeUser(memUser));
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar usuária' });
  }
});

app.post('/api/purchase', requireAuth, async (_req, res) => {
  return res.status(410).json({
    error: 'Endpoint legado descontinuado. Utilize o fluxo comercial /api/checkout/create-order e /api/checkout/pay.',
    code: 'ENDPOINT_DEPRECATED',
  });
});

app.get('/api/lessons/:lessonId/questions', async (req, res) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const sb = getSupabase();

    if (sb) {
      const { data: rows, error } = await sb
        .from('questions')
        .select('*')
        .eq('lesson_id', lessonId)
        .order('created_at', { ascending: false });

      if (!error && rows) {
        const userIds = Array.from(new Set(rows.map((r: any) => Number(r.user_id)).filter(Boolean)));
        let userMap = new Map<number, string>();
        if (userIds.length > 0) {
          const { data: users } = await sb.from('users').select('id, name').in('id', userIds);
          userMap = new Map((users || []).map((u: any) => [Number(u.id), u.name]));
        }
        return res.json(rows.map((r: any) => ({
          id: r.id,
          lesson_id: r.lesson_id,
          content: r.content,
          answer: r.answer || null,
          answered_at: r.answered_at || null,
          created_at: r.created_at,
          user: { name: userMap.get(Number(r.user_id)) || 'Aluna' },
        })));
      }
    }

    const filtered = SEED_QUESTIONS
      .filter(q => Number(q.lesson_id) === lessonId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map(q => ({
        id: q.id,
        lesson_id: q.lesson_id,
        content: q.content,
        answer: q.answer,
        answered_at: q.answered_at,
        created_at: q.created_at,
        user: { name: q.user_name },
      }));

    res.json(filtered);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Erro ao carregar dúvidas da aula' });
  }
});

app.post('/api/questions', requireAuth, async (req, res) => {
  try {
    const { lesson_id, content, experience_id } = req.body;
    const lessonId = Number(lesson_id);
    const cleanContent = typeof content === 'string' ? content.trim() : '';
    if (!lessonId || !cleanContent) {
      return res.status(400).json({ error: 'Conteúdo e identificador da aula são obrigatórios.' });
    }

    const sb = getSupabase();
    if (sb) {
      const { data: inserted, error } = await sb
        .from('questions')
        .insert([{
          lesson_id: lessonId,
          user_id: req.user!.id,
          content: cleanContent,
        }])
        .select()
        .single();

      if (!error && inserted) {
        return res.json({
          ...inserted,
          user: { name: req.user!.name },
        });
      }
    }

    const exp = experience_id ? await pedagogicalStore.getExperienceById(Number(experience_id)) : null;
    const created = {
      id: Date.now(),
      lesson_id: lessonId,
      experience_id: experience_id ? Number(experience_id) : null,
      user_id: req.user!.id,
      user_name: req.user!.name,
      experience_title: exp?.title,
      content: cleanContent,
      answer: null,
      answered_by: null,
      answered_at: null,
      created_at: new Date().toISOString(),
    };
    SEED_QUESTIONS.unshift(created);

    res.json({
      id: created.id,
      lesson_id: created.lesson_id,
      user_id: created.user_id,
      content: created.content,
      created_at: created.created_at,
      user: { name: req.user!.name },
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Erro ao registrar dúvida' });
  }
});

// ==============================================================================
// 6. ROTAS DE COMPATIBILIDADE LEGADA PARA MANAGEMENT.TSX
// ==============================================================================

app.get('/api/users', requireTeacherOrAdmin, async (req, res) => {
  const sb = getSupabase();
  if (sb) {
    try {
      const { data } = await sb.from('users').select('id, name, email, role');
      if (data && data.length > 0) return res.json(data);
    } catch (err) {
      console.warn('Erro ao listar users:', err);
    }
  }
  res.json(IN_MEMORY_USERS.map(u => ({ id: u.id, name: u.name, email: u.email, role: u.role })));
});

app.get('/api/finance/stats', requireTeacherOrAdmin, async (req, res) => {
  const transactions = IN_MEMORY_ORDERS.filter(o => o.payment).map(o => ({
    id: o.payment?.id || o.id,
    amount: o.total_amount,
    created_at: o.created_at,
    user: o.user || { name: 'Aluna Poli' },
    course: { title: o.metadata?.product_title || 'Jornada Florescer' },
  }));

  const totalRevenue = transactions.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  res.json({
    transactions,
    totalRevenue,
    totalSales: transactions.length,
  });
});

app.get('/api/performance/enrollments', requireTeacherOrAdmin, async (req, res) => {
  const enrollments = IN_MEMORY_ACCESS_GRANTS.map(g => {
    const u = IN_MEMORY_USERS.find(user => user.id === g.user_id);
    return {
      id: g.id,
      user: { name: u?.name || `Aluna Poli #${g.user_id}`, email: u?.email || `aluna${g.user_id}@polifelicidade.com.br` },
      course: { title: SEED_EXPERIENCES.find(e => e.id === g.experience_id)?.title || 'Jornada Florescer' },
      status: g.status,
    };
  });
  res.json(enrollments);
});

app.post('/api/courses', requireAdmin, async (req, res) => {
  const { title, description, price, thumbnail } = req.body;
  const newCourse: any = {
    id: Date.now(),
    slug: (title || 'novo-curso').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    title,
    description,
    type: 'course',
    price: Number(price) || 0,
    thumbnail_url: thumbnail || '/poli_writing.png',
    access_level: 'paid',
    status: 'published',
    instructor_name: req.user?.name || 'Poli Felicidade',
    duration: '4 Semanas',
    modules: [],
  };
  SEED_EXPERIENCES.push(newCourse);
  res.json(newCourse);
});

app.put('/api/courses/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const exp = SEED_EXPERIENCES.find(e => e.id === id);
  if (!exp) return res.status(404).json({ error: 'Curso não encontrado' });
  Object.assign(exp, req.body);
  res.json(exp);
});

app.delete('/api/courses/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const idx = SEED_EXPERIENCES.findIndex(e => e.id === id);
  if (idx !== -1) SEED_EXPERIENCES.splice(idx, 1);
  res.json({ success: true });
});

app.post('/api/modules', requireAdmin, async (req, res) => {
  const { course_id, title } = req.body;
  const exp = SEED_EXPERIENCES.find(e => e.id === Number(course_id));
  if (!exp) return res.status(404).json({ error: 'Curso não encontrado' });
  const newMod = { id: Date.now(), title, order_index: exp.modules.length + 1, lessons: [] };
  exp.modules.push(newMod);
  res.json(newMod);
});

app.delete('/api/modules/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  for (const exp of SEED_EXPERIENCES) {
    const idx = exp.modules.findIndex((m: any) => m.id === id);
    if (idx !== -1) {
      exp.modules.splice(idx, 1);
      return res.json({ success: true });
    }
  }
  res.json({ success: true });
});

app.post('/api/lessons', requireAdmin, async (req, res) => {
  const { module_id, title, content, video_url, attachment_url } = req.body;
  for (const exp of SEED_EXPERIENCES) {
    const mod = exp.modules.find((m: any) => m.id === Number(module_id));
    if (mod) {
      const newLesson = {
        id: Date.now(),
        module_id: Number(module_id),
        title,
        content,
        content_type: 'video',
        video_url: video_url || '',
        attachment_url: attachment_url || '',
        media_duration_seconds: 600,
        is_free_preview: false,
        order_index: mod.lessons.length + 1,
      };
      mod.lessons.push(newLesson);
      return res.json(newLesson);
    }
  }
  res.status(404).json({ error: 'Módulo não encontrado' });
});

app.put('/api/lessons/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  for (const exp of SEED_EXPERIENCES) {
    for (const mod of exp.modules) {
      const lesson = mod.lessons.find((l: any) => l.id === id);
      if (lesson) {
        Object.assign(lesson, req.body);
        return res.json(lesson);
      }
    }
  }
  res.status(404).json({ error: 'Aula não encontrada' });
});

app.delete('/api/lessons/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  for (const exp of SEED_EXPERIENCES) {
    for (const mod of exp.modules) {
      const idx = mod.lessons.findIndex((l: any) => l.id === id);
      if (idx !== -1) {
        mod.lessons.splice(idx, 1);
        return res.json({ success: true });
      }
    }
  }
  res.json({ success: true });
});

app.put('/api/lessons/reorder', requireAdmin, async (req, res) => {
  const { lessons } = req.body;
  if (Array.isArray(lessons)) {
    for (const l of lessons) {
      for (const exp of SEED_EXPERIENCES) {
        for (const mod of exp.modules) {
          const found = mod.lessons.find((lesson: any) => lesson.id === l.id);
          if (found) found.order_index = l.order_index;
        }
      }
    }
  }
  res.json({ success: true });
});

app.put('/api/questions/:id/answer', requireTeacherOrAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const cleanAnswer = typeof req.body.answer === 'string' ? req.body.answer.trim() : '';
    if (!cleanAnswer) {
      return res.status(400).json({ error: 'O texto da resposta é obrigatório.' });
    }
    const nowIso = new Date().toISOString();
    const sb = getSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('questions')
        .update({ answer: cleanAnswer, answered_by: req.user?.id || null, answered_at: nowIso })
        .eq('id', id)
        .select()
        .maybeSingle();
      if (!error && data) {
        return res.json({ success: true, question: data, answered_at: nowIso });
      }
    }
    const q = SEED_QUESTIONS.find(item => Number(item.id) === id);
    if (!q) return res.status(404).json({ error: 'Dúvida não encontrada' });
    q.answer = cleanAnswer;
    q.answered_by = req.user?.id || null;
    q.answered_at = nowIso;
    res.json({ success: true, question: q, answered_at: nowIso });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Erro ao responder dúvida' });
  }
});

// ==============================================================================
// 7. MONTAGEM DOS ROUTERS DA FASE 3A (ADMIN & COMERCIAL)
// ==============================================================================

app.use('/api/admin', createAdminRouter(getSupabase, SEED_EXPERIENCES, requireAdmin, requireTeacherOrAdmin));
app.use('/api', createCommercialRouter(getSupabase, SEED_EXPERIENCES, optionalAuth, requireAuth));

// Middleware global de tratamento de erros da API (evita queda por erros assíncronos/síncronos)
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  const status = err?.statusCode || 500;
  console.error(`[API Error] ${req.method} ${req.originalUrl}:`, err?.message || err);
  if (!res.headersSent) {
    res.status(status).json({
      error: err?.message || 'Erro interno do servidor',
      ...(err?.code ? { code: err.code } : {}),
    });
  }
});

process.on('unhandledRejection', (reason: any) => {
  console.error('[Process] Unhandled promise rejection:', reason?.message || reason);
});


// ==============================================================================
// 6. BOOTSTRAP DO SERVIDOR
// ==============================================================================
async function bootstrap() {
  // Verifica conectividade DNS com o Supabase antes de inicializar o PedagogicalStore
  await initSupabaseClient();
  try {
    await pedagogicalStore.initialize(getSupabase, SEED_EXPERIENCES, SEED_CONTENTS);
  } catch (err: any) {
    console.warn('[Server] Inicialização do PedagogicalStore em modo resiliente:', err?.message || err);
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`Server running on http://localhost:${PORT}`));
}

bootstrap();
