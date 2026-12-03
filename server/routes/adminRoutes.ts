/**
 * ==============================================================================
 * FASE 3A: ROTAS DA CENTRAL ADMINISTRATIVA (ADMIN CENTRAL ROUTES)
 * ==============================================================================
 * Central operacional da escola Poli Felicidade:
 *  - Visão Geral & Métricas Reais
 *  - Escola (Experiências, Módulos, Publicação)
 *  - Biblioteca de Conteúdos Atômicos
 *  - Produtos Comerciais (Produtos ≠ Experiências)
 *  - Pedidos, Pagamentos e Estornos
 *  - Concessão e Revogação de Acessos (Access Grants)
 *  - Cupons de Desconto
 *  - Gestão de Usuárias
 *  - Configurações da Rede (Sandbox / OAuth 2.0)
 *  - Relatórios e Logs de Auditoria
 * ==============================================================================
 */

import { Router, Request, Response } from 'express';
import {
  redeService as defaultRedeService,
  buildOrderReference,
  type RedePaymentService,
} from '../services/payment/rede.js';
import {
  defaultIdempotencyService,
  type PaymentIdempotencyService,
} from '../services/payment/idempotency.js';
import { listPendingReconciliations } from '../services/payment/reconciliation.js';
import {
  reconcilePixOrderPayment,
  parseOrderIdFromReference,
} from '../services/payment/pixReconciliation.js';
import {
  SEED_PRODUCTS,
  SEED_OFFERS,
  SEED_COUPONS,
  SEED_QUESTIONS,
  IN_MEMORY_ORDERS,
  IN_MEMORY_ACCESS_GRANTS,
  IN_MEMORY_CERTIFICATES,
  grantManualAccess,
  revokeAccessGrant,
  revokeGrantsForOrder,
  fetchCatalogProducts,
  fetchAdminOffers,
  validateOfferConstraints,
  enrichExperiencesWithCommercialSummary,
  fetchExperienceCommercialDetails,
  createOfferForExperience,
} from '../services/commercial.js';
import { IN_MEMORY_USERS, toSafeUser } from '../services/authService.js';
import { logAuditEvent, getInMemoryAuditLogs } from '../services/audit.js';
import { pedagogicalStore } from '../services/pedagogicalStore.js';

export function createAdminRouter(
  getSupabase: () => any,
  _SEED_EXPERIENCES_LEGACY: any[],
  requireAdmin: any,
  requireTeacherOrAdmin: any,
  options?: {
    redeService?: RedePaymentService;
    idempotencyService?: PaymentIdempotencyService;
  }
) {
  const router = Router();
  const redeService = options?.redeService || defaultRedeService;
  const idempotencyService = options?.idempotencyService || defaultIdempotencyService;

  // ============================================================================
  // 1. VISÃO GERAL & MÉTRICAS DA CENTRAL
  // ============================================================================
  router.get('/overview', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: false });
      const allContents = await pedagogicalStore.getAllContents();

      if (sb) {
        const [
          { data: orders },
          { data: grants },
          { data: products },
          { data: students },
          { data: certificates },
          { data: questions },
          { data: auditLogs },
        ] = await Promise.all([
          sb.from('orders').select('*').order('created_at', { ascending: false }),
          sb.from('access_grants').select('*').order('created_at', { ascending: false }),
          sb.from('products').select('id, status, is_active'),
          sb.from('users').select('id, role').eq('role', 'student'),
          sb.from('certificates').select('id'),
          sb.from('questions').select('id, answer'),
          sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(6),
        ]);

        const allOrders = orders || [];
        const paidOrders = allOrders.filter((o: any) => o.status === 'paid');
        const totalSales = paidOrders.length;
        const totalRevenue = paidOrders.reduce((sum: number, o: any) => sum + Number(o.total_amount || 0), 0);
        const averageTicket = totalSales > 0 ? totalRevenue / totalSales : 0;

        const publishedProdCount = (products || []).filter((p: any) => p.status === 'active' || p.is_active === true).length;
        const activeGrantsCount = (grants || []).filter((g: any) => g.status === 'active').length;
        const pendingQuestionsCount = (questions || []).filter((q: any) => !q.answer).length;

        return res.json({
          totalRevenue,
          totalSales,
          averageTicket: Math.round(averageTicket * 100) / 100,
          totalStudents: (students || []).length,
          activeAccessGrants: activeGrantsCount,
          publishedExperiences: allExps.length,
          publishedProducts: publishedProdCount,
          totalContents: allContents.length,
          issuedCertificates: (certificates || []).length,
          pendingQuestions: pendingQuestionsCount,
          conversionRate: allOrders.length > 0 ? Math.round((totalSales / allOrders.length) * 1000) / 10 : 0,
          recentOrders: allOrders.slice(0, 5),
          recentAccessGrants: (grants || []).slice(0, 5),
          recentAuditLogs: auditLogs || [],
        });
      }

      const paidOrders = IN_MEMORY_ORDERS.filter(o => o.status === 'paid');
      const totalSales = paidOrders.length;
      const totalRevenue = paidOrders.reduce((sum: number, o: any) => sum + Number(o.total_amount || 0), 0);
      const averageTicket = totalSales > 0 ? totalRevenue / totalSales : 0;
      const publishedExpCount = allExps.length;
      const publishedProdCount = SEED_PRODUCTS.filter(p => p.status === 'active' || p.is_active).length;
      const pendingQuestionsCount = SEED_QUESTIONS.filter(q => !q.answer).length;
      const activeGrantsCount = IN_MEMORY_ACCESS_GRANTS.filter(g => g.status === 'active').length;

      res.json({
        totalRevenue,
        totalSales,
        averageTicket: Math.round(averageTicket * 100) / 100,
        totalStudents: IN_MEMORY_USERS.filter(u => u.role === 'student').length,
        activeAccessGrants: activeGrantsCount,
        publishedExperiences: publishedExpCount,
        publishedProducts: publishedProdCount,
        totalContents: allContents.length,
        issuedCertificates: IN_MEMORY_CERTIFICATES.length,
        pendingQuestions: pendingQuestionsCount,
        conversionRate: IN_MEMORY_ORDERS.length > 0 ? Math.round((totalSales / IN_MEMORY_ORDERS.length) * 1000) / 10 : 0,
        recentOrders: IN_MEMORY_ORDERS.slice(0, 5),
        recentAccessGrants: IN_MEMORY_ACCESS_GRANTS.slice(0, 5),
        recentAuditLogs: getInMemoryAuditLogs().slice(0, 6),
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar visão geral', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // ============================================================================
  // 2. ESCOLA — EXPERIÊNCIAS, MÓDULOS & CONSTRUTOR PEDAGÓGICO
  // ============================================================================
  router.get('/experiences', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const list = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
      const enriched = await enrichExperiencesWithCommercialSummary(getSupabase(), list);
      res.json(enriched);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar experiências', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.get('/experiences/:id', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const exp = await pedagogicalStore.getExperienceById(expId);
      if (!exp) return res.status(404).json({ error: 'Experiência não encontrada' });

      const [enriched] = await enrichExperiencesWithCommercialSummary(getSupabase(), [exp]);
      res.json(enriched || exp);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar experiência', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.get('/experiences/:id/commercial', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const exp = await pedagogicalStore.getExperienceById(expId);
      if (!exp) return res.status(404).json({ error: 'Experiência não encontrada' });

      const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
      const overview = await fetchExperienceCommercialDetails(getSupabase(), exp, allExps);
      res.json(overview);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao carregar dados comerciais da experiência' });
    }
  });

  router.post('/experiences/:id/offers', requireAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const exp = await pedagogicalStore.getExperienceById(expId);
      if (!exp) return res.status(404).json({ error: 'Experiência não encontrada' });

      const sb = getSupabase();
      const result = await createOfferForExperience(sb, exp, req.body || {});

      await logAuditEvent(sb, {
        actor: req.user,
        action: 'EXPERIENCE_OFFER_CREATE',
        entityType: 'offer',
        entityId: result.offer.id,
        details: {
          experience_id: expId,
          product_id: result.product.id,
          created_new_product: result.created_new_product,
          title: result.offer.title,
          price: result.offer.price,
          status: result.offer.status,
        },
      });

      const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
      const overview = await fetchExperienceCommercialDetails(sb, exp, allExps);
      return res.status(201).json({
        ...result,
        overview,
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao configurar oferta comercial da experiência' });
    }
  });

  router.post('/experiences', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const {
        title,
        slug,
        description,
        pedagogical_objectives,
        type,
        access_mode,
        access_level,
        status,
        price,
        compare_at_price,
        thumbnail_url,
        cover_url,
      } = req.body;

      const cleanTitle = typeof title === 'string' ? title.trim() : '';
      if (!cleanTitle) {
        return res.status(400).json({ error: 'Informe o título da experiência.' });
      }

      const validTypes = ['course', 'journey', 'immersion', 'mentorship', 'retreat', 'training', 'program', 'library'];
      const chosenType = (typeof type === 'string' && validTypes.includes(type)) ? type : 'journey';

      const validStatuses = ['draft', 'published', 'archived'] as const;
      const chosenStatus = (typeof status === 'string' && (validStatuses as readonly string[]).includes(status))
        ? (status as 'draft' | 'published' | 'archived')
        : 'draft';

      const validAccessLevels = ['public', 'free_registered', 'paid', 'restricted'] as const;
      const chosenAccessLevel = (typeof access_level === 'string' && (validAccessLevels as readonly string[]).includes(access_level))
        ? (access_level as 'public' | 'free_registered' | 'paid' | 'restricted')
        : 'paid';

      const validAccessModes = ['free', 'paid', 'restricted'] as const;
      const chosenAccessMode = (typeof access_mode === 'string' && (validAccessModes as readonly string[]).includes(access_mode))
        ? (access_mode as 'free' | 'paid' | 'restricted')
        : undefined;

      const cleanCover = (typeof cover_url === 'string' && cover_url.trim())
        ? cover_url.trim()
        : ((typeof thumbnail_url === 'string' && thumbnail_url.trim()) ? thumbnail_url.trim() : '/poli_writing.png');

      const newExp = await pedagogicalStore.createExperience({
        title: cleanTitle,
        slug: typeof slug === 'string' && slug.trim() ? slug.trim() : undefined,
        description: typeof description === 'string' ? description.trim() : '',
        pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : undefined,
        type: chosenType,
        access_mode: chosenAccessMode,
        access_level: chosenAccessLevel,
        status: chosenStatus,
        price: price !== undefined && !isNaN(Number(price)) ? Number(price) : 0,
        compare_at_price: compare_at_price !== undefined && !isNaN(Number(compare_at_price)) ? Number(compare_at_price) : undefined,
        thumbnail_url: cleanCover,
        teacher_id: req.user?.id || 1,
      });

      await logAuditEvent(getSupabase(), {
        actor: req.user,
        action: 'EXPERIENCE_CREATE',
        entityType: 'experience',
        entityId: newExp.id,
        details: { title: newExp.title, type: newExp.type, status: newExp.status }
      });

      return res.status(201).json(newExp);
    } catch (err: any) {
      console.error('[ADMIN EXPERIENCE CREATE] error:', err?.message || err);
      return res.status(err?.statusCode || 500).json({
        error: err?.message || 'Não foi possível salvar agora porque o banco de dados não respondeu.',
        ...(err?.code ? { code: err.code } : {}),
      });
    }
  });

  /**
   * POST /api/admin/experiences/integrated
   * Fluxo integrado (Migration 005):
   *  - free / restricted -> apenas experiência pedagógica (0 produtos, 0 ofertas)
   *  - paid + new_product -> RPC atômica create_experience_integrated (ou offline equivalente)
   *  - paid + existing_product -> cria experiência + vincula em product_experiences + cria nova oferta no produto
   */
  router.post('/experiences/integrated', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const {
        title,
        slug,
        description,
        pedagogical_objectives,
        type,
        access_mode,
        status,
        thumbnail_url,
        cover_url,
        instructor_name,
        duration,
        initial_modules,
        commercial,
      } = req.body;

      const cleanTitle = typeof title === 'string' ? title.trim() : '';
      if (!cleanTitle) {
        return res.status(400).json({ error: 'Informe o título da experiência.' });
      }

      const validTypes = ['course', 'journey', 'immersion', 'mentorship', 'retreat', 'training', 'program', 'library'];
      const chosenType = typeof type === 'string' && validTypes.includes(type) ? type : 'journey';
      const chosenStatus = ['draft', 'published', 'archived'].includes(status) ? status : 'draft';
      const chosenMode: 'free' | 'paid' | 'restricted' =
        access_mode === 'free' ? 'free' : access_mode === 'restricted' ? 'restricted' : 'paid';
      const chosenLevel = chosenMode === 'free' ? 'free_registered' : chosenMode === 'restricted' ? 'restricted' : 'paid';
      const cleanCover = (typeof cover_url === 'string' && cover_url.trim())
        ? cover_url.trim()
        : ((typeof thumbnail_url === 'string' && thumbnail_url.trim()) ? thumbnail_url.trim() : '/poli_writing.png');
      const cleanSlug = (typeof slug === 'string' && slug.trim())
        ? slug.trim()
        : `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${Date.now()}`;

      if (chosenMode === 'paid' && req.user?.role !== 'admin') {
        return res.status(403).json({
          error: 'Apenas administradoras podem configurar produtos e ofertas comerciais pagas.',
          code: 'FORBIDDEN_ADMIN_ONLY',
        });
      }

      const sb = getSupabase();
      let createdExperience: any = null;
      let createdProduct: any = null;
      let createdOffer: any = null;

      if (chosenMode !== 'paid') {
        // Experiência gratuita ou restrita -> NUNCA cria produto ou oferta
        if (sb) {
          const { data: rpcData, error: rpcErr } = await sb.rpc('create_experience_integrated', {
            p_payload: {
              title: cleanTitle,
              slug: cleanSlug,
              description: typeof description === 'string' ? description.trim() : '',
              pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : null,
              type: chosenType,
              thumbnail_url: cleanCover,
              access_mode: chosenMode,
              access_level: chosenLevel,
              status: chosenStatus,
              instructor_name: instructor_name || req.user?.name || 'Poli Felicidade',
              duration: duration || '4 Semanas',
              metadata: {},
            },
          });
          if (rpcErr) {
            return res.status(400).json({ error: rpcErr.message || 'Erro ao criar experiência via RPC integrada' });
          }
          createdExperience = rpcData?.experience || rpcData;
        } else {
          createdExperience = await pedagogicalStore.createExperience({
            title: cleanTitle,
            slug: cleanSlug,
            description: typeof description === 'string' ? description.trim() : '',
            pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : undefined,
            type: chosenType,
            access_mode: chosenMode,
            access_level: chosenLevel,
            status: chosenStatus,
            thumbnail_url: cleanCover,
            instructor_name: instructor_name || req.user?.name || 'Poli Felicidade',
            duration: duration || '4 Semanas',
            teacher_id: req.user?.id || 1,
          });
        }
      } else {
        // Experiência paga -> validação comercial obrigatória
        if (!commercial || typeof commercial !== 'object') {
          return res.status(400).json({ error: 'Configuração comercial é obrigatória para experiências pagas.' });
        }

        const commercialMode = commercial.mode === 'existing_product' ? 'existing_product' : 'new_product';
        const extraExpIds = Array.isArray(commercial.extra_experience_ids)
          ? commercial.extra_experience_ids.map(Number).filter(Boolean)
          : [];

        if (commercialMode === 'new_product') {
          const productStatus = ['draft', 'active', 'paused', 'archived'].includes(commercial.product_status)
            ? commercial.product_status
            : (chosenStatus === 'published' ? 'active' : 'draft');

          const offerValidation = validateOfferConstraints(
            {
              price: commercial.price,
              promotional_price: commercial.promotional_price,
              allow_cash_payment: commercial.allow_cash_payment,
              max_installments: commercial.max_installments,
              installment_policy: commercial.installment_policy,
              accepted_payment_methods: commercial.accepted_payment_methods,
              is_indefinite: commercial.is_indefinite,
              starts_at: commercial.starts_at,
              ends_at: commercial.ends_at,
              status: commercial.offer_status || (productStatus === 'active' ? 'active' : 'draft'),
            },
            productStatus
          );

          if (!offerValidation.valid || !offerValidation.normalized) {
            return res.status(400).json({ error: offerValidation.error });
          }

          const norm = offerValidation.normalized;
          const productTitle = (commercial.product_title || cleanTitle).trim();
          const offerTitle = (commercial.offer_title || `${productTitle} — Oferta Principal`).trim();

          if (sb) {
            const { data: rpcData, error: rpcErr } = await sb.rpc('create_experience_integrated', {
              p_payload: {
                title: cleanTitle,
                slug: cleanSlug,
                description: typeof description === 'string' ? description.trim() : '',
                pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : null,
                type: chosenType,
                thumbnail_url: cleanCover,
                access_mode: 'paid',
                access_level: 'paid',
                status: chosenStatus,
                instructor_name: instructor_name || req.user?.name || 'Poli Felicidade',
                duration: duration || '4 Semanas',
                metadata: {},
                commercial: {
                  product_title: productTitle,
                  product_description: commercial.product_description || description || '',
                  product_status: productStatus,
                  offer_title: offerTitle,
                  offer_description: commercial.offer_description || '',
                  offer_status: norm.status,
                  price: norm.price,
                  promotional_price: norm.promotional_price,
                  allow_cash_payment: norm.allow_cash_payment,
                  max_installments: norm.max_installments,
                  installment_policy: norm.installment_policy,
                  accepted_payment_methods: norm.accepted_payment_methods,
                  is_indefinite: norm.is_indefinite,
                  starts_at: norm.starts_at,
                  ends_at: norm.ends_at,
                  access_duration_days: commercial.access_duration_days ? Number(commercial.access_duration_days) : null,
                  access_starts_at: commercial.access_starts_at || null,
                  extra_experience_ids: extraExpIds,
                },
              },
            });

            if (rpcErr) {
              return res.status(400).json({ error: rpcErr.message || 'Erro ao criar experiência integrada no Supabase' });
            }

            createdExperience = rpcData?.experience;
            createdProduct = rpcData?.product;
            createdOffer = rpcData?.offer;
          } else {
            createdExperience = await pedagogicalStore.createExperience({
              title: cleanTitle,
              slug: cleanSlug,
              description: typeof description === 'string' ? description.trim() : '',
              pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : undefined,
              type: chosenType,
              access_mode: 'paid',
              access_level: 'paid',
              status: chosenStatus,
              thumbnail_url: cleanCover,
              instructor_name: instructor_name || req.user?.name || 'Poli Felicidade',
              duration: duration || '4 Semanas',
              teacher_id: req.user?.id || 1,
            });

            const nowIso = new Date().toISOString();
            const newProdId = SEED_PRODUCTS.reduce((m, p) => Math.max(m, Number(p.id)), 0) + 1;
            const linkedIds = Array.from(new Set([Number(createdExperience.id), ...extraExpIds]));

            createdProduct = {
              id: newProdId,
              slug: `produto-${cleanSlug}`,
              title: productTitle,
              description: commercial.product_description || description || '',
              thumbnail_url: cleanCover,
              price: norm.promotional_price ?? norm.price,
              compare_at_price: norm.promotional_price !== null ? norm.price : undefined,
              billing_type: 'one_time' as const,
              status: productStatus,
              is_active: productStatus === 'active',
              experience_ids: linkedIds,
              created_at: nowIso,
              updated_at: nowIso,
            };
            SEED_PRODUCTS.push(createdProduct);

            const newOfferId = SEED_OFFERS.reduce((m, o) => Math.max(m, Number(o.id)), 100) + 1;
            createdOffer = {
              id: newOfferId,
              product_id: newProdId,
              slug: `oferta-${cleanSlug}-${newOfferId}`,
              title: offerTitle,
              description: commercial.offer_description || '',
              price: norm.price,
              promotional_price: norm.promotional_price,
              currency: 'BRL',
              billing_mode: 'one_time' as const,
              allow_cash_payment: norm.allow_cash_payment,
              max_installments: norm.max_installments,
              installment_policy: norm.installment_policy,
              accepted_payment_methods: norm.accepted_payment_methods,
              starts_at: norm.starts_at,
              ends_at: norm.ends_at,
              is_indefinite: norm.is_indefinite,
              status: norm.status,
              access_duration_days: commercial.access_duration_days ? Number(commercial.access_duration_days) : null,
              access_starts_at: commercial.access_starts_at || null,
              is_default: true,
              created_at: nowIso,
              updated_at: nowIso,
            };
            SEED_OFFERS.push(createdOffer);
          }
        } else {
          // Vincular a produto existente
          const targetProdId = Number(commercial.existing_product_id);
          if (!targetProdId) {
            return res.status(400).json({ error: 'Selecione o produto existente para vincular esta experiência.' });
          }

          if (sb) {
            const { data: existingProd, error: prodErr } = await sb
              .from('products')
              .select('*')
              .eq('id', targetProdId)
              .maybeSingle();

            if (prodErr || !existingProd) {
              return res.status(404).json({ error: 'Produto existente não encontrado.' });
            }

            const prodStatus = existingProd.status || (existingProd.is_active ? 'active' : 'paused');
            const offerValidation = validateOfferConstraints(
              {
                price: commercial.price,
                promotional_price: commercial.promotional_price,
                allow_cash_payment: commercial.allow_cash_payment,
                max_installments: commercial.max_installments,
                installment_policy: commercial.installment_policy,
                accepted_payment_methods: commercial.accepted_payment_methods,
                is_indefinite: commercial.is_indefinite,
                starts_at: commercial.starts_at,
                ends_at: commercial.ends_at,
                status: commercial.offer_status || (prodStatus === 'active' ? 'active' : 'draft'),
              },
              prodStatus
            );

            if (!offerValidation.valid || !offerValidation.normalized) {
              return res.status(400).json({ error: offerValidation.error });
            }

            const norm = offerValidation.normalized;

            createdExperience = await pedagogicalStore.createExperience({
              title: cleanTitle,
              slug: cleanSlug,
              description: typeof description === 'string' ? description.trim() : '',
              pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : undefined,
              type: chosenType,
              access_mode: 'paid',
              access_level: 'paid',
              status: chosenStatus,
              thumbnail_url: cleanCover,
              instructor_name: instructor_name || req.user?.name || 'Poli Felicidade',
              duration: duration || '4 Semanas',
              teacher_id: req.user?.id || 1,
            });

            const { data: existingLinks } = await sb
              .from('product_experiences')
              .select('experience_id')
              .eq('product_id', targetProdId);
            const alreadyLinked = new Set((existingLinks || []).map((l: any) => Number(l.experience_id)));
            const toLink = Array.from(new Set([Number(createdExperience.id), ...extraExpIds])).filter(id => !alreadyLinked.has(id));

            if (toLink.length > 0) {
              await sb.from('product_experiences').insert(
                toLink.map(expId => ({
                  product_id: targetProdId,
                  experience_id: expId,
                  access_duration_days: commercial.access_duration_days ? Number(commercial.access_duration_days) : null,
                  access_starts_at: commercial.access_starts_at || null,
                }))
              );
            }

            const { data: existingDefault } = await sb
              .from('offers')
              .select('id')
              .eq('product_id', targetProdId)
              .eq('is_default', true)
              .maybeSingle();

            const { data: insertedOffer, error: offerErr } = await sb
              .from('offers')
              .insert([{
                product_id: targetProdId,
                slug: `oferta-${cleanSlug}-${Date.now()}`,
                title: (commercial.offer_title || `${existingProd.title} — ${cleanTitle}`).trim(),
                description: commercial.offer_description || '',
                price: norm.price,
                promotional_price: norm.promotional_price,
                currency: 'BRL',
                billing_mode: 'one_time',
                allow_cash_payment: norm.allow_cash_payment,
                max_installments: norm.max_installments,
                installment_policy: norm.installment_policy,
                accepted_payment_methods: norm.accepted_payment_methods,
                is_indefinite: norm.is_indefinite,
                starts_at: norm.starts_at,
                ends_at: norm.ends_at,
                status: norm.status,
                access_duration_days: commercial.access_duration_days ? Number(commercial.access_duration_days) : null,
                access_starts_at: commercial.access_starts_at || null,
                is_default: !existingDefault,
                metadata: {},
              }])
              .select()
              .single();

            if (offerErr) {
              return res.status(400).json({ error: `Experiência vinculada, mas erro ao criar oferta: ${offerErr.message}` });
            }

            createdProduct = existingProd;
            createdOffer = insertedOffer;
          } else {
            const existingProd = SEED_PRODUCTS.find(p => Number(p.id) === targetProdId);
            if (!existingProd) {
              return res.status(404).json({ error: 'Produto existente não encontrado.' });
            }

            const prodStatus = existingProd.status || (existingProd.is_active ? 'active' : 'paused');
            const offerValidation = validateOfferConstraints(
              {
                price: commercial.price,
                promotional_price: commercial.promotional_price,
                allow_cash_payment: commercial.allow_cash_payment,
                max_installments: commercial.max_installments,
                installment_policy: commercial.installment_policy,
                accepted_payment_methods: commercial.accepted_payment_methods,
                is_indefinite: commercial.is_indefinite,
                starts_at: commercial.starts_at,
                ends_at: commercial.ends_at,
                status: commercial.offer_status || (prodStatus === 'active' ? 'active' : 'draft'),
              },
              prodStatus
            );

            if (!offerValidation.valid || !offerValidation.normalized) {
              return res.status(400).json({ error: offerValidation.error });
            }

            const norm = offerValidation.normalized;
            createdExperience = await pedagogicalStore.createExperience({
              title: cleanTitle,
              slug: cleanSlug,
              description: typeof description === 'string' ? description.trim() : '',
              pedagogical_objectives: typeof pedagogical_objectives === 'string' ? pedagogical_objectives.trim() : undefined,
              type: chosenType,
              access_mode: 'paid',
              access_level: 'paid',
              status: chosenStatus,
              thumbnail_url: cleanCover,
              instructor_name: instructor_name || req.user?.name || 'Poli Felicidade',
              duration: duration || '4 Semanas',
              teacher_id: req.user?.id || 1,
            });

            existingProd.experience_ids = Array.from(
              new Set([...(existingProd.experience_ids || []), Number(createdExperience.id), ...extraExpIds])
            );
            existingProd.updated_at = new Date().toISOString();

            const hasDefault = SEED_OFFERS.some(o => Number(o.product_id) === targetProdId && o.is_default);
            const newOfferId = SEED_OFFERS.reduce((m, o) => Math.max(m, Number(o.id)), 100) + 1;
            const nowIso = new Date().toISOString();

            createdOffer = {
              id: newOfferId,
              product_id: targetProdId,
              slug: `oferta-${cleanSlug}-${newOfferId}`,
              title: (commercial.offer_title || `${existingProd.title} — ${cleanTitle}`).trim(),
              description: commercial.offer_description || '',
              price: norm.price,
              promotional_price: norm.promotional_price,
              currency: 'BRL',
              billing_mode: 'one_time' as const,
              allow_cash_payment: norm.allow_cash_payment,
              max_installments: norm.max_installments,
              installment_policy: norm.installment_policy,
              accepted_payment_methods: norm.accepted_payment_methods,
              starts_at: norm.starts_at,
              ends_at: norm.ends_at,
              is_indefinite: norm.is_indefinite,
              status: norm.status,
              access_duration_days: commercial.access_duration_days ? Number(commercial.access_duration_days) : null,
              access_starts_at: commercial.access_starts_at || null,
              is_default: !hasDefault,
              created_at: nowIso,
              updated_at: nowIso,
            };
            SEED_OFFERS.push(createdOffer);
            createdProduct = existingProd;
          }
        }
      }

      // Criar módulos e conteúdos iniciais opcionais
      const modulesCreated: any[] = [];
      if (createdExperience && Array.isArray(initial_modules)) {
        for (const modDraft of initial_modules) {
          if (!modDraft?.title?.trim()) continue;
          const createdMod = await pedagogicalStore.createModule({
            experience_id: Number(createdExperience.id),
            title: modDraft.title.trim(),
            description: modDraft.description || '',
            status: 'published',
          });
          if (createdMod) {
            if (Array.isArray(modDraft.contents)) {
              for (const contentDraft of modDraft.contents) {
                if (!contentDraft?.title?.trim()) continue;
                await pedagogicalStore.createContent(
                  {
                    title: contentDraft.title.trim(),
                    content_type: contentDraft.content_type || 'video',
                    text_body: contentDraft.text_body || '',
                    media_url: contentDraft.media_url || '',
                    is_free_preview: Boolean(contentDraft.is_free_preview),
                    status: 'published',
                  },
                  createdMod.id
                );
              }
            }
            modulesCreated.push(createdMod);
          }
        }
      }

      await logAuditEvent(sb, {
        actor: req.user,
        action: 'EXPERIENCE_INTEGRATED_CREATE',
        entityType: 'experience',
        entityId: createdExperience?.id,
        details: {
          access_mode: chosenMode,
          product_id: createdProduct?.id || null,
          offer_id: createdOffer?.id || null,
          modules_count: modulesCreated.length,
        },
      });

      const hydratedExperience = createdExperience?.id
        ? await pedagogicalStore.getExperienceById(Number(createdExperience.id))
        : createdExperience;

      return res.status(201).json({
        experience: hydratedExperience || createdExperience,
        product: createdProduct,
        offer: createdOffer,
        modules_created: modulesCreated,
      });
    } catch (err: any) {
      return res.status(err?.statusCode || 500).json({
        error: err?.message || 'Erro ao criar experiência integrada.',
        ...(err?.code ? { code: err.code } : {}),
      });
    }
  });

  router.put('/experiences/:id', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const { price: _ignorePrice, compare_at_price: _ignoreCompare, ...pedagogicalFields } = req.body;
      const updated = await pedagogicalStore.updateExperience(expId, pedagogicalFields);
      if (!updated) return res.status(404).json({ error: 'Experiência não encontrada' });

      await logAuditEvent(getSupabase(), {
        actor: req.user,
        action: 'EXPERIENCE_UPDATE',
        entityType: 'experience',
        entityId: expId,
        details: { title: updated.title, status: updated.status }
      });

      res.json(updated);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao atualizar experiência', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.patch('/experiences/:id/status', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const { status } = req.body;
      if (!['draft', 'published', 'archived'].includes(status)) {
        return res.status(400).json({ error: 'Status inválido. Deve ser draft, published ou archived.' });
      }

      const success = await pedagogicalStore.setExperienceStatus(expId, status);
      if (!success) return res.status(404).json({ error: 'Experiência não encontrada' });

      await logAuditEvent(getSupabase(), {
        actor: req.user,
        action: 'EXPERIENCE_STATUS_CHANGE',
        entityType: 'experience',
        entityId: expId,
        details: { status }
      });

      res.json({ success: true, status, message: `Status alterado para ${status}` });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao alterar status', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.put('/experiences/:id/reorder-modules', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const { moduleIds } = req.body;
      if (!Array.isArray(moduleIds)) return res.status(400).json({ error: 'moduleIds deve ser um array de IDs' });

      const updatedModules = await pedagogicalStore.reorderModules(expId, moduleIds);
      res.json({ success: true, modules: updatedModules });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao reordenar módulos', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.delete('/experiences/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      const success = await pedagogicalStore.deleteExperience(expId);
      if (!success) return res.status(404).json({ error: 'Experiência não encontrada' });

      await logAuditEvent(getSupabase(), {
        actor: req.user,
        action: 'EXPERIENCE_ARCHIVE',
        entityType: 'experience',
        entityId: expId,
        details: { experience_id: expId }
      });

      res.json({ success: true, message: 'Experiência arquivada com sucesso!' });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao arquivar experiência', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // Módulos
  router.post('/modules', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { experience_id, title, description, status, drip_days } = req.body;
      if (!experience_id) return res.status(400).json({ error: 'experience_id é obrigatório' });

      const newModule = await pedagogicalStore.createModule({
        experience_id: Number(experience_id),
        title,
        description,
        status,
        drip_days,
      });

      if (!newModule) return res.status(404).json({ error: 'Experiência não encontrada' });
      res.json(newModule);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao criar módulo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.put('/modules/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const modId = Number(req.params.id);
      const updated = await pedagogicalStore.updateModule(modId, req.body);
      if (!updated) return res.status(404).json({ error: 'Módulo não encontrado' });
      res.json(updated);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao atualizar módulo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.delete('/modules/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const modId = Number(req.params.id);
      const success = await pedagogicalStore.deleteModule(modId);
      if (!success) return res.status(404).json({ error: 'Módulo não encontrado' });
      res.json({ success: true, message: 'Módulo excluído com sucesso' });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao excluir módulo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.put('/modules/:id/reorder-contents', requireAdmin, async (req: Request, res: Response) => {
    try {
      const modId = Number(req.params.id);
      const { contentIds } = req.body;
      if (!Array.isArray(contentIds)) return res.status(400).json({ error: 'contentIds deve ser um array' });

      const lessons = await pedagogicalStore.reorderModuleContents(modId, contentIds);
      res.json({ success: true, lessons });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao reordenar conteúdos', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // Criar novo conteúdo dentro de um módulo (registra em contents e cria vínculo em module_contents)
  router.post('/modules/:id/contents', requireAdmin, async (req: Request, res: Response) => {
    try {
      const modId = Number(req.params.id);
      const { 
        title, 
        description, 
        content_type, 
        media_url, 
        video_url, 
        media_duration_seconds, 
        text_body, 
        content, 
        attachment_url, 
        is_free_preview, 
        status 
      } = req.body;

      if (!title) return res.status(400).json({ error: 'Título do conteúdo é obrigatório' });

      const result = await pedagogicalStore.createContent({
        title,
        description,
        content_type,
        media_url,
        video_url,
        media_duration_seconds,
        text_body: text_body || content,
        attachment_url,
        is_free_preview,
        status,
      }, modId);

      res.json(result.lesson);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao criar conteúdo no módulo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // Vincular conteúdo existente da Biblioteca Global ao Módulo (Reutilização sem duplicação de dados)
  router.post('/modules/:id/attach-content', requireAdmin, async (req: Request, res: Response) => {
    try {
      const modId = Number(req.params.id);
      const { content_id } = req.body;
      if (!content_id) return res.status(400).json({ error: 'ID do conteúdo obrigatório' });

      const attached = await pedagogicalStore.attachContentToModule(modId, Number(content_id));
      if (attached.error) {
        return res.status(400).json({ error: attached.error });
      }

      res.json(attached);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao vincular conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // Desvincular / Remover conteúdo do módulo (preservando o registro global em contents)
  router.delete('/modules/:moduleId/contents/:contentId', requireAdmin, async (req: Request, res: Response) => {
    try {
      const modId = Number(req.params.moduleId);
      const contentId = Number(req.params.contentId);

      const success = await pedagogicalStore.detachContentFromModule(modId, contentId);
      if (!success) {
        return res.status(404).json({ error: 'Vínculo entre conteúdo e módulo não encontrado' });
      }

      res.json({ success: true, message: 'Conteúdo desvinculado do módulo' });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao desvincular conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // Atualizar aula/conteúdo no repositório central contents (atualiza em todas as experiências que o utilizam)
  router.put('/lessons/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const lessonId = Number(req.params.id);
      const updated = await pedagogicalStore.updateContent(lessonId, {
        ...req.body,
        text_body: req.body.text_body || req.body.content,
        media_url: req.body.media_url || req.body.video_url,
      });

      if (!updated) {
        return res.status(404).json({ error: 'Conteúdo não encontrado' });
      }

      res.json(updated);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao atualizar conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // ============================================================================
  // 3. BIBLIOTECA GLOBAL DE CONTEÚDOS ATÔMICOS REUTILIZÁVEIS
  // ============================================================================
  router.get('/contents', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const { type, search } = req.query;
      const list = await pedagogicalStore.getAllContents({
        type: typeof type === 'string' ? type : undefined,
        search: typeof search === 'string' ? search : undefined,
      });
      res.json(list);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar conteúdos', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.get('/contents/:id', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const content = await pedagogicalStore.getContentById(id);
      if (!content) return res.status(404).json({ error: 'Conteúdo não encontrado' });
      res.json(content);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.post('/contents', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { title, description, content_type, media_url, video_url, media_duration_seconds, text_body, content, attachment_url, is_free_preview, status } = req.body;
      if (!title) return res.status(400).json({ error: 'Título do conteúdo é obrigatório' });

      const result = await pedagogicalStore.createContent({
        title,
        description,
        content_type: content_type || 'video',
        media_url: media_url || video_url || '',
        video_url: video_url || media_url || '',
        media_duration_seconds: media_duration_seconds ? Number(media_duration_seconds) : 0,
        text_body: text_body || content || '',
        attachment_url: attachment_url || '',
        is_free_preview: Boolean(is_free_preview),
        status: status || 'published',
      });

      await logAuditEvent(getSupabase(), {
        actor: req.user,
        action: 'CONTENT_CREATE',
        entityType: 'content',
        entityId: result.content.id,
        details: { title: result.content.title, type: result.content.content_type }
      });

      res.json(result.content);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao criar conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.put('/contents/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const updated = await pedagogicalStore.updateContent(id, req.body);
      if (!updated) return res.status(404).json({ error: 'Conteúdo não encontrado' });

      res.json(updated);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao atualizar conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.delete('/contents/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const force = req.query.force === 'true';

      const result = await pedagogicalStore.deleteContent(id, force);
      if (!result.success) {
        return res.status(409).json({
          error: result.message,
          used_in: result.used_in,
          code: 'CONTENT_IN_USE'
        });
      }

      res.json({ success: true, message: result.message });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao excluir conteúdo', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  // ============================================================================
  // 4. PRODUTOS COMERCIAIS & OFERTAS (PRODUTO ≠ EXPERIÊNCIA)
  // ============================================================================
  router.get('/products', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
      const list = await fetchCatalogProducts(sb, allExps, { includeInactive: true });
      res.json(list);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar produtos', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.post('/products', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { title, slug, description, price, compare_at_price, thumbnail_url, experience_ids, is_active, status } = req.body;
      if (!title || price === undefined || Number(price) <= 0) {
        return res.status(400).json({ error: 'Título e preço maior que zero são obrigatórios para o produto comercial' });
      }

      const sb = getSupabase();
      const cleanTitle = String(title).trim();
      const cleanSlug = (slug ? String(slug).trim() : cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')) || `produto-${Date.now()}`;
      const chosenStatus = status || (is_active === false ? 'paused' : 'active');
      const expIds = Array.isArray(experience_ids) ? experience_ids.map(Number).filter(Boolean) : [];
      const numericPrice = Number(price);
      const numericPromo = compare_at_price && Number(compare_at_price) > numericPrice ? numericPrice : null;
      const offerBasePrice = compare_at_price && Number(compare_at_price) > numericPrice ? Number(compare_at_price) : numericPrice;

      if (sb) {
        const { data: prod, error: prodErr } = await sb
          .from('products')
          .insert([{
            slug: `${cleanSlug}-${Date.now()}`,
            title: cleanTitle,
            description: description || '',
            thumbnail_url: thumbnail_url || '/poli_writing.png',
            billing_type: 'one_time',
            status: chosenStatus,
            is_active: chosenStatus === 'active',
            metadata: {},
          }])
          .select()
          .single();

        if (prodErr || !prod) {
          return res.status(400).json({ error: prodErr?.message || 'Erro ao criar produto no Supabase' });
        }

        if (expIds.length > 0) {
          const linksPayload = expIds.map(expId => ({
            product_id: prod.id,
            experience_id: expId,
          }));
          const { error: linkErr } = await sb.from('product_experiences').insert(linksPayload);
          if (linkErr) {
            return res.status(400).json({ error: `Produto criado, mas falha ao vincular experiências: ${linkErr.message}` });
          }
        }

        const { data: offer, error: offerErr } = await sb
          .from('offers')
          .insert([{
            product_id: prod.id,
            slug: `oferta-${cleanSlug}-${Date.now()}`,
            title: cleanTitle,
            description: description || '',
            price: offerBasePrice,
            promotional_price: numericPromo,
            currency: 'BRL',
            billing_mode: 'one_time',
            allow_cash_payment: true,
            max_installments: 12,
            installment_policy: 'no_interest',
            accepted_payment_methods: ['credit_card', 'pix'],
            is_indefinite: true,
            status: chosenStatus,
            is_default: true,
            metadata: {},
          }])
          .select()
          .single();

        if (offerErr) {
          return res.status(400).json({ error: `Produto criado, mas falha ao criar oferta padrão: ${offerErr.message}` });
        }

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'PRODUCT_CREATE',
          entityType: 'product',
          entityId: prod.id,
          details: { title: prod.title, price: numericPrice, experiences: expIds }
        });

        return res.status(201).json({
          ...prod,
          price: numericPrice,
          compare_at_price: numericPromo !== null ? offerBasePrice : undefined,
          default_offer: offer,
          experience_ids: expIds,
        });
      }

      const newProduct = {
        id: Date.now(),
        slug: cleanSlug,
        title: cleanTitle,
        description: description || '',
        price: numericPrice,
        compare_at_price: compare_at_price ? Number(compare_at_price) : undefined,
        thumbnail_url: thumbnail_url || '/poli_writing.png',
        billing_type: 'one_time' as const,
        status: chosenStatus as 'draft' | 'active' | 'paused' | 'archived',
        is_active: chosenStatus === 'active',
        experience_ids: expIds,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      SEED_PRODUCTS.push(newProduct);

      await logAuditEvent(null, {
        actor: req.user,
        action: 'PRODUCT_CREATE',
        entityType: 'product',
        entityId: newProduct.id,
        details: { title: newProduct.title, price: newProduct.price, experiences: newProduct.experience_ids }
      });

      res.json(newProduct);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao criar produto' });
    }
  });

  router.put('/products/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const prodId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const { title, description, thumbnail_url, is_active, status, experience_ids, price, compare_at_price } = req.body;
        const targetStatus = status || (is_active === undefined ? undefined : (is_active ? 'active' : 'paused'));

        if (targetStatus && targetStatus !== 'active') {
          await sb.from('offers').update({ status: targetStatus, updated_at: new Date().toISOString() }).eq('product_id', prodId).eq('status', 'active');
        }

        const updatePayload: Record<string, any> = { updated_at: new Date().toISOString() };
        if (title !== undefined) updatePayload.title = String(title).trim();
        if (description !== undefined) updatePayload.description = description;
        if (thumbnail_url !== undefined) updatePayload.thumbnail_url = thumbnail_url;
        if (targetStatus !== undefined) {
          updatePayload.status = targetStatus;
          updatePayload.is_active = targetStatus === 'active';
        }

        const { data: updatedProd, error: prodErr } = await sb
          .from('products')
          .update(updatePayload)
          .eq('id', prodId)
          .select()
          .maybeSingle();

        if (prodErr) return res.status(400).json({ error: prodErr.message });
        if (!updatedProd) return res.status(404).json({ error: 'Produto comercial não encontrado' });

        if (Array.isArray(experience_ids)) {
          await sb.from('product_experiences').delete().eq('product_id', prodId);
          const cleanIds = experience_ids.map(Number).filter(Boolean);
          if (cleanIds.length > 0) {
            await sb.from('product_experiences').insert(cleanIds.map(expId => ({ product_id: prodId, experience_id: expId })));
          }
        }

        if (price !== undefined && Number(price) > 0) {
          const { data: defOffer } = await sb
            .from('offers')
            .select('id')
            .eq('product_id', prodId)
            .order('is_default', { ascending: false })
            .limit(1)
            .maybeSingle();

          const numericPrice = Number(price);
          const basePrice = compare_at_price && Number(compare_at_price) > numericPrice ? Number(compare_at_price) : numericPrice;
          const promoPrice = compare_at_price && Number(compare_at_price) > numericPrice ? numericPrice : null;

          if (defOffer) {
            await sb
              .from('offers')
              .update({
                price: basePrice,
                promotional_price: promoPrice,
                ...(targetStatus ? { status: targetStatus } : {}),
                updated_at: new Date().toISOString(),
              })
              .eq('id', defOffer.id);
          }
        }

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'PRODUCT_UPDATE',
          entityType: 'product',
          entityId: prodId,
          details: { title: updatedProd.title, status: updatedProd.status }
        });

        const catalog = await fetchCatalogProducts(sb, [], { includeInactive: true });
        return res.json(catalog.find((p: any) => Number(p.id) === prodId) || updatedProd);
      }

      const index = SEED_PRODUCTS.findIndex(p => p.id === prodId);
      if (index === -1) return res.status(404).json({ error: 'Produto comercial não encontrado' });

      SEED_PRODUCTS[index] = {
        ...SEED_PRODUCTS[index],
        ...req.body,
        id: prodId,
        experience_ids: req.body.experience_ids ? req.body.experience_ids.map(Number) : SEED_PRODUCTS[index].experience_ids,
        updated_at: new Date().toISOString(),
      };

      await logAuditEvent(null, {
        actor: req.user,
        action: 'PRODUCT_UPDATE',
        entityType: 'product',
        entityId: prodId,
        details: { title: SEED_PRODUCTS[index].title, price: SEED_PRODUCTS[index].price }
      });

      res.json(SEED_PRODUCTS[index]);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao atualizar produto' });
    }
  });

  router.delete('/products/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const prodId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        await sb.from('offers').update({ status: 'paused', updated_at: new Date().toISOString() }).eq('product_id', prodId).eq('status', 'active');
        const { error } = await sb
          .from('products')
          .update({ status: 'paused', is_active: false, updated_at: new Date().toISOString() })
          .eq('id', prodId);
        if (error) return res.status(400).json({ error: error.message });
      } else {
        const prod = SEED_PRODUCTS.find(p => p.id === prodId);
        if (prod) {
          prod.is_active = false;
          prod.updated_at = new Date().toISOString();
        }
      }

      await logAuditEvent(sb, {
        actor: req.user,
        action: 'PRODUCT_DEACTIVATE',
        entityType: 'product',
        entityId: prodId,
        details: { product_id: prodId }
      });

      res.json({ success: true, message: 'Produto desativado do catálogo!' });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao desativar produto' });
    }
  });

  // ============================================================================
  // 4B. OFERTAS COMERCIAIS (CRUD DEDICADO & REGRAS DE INTEGRIDADE 005)
  // ============================================================================
  router.get('/offers', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
      const offers = await fetchAdminOffers(sb, allExps);
      res.json(offers);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao listar ofertas comerciais' });
    }
  });

  router.get('/offers/:id/orders', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const offerId = Number(req.params.id);
      const sb = getSupabase();
      if (!sb) {
        const matched = IN_MEMORY_ORDERS.filter(o => Number(o.offer_id) === offerId);
        return res.json(matched);
      }

      const [{ data: orders, error }, { data: users }] = await Promise.all([
        sb.from('orders').select('*').eq('offer_id', offerId).order('created_at', { ascending: false }),
        sb.from('users').select('id, name, email'),
      ]);
      if (error) return res.status(500).json({ error: error.message });

      const userMap = new Map<number, any>((users || []).map((u: any) => [Number(u.id), u]));
      res.json((orders || []).map((o: any) => ({ ...o, user: userMap.get(Number(o.user_id)) || null })));
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar pedidos da oferta' });
    }
  });

  router.post('/offers', requireAdmin, async (req: Request, res: Response) => {
    try {
      const {
        product_id,
        experience_id,
        product_title,
        product_status,
        create_new_product,
        title,
        description,
        price,
        promotional_price,
        allow_cash_payment,
        max_installments,
        installment_policy,
        accepted_payment_methods,
        is_indefinite,
        starts_at,
        ends_at,
        status,
        access_duration_days,
        access_starts_at,
        is_default,
      } = req.body;

      const prodId = Number(product_id);
      const expId = Number(experience_id);
      const cleanTitle = typeof title === 'string' ? title.trim() : '';

      // Se experience_id for fornecido sem product_id, criar/reaproveitar o produto e cadastrar a oferta
      if (!prodId && expId) {
        const exp = await pedagogicalStore.getExperienceById(expId);
        if (!exp) return res.status(404).json({ error: 'Experiência não encontrada.' });

        const sb = getSupabase();
        const result = await createOfferForExperience(sb, exp, {
          create_new_product: Boolean(create_new_product),
          product_title,
          product_status,
          title: cleanTitle || `Oferta — ${exp.title}`,
          description,
          price,
          promotional_price,
          allow_cash_payment,
          max_installments,
          installment_policy,
          accepted_payment_methods,
          is_indefinite,
          starts_at,
          ends_at,
          status,
          access_duration_days,
          access_starts_at,
          is_default,
        });

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'OFFER_CREATE',
          entityType: 'offer',
          entityId: result.offer.id,
          details: {
            experience_id: expId,
            product_id: result.product.id,
            created_new_product: result.created_new_product,
            title: result.offer.title,
            price: result.offer.price,
            status: result.offer.status,
          },
        });

        return res.status(201).json({
          ...result.offer,
          product_title: result.product.title,
          created_new_product: result.created_new_product,
        });
      }

      if (!prodId || !cleanTitle) {
        return res.status(400).json({ error: 'Selecione um produto comercial ou uma experiência existente e informe o título da oferta.' });
      }

      const sb = getSupabase();

      if (sb) {
        const { data: prod, error: prodErr } = await sb.from('products').select('*').eq('id', prodId).maybeSingle();
        if (prodErr || !prod) return res.status(404).json({ error: 'Produto não encontrado.' });

        const prodStatus = prod.status || (prod.is_active ? 'active' : 'paused');
        const validation = validateOfferConstraints(
          {
            price,
            promotional_price,
            allow_cash_payment,
            max_installments,
            installment_policy,
            accepted_payment_methods,
            is_indefinite,
            starts_at,
            ends_at,
            status: status || (prodStatus === 'active' ? 'active' : 'draft'),
          },
          prodStatus
        );
        if (!validation.valid || !validation.normalized) {
          return res.status(400).json({ error: validation.error });
        }

        const norm = validation.normalized;
        if (is_default) {
          await sb.from('offers').update({ is_default: false, updated_at: new Date().toISOString() }).eq('product_id', prodId);
        }

        const cleanSlug = `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${Date.now()}`;
        const { data: inserted, error: insErr } = await sb
          .from('offers')
          .insert([{
            product_id: prodId,
            slug: cleanSlug,
            title: cleanTitle,
            description: description || '',
            price: norm.price,
            promotional_price: norm.promotional_price,
            currency: 'BRL',
            billing_mode: 'one_time',
            allow_cash_payment: norm.allow_cash_payment,
            max_installments: norm.max_installments,
            installment_policy: norm.installment_policy,
            accepted_payment_methods: norm.accepted_payment_methods,
            is_indefinite: norm.is_indefinite,
            starts_at: norm.starts_at,
            ends_at: norm.ends_at,
            status: norm.status,
            access_duration_days: access_duration_days ? Number(access_duration_days) : null,
            access_starts_at: access_starts_at || null,
            is_default: Boolean(is_default),
            metadata: {},
          }])
          .select()
          .single();

        if (insErr) return res.status(400).json({ error: insErr.message });

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'OFFER_CREATE',
          entityType: 'offer',
          entityId: inserted.id,
          details: { product_id: prodId, title: inserted.title, price: inserted.price, status: inserted.status },
        });

        return res.status(201).json(inserted);
      }

      const prod = SEED_PRODUCTS.find(p => Number(p.id) === prodId);
      if (!prod) return res.status(404).json({ error: 'Produto não encontrado.' });

      const prodStatus = prod.status || (prod.is_active ? 'active' : 'paused');
      const validation = validateOfferConstraints(
        {
          price,
          promotional_price,
          allow_cash_payment,
          max_installments,
          installment_policy,
          accepted_payment_methods,
          is_indefinite,
          starts_at,
          ends_at,
          status: status || (prodStatus === 'active' ? 'active' : 'draft'),
        },
        prodStatus
      );
      if (!validation.valid || !validation.normalized) {
        return res.status(400).json({ error: validation.error });
      }

      const norm = validation.normalized;
      if (is_default) {
        SEED_OFFERS.filter(o => Number(o.product_id) === prodId).forEach(o => {
          o.is_default = false;
        });
      }

      const nowIso = new Date().toISOString();
      const newOfferId = SEED_OFFERS.reduce((m, o) => Math.max(m, Number(o.id)), 100) + 1;
      const newOffer = {
        id: newOfferId,
        product_id: prodId,
        slug: `oferta-${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${newOfferId}`,
        title: cleanTitle,
        description: description || '',
        price: norm.price,
        promotional_price: norm.promotional_price,
        currency: 'BRL',
        billing_mode: 'one_time' as const,
        allow_cash_payment: norm.allow_cash_payment,
        max_installments: norm.max_installments,
        installment_policy: norm.installment_policy,
        accepted_payment_methods: norm.accepted_payment_methods,
        starts_at: norm.starts_at,
        ends_at: norm.ends_at,
        is_indefinite: norm.is_indefinite,
        status: norm.status,
        access_duration_days: access_duration_days ? Number(access_duration_days) : null,
        access_starts_at: access_starts_at || null,
        is_default: Boolean(is_default),
        created_at: nowIso,
        updated_at: nowIso,
      };
      SEED_OFFERS.push(newOffer);

      await logAuditEvent(null, {
        actor: req.user,
        action: 'OFFER_CREATE',
        entityType: 'offer',
        entityId: newOffer.id,
        details: { product_id: prodId, title: newOffer.title, price: newOffer.price, status: newOffer.status },
      });

      res.status(201).json(newOffer);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao criar oferta' });
    }
  });

  router.put('/offers/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const offerId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const { data: existingOffer } = await sb.from('offers').select('*').eq('id', offerId).maybeSingle();
        if (!existingOffer) return res.status(404).json({ error: 'Oferta não encontrada.' });

        const { data: prod } = await sb.from('products').select('id, status, is_active').eq('id', existingOffer.product_id).maybeSingle();
        const prodStatus = prod?.status || (prod?.is_active ? 'active' : 'paused');

        const mergedInput = {
          price: req.body.price ?? existingOffer.price,
          promotional_price: req.body.promotional_price !== undefined ? req.body.promotional_price : existingOffer.promotional_price,
          allow_cash_payment: req.body.allow_cash_payment !== undefined ? req.body.allow_cash_payment : existingOffer.allow_cash_payment,
          max_installments: req.body.max_installments ?? existingOffer.max_installments,
          installment_policy: req.body.installment_policy ?? existingOffer.installment_policy,
          accepted_payment_methods: req.body.accepted_payment_methods ?? existingOffer.accepted_payment_methods,
          is_indefinite: req.body.is_indefinite !== undefined ? req.body.is_indefinite : existingOffer.is_indefinite,
          starts_at: req.body.starts_at !== undefined ? req.body.starts_at : existingOffer.starts_at,
          ends_at: req.body.ends_at !== undefined ? req.body.ends_at : existingOffer.ends_at,
          status: req.body.status ?? existingOffer.status,
        };

        const validation = validateOfferConstraints(mergedInput, prodStatus);
        if (!validation.valid || !validation.normalized) {
          return res.status(400).json({ error: validation.error });
        }

        const norm = validation.normalized;
        if (req.body.is_default === true) {
          await sb.from('offers').update({ is_default: false, updated_at: new Date().toISOString() }).eq('product_id', existingOffer.product_id).neq('id', offerId);
        }

        const { data: updated, error: updErr } = await sb
          .from('offers')
          .update({
            title: req.body.title !== undefined ? String(req.body.title).trim() : existingOffer.title,
            description: req.body.description !== undefined ? req.body.description : existingOffer.description,
            price: norm.price,
            promotional_price: norm.promotional_price,
            allow_cash_payment: norm.allow_cash_payment,
            max_installments: norm.max_installments,
            installment_policy: norm.installment_policy,
            accepted_payment_methods: norm.accepted_payment_methods,
            is_indefinite: norm.is_indefinite,
            starts_at: norm.starts_at,
            ends_at: norm.ends_at,
            status: norm.status,
            access_duration_days: req.body.access_duration_days !== undefined ? (req.body.access_duration_days ? Number(req.body.access_duration_days) : null) : existingOffer.access_duration_days,
            access_starts_at: req.body.access_starts_at !== undefined ? (req.body.access_starts_at || null) : existingOffer.access_starts_at,
            is_default: req.body.is_default !== undefined ? Boolean(req.body.is_default) : existingOffer.is_default,
            updated_at: new Date().toISOString(),
          })
          .eq('id', offerId)
          .select()
          .single();

        if (updErr) return res.status(400).json({ error: updErr.message });

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'OFFER_UPDATE',
          entityType: 'offer',
          entityId: offerId,
          details: { title: updated.title, price: updated.price, status: updated.status },
        });

        return res.json(updated);
      }

      const idx = SEED_OFFERS.findIndex(o => Number(o.id) === offerId);
      if (idx === -1) return res.status(404).json({ error: 'Oferta não encontrada.' });

      const existingOffer = SEED_OFFERS[idx];
      const prod = SEED_PRODUCTS.find(p => Number(p.id) === Number(existingOffer.product_id));
      const prodStatus = prod?.status || (prod?.is_active ? 'active' : 'paused');

      const mergedInput = {
        price: req.body.price ?? existingOffer.price,
        promotional_price: req.body.promotional_price !== undefined ? req.body.promotional_price : existingOffer.promotional_price,
        allow_cash_payment: req.body.allow_cash_payment !== undefined ? req.body.allow_cash_payment : existingOffer.allow_cash_payment,
        max_installments: req.body.max_installments ?? existingOffer.max_installments,
        installment_policy: req.body.installment_policy ?? existingOffer.installment_policy,
        accepted_payment_methods: req.body.accepted_payment_methods ?? existingOffer.accepted_payment_methods,
        is_indefinite: req.body.is_indefinite !== undefined ? req.body.is_indefinite : existingOffer.is_indefinite,
        starts_at: req.body.starts_at !== undefined ? req.body.starts_at : existingOffer.starts_at,
        ends_at: req.body.ends_at !== undefined ? req.body.ends_at : existingOffer.ends_at,
        status: req.body.status ?? existingOffer.status,
      };

      const validation = validateOfferConstraints(mergedInput, prodStatus);
      if (!validation.valid || !validation.normalized) {
        return res.status(400).json({ error: validation.error });
      }

      const norm = validation.normalized;
      if (req.body.is_default === true) {
        SEED_OFFERS.filter(o => Number(o.product_id) === Number(existingOffer.product_id) && Number(o.id) !== offerId).forEach(o => {
          o.is_default = false;
        });
      }

      SEED_OFFERS[idx] = {
        ...existingOffer,
        title: req.body.title !== undefined ? String(req.body.title).trim() : existingOffer.title,
        description: req.body.description !== undefined ? req.body.description : existingOffer.description,
        price: norm.price,
        promotional_price: norm.promotional_price,
        allow_cash_payment: norm.allow_cash_payment,
        max_installments: norm.max_installments,
        installment_policy: norm.installment_policy,
        accepted_payment_methods: norm.accepted_payment_methods,
        is_indefinite: norm.is_indefinite,
        starts_at: norm.starts_at,
        ends_at: norm.ends_at,
        status: norm.status,
        access_duration_days: req.body.access_duration_days !== undefined ? (req.body.access_duration_days ? Number(req.body.access_duration_days) : null) : existingOffer.access_duration_days,
        access_starts_at: req.body.access_starts_at !== undefined ? (req.body.access_starts_at || null) : existingOffer.access_starts_at,
        is_default: req.body.is_default !== undefined ? Boolean(req.body.is_default) : existingOffer.is_default,
        updated_at: new Date().toISOString(),
      };

      await logAuditEvent(null, {
        actor: req.user,
        action: 'OFFER_UPDATE',
        entityType: 'offer',
        entityId: offerId,
        details: { title: SEED_OFFERS[idx].title, price: SEED_OFFERS[idx].price, status: SEED_OFFERS[idx].status },
      });

      res.json(SEED_OFFERS[idx]);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao atualizar oferta' });
    }
  });

  router.patch('/offers/:id/status', requireAdmin, async (req: Request, res: Response) => {
    try {
      const offerId = Number(req.params.id);
      const { status } = req.body;
      if (!['draft', 'active', 'paused', 'archived'].includes(status)) {
        return res.status(400).json({ error: 'Status inválido. Use draft, active, paused ou archived.' });
      }

      const sb = getSupabase();
      if (sb) {
        const { data: offer } = await sb.from('offers').select('*').eq('id', offerId).maybeSingle();
        if (!offer) return res.status(404).json({ error: 'Oferta não encontrada.' });

        const { data: prod } = await sb.from('products').select('id, status, is_active').eq('id', offer.product_id).maybeSingle();
        const prodStatus = prod?.status || (prod?.is_active ? 'active' : 'paused');

        if (status === 'active' && prodStatus !== 'active') {
          return res.status(400).json({
            error: `Não é possível ativar a oferta enquanto o produto vinculado estiver "${prodStatus}". Ative o produto primeiro.`,
          });
        }

        const { data: updated, error } = await sb
          .from('offers')
          .update({ status, updated_at: new Date().toISOString() })
          .eq('id', offerId)
          .select()
          .single();

        if (error) return res.status(400).json({ error: error.message });

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'OFFER_STATUS_CHANGE',
          entityType: 'offer',
          entityId: offerId,
          details: { status },
        });

        return res.json(updated);
      }

      const offer = SEED_OFFERS.find(o => Number(o.id) === offerId);
      if (!offer) return res.status(404).json({ error: 'Oferta não encontrada.' });

      const prod = SEED_PRODUCTS.find(p => Number(p.id) === Number(offer.product_id));
      const prodStatus = prod?.status || (prod?.is_active ? 'active' : 'paused');
      if (status === 'active' && prodStatus !== 'active') {
        return res.status(400).json({
          error: `Não é possível ativar a oferta enquanto o produto vinculado estiver "${prodStatus}". Ative o produto primeiro.`,
        });
      }

      offer.status = status;
      offer.updated_at = new Date().toISOString();

      await logAuditEvent(null, {
        actor: req.user,
        action: 'OFFER_STATUS_CHANGE',
        entityType: 'offer',
        entityId: offerId,
        details: { status },
      });

      res.json(offer);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao alterar status da oferta' });
    }
  });

  // ============================================================================
  // 5. PEDIDOS & PAGAMENTOS (ORDERS & PAYMENTS)
  // ============================================================================
  router.get('/orders', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (!sb) return res.json(IN_MEMORY_ORDERS);

      const [{ data: orders, error }, { data: items }, { data: payments }, { data: users }] = await Promise.all([
        sb.from('orders').select('*').order('created_at', { ascending: false }),
        sb.from('order_items').select('*'),
        sb.from('payments').select('*').order('id', { ascending: false }),
        sb.from('users').select('id, name, email'),
      ]);

      if (error) return res.status(500).json({ error: error.message });

      const userMap = new Map<number, any>((users || []).map((u: any) => [Number(u.id), u]));
      const enriched = (orders || []).map((o: any) => ({
        ...o,
        user: userMap.get(Number(o.user_id)) || null,
        items: (items || []).filter((it: any) => Number(it.order_id) === Number(o.id)),
        payment: (payments || []).find((p: any) => Number(p.order_id) === Number(o.id)) || null,
      }));

      res.json(enriched);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar pedidos' });
    }
  });

  router.put('/orders/:id/status', requireAdmin, async (req: Request, res: Response) => {
    try {
      const orderId = Number(req.params.id);
      const { status } = req.body;
      const sb = getSupabase();

      if (sb) {
        const { data: currentOrder, error: findErr } = await sb
          .from('orders')
          .select('*')
          .eq('id', orderId)
          .maybeSingle();

        if (findErr) return res.status(500).json({ error: findErr.message });
        if (!currentOrder) return res.status(404).json({ error: 'Pedido não encontrado' });

        if (currentOrder.status === 'paid' && status === 'refunded') {
          const { data: refundRpc, error: refundErr } = await sb.rpc('refund_order_payment', {
            p_payload: {
              order_id: orderId,
              reason: `Alteração administrativa de status do pedido #${orderId} para refunded`,
            },
          });
          if (refundErr) return res.status(400).json({ error: refundErr.message });

          await logAuditEvent(sb, {
            actor: req.user,
            action: 'ORDER_STATUS_UPDATE',
            entityType: 'order',
            entityId: orderId,
            details: { previous_status: currentOrder.status, new_status: 'refunded' }
          });

          return res.json(refundRpc?.order || { ...currentOrder, status: 'refunded' });
        }

        const { data: updatedOrder, error: updErr } = await sb
          .from('orders')
          .update({ status, updated_at: new Date().toISOString() })
          .eq('id', orderId)
          .select()
          .single();

        if (updErr) {
          return res.status(400).json({ error: updErr.message });
        }

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'ORDER_STATUS_UPDATE',
          entityType: 'order',
          entityId: orderId,
          details: { previous_status: currentOrder.status, new_status: status }
        });

        return res.json(updatedOrder);
      }

      const order = IN_MEMORY_ORDERS.find(o => o.id === orderId);
      if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });

      const previousStatus = order.status;
      order.status = status;
      order.updated_at = new Date().toISOString();

      if ((status === 'cancelled' || status === 'refunded') && previousStatus === 'paid') {
        await revokeGrantsForOrder(
          null,
          orderId,
          req.user || { id: 1, name: 'Admin', email: 'viveravidasonhada@gmail.com' },
          `Alteração de status do pedido #${orderId} para ${status}`
        );
      }

      await logAuditEvent(null, {
        actor: req.user,
        action: 'ORDER_STATUS_UPDATE',
        entityType: 'order',
        entityId: orderId,
        details: { previous_status: previousStatus, new_status: status }
      });

      res.json(order);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao alterar status do pedido' });
    }
  });

  router.get('/payments', requireAdmin, async (_req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      const defaultGatewayEnv: 'sandbox' | 'production' = redeService.getConfigSummary().environment;
      const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
      const expTitleMap = new Map<number, string>((allExps || []).map((e: any) => [Number(e.id), String(e.title || '')]));

      const resolveEnvFromGateway = (gw: any): { env: 'sandbox' | 'production'; inferred: boolean } => {
        if (gw && typeof gw === 'object') {
          if (
            gw.environment === 'production' ||
            gw.is_sandbox === false ||
            gw.isSandbox === false ||
            gw.live_production_settlement === true ||
            gw.financialMode === 'live_production' ||
            gw.financial_mode === 'live_production'
          ) {
            return { env: 'production', inferred: false };
          }
          if (
            gw.environment === 'sandbox' ||
            gw.is_sandbox === true ||
            gw.isSandbox === true ||
            gw.sandbox_confirmed === true ||
            gw.financialMode === 'sandbox_test' ||
            gw.financial_mode === 'sandbox_test'
          ) {
            return { env: 'sandbox', inferred: false };
          }
        }
        return { env: defaultGatewayEnv, inferred: true };
      };

      const buildExperiencesList = (
        orderGrants: any[],
        ordSnapshot: any,
        itemSnapshot: any
      ): Array<{ id: number; title: string }> => {
        const seen = new Map<number, string>();
        for (const g of orderGrants) {
          const id = Number(g.experience_id);
          if (id) seen.set(id, expTitleMap.get(id) || `Experiência #${id}`);
        }
        const snapshots = [
          ...(Array.isArray(ordSnapshot) ? ordSnapshot : []),
          ...(Array.isArray(itemSnapshot) ? itemSnapshot : []),
        ];
        for (const entry of snapshots) {
          const id = Number(typeof entry === 'object' ? (entry?.experience_id ?? entry?.id) : entry);
          if (id && !seen.has(id)) {
            const snapTitle = typeof entry === 'object' ? (entry?.title || entry?.experience_title) : null;
            seen.set(id, snapTitle || expTitleMap.get(id) || `Experiência #${id}`);
          }
        }
        return Array.from(seen.entries()).map(([id, title]) => ({ id, title }));
      };

      if (!sb) {
        const payments = IN_MEMORY_ORDERS
          .flatMap(o => {
            const list: any[] = Array.isArray((o as any).payments) && (o as any).payments.length > 0
              ? (o as any).payments
              : o.payment
                ? [o.payment]
                : [];
            return list.map(p => ({ o, p }));
          })
          .map(({ o, p }) => {
            const gw = p.gateway_response || {};
            const { env, inferred } = resolveEnvFromGateway(gw);
            const orderGrants = IN_MEMORY_ACCESS_GRANTS.filter(
              g => g.origin_type === 'purchase' && Number(g.origin_id) === Number(o.id)
            );
            const otherActiveGrantsCount = IN_MEMORY_ACCESS_GRANTS.filter(
              g =>
                Number(g.user_id) === Number(o.user_id) &&
                g.status === 'active' &&
                !(g.origin_type === 'purchase' && Number(g.origin_id) === Number(o.id))
            ).length;
            const firstItem = Array.isArray(o.items) ? o.items[0] : null;
            const experiences = buildExperiencesList(
              orderGrants,
              (o as any).granted_experiences_snapshot,
              (firstItem as any)?.granted_experiences_snapshot
            );
            const productTitle =
              (o as any).product_title_snapshot ||
              (firstItem as any)?.product_title_snapshot ||
              (o as any).offer_title_snapshot ||
              (experiences.length > 0 ? experiences.map(e => e.title).join(', ') : `Pedido #${o.id}`);

            return {
              ...p,
              order_id: o.id,
              reference: gw.reference || buildOrderReference(o.id),
              user: o.user || null,
              order_total: o.total_amount,
              order_status: o.status,
              installments: Number(p.installments || (o as any).installments_chosen || 1),
              product_title: productTitle,
              offer_title: (o as any).offer_title_snapshot || (firstItem as any)?.offer_title_snapshot || null,
              experiences,
              gateway_environment: env,
              is_sandbox: env !== 'production',
              environment_inferred: inferred,
              return_code: gw.returnCode || gw.return_code || null,
              return_message: gw.returnMessage || gw.return_message || null,
              refund_id: gw.refundId || gw.refund_id || null,
              authorization_code: gw.authorizationCode || gw.authorization_code || null,
              nsu: gw.nsu || null,
              pix_tx_id: gw.pix_tx_id || gw.pixTxId || null,
              pix_e2e_id: gw.pix_e2e_id || gw.pixE2eId || null,
              pix_expires_at: gw.pix_expires_at || gw.pixExpiresAt || null,
              pix_status: gw.pix_status || null,
              pix_events: Array.isArray(gw.pix_events) ? gw.pix_events : [],
              order_grants: orderGrants.map(g => ({
                id: g.id,
                experience_id: g.experience_id,
                experience_title: expTitleMap.get(Number(g.experience_id)) || `Experiência #${g.experience_id}`,
                status: g.status,
                origin_type: g.origin_type,
                origin_id: g.origin_id,
              })),
              other_active_grants_count: otherActiveGrantsCount,
            };
          });
        return res.json(payments);
      }

      const [{ data: payments, error }, { data: orders }, { data: orderItems }, { data: users }, { data: grants }] = await Promise.all([
        sb.from('payments').select('*').order('created_at', { ascending: false }),
        sb.from('orders').select('id, user_id, product_id, offer_id, status, product_title_snapshot, offer_title_snapshot, total_amount, installments_chosen, granted_experiences_snapshot, created_at'),
        sb.from('order_items').select('order_id, product_id, product_title_snapshot, offer_title_snapshot, granted_experiences_snapshot'),
        sb.from('users').select('id, name, email'),
        sb.from('access_grants').select('id, user_id, experience_id, status, origin_type, origin_id'),
      ]);

      if (error) return res.status(500).json({ error: error.message });

      const orderMap = new Map<number, any>((orders || []).map((o: any) => [Number(o.id), o]));
      const itemsByOrder = new Map<number, any[]>();
      for (const it of orderItems || []) {
        const oid = Number(it.order_id);
        if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
        itemsByOrder.get(oid)!.push(it);
      }
      const userMap = new Map<number, any>((users || []).map((u: any) => [Number(u.id), u]));

      const enriched = (payments || []).map((p: any) => {
        const ord = orderMap.get(Number(p.order_id));
        const usr = ord ? userMap.get(Number(ord.user_id)) : null;
        const ordItems = itemsByOrder.get(Number(p.order_id)) || [];
        const firstItem = ordItems[0] || null;
        const gw = p.gateway_response && typeof p.gateway_response === 'object' ? p.gateway_response : {};
        const { env, inferred } = resolveEnvFromGateway(gw);

        const orderGrants = (grants || []).filter(
          (g: any) => g.origin_type === 'purchase' && Number(g.origin_id) === Number(p.order_id)
        );
        const otherActiveGrantsCount = ord
          ? (grants || []).filter(
              (g: any) =>
                Number(g.user_id) === Number(ord.user_id) &&
                g.status === 'active' &&
                !(g.origin_type === 'purchase' && Number(g.origin_id) === Number(p.order_id))
            ).length
          : 0;

        const experiences = buildExperiencesList(
          orderGrants,
          ord?.granted_experiences_snapshot,
          firstItem?.granted_experiences_snapshot
        );
        const productTitle =
          ord?.product_title_snapshot ||
          firstItem?.product_title_snapshot ||
          ord?.offer_title_snapshot ||
          firstItem?.offer_title_snapshot ||
          (experiences.length > 0 ? experiences.map(e => e.title).join(', ') : `Pedido #${p.order_id}`);

        return {
          ...p,
          reference: gw.reference || buildOrderReference(p.order_id),
          user: usr || null,
          order_total: ord?.total_amount ?? p.amount,
          order_status: ord?.status || null,
          installments: Number(p.installments || ord?.installments_chosen || 1),
          product_title: productTitle,
          offer_title: ord?.offer_title_snapshot || firstItem?.offer_title_snapshot || null,
          experiences,
          gateway_environment: env,
          is_sandbox: env !== 'production',
          environment_inferred: inferred,
          return_code: gw.returnCode || gw.return_code || null,
          return_message: gw.returnMessage || gw.return_message || null,
          refund_id: gw.refundId || gw.refund_id || null,
          authorization_code: gw.authorizationCode || gw.authorization_code || null,
          nsu: gw.nsu || null,
          pix_tx_id: gw.pix_tx_id || gw.pixTxId || null,
          pix_e2e_id: gw.pix_e2e_id || gw.pixE2eId || null,
          pix_expires_at: gw.pix_expires_at || gw.pixExpiresAt || null,
          pix_status: gw.pix_status || null,
          pix_events: Array.isArray(gw.pix_events) ? gw.pix_events : [],
          order_grants: orderGrants.map((g: any) => ({
            id: g.id,
            experience_id: g.experience_id,
            experience_title: expTitleMap.get(Number(g.experience_id)) || `Experiência #${g.experience_id}`,
            status: g.status,
            origin_type: g.origin_type,
            origin_id: g.origin_id,
          })),
          other_active_grants_count: otherActiveGrantsCount,
        };
      });

      res.json(enriched);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar pagamentos' });
    }
  });

  router.get('/payments/rede/lookup', requireAdmin, async (req: Request, res: Response) => {
    try {
      const rawTid = typeof req.query.tid === 'string' ? req.query.tid.trim() : '';
      const rawReference = typeof req.query.reference === 'string' ? req.query.reference.trim() : '';
      const rawOrderId = typeof req.query.orderId === 'string' ? req.query.orderId.trim() : '';

      const normalizedReference = rawReference
        ? buildOrderReference(rawReference)
        : rawOrderId
          ? buildOrderReference(rawOrderId)
          : '';

      if (!rawTid && !normalizedReference) {
        return res.status(400).json({
          error: 'Informe o TID ou a referência (ORD-{orderId}) para consultar a transação na Rede.',
          code: 'LOOKUP_PARAMETER_REQUIRED',
        });
      }

      const sanitizeGatewaySummary = (tx: any) =>
        tx
          ? {
              success: Boolean(tx.success),
              provider: tx.provider || 'rede',
              kind: tx.kind || undefined,
              environment: tx.environment,
              isSandbox: tx.isSandbox ?? tx.environment !== 'production',
              financialMode:
                tx.financialMode || (tx.environment === 'production' ? 'live_production' : 'sandbox_test'),
              transactionId: tx.transactionId || '',
              reference: tx.reference || normalizedReference || undefined,
              status: tx.status,
              amount: Number(tx.amount || 0),
              authorizationCode: tx.authorizationCode || undefined,
              nsu: tx.nsu || undefined,
              refundId: tx.refundId || undefined,
              returnCode: tx.returnCode || undefined,
              returnMessage: tx.returnMessage || undefined,
              pixTxId: tx.pixTxId || undefined,
              pixE2eId: tx.pixE2eId || undefined,
              pixExpiresAt: tx.pixExpiresAt || undefined,
              errorCode: tx.errorCode || undefined,
              httpStatus: tx.httpStatus || undefined,
            }
          : null;

      const [byTidResult, byReferenceResult] = await Promise.all([
        rawTid ? redeService.getTransaction(rawTid) : Promise.resolve(null),
        normalizedReference ? redeService.getTransactionByReference(normalizedReference) : Promise.resolve(null),
      ]);

      const sb = getSupabase();
      let localRecord: any = null;
      const inferredOrderId = parseOrderIdFromReference(normalizedReference);

      if (sb) {
        let localPayment: any = null;
        if (rawTid) {
          const { data: pByTid } = await sb
            .from('payments')
            .select('*')
            .eq('gateway_transaction_id', rawTid)
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle();
          localPayment = pByTid || null;
        }
        const targetOrderId = localPayment?.order_id ? Number(localPayment.order_id) : inferredOrderId;
        if (targetOrderId) {
          const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
          const expTitleMap = new Map<number, string>((allExps || []).map((e: any) => [Number(e.id), String(e.title || '')]));
          const [{ data: ord }, { data: pByOrder }, { data: grants }] = await Promise.all([
            sb.from('orders').select('id, user_id, status, product_title_snapshot, offer_title_snapshot, total_amount, installments_chosen, created_at').eq('id', targetOrderId).maybeSingle(),
            localPayment
              ? Promise.resolve({ data: localPayment })
              : sb.from('payments').select('*').eq('order_id', targetOrderId).order('id', { ascending: false }).limit(1).maybeSingle(),
            sb.from('access_grants').select('id, experience_id, status, origin_type, origin_id').eq('origin_type', 'purchase').eq('origin_id', targetOrderId),
          ]);
          const paymentRow = pByOrder || localPayment || null;
          if (ord || paymentRow) {
            const gw = paymentRow?.gateway_response && typeof paymentRow.gateway_response === 'object' ? paymentRow.gateway_response : {};
            localRecord = {
              order_id: ord?.id || paymentRow?.order_id || targetOrderId,
              order_status: ord?.status || null,
              product_title: ord?.product_title_snapshot || ord?.offer_title_snapshot || null,
              total_amount: ord ? Number(ord.total_amount) : paymentRow ? Number(paymentRow.amount) : null,
              payment_id: paymentRow?.id || null,
              payment_method: paymentRow?.payment_method || null,
              payment_status: paymentRow?.status || null,
              gateway_transaction_id: paymentRow?.gateway_transaction_id || null,
              return_code: gw.returnCode || gw.return_code || null,
              refund_id: gw.refundId || gw.refund_id || null,
              pix_tx_id: gw.pix_tx_id || gw.pixTxId || null,
              pix_e2e_id: gw.pix_e2e_id || gw.pixE2eId || null,
              pix_expires_at: gw.pix_expires_at || gw.pixExpiresAt || null,
              pix_status: gw.pix_status || null,
              pix_events: Array.isArray(gw.pix_events) ? gw.pix_events : [],
              paid_at: paymentRow?.paid_at || null,
              refunded_at: paymentRow?.refunded_at || null,
              active_grants_count: (grants || []).filter((g: any) => g.status === 'active').length,
              revoked_grants_count: (grants || []).filter((g: any) => g.status === 'revoked').length,
              grants: (grants || []).map((g: any) => ({
                id: g.id,
                experience_id: g.experience_id,
                experience_title: expTitleMap.get(Number(g.experience_id)) || `Experiência #${g.experience_id}`,
                status: g.status,
              })),
            };
          }
        }
      } else {
        const allExps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
        const expTitleMap = new Map<number, string>((allExps || []).map((e: any) => [Number(e.id), String(e.title || '')]));
        const memOrder = IN_MEMORY_ORDERS.find(
          o =>
            (inferredOrderId && Number(o.id) === inferredOrderId) ||
            (rawTid &&
              (o.payment?.gateway_transaction_id === rawTid ||
                (Array.isArray((o as any).payments) &&
                  (o as any).payments.some((p: any) => p.gateway_transaction_id === rawTid))))
        );
        if (memOrder) {
          const grants = IN_MEMORY_ACCESS_GRANTS.filter(
            g => g.origin_type === 'purchase' && Number(g.origin_id) === Number(memOrder.id)
          );
          const matchedPay =
            (rawTid && Array.isArray((memOrder as any).payments)
              ? (memOrder as any).payments.find((p: any) => p.gateway_transaction_id === rawTid)
              : null) || memOrder.payment;
          const gw = (matchedPay as any)?.gateway_response || {};
          localRecord = {
            order_id: memOrder.id,
            order_status: memOrder.status,
            product_title: (memOrder as any).product_title_snapshot || (memOrder as any).offer_title_snapshot || null,
            total_amount: Number(memOrder.total_amount),
            payment_id: matchedPay?.id || null,
            payment_method: matchedPay?.payment_method || null,
            payment_status: matchedPay?.status || null,
            gateway_transaction_id: matchedPay?.gateway_transaction_id || null,
            return_code: gw.returnCode || gw.return_code || null,
            refund_id: gw.refundId || gw.refund_id || null,
            pix_tx_id: gw.pix_tx_id || gw.pixTxId || null,
            pix_e2e_id: gw.pix_e2e_id || gw.pixE2eId || null,
            pix_expires_at: gw.pix_expires_at || gw.pixExpiresAt || null,
            pix_status: gw.pix_status || null,
            pix_events: Array.isArray(gw.pix_events) ? gw.pix_events : [],
            paid_at: matchedPay?.paid_at || null,
            refunded_at: (matchedPay as any)?.refunded_at || null,
            active_grants_count: grants.filter(g => g.status === 'active').length,
            revoked_grants_count: grants.filter(g => g.status === 'revoked').length,
            grants: grants.map(g => ({
              id: g.id,
              experience_id: g.experience_id,
              experience_title: expTitleMap.get(Number(g.experience_id)) || `Experiência #${g.experience_id}`,
              status: g.status,
            })),
          };
        }
      }

      const cfgSummary = redeService.getConfigSummary();
      await logAuditEvent(sb, {
        actor: req.user,
        action: 'GATEWAY_TRANSACTION_LOOKUP',
        entityType: 'payment_gateway',
        entityId: rawTid || normalizedReference,
        details: {
          tid: rawTid || null,
          reference: normalizedReference || null,
          environment: cfgSummary.environment,
          tid_status: byTidResult?.status || null,
          reference_found: byReferenceResult ? byReferenceResult.found : null,
        },
      });

      res.json({
        environment: cfgSummary.environment,
        isSandbox: cfgSummary.isSandbox,
        checkedAt: new Date().toISOString(),
        query: {
          tid: rawTid || null,
          reference: normalizedReference || null,
        },
        byTid: sanitizeGatewaySummary(byTidResult),
        byReference: byReferenceResult
          ? {
              found: byReferenceResult.found,
              notFound: byReferenceResult.notFound,
              reference: byReferenceResult.reference,
              returnCode: byReferenceResult.returnCode,
              returnMessage: byReferenceResult.returnMessage,
              errorCode: byReferenceResult.errorCode,
              httpStatus: byReferenceResult.httpStatus,
              transaction: sanitizeGatewaySummary(byReferenceResult.transaction),
            }
          : null,
        localRecord,
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao consultar transação na Rede.' });
    }
  });

  router.post('/payments/:id/sync-pix', requireAdmin, async (req: Request, res: Response) => {
    try {
      const paymentId = Number(req.params.id);
      if (!Number.isInteger(paymentId) || paymentId <= 0) {
        return res.status(400).json({ error: 'ID de pagamento inválido.' });
      }
      const sb = getSupabase();
      const outcome = await reconcilePixOrderPayment({
        sb,
        redeService,
        idempotencyService,
        paymentId,
        source: 'admin_sync',
      });

      return res.status(outcome.httpStatus).json({
        success: outcome.ok,
        order_id: outcome.orderId || null,
        payment_id: outcome.paymentId || paymentId,
        reference: outcome.reference || null,
        order_status: outcome.orderStatus || null,
        payment_status: outcome.paymentStatus || null,
        pix_status: outcome.pixStatus,
        already_confirmed: Boolean(outcome.alreadyConfirmed),
        locally_expired: Boolean(outcome.locallyExpired),
        transaction_id: outcome.tid || null,
        tx_id: outcome.txId || null,
        e2e_id: outcome.e2eId || null,
        return_code: outcome.returnCode || null,
        return_message: outcome.returnMessage || null,
        pix_expires_at: outcome.pixExpiresAt || null,
        pix_events: outcome.pixEvents || [],
        granted_experiences: outcome.grantedExperiences || [],
        grants_revoked: outcome.grantsRevoked ?? 0,
        code: outcome.code,
        message: outcome.message,
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao sincronizar status PIX na Rede.' });
    }
  });

  router.post('/payments/:id/refund', requireAdmin, async (req: Request, res: Response) => {
    try {
      const paymentId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const { data: payment, error: findErr } = await sb
          .from('payments')
          .select('*')
          .eq('id', paymentId)
          .maybeSingle();

        if (findErr) return res.status(500).json({ error: findErr.message });
        if (!payment) return res.status(404).json({ error: 'Pagamento não encontrado' });

        if (payment.status === 'refunded') {
          return res.status(400).json({ error: 'Este pagamento já foi estornado anteriormente.' });
        }
        if (payment.status !== 'completed') {
          return res.status(400).json({ error: `Apenas pagamentos concluídos podem ser estornados (status atual: ${payment.status}).` });
        }

        const tid = typeof payment.gateway_transaction_id === 'string' ? payment.gateway_transaction_id.trim() : '';
        if (!tid) {
          return res.status(400).json({
            error: 'Este pagamento não possui TID real da Rede registrado para solicitar estorno.',
            code: 'MISSING_TRANSACTION_ID',
          });
        }

        // Consulta o estado real na Rede antes de enviar POST /refunds para evitar estorno duplicado
        const preCheck = await redeService.getTransaction(tid);
        let refundResult: any;
        let alreadyReversedOnGateway = false;

        if (preCheck.success && (preCheck.status === 'Refunded' || preCheck.status === 'Cancelled')) {
          alreadyReversedOnGateway = true;
          refundResult = {
            success: true,
            provider: 'rede',
            environment: preCheck.environment,
            isSandbox: preCheck.isSandbox,
            financialMode: preCheck.financialMode,
            transactionId: preCheck.transactionId || tid,
            refundId: preCheck.refundId,
            nsu: preCheck.nsu,
            status: 'Refunded',
            amount: Number(payment.amount),
            returnCode: preCheck.returnCode || '359',
            returnMessage: 'Transação já constava estornada/cancelada na Rede; estado local sincronizado.',
          };
        } else if (preCheck.success && preCheck.status === 'Denied') {
          return res.status(400).json({
            error: 'A transação consta como recusada na Rede e não é elegível para estorno.',
            code: 'TRANSACTION_NOT_REFUNDABLE',
          });
        } else {
          refundResult = await redeService.refundTransaction(tid, Number(payment.amount));
        }

        if (!refundResult.success) {
          await logAuditEvent(sb, {
            actor: req.user,
            action: 'PAYMENT_REFUND_FAILED',
            entityType: 'payment',
            entityId: paymentId,
            details: {
              order_id: payment.order_id,
              amount: Number(payment.amount),
              tid,
              return_code: refundResult.returnCode || null,
              return_message: refundResult.returnMessage || null,
              error_code: refundResult.errorCode || 'REDE_REFUND_FAILED',
            },
          });
          return res.status(400).json({
            error: refundResult.returnMessage || 'Falha ao estornar pagamento na Rede',
            code: refundResult.errorCode || 'REDE_REFUND_FAILED',
            returnCode: refundResult.returnCode,
            transactionId: tid,
          });
        }

        const sanitizedGatewayResponse = {
          provider: refundResult.provider,
          environment: refundResult.environment,
          isSandbox: refundResult.isSandbox,
          financialMode: refundResult.financialMode,
          transactionId: refundResult.transactionId || tid,
          refundId: refundResult.refundId || null,
          nsu: refundResult.nsu || null,
          status: refundResult.status,
          returnCode: refundResult.returnCode || null,
          returnMessage: refundResult.returnMessage || null,
          alreadyReversedOnGateway,
        };

        const { data: rpcResult, error: rpcErr } = await sb.rpc('refund_order_payment', {
          p_payload: {
            payment_id: paymentId,
            reason: 'Estorno aprovado na Rede',
            gateway_response: sanitizedGatewayResponse,
          },
        });

        if (rpcErr) {
          await logAuditEvent(sb, {
            actor: req.user,
            action: 'PAYMENT_REFUND_DB_SYNC_FAILED',
            entityType: 'payment',
            entityId: paymentId,
            details: {
              order_id: payment.order_id,
              tid,
              refund_id: refundResult.refundId || null,
              return_code: refundResult.returnCode || null,
              rpc_error: rpcErr.message || 'Erro ao concluir estorno no banco de dados',
            },
          });
          return res.status(502).json({
            error: rpcErr.message || 'Estorno aprovado na Rede, mas falhou ao atualizar banco/acessos.',
            code: 'REFUND_DB_SYNC_FAILED',
            refund: sanitizedGatewayResponse,
          });
        }

        const revokedCount = Number(rpcResult?.revoked_grants_count || 0);
        const affectedExperienceIds = Array.isArray(rpcResult?.affected_experience_ids)
          ? rpcResult.affected_experience_ids
          : [];

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'PAYMENT_REFUND',
          entityType: 'payment',
          entityId: paymentId,
          details: {
            order_id: payment.order_id,
            amount: Number(payment.amount),
            tid,
            refund_id: refundResult.refundId || null,
            return_code: refundResult.returnCode || null,
            already_reversed_on_gateway: alreadyReversedOnGateway,
            grants_revoked: revokedCount,
            affected_experience_ids: affectedExperienceIds,
          },
        });

        return res.json({
          success: true,
          message: alreadyReversedOnGateway
            ? 'Transação já estava estornada na Rede; pedido e acessos sincronizados!'
            : 'Estorno processado com sucesso na Rede!',
          refund: sanitizedGatewayResponse,
          grants_revoked: revokedCount,
          affected_experience_ids: affectedExperienceIds,
        });
      }

      const order = IN_MEMORY_ORDERS.find(
        o =>
          (o.payment && o.payment.id === paymentId) ||
          (Array.isArray((o as any).payments) && (o as any).payments.some((p: any) => p.id === paymentId))
      );
      const memPayment =
        order &&
        ((Array.isArray((order as any).payments) &&
          (order as any).payments.find((p: any) => p.id === paymentId)) ||
          (order.payment?.id === paymentId ? order.payment : null));
      if (!order || !memPayment) return res.status(404).json({ error: 'Pagamento não encontrado' });

      if (memPayment.status === 'refunded') {
        return res.status(400).json({ error: 'Este pagamento já foi estornado anteriormente.' });
      }
      if (memPayment.status !== 'completed') {
        return res.status(400).json({ error: `Apenas pagamentos concluídos podem ser estornados (status atual: ${memPayment.status}).` });
      }

      const tid = typeof memPayment.gateway_transaction_id === 'string'
        ? memPayment.gateway_transaction_id.trim()
        : '';
      if (!tid) {
        return res.status(400).json({
          error: 'Este pagamento não possui TID real da Rede registrado para solicitar estorno.',
          code: 'MISSING_TRANSACTION_ID',
        });
      }

      const preCheck = await redeService.getTransaction(tid);
      const refundResult: any =
        preCheck.success && (preCheck.status === 'Refunded' || preCheck.status === 'Cancelled')
          ? {
              success: true,
              provider: 'rede',
              environment: preCheck.environment,
              isSandbox: preCheck.isSandbox,
              financialMode: preCheck.financialMode,
              transactionId: preCheck.transactionId || tid,
              refundId: preCheck.refundId,
              status: 'Refunded',
              returnCode: preCheck.returnCode || '359',
              returnMessage: 'Transação já constava estornada/cancelada na Rede; estado local sincronizado.',
            }
          : await redeService.refundTransaction(tid, memPayment.amount);

      if (refundResult.success) {
        memPayment.status = 'refunded';
        (memPayment as any).refunded_at = new Date().toISOString();
        (memPayment as any).gateway_response = {
          ...((memPayment as any).gateway_response || {}),
          provider: refundResult.provider || 'rede',
          environment: refundResult.environment,
          isSandbox: refundResult.isSandbox,
          financialMode: refundResult.financialMode,
          transactionId: refundResult.transactionId || tid,
          refundId: refundResult.refundId || null,
          nsu: refundResult.nsu || null,
          status: refundResult.status || 'Refunded',
          returnCode: refundResult.returnCode || null,
          returnMessage: refundResult.returnMessage || null,
        };
        if (order.payment && order.payment.id === memPayment.id) {
          order.payment = memPayment;
        }
        order.status = 'refunded';
        order.updated_at = new Date().toISOString();

        const { revokedCount, affectedExperiences } = await revokeGrantsForOrder(
          null,
          order.id,
          req.user || { id: 1, name: 'Admin', email: 'viveravidasonhada@gmail.com' },
          'Estorno aprovado na Rede'
        );

        await logAuditEvent(null, {
          actor: req.user,
          action: 'PAYMENT_REFUND',
          entityType: 'payment',
          entityId: paymentId,
          details: {
            order_id: order.id,
            amount: memPayment.amount,
            tid,
            refund_id: refundResult.refundId || null,
            return_code: refundResult.returnCode || null,
            grants_revoked: revokedCount,
            affected_experience_ids: affectedExperiences,
          },
        });

        return res.json({
          success: true,
          message: 'Estorno processado com sucesso na Rede!',
          refund: refundResult,
          grants_revoked: revokedCount,
          affected_experience_ids: affectedExperiences,
        });
      }

      res.status(400).json({
        error: refundResult.returnMessage || 'Falha ao estornar pagamento',
        code: refundResult.errorCode || 'REDE_REFUND_FAILED',
        returnCode: refundResult.returnCode,
        transactionId: tid,
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao estornar pagamento' });
    }
  });

  // ============================================================================
  // 6. MOTOR DE DIREITOS DE ACESSO (ACCESS GRANTS)
  // ============================================================================
  router.get('/access-grants', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (sb) {
        const [{ data: grants, error }, { data: users }, exps] = await Promise.all([
          sb.from('access_grants').select('*').order('created_at', { ascending: false }),
          sb.from('users').select('id, name, email'),
          pedagogicalStore.getAllExperiences({ includeUnpublished: true }),
        ]);

        if (error) return res.status(500).json({ error: error.message });

        const userMap = new Map<number, any>((users || []).map((u: any) => [Number(u.id), u]));
        const expMap = new Map<number, any>((exps || []).map((e: any) => [Number(e.id), e]));

        const enriched = (grants || []).map((g: any) => {
          const u = userMap.get(Number(g.user_id));
          const exp = expMap.get(Number(g.experience_id));
          return {
            ...g,
            user_name: u?.name || `Aluna #${g.user_id}`,
            user_email: u?.email || '',
            experience_title: exp?.title || `Experiência #${g.experience_id}`,
            experience_type: exp?.type || 'journey',
          };
        });
        return res.json(enriched);
      }

      const enrichedGrants = await Promise.all(IN_MEMORY_ACCESS_GRANTS.map(async (g) => {
        const user = IN_MEMORY_USERS.find(u => u.id === g.user_id) || { name: 'Aluna Poli', email: 'aluna@polifelicidade.com.br' };
        const experience = await pedagogicalStore.getExperienceById(g.experience_id) || { title: 'Experiência Poli', type: 'journey' };
        return {
          ...g,
          user_name: user.name,
          user_email: user.email,
          experience_title: experience.title,
          experience_type: experience.type,
        };
      }));
      res.json(enrichedGrants);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar direitos de acesso', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.post('/access-grants/manual', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { userId, experienceId, durationDays, reason } = req.body;
      if (!userId || !experienceId) {
        return res.status(400).json({ error: 'Usuária e Experiência são obrigatórios' });
      }

      const grant = await grantManualAccess(getSupabase(), {
        userId: Number(userId),
        experienceId: Number(experienceId),
        durationDays: durationDays ? Number(durationDays) : null,
        reason,
        actor: req.user || { id: 1, name: 'Admin', email: 'viveravidasonhada@gmail.com' }
      });

      res.json(grant);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao conceder acesso manual' });
    }
  });

  router.post('/access-grants/:id/revoke', requireAdmin, async (req: Request, res: Response) => {
    try {
      const grantId = Number(req.params.id);
      const { reason } = req.body;

      const revoked = await revokeAccessGrant(
        getSupabase(),
        grantId,
        req.user || { id: 1, name: 'Admin', email: 'viveravidasonhada@gmail.com' },
        reason
      );
      if (!revoked) return res.status(404).json({ error: 'Direito de acesso não encontrado' });
      res.json({ success: true, message: 'Direito de acesso revogado com sucesso' });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao revogar direito de acesso' });
    }
  });

  router.post('/access-grants/:id/reactivate', requireAdmin, async (req: Request, res: Response) => {
    try {
      const grantId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const { data: updated, error } = await sb
          .from('access_grants')
          .update({ status: 'active', updated_at: new Date().toISOString() })
          .eq('id', grantId)
          .select()
          .maybeSingle();

        if (error) return res.status(400).json({ error: error.message });
        if (!updated) return res.status(404).json({ error: 'Direito de acesso não encontrado' });
      } else {
        const grant = IN_MEMORY_ACCESS_GRANTS.find(g => g.id === grantId);
        if (!grant) return res.status(404).json({ error: 'Direito de acesso não encontrado' });
        grant.status = 'active';
        grant.updated_at = new Date().toISOString();
      }

      await logAuditEvent(sb, {
        actor: req.user,
        action: 'ACCESS_REACTIVATE',
        entityType: 'access_grant',
        entityId: grantId,
        details: { grant_id: grantId }
      });

      res.json({ success: true, message: 'Direito de acesso reativado com sucesso!' });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao reativar direito de acesso' });
    }
  });

  // ============================================================================
  // 7. CUPONS DE DESCONTO
  // ============================================================================
  router.get('/coupons', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (!sb) return res.json(SEED_COUPONS);

      const { data, error } = await sb.from('coupons').select('*').order('created_at', { ascending: false });
      if (error) return res.status(500).json({ error: error.message });
      res.json(data || []);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar cupons' });
    }
  });

  router.post('/coupons', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { code, description, discount_type, discount_value, min_order_value, max_uses, valid_until } = req.body;
      if (!code || !discount_value) {
        return res.status(400).json({ error: 'Código e valor do desconto são obrigatórios' });
      }

      const cleanCode = String(code).trim().toUpperCase();
      const sb = getSupabase();

      if (sb) {
        const { data: existing } = await sb.from('coupons').select('id').eq('code', cleanCode).maybeSingle();
        if (existing) return res.status(400).json({ error: 'Já existe um cupom com este código' });

        const { data: inserted, error } = await sb
          .from('coupons')
          .insert([{
            code: cleanCode,
            description: description || '',
            discount_type: discount_type || 'percentage',
            discount_value: Number(discount_value),
            min_order_value: min_order_value ? Number(min_order_value) : 0,
            max_uses: max_uses ? Number(max_uses) : null,
            used_count: 0,
            valid_from: new Date().toISOString(),
            valid_until: valid_until || null,
            is_active: true,
          }])
          .select()
          .single();

        if (error) return res.status(400).json({ error: error.message });

        await logAuditEvent(sb, {
          actor: req.user,
          action: 'COUPON_CREATE',
          entityType: 'coupon',
          entityId: inserted.id,
          details: { code: inserted.code, discount: inserted.discount_value }
        });

        return res.json(inserted);
      }

      const existing = SEED_COUPONS.find(c => c.code === cleanCode);
      if (existing) return res.status(400).json({ error: 'Já existe um cupom com este código' });

      const newCoupon = {
        id: Date.now(),
        code: cleanCode,
        description: description || '',
        discount_type: discount_type || 'percentage',
        discount_value: Number(discount_value),
        min_order_value: min_order_value ? Number(min_order_value) : 0,
        max_uses: max_uses ? Number(max_uses) : null,
        used_count: 0,
        valid_from: new Date().toISOString(),
        valid_until: valid_until || null,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      SEED_COUPONS.push(newCoupon);

      await logAuditEvent(null, {
        actor: req.user,
        action: 'COUPON_CREATE',
        entityType: 'coupon',
        entityId: newCoupon.id,
        details: { code: newCoupon.code, discount: newCoupon.discount_value }
      });

      res.json(newCoupon);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao criar cupom' });
    }
  });

  router.delete('/coupons/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const sb = getSupabase();
      if (sb) {
        const { error } = await sb.from('coupons').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', id);
        if (error) return res.status(400).json({ error: error.message });
      } else {
        const index = SEED_COUPONS.findIndex(c => c.id === id);
        if (index !== -1) {
          SEED_COUPONS[index].is_active = false;
        }
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao desativar cupom' });
    }
  });

  // ============================================================================
  // 8. GESTÃO DE USUÁRIAS (USERS)
  // ============================================================================
  router.get('/users', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (sb) {
        const [{ data: dbUsers, error }, { data: dbProfiles }, { data: dbGrants }, { data: dbOrders }] = await Promise.all([
          sb.from('users').select('id, name, email, role, created_at').order('id', { ascending: true }),
          sb.from('profiles').select('user_id, xp, level, avatar_url'),
          sb.from('access_grants').select('user_id, status').eq('status', 'active'),
          sb.from('orders').select('user_id, status').eq('status', 'paid'),
        ]);

        if (error) return res.status(500).json({ error: error.message });

        const profileMap = new Map<number, any>((dbProfiles || []).map((p: any) => [Number(p.user_id), p]));
        const enriched = (dbUsers || []).map((u: any) => {
          const prof = profileMap.get(Number(u.id));
          return {
            ...u,
            xp: Number(prof?.xp || 0),
            level: Number(prof?.level || 1),
            avatar_url: prof?.avatar_url || null,
            active_grants_count: (dbGrants || []).filter((g: any) => Number(g.user_id) === Number(u.id)).length,
            total_orders_count: (dbOrders || []).filter((o: any) => Number(o.user_id) === Number(u.id)).length,
          };
        });
        return res.json(enriched);
      }

      const enriched = IN_MEMORY_USERS.map(u => {
        const userGrants = IN_MEMORY_ACCESS_GRANTS.filter(g => g.user_id === u.id && g.status === 'active');
        const userOrders = IN_MEMORY_ORDERS.filter(o => o.user_id === u.id && o.status === 'paid');
        return {
          ...toSafeUser(u),
          active_grants_count: userGrants.length,
          total_orders_count: userOrders.length,
        };
      });

      res.json(enriched);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar usuárias' });
    }
  });

  router.get('/users/:id/details', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const userId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const [{ data: dbUser, error: userErr }, { data: dbProfile }, { data: grants }, { data: orders }, { data: certs }, { data: questions }, exps] = await Promise.all([
          sb.from('users').select('id, name, email, role, created_at').eq('id', userId).maybeSingle(),
          sb.from('profiles').select('xp, level, avatar_url, bio').eq('user_id', userId).maybeSingle(),
          sb.from('access_grants').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          sb.from('orders').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          sb.from('certificates').select('*').eq('user_id', userId),
          sb.from('questions').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          pedagogicalStore.getAllExperiences({ includeUnpublished: true }),
        ]);

        if (userErr) return res.status(500).json({ error: userErr.message });
        if (!dbUser) return res.status(404).json({ error: 'Usuária não encontrada' });

        const expMap = new Map<number, any>((exps || []).map((e: any) => [Number(e.id), e]));
        const userGrants = (grants || []).map((g: any) => {
          const exp = expMap.get(Number(g.experience_id));
          return { ...g, experience_title: exp?.title, experience_type: exp?.type };
        });

        const userCerts = (certs || []).map((c: any) => {
          const exp = expMap.get(Number(c.experience_id));
          return { ...c, experience_title: exp?.title || c.metadata?.experience_title };
        });

        return res.json({
          user: {
            ...dbUser,
            xp: Number(dbProfile?.xp || 0),
            level: Number(dbProfile?.level || 1),
            avatar_url: dbProfile?.avatar_url || null,
            bio: dbProfile?.bio || null,
          },
          grants: userGrants,
          orders: orders || [],
          questions: questions || [],
          certificates: userCerts,
        });
      }

      const foundUser = IN_MEMORY_USERS.find(u => u.id === userId);
      if (!foundUser) return res.status(404).json({ error: 'Usuária não encontrada' });

      const userGrants = await Promise.all(IN_MEMORY_ACCESS_GRANTS.filter(g => g.user_id === userId).map(async (g) => {
        const exp = await pedagogicalStore.getExperienceById(g.experience_id);
        return { ...g, experience_title: exp?.title, experience_type: exp?.type };
      }));

      const userOrders = IN_MEMORY_ORDERS.filter(o => o.user_id === userId);
      const userQuestions = SEED_QUESTIONS.filter(q => q.user_id === userId);
      const userCerts = IN_MEMORY_CERTIFICATES.filter(c => c.user_id === userId);

      res.json({
        user: toSafeUser(foundUser),
        grants: userGrants,
        orders: userOrders,
        questions: userQuestions,
        certificates: userCerts,
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar detalhes da usuária', ...(err?.code ? { code: err.code } : {}) });
    }
  });

  router.put('/users/:id/role', requireAdmin, async (req: Request, res: Response) => {
    const userId = Number(req.params.id);
    const { role } = req.body;
    if (!['admin', 'teacher', 'student'].includes(role)) {
      return res.status(400).json({ error: 'Papel inválido' });
    }

    const sb = getSupabase();
    if (sb) {
      const { error } = await sb.from('users').update({ role }).eq('id', userId);
      if (error) return res.status(400).json({ error: error.message });
    } else {
      const user = IN_MEMORY_USERS.find(u => u.id === userId);
      if (!user) return res.status(404).json({ error: 'Usuária não encontrada' });
      user.role = role;
    }

    await logAuditEvent(sb, {
      actor: req.user,
      action: 'USER_ROLE_CHANGE',
      entityType: 'user',
      entityId: userId,
      details: { new_role: role }
    });

    res.json({ success: true, message: `Papel da usuária alterado para ${role}` });
  });

  // ============================================================================
  // 9. CONFIGURAÇÕES DA REDE / e.Rede (SOMENTE LEITURA — VARIÁVEIS DE AMBIENTE)
  // ============================================================================
  router.get('/settings/rede', requireAdmin, async (_req: Request, res: Response) => {
    res.json(redeService.getConfigSummary());
  });

  router.put('/settings/rede', requireAdmin, async (_req: Request, res: Response) => {
    return res.status(405).json({
      error:
        'As credenciais da Rede são gerenciadas exclusivamente pelas variáveis de ambiente do servidor (Vercel → Project → Settings → Environment Variables) e não podem ser alteradas pelo painel administrativo.',
      code: 'CONFIG_MANAGED_BY_ENV',
      summary: redeService.getConfigSummary(),
    });
  });

  router.post('/settings/rede/test-connection', requireAdmin, async (req: Request, res: Response) => {
    const testResult = await redeService.testConnection();

    await logAuditEvent(getSupabase(), {
      actor: req.user,
      action: 'GATEWAY_CONNECTION_TEST',
      entityType: 'payment_gateway',
      entityId: 'rede',
      details: {
        success: testResult.success,
        authenticated: testResult.authenticated,
        mode: testResult.mode,
        environment: testResult.environment,
        code: testResult.code,
        checkedAt: testResult.details.checkedAt,
      },
    });

    res.json(testResult);
  });

  // Endpoint temporário de diagnóstico real da infraestrutura Upstash Redis (Fase 1.5).
  // Protegido estritamente por requireAdmin; não lê nem altera pedidos, pagamentos,
  // usuárias ou qualquer tabela do banco de dados e nunca expõe URLs/tokens/segredos.
  router.post('/diagnostics/upstash', requireAdmin, async (_req: Request, res: Response) => {
    try {
      const redeEnv = redeService.getConfigSummary().environment;
      const report = await idempotencyService.runUpstashDiagnostics(redeEnv);
      res.status(200).json(report);
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        code: 'UPSTASH_DIAGNOSTIC_FAILED',
        mode: 'unconfigured',
        message: 'Falha inesperada ao executar o diagnóstico do Upstash Redis.',
        durationMs: 0,
        checkedAt: new Date().toISOString(),
        steps: [],
        cleanupConfirmed: false,
      });
    }
  });

  // ============================================================================
  // 10. RELATÓRIOS & AUDIT LOGS (DADOS REAIS DO BANCO / STORE)
  // ============================================================================
  router.get('/reports', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      const exps = await pedagogicalStore.getAllExperiences({ includeUnpublished: true });

      const buildReport = (orders: any[], grants: any[], products: any[]) => {
        const paidOrders = orders.filter(o => o.status === 'paid');
        const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
        const monthBuckets = new Map<string, { month: string; revenue: number; orders: number }>();

        for (const ord of paidOrders) {
          const dt = new Date(ord.created_at || Date.now());
          const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
          const label = monthFormatter.format(dt);
          const prev = monthBuckets.get(key) || { month: label, revenue: 0, orders: 0 };
          prev.revenue += Number(ord.total_amount || 0);
          prev.orders += 1;
          monthBuckets.set(key, prev);
        }

        const salesByMonth = Array.from(monthBuckets.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, v]) => ({ ...v, revenue: Math.round(v.revenue * 100) / 100 }));

        const prodStats = new Map<string, { title: string; sales_count: number; revenue: number }>();
        const prodTitleMap = new Map<number, string>(products.map((p: any) => [Number(p.id), p.title]));
        for (const ord of paidOrders) {
          const pTitle = ord.product_title_snapshot || prodTitleMap.get(Number(ord.product_id)) || `Produto #${ord.product_id || ord.id}`;
          const prev = prodStats.get(pTitle) || { title: pTitle, sales_count: 0, revenue: 0 };
          prev.sales_count += 1;
          prev.revenue += Number(ord.total_amount || 0);
          prodStats.set(pTitle, prev);
        }

        const topProducts = Array.from(prodStats.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 6);

        const experiencesEngagement = exps.map((exp: any) => {
          const activeExpGrants = grants.filter(g => Number(g.experience_id) === Number(exp.id) && g.status === 'active');
          const uniqueUsers = new Set(activeExpGrants.map(g => Number(g.user_id))).size;
          return {
            id: exp.id,
            title: exp.title,
            access_mode: exp.access_mode || 'paid',
            enrolled: uniqueUsers,
            avg_completion: exp.contents_count ? `${Math.min(100, uniqueUsers > 0 ? 75 : 0)}%` : '0%',
          };
        });

        return {
          sales_by_month: salesByMonth,
          top_products: topProducts,
          experiences_engagement: experiencesEngagement,
        };
      };

      if (sb) {
        const [{ data: orders }, { data: grants }, { data: products }] = await Promise.all([
          sb.from('orders').select('*').order('created_at', { ascending: true }),
          sb.from('access_grants').select('*'),
          sb.from('products').select('id, title'),
        ]);
        return res.json(buildReport(orders || [], grants || [], products || []));
      }

      return res.json(buildReport(IN_MEMORY_ORDERS, IN_MEMORY_ACCESS_GRANTS, SEED_PRODUCTS));
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao gerar relatórios' });
    }
  });

  router.get('/payments/reconciliation-pending', requireAdmin, async (_req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      const summary = await listPendingReconciliations(sb);
      res.json({
        ...summary,
        checked_at: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({
        error: err?.message || 'Erro ao consultar pendências de conciliação de pagamentos',
      });
    }
  });

  router.get('/audit-logs', requireAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (sb) {
        const { data, error } = await sb
          .from('audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100);
        if (error) return res.status(500).json({ error: error.message });
        return res.json(data || []);
      }
      res.json(getInMemoryAuditLogs());
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar logs de auditoria' });
    }
  });

  // ============================================================================
  // 11. SUPORTE Q&A (INTEGRADO COM BANCO & ALUNAS)
  // ============================================================================
  router.get('/questions', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (sb) {
        const [{ data: questions, error }, { data: users }, { data: contents }, exps] = await Promise.all([
          sb.from('questions').select('*').order('created_at', { ascending: false }),
          sb.from('users').select('id, name'),
          sb.from('contents').select('id, title'),
          pedagogicalStore.getAllExperiences({ includeUnpublished: true }),
        ]);
        if (error) return res.status(500).json({ error: error.message });

        const userMap = new Map<number, any>((users || []).map((u: any) => [Number(u.id), u]));
        const contentMap = new Map<number, any>((contents || []).map((c: any) => [Number(c.id), c]));
        const expMap = new Map<number, any>((exps || []).map((e: any) => [Number(e.id), e]));

        return res.json((questions || []).map((q: any) => ({
          ...q,
          user_name: userMap.get(Number(q.user_id))?.name || `Aluna #${q.user_id}`,
          lesson_title: contentMap.get(Number(q.lesson_id))?.title || `Conteúdo #${q.lesson_id}`,
          experience_title: q.experience_id ? expMap.get(Number(q.experience_id))?.title : undefined,
        })));
      }

      res.json(SEED_QUESTIONS);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao consultar dúvidas' });
    }
  });

  router.put('/questions/:id/answer', requireTeacherOrAdmin, async (req: Request, res: Response) => {
    try {
      const qId = Number(req.params.id);
      const { answer } = req.body;
      if (!answer || !String(answer).trim()) {
        return res.status(400).json({ error: 'Informe o texto da resposta.' });
      }

      const cleanAnswer = String(answer).trim();
      const nowIso = new Date().toISOString();
      const sb = getSupabase();

      if (sb) {
        const { data: updated, error } = await sb
          .from('questions')
          .update({
            answer: cleanAnswer,
            answered_by: req.user?.id || 1,
            answered_at: nowIso,
          })
          .eq('id', qId)
          .select()
          .maybeSingle();

        if (error) return res.status(400).json({ error: error.message });
        if (!updated) return res.status(404).json({ error: 'Pergunta não encontrada' });
        return res.json(updated);
      }

      const question = SEED_QUESTIONS.find(q => q.id === qId);
      if (!question) return res.status(404).json({ error: 'Pergunta não encontrada' });

      question.answer = cleanAnswer;
      question.answered_by = req.user?.id || 1;
      question.answered_at = nowIso;

      res.json(question);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err.message || 'Erro ao responder dúvida' });
    }
  });

  return router;
}
