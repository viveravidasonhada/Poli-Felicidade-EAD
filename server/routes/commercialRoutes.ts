/**
 * ==============================================================================
 * FASE 3A/4: ROTAS DO DOMÍNIO COMERCIAL & CHECKOUT PROPRIETÁRIO (REDE)
 * ==============================================================================
 * Endpoints consumidos pelo catálogo público e tela de checkout:
 *  - GET /api/products
 *  - GET /api/products/:slugOrId
 *  - GET /api/offers/:idOrSlug
 *  - GET /api/experiences/:id/offers
 *  - POST /api/checkout/validate-coupon
 *  - POST /api/checkout/create-order
 *  - POST /api/checkout/pay
 *  - GET /api/orders/:id
 * ==============================================================================
 */

import { Router, Request, Response, NextFunction } from 'express';
import {
  redeService as defaultRedeService,
  isLiveProductionFinancialApproval,
  type RedePaymentService,
} from '../services/payment/rede.js';
import {
  handlePostApprovalConfirmationFailure,
  recordGatewayTimeoutPending,
} from '../services/payment/reconciliation.js';
import {
  defaultIdempotencyService,
  IdempotencyStoreUnavailableError,
  type DistributedLockHandle,
  type PaymentAttemptRecord,
  type PaymentIdempotencyService,
} from '../services/payment/idempotency.js';
import {
  IN_MEMORY_ORDERS,
  validateCouponWithDb,
  grantAccessForPaidOrder,
  fetchCatalogProducts,
  fetchProductAndOffer,
  fetchOfferById,
  fetchOffersForExperience,
  isOfferCurrentlyValid,
} from '../services/commercial.js';
import { logAuditEvent } from '../services/audit.js';
import { pedagogicalStore } from '../services/pedagogicalStore.js';

export interface ValidatedCardInput {
  cardNumber: string;
  cardHolderName: string;
  expirationMonth: number;
  expirationYear: number;
  securityCode: string;
}

export function validateCreditCardInput(
  cardData: any,
  now: Date = new Date()
): { valid: true; data: ValidatedCardInput } | { valid: false; error: string; fields: string[] } {
  const missingOrInvalid: string[] = [];

  if (!cardData || typeof cardData !== 'object') {
    return {
      valid: false,
      error: 'Os dados do cartão de crédito são obrigatórios.',
      fields: ['cardNumber', 'cardHolderName', 'expirationMonth', 'expirationYear', 'securityCode'],
    };
  }

  const rawNumber = typeof cardData.cardNumber === 'string' || typeof cardData.cardNumber === 'number'
    ? String(cardData.cardNumber)
    : '';
  const digitsOnly = rawNumber.replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(digitsOnly)) {
    missingOrInvalid.push('cardNumber');
  }

  const holderName = typeof cardData.cardHolderName === 'string' ? cardData.cardHolderName.trim() : '';
  if (holderName.length < 2 || holderName.length > 100) {
    missingOrInvalid.push('cardHolderName');
  }

  const rawMonth = typeof cardData.expirationMonth === 'string' || typeof cardData.expirationMonth === 'number'
    ? String(cardData.expirationMonth).trim()
    : '';
  const monthNum = /^\d{1,2}$/.test(rawMonth) ? Number(rawMonth) : NaN;
  if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
    missingOrInvalid.push('expirationMonth');
  }

  const rawYear = typeof cardData.expirationYear === 'string' || typeof cardData.expirationYear === 'number'
    ? String(cardData.expirationYear).trim()
    : '';
  let yearNum = NaN;
  if (/^\d{4}$/.test(rawYear)) {
    yearNum = Number(rawYear);
  } else if (/^\d{2}$/.test(rawYear)) {
    yearNum = 2000 + Number(rawYear);
  }
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (!Number.isInteger(yearNum) || yearNum < currentYear || yearNum > currentYear + 25) {
    missingOrInvalid.push('expirationYear');
  } else if (Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12) {
    if (yearNum === currentYear && monthNum < currentMonth) {
      missingOrInvalid.push('expirationMonth', 'expirationYear');
    }
  }

  const rawCvv = typeof cardData.securityCode === 'string' || typeof cardData.securityCode === 'number'
    ? String(cardData.securityCode).trim()
    : '';
  if (!/^\d{3,4}$/.test(rawCvv)) {
    missingOrInvalid.push('securityCode');
  }

  const uniqueFields = Array.from(new Set(missingOrInvalid));
  if (uniqueFields.length > 0) {
    return {
      valid: false,
      error: 'Dados obrigatórios do cartão ausentes ou inválidos. Verifique número, titular, validade e CVV.',
      fields: uniqueFields,
    };
  }

  return {
    valid: true,
    data: {
      cardNumber: digitsOnly,
      cardHolderName: holderName,
      expirationMonth: monthNum,
      expirationYear: yearNum,
      securityCode: rawCvv,
    },
  };
}

export function createCommercialRouter(
  getSupabase: () => any,
  SEED_EXPERIENCES: any[],
  optionalAuth: any,
  requireAuth: any,
  options?: {
    redeService?: RedePaymentService;
    idempotencyService?: PaymentIdempotencyService;
    homologationGuard?: (req: Request, res: Response, next: NextFunction) => any;
  }
) {
  const router = Router();
  const redeService = options?.redeService || defaultRedeService;
  const idempotencyService = options?.idempotencyService || defaultIdempotencyService;
  const homologationGuard =
    options?.homologationGuard || ((_req: Request, _res: Response, next: NextFunction) => next());
  const attemptedReversals = new Set<string>();

  /**
   * GET /api/checkout/payment-capabilities
   * Autoridade do backend sobre os meios de pagamento disponíveis no ambiente ativo.
   */
  router.get('/checkout/payment-capabilities', optionalAuth, (_req: Request, res: Response) => {
    res.json(redeService.getPaymentCapabilities());
  });

  const getFallbackExperiences = async () => {
    try {
      return await pedagogicalStore.getAllExperiences({ includeUnpublished: true });
    } catch {
      return SEED_EXPERIENCES;
    }
  };

  /**
   * GET /api/products
   * Lista produtos comerciais ativos da escola com suas ofertas válidas
   */
  router.get('/products', optionalAuth, homologationGuard, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (!sb && process.env.VERCEL === '1') {
        return res.status(503).json({
          error: 'Banco de dados Supabase não configurado ou indisponível neste ambiente.',
          code: 'SUPABASE_NOT_CONFIGURED',
        });
      }
      const exps = await getFallbackExperiences();
      const activeProducts = await fetchCatalogProducts(sb, exps, { includeInactive: false });
      res.json(activeProducts);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao listar produtos comerciais' });
    }
  });

  /**
   * GET /api/products/:slugOrId
   */
  router.get('/products/:slugOrId', optionalAuth, homologationGuard, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (!sb && process.env.VERCEL === '1') {
        return res.status(503).json({
          error: 'Banco de dados Supabase não configurado ou indisponível neste ambiente.',
          code: 'SUPABASE_NOT_CONFIGURED',
        });
      }
      const { slugOrId } = req.params;
      const offerId = req.query.offerId ? Number(req.query.offerId) : null;
      const exps = await getFallbackExperiences();
      const resolved = await fetchProductAndOffer(sb, slugOrId, offerId, exps);
      if (!resolved) return res.status(404).json({ error: 'Produto comercial não encontrado' });

      if (resolved.experiences.some(e => e.access_mode === 'restricted')) {
        return res.status(403).json({ error: 'Experiências de acesso restrito não possuem checkout público.' });
      }
      if (resolved.product.is_active === false || (resolved.product.status && resolved.product.status !== 'active')) {
        return res.status(400).json({ error: 'Este produto comercial não está ativo para venda no momento.' });
      }
      if (!resolved.offer || !isOfferCurrentlyValid(resolved.offer)) {
        return res.status(400).json({ error: 'Nenhuma oferta ativa e vigente encontrada para este produto.' });
      }

      res.json(resolved.product);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar produto comercial' });
    }
  });

  /**
   * GET /api/offers/:idOrSlug
   * Resolve oferta comercial diretamente pelo ID ou slug
   */
  router.get('/offers/:idOrSlug', optionalAuth, homologationGuard, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
      if (!sb && process.env.VERCEL === '1') {
        return res.status(503).json({
          error: 'Banco de dados Supabase não configurado ou indisponível neste ambiente.',
          code: 'SUPABASE_NOT_CONFIGURED',
        });
      }
      const exps = await getFallbackExperiences();
      const resolved = await fetchOfferById(sb, req.params.idOrSlug, exps);
      if (!resolved || !resolved.offer) {
        return res.status(404).json({ error: 'Oferta comercial não encontrada' });
      }
      if (resolved.experiences.some(e => e.access_mode === 'restricted')) {
        return res.status(403).json({ error: 'Experiências de acesso restrito não possuem checkout público.' });
      }
      if (resolved.product.is_active === false || (resolved.product.status && resolved.product.status !== 'active')) {
        return res.status(400).json({ error: 'O produto vinculado a esta oferta não está ativo no momento.' });
      }
      if (!isOfferCurrentlyValid(resolved.offer)) {
        return res.status(400).json({ error: 'Esta oferta está inativa, pausada ou fora do período de vigência.' });
      }
      res.json({
        offer: resolved.offer,
        product: resolved.product,
        available_offers: resolved.availableOffers,
        unit_price: resolved.unitPrice,
        original_price: resolved.originalPrice,
        experiences: resolved.experiences,
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao carregar oferta comercial' });
    }
  });

  /**
   * GET /api/experiences/:id/offers
   * Lista todas as ofertas ativas e vigentes vinculadas à experiência
   */
  router.get('/experiences/:id/offers', optionalAuth, homologationGuard, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      if (!expId || isNaN(expId)) {
        return res.status(400).json({ error: 'ID de experiência inválido' });
      }
      const sb = getSupabase();
      if (!sb && process.env.VERCEL === '1') {
        return res.status(503).json({
          error: 'Banco de dados Supabase não configurado ou indisponível neste ambiente.',
          code: 'SUPABASE_NOT_CONFIGURED',
        });
      }
      const exps = await getFallbackExperiences();
      const offers = await fetchOffersForExperience(sb, expId, exps);
      res.json(offers);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao consultar ofertas da experiência' });
    }
  });

  /**
   * POST /api/checkout/validate-coupon
   * Validação de cupom e cálculo seguro de preço no Backend
   */
  router.post('/checkout/validate-coupon', optionalAuth, homologationGuard, async (req: Request, res: Response) => {
    try {
      const { code, productId, offerId } = req.body;
      if (!code) return res.status(400).json({ error: 'Código do cupom é obrigatório' });

      const sb = getSupabase();
      const exps = await getFallbackExperiences();
      const resolved = offerId
        ? await fetchOfferById(sb, Number(offerId), exps)
        : await fetchProductAndOffer(sb, Number(productId), null, exps);

      if (!resolved) return res.status(404).json({ error: 'Oferta ou produto não encontrado' });

      const result = await validateCouponWithDb(sb, String(code), resolved.unitPrice, resolved.product.id);
      res.json(result);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao validar cupom' });
    }
  });

  /**
   * POST /api/checkout/create-order
   * Cria um pedido formal (Order + OrderItems) com snapshot comercial imutável
   */
  router.post('/checkout/create-order', requireAuth, async (req: Request, res: Response) => {
    try {
      const { productId, offerId, couponCode, installments, paymentMethod } = req.body;
      const userId = req.user!.id;

      if (!productId && !offerId) {
        return res.status(400).json({ error: 'Oferta ou produto comercial é obrigatório' });
      }

      if (paymentMethod && paymentMethod !== 'credit_card' && paymentMethod !== 'pix') {
        return res.status(400).json({
          error: `Método de pagamento "${paymentMethod}" não é suportado pela integração atual do gateway e.Rede.`,
          code: 'PAYMENT_METHOD_UNSUPPORTED',
        });
      }

      if (paymentMethod === 'pix' && !redeService.isPixEnabled()) {
        return res.status(400).json({
          error: 'Pagamento via PIX indisponível no momento enquanto a integração oficial está em implantação. Utilize Cartão de Crédito.',
          code: 'PIX_UNAVAILABLE_IN_PRODUCTION',
        });
      }

      const sb = getSupabase();
      const exps = await getFallbackExperiences();
      const resolved = offerId
        ? await fetchOfferById(sb, Number(offerId), exps)
        : await fetchProductAndOffer(sb, Number(productId), null, exps);

      if (!resolved) return res.status(404).json({ error: 'Oferta ou produto comercial não encontrado' });

      const { product, offer, unitPrice, originalPrice, experiences } = resolved;

      if (experiences.some(e => e.access_mode === 'restricted')) {
        return res.status(403).json({ error: 'Experiências de acesso restrito não possuem checkout público.' });
      }

      if (product.is_active === false || (product.status && product.status !== 'active')) {
        return res.status(400).json({ error: 'Este produto não está disponível para compra no momento' });
      }

      if (!offer || !isOfferCurrentlyValid(offer)) {
        return res.status(400).json({ error: 'A oferta selecionada não está ativa ou está fora do período de vigência' });
      }

      const acceptedMethods: string[] = Array.isArray(offer?.accepted_payment_methods) && offer.accepted_payment_methods.length > 0
        ? offer.accepted_payment_methods
        : ['credit_card', 'pix'];

      if (paymentMethod && !acceptedMethods.includes(String(paymentMethod))) {
        return res.status(400).json({
          error: `Método de pagamento "${paymentMethod}" não aceito para esta oferta. Aceitos: ${acceptedMethods.join(', ')}.`,
        });
      }

      const allowCash = offer?.allow_cash_payment !== false;
      const maxInstallments = Number(offer?.max_installments || 12);
      const rawInstallments = Number(installments || (allowCash ? 1 : 2));

      if (!allowCash && rawInstallments < 2) {
        return res.status(400).json({ error: 'Esta oferta exige parcelamento em pelo menos 2x no cartão.' });
      }
      if (rawInstallments > maxInstallments || rawInstallments < 1) {
        return res.status(400).json({ error: `Parcelamento permitido para esta oferta: até ${maxInstallments}x.` });
      }

      const chosenInstallments = Math.trunc(rawInstallments);
      const installmentPolicy = offer?.installment_policy || 'no_interest';

      let finalAmount = unitPrice;
      let discountAmount = 0;
      let appliedCoupon: string | null = null;

      if (couponCode) {
        const couponValidation = await validateCouponWithDb(sb, String(couponCode), unitPrice, product.id);
        if (couponValidation.valid) {
          finalAmount = couponValidation.finalAmount;
          discountAmount = couponValidation.discountAmount;
          appliedCoupon = couponValidation.coupon?.code || String(couponCode).trim().toUpperCase();
        }
      }

      const grantedExperiencesSnapshot = experiences.map(exp => ({
        experience_id: exp.id,
        title: exp.title,
        access_duration_days: exp.access_duration_days ?? offer?.access_duration_days ?? null,
        access_starts_at: exp.access_starts_at ?? offer?.access_starts_at ?? null,
      }));

      const accessConditionsSnapshot = {
        offer_id: offer?.id || null,
        access_duration_days: offer?.access_duration_days ?? null,
        access_starts_at: offer?.access_starts_at ?? null,
        allow_cash_payment: allowCash,
        accepted_payment_methods: acceptedMethods,
      };

      const commercialSnapshot = {
        product_id: product.id,
        product_slug: product.slug,
        product_title: product.title,
        offer_id: offer?.id || null,
        offer_slug: offer?.slug || null,
        offer_title: offer?.title || product.title,
        original_amount: originalPrice,
        subtotal_amount: unitPrice,
        discount_amount: discountAmount,
        total_amount: finalAmount,
        coupon_code: appliedCoupon,
        captured_at: new Date().toISOString(),
      };

      if (sb) {
        const { data: insertedOrder, error: orderErr } = await sb
          .from('orders')
          .insert([{
            user_id: userId,
            product_id: product.id,
            offer_id: offer?.id || null,
            product_title_snapshot: product.title,
            offer_title_snapshot: offer?.title || product.title,
            status: 'pending',
            original_amount: originalPrice,
            subtotal_amount: unitPrice,
            discount_amount: discountAmount,
            total_amount: finalAmount,
            currency: 'BRL',
            coupon_code: appliedCoupon,
            installments_chosen: chosenInstallments,
            max_installments_snapshot: maxInstallments,
            installment_policy_snapshot: installmentPolicy,
            granted_experiences_snapshot: grantedExperiencesSnapshot,
            access_conditions_snapshot: accessConditionsSnapshot,
            commercial_snapshot: commercialSnapshot,
            metadata: {
              coupon: appliedCoupon,
              product_title: product.title,
              offer_title: offer?.title || product.title,
            },
          }])
          .select()
          .single();

        if (orderErr || !insertedOrder) {
          return res.status(500).json({ error: `Erro ao criar pedido no Supabase: ${orderErr?.message || 'falha desconhecida'}` });
        }

        const { data: insertedItem, error: itemErr } = await sb
          .from('order_items')
          .insert([{
            order_id: insertedOrder.id,
            product_id: product.id,
            offer_id: offer?.id || null,
            product_title_snapshot: product.title,
            offer_title_snapshot: offer?.title || product.title,
            original_price: originalPrice,
            unit_price: unitPrice,
            discount_amount: discountAmount,
            quantity: 1,
            granted_experiences_snapshot: grantedExperiencesSnapshot,
          }])
          .select()
          .single();

        if (itemErr) {
          return res.status(500).json({ error: `Erro ao registrar item do pedido no Supabase: ${itemErr.message}` });
        }

        return res.json({
          ...insertedOrder,
          items: [{ ...insertedItem, product }],
          user: {
            id: userId,
            name: req.user!.name || 'Aluna',
            email: req.user!.email || 'aluna@polifelicidade.com.br',
          },
        });
      }

      // Modo offline (sem Supabase configurado)
      const orderId = Date.now();
      const newOrder: any = {
        id: orderId,
        user_id: userId,
        product_id: product.id,
        offer_id: offer?.id || null,
        product_title_snapshot: product.title,
        offer_title_snapshot: offer?.title || product.title,
        status: 'pending',
        original_amount: originalPrice,
        subtotal_amount: unitPrice,
        discount_amount: discountAmount,
        total_amount: finalAmount,
        currency: 'BRL',
        coupon_code: appliedCoupon,
        installments_chosen: chosenInstallments,
        max_installments_snapshot: maxInstallments,
        installment_policy_snapshot: installmentPolicy,
        granted_experiences_snapshot: grantedExperiencesSnapshot,
        access_conditions_snapshot: accessConditionsSnapshot,
        commercial_snapshot: commercialSnapshot,
        metadata: {
          coupon: appliedCoupon,
          product_title: product.title,
          offer_title: offer?.title || product.title,
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        items: [
          {
            id: Date.now() + 1,
            order_id: orderId,
            product_id: product.id,
            offer_id: offer?.id || null,
            product_title_snapshot: product.title,
            offer_title_snapshot: offer?.title || product.title,
            original_price: originalPrice,
            unit_price: unitPrice,
            discount_amount: discountAmount,
            quantity: 1,
            created_at: new Date().toISOString(),
            product,
          }
        ],
        user: {
          id: userId,
          name: req.user!.name || 'Aluna',
          email: req.user!.email || 'aluna@polifelicidade.com.br',
        }
      };

      IN_MEMORY_ORDERS.unshift(newOrder);
      return res.json(newOrder);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao criar pedido' });
    }
  });

  /**
   * POST /api/checkout/pay
   * Processamento do pagamento via Rede (Sandbox / Produção) e concessão atômica de acessos via RPC confirm_order_payment
   */
  router.post('/checkout/pay', requireAuth, async (req: Request, res: Response) => {
    const { orderId, paymentMethod, cardData, customerData } = req.body;
    const numericOrderId = Number(orderId);
    if (!Number.isInteger(numericOrderId) || numericOrderId <= 0) {
      return res.status(400).json({ error: 'ID do pedido é obrigatório e deve ser válido.', code: 'INVALID_ORDER_ID' });
    }

    if (paymentMethod !== 'credit_card' && paymentMethod !== 'pix') {
      return res.status(400).json({
        error: `A forma de pagamento "${paymentMethod}" não é suportada pela integração atual do gateway e.Rede.`,
        code: 'PAYMENT_METHOD_UNSUPPORTED',
      });
    }
    const normalizedMethod = paymentMethod;

    if (normalizedMethod === 'pix' && !redeService.isPixEnabled()) {
      return res.status(400).json({
        error: 'Pagamento via PIX indisponível no momento enquanto a integração oficial está em implantação. Utilize Cartão de Crédito.',
        code: 'PIX_UNAVAILABLE_IN_PRODUCTION',
      });
    }

    const gatewaySummary = redeService.getConfigSummary();
    let lock: DistributedLockHandle | null = null;
    let activeAttempt: PaymentAttemptRecord | null = null;

    const safeUpdateAttempt = async (
      status: PaymentAttemptRecord['status'],
      extra?: {
        transactionId?: string | null;
        gatewayStatus?: string | null;
        returnCode?: string | null;
        returnMessage?: string | null;
      }
    ) => {
      if (!activeAttempt) return;
      try {
        const transition = await idempotencyService.updateAttemptStatus({
          attempt: activeAttempt,
          status,
          redeEnvironment: gatewaySummary.environment,
          ...extra,
        });
        if (transition.updated) {
          activeAttempt = transition.record;
        } else {
          console.warn('[Checkout] Transição ignorada para proteger estado mais recente no Redis:', {
            order_id: activeAttempt.orderId,
            attempt_id: activeAttempt.attemptId,
            requested_status: status,
            reason: transition.reason,
          });
        }
      } catch (redisUpdateErr: any) {
        console.warn('[Checkout] Falha ao atualizar estado pós-cobrança no Redis:', redisUpdateErr?.message);
      }
    };

    let outcome: { status: number; body: any } = {
      status: 500,
      body: { error: 'Erro ao processar pagamento' },
    };

    try {
      lock = await idempotencyService.acquireOrderLock(numericOrderId, gatewaySummary.environment);
      if (!lock) {
        return res.status(409).json({
          error: 'Este pedido já possui um pagamento em processamento. Aguarde a conclusão.',
          code: 'PAYMENT_IN_PROGRESS',
        });
      }

      const activeLock = lock;
      outcome = await (async (): Promise<{ status: number; body: any }> => {
        const sb = getSupabase();

        if (!sb && (gatewaySummary.environment === 'production' || process.env.VERCEL === '1')) {
          return {
            status: 503,
            body: {
              error: 'Banco de dados indisponível para registrar o pagamento com segurança.',
              code: 'DATABASE_UNAVAILABLE',
            },
          };
        }

        let order: any = null;

        if (sb) {
          const { data: dbOrder, error: orderErr } = await sb
            .from('orders')
            .select('*')
            .eq('id', numericOrderId)
            .maybeSingle();

          if (orderErr) {
            return {
              status: 500,
              body: {
                error: `Erro ao consultar pedido no Supabase: ${orderErr.message}`,
                code: 'DATABASE_ERROR',
              },
            };
          }
          order = dbOrder;
        } else {
          order = IN_MEMORY_ORDERS.find(o => o.id === numericOrderId);
        }

        if (!order) return { status: 404, body: { error: 'Pedido não encontrado', code: 'ORDER_NOT_FOUND' } };

        if (Number(order.user_id) !== Number(req.user!.id) && req.user!.role !== 'admin') {
          return {
            status: 403,
            body: { error: 'Você não tem permissão para realizar o pagamento deste pedido' },
          };
        }

        if (order.status === 'paid') {
          return {
            status: 409,
            body: {
              error: 'Este pedido já foi pago e os acessos já foram liberados',
              code: 'ORDER_ALREADY_PAID',
            },
          };
        }
        if (order.status !== 'pending') {
          return {
            status: 400,
            body: {
              error: `Não é possível pagar pedido com status "${order.status}".`,
              code: 'ORDER_NOT_PAYABLE',
            },
          };
        }

        const allowedMethods: string[] = Array.isArray(order.access_conditions_snapshot?.accepted_payment_methods)
          ? order.access_conditions_snapshot.accepted_payment_methods
          : ['credit_card', 'pix'];

        if (!allowedMethods.includes(normalizedMethod)) {
          return {
            status: 400,
            body: {
              error: `A forma de pagamento "${normalizedMethod}" não é permitida pela oferta deste pedido.`,
              code: 'PAYMENT_METHOD_NOT_ALLOWED',
            },
          };
        }

        const maxAllowedInstallments = Number(order.max_installments_snapshot || 12);
        const allowCash = order.access_conditions_snapshot?.allow_cash_payment !== false;
        const chosenInstallments = normalizedMethod === 'pix'
          ? 1
          : Math.max(1, Math.min(maxAllowedInstallments, Number(cardData?.installments || order.installments_chosen || 1)));

        if (normalizedMethod === 'credit_card' && !allowCash && chosenInstallments < 2) {
          return {
            status: 400,
            body: {
              error: 'Esta oferta exige pagamento parcelado no cartão (mínimo 2x).',
            },
          };
        }

        let validatedCard: ValidatedCardInput | null = null;
        if (normalizedMethod === 'credit_card') {
          const validation = validateCreditCardInput(cardData);
          if (!('data' in validation)) {
            return {
              status: 400,
              body: {
                error: validation.error,
                code: 'INVALID_CARD_DATA',
                fields: validation.fields,
              },
            };
          }
          validatedCard = validation.data;
        }

        // Proteção contra cobrança duplicada no banco antes de chamar o gateway
        if (sb) {
          const { data: existingCompletedPayments, error: existingPayErr } = await sb
            .from('payments')
            .select('id, status')
            .eq('order_id', order.id)
            .eq('status', 'completed')
            .limit(1);

          if (existingPayErr) {
            return {
              status: 500,
              body: {
                error: `Erro ao verificar pagamentos existentes no Supabase: ${existingPayErr.message}`,
                code: 'DATABASE_ERROR',
              },
            };
          }

          if (Array.isArray(existingCompletedPayments) && existingCompletedPayments.length > 0) {
            return {
              status: 409,
              body: {
                error: 'Este pedido já possui um pagamento concluído registrado.',
                code: 'PAYMENT_ALREADY_COMPLETED',
              },
            };
          }
        } else if (order.payment?.status === 'completed') {
          return {
            status: 409,
            body: {
              error: 'Este pedido já possui um pagamento concluído registrado.',
              code: 'PAYMENT_ALREADY_COMPLETED',
            },
          };
        }

        const customer = {
          name: customerData?.name || order.user?.name || req.user!.name || 'Aluna Poli',
          email: customerData?.email || order.user?.email || req.user!.email || 'aluna@polifelicidade.com.br',
          document: customerData?.document || undefined,
        };

        let paymentResult: any;

        if (normalizedMethod === 'pix') {
          paymentResult = await redeService.processPixPayment({
            orderId: order.id,
            amount: Number(order.total_amount),
            customer,
          });
        } else {
          // Porta distribuída (Redis + audit_logs): bloqueia duplicidade em estados
          // approved, reconciliation_pending, processing, timeout_unknown ou reversed/denied/failed_terminal não confirmados.
          const gateDecision = await idempotencyService.evaluateBeforeCharge({
            orderId: order.id,
            amount: Number(order.total_amount),
            lock: activeLock,
            redeService,
            sb,
            actor: { id: Number(order.user_id), name: customer.name, email: customer.email },
          });
          if (!gateDecision.allowed) {
            return {
              status: gateDecision.httpStatus || 409,
              body: {
                error: gateDecision.error,
                code: gateDecision.code,
                reference: gateDecision.reference,
                transaction_id: gateDecision.transactionId || undefined,
                gateway_status: gateDecision.gatewayStatus || undefined,
                attempt_status: gateDecision.attemptStatus,
                retry_after_ms: gateDecision.retryAfterMs,
              },
            };
          }

          // OPERAÇÃO ATÔMICA INDIVISÍVEL (Lua):
          // 1) confirma ownerToken do lock,
          // 2) verifica que a tentativa permite nova cobrança,
          // 3) grava estado `processing` e referência `ORD-{orderId}` no Redis ANTES do envio.
          const atomicBegin = await idempotencyService.beginAttemptProcessingAtomically({
            orderId: order.id,
            amount: Number(order.total_amount),
            lock: activeLock,
            redeEnvironment: gatewaySummary.environment,
            expectedPrevAttemptId: gateDecision.previousAttemptId ?? null,
            previousVersion: gateDecision.previousAttemptVersion ?? 0,
          });

          if (!atomicBegin.ok || !atomicBegin.attempt) {
            const blockingCode =
              atomicBegin.blockingStatus === 'approved'
                ? 'ORDER_ALREADY_PAID'
                : atomicBegin.blockingStatus === 'reconciliation_pending'
                  ? 'PAYMENT_RECONCILIATION_REQUIRED'
                  : 'PAYMENT_IN_PROGRESS';
            return {
              status: 409,
              body: {
                error:
                  atomicBegin.reason === 'lock_lost'
                    ? 'Lock de execução expirado antes do envio da cobrança. Tente novamente.'
                    : 'Já existe uma tentativa ativa ou concluída para este pedido. Nova cobrança bloqueada.',
                code: blockingCode,
                attempt_status: atomicBegin.blockingStatus,
              },
            };
          }

          activeAttempt = atomicBegin.attempt;

          paymentResult = await redeService.processCreditCardPayment({
            orderId: order.id,
            amount: Number(order.total_amount),
            installments: chosenInstallments,
            cardNumber: validatedCard!.cardNumber,
            cardHolderName: validatedCard!.cardHolderName,
            expirationMonth: validatedCard!.expirationMonth,
            expirationYear: validatedCard!.expirationYear,
            securityCode: validatedCard!.securityCode,
            customer,
          });
        }

        if (!paymentResult.success && paymentResult.status !== 'Pending') {
          const errCode = paymentResult.errorCode || 'PAYMENT_DENIED';
          const isUnknownOutcome =
            errCode === 'REDE_TIMEOUT' ||
            (errCode === 'REDE_COMMUNICATION_ERROR' && paymentResult.requestSent !== false);

          if (paymentResult.status === 'Denied') {
            await safeUpdateAttempt('denied', {
              transactionId: paymentResult.transactionId || null,
              gatewayStatus: 'Denied',
              returnCode: paymentResult.returnCode || null,
              returnMessage: paymentResult.returnMessage || null,
            });
          } else if (isUnknownOutcome) {
            await safeUpdateAttempt('timeout_unknown', {
              transactionId: paymentResult.transactionId || null,
              gatewayStatus: 'Error',
              returnCode: paymentResult.returnCode || null,
              returnMessage: paymentResult.returnMessage || null,
            });
            await recordGatewayTimeoutPending({
              sb,
              orderId: order.id,
              amount: Number(order.total_amount),
              actor: { id: Number(order.user_id), name: customer.name, email: customer.email },
              returnMessage: paymentResult.returnMessage,
            });
          } else {
            await safeUpdateAttempt('failed_terminal', {
              transactionId: paymentResult.transactionId || null,
              gatewayStatus: 'Error',
              returnCode: paymentResult.returnCode || null,
              returnMessage: paymentResult.returnMessage || null,
            });
          }

          const httpStatus =
            errCode === 'REDE_TIMEOUT'
              ? 504
              : errCode === 'REDE_CREDENTIALS_MISSING' ||
                  errCode === 'REDE_AUTH_FAILED' ||
                  errCode === 'REDE_COMMUNICATION_ERROR'
                ? 503
                : 400;

          return {
            status: httpStatus,
            body: {
              error: paymentResult.returnMessage || 'Pagamento não autorizado pela Rede',
              code: errCode,
              details: {
                provider: paymentResult.provider,
                environment: paymentResult.environment,
                status: paymentResult.status,
                returnCode: paymentResult.returnCode,
                returnMessage: paymentResult.returnMessage,
                transactionId: paymentResult.transactionId || undefined,
              },
            },
          };
        }

        const liveProductionSettlement = isLiveProductionFinancialApproval(paymentResult);
        const isSandboxTransaction = paymentResult.environment !== 'production';
        const financialMode = liveProductionSettlement ? 'live_production' : 'sandbox_test';

        if (sb) {
          if (paymentResult.status === 'Approved') {
            let rpcResult: any = null;
            let rpcErr: any = null;
            try {
              const rpcCall = await sb.rpc('confirm_order_payment', {
                p_payload: {
                  order_id: order.id,
                  payment_method: normalizedMethod,
                  installments: chosenInstallments,
                  amount: Number(order.total_amount),
                  provider: 'rede',
                  gateway_transaction_id: paymentResult.transactionId || null,
                  gateway_response: {
                    ...paymentResult,
                    is_sandbox: isSandboxTransaction,
                    financial_mode: financialMode,
                    live_production_settlement: liveProductionSettlement,
                  },
                },
              });
              rpcResult = rpcCall?.data;
              rpcErr = rpcCall?.error;
            } catch (confirmException: any) {
              rpcErr = confirmException;
            }

            if (rpcErr || !rpcResult) {
              console.error('[Checkout] Falha ao confirmar pagamento no Supabase após resposta do gateway:', {
                order_id: order.id,
                transaction_id: paymentResult.transactionId || null,
                reason: rpcErr?.message || 'confirm_order_payment retornou resposta vazia',
              });

              const reconciliation = await handlePostApprovalConfirmationFailure({
                sb,
                redeService,
                order: {
                  id: order.id,
                  user_id: Number(order.user_id),
                  total_amount: Number(order.total_amount),
                },
                paymentResult,
                customer,
                rpcError: rpcErr,
                attemptedReversals,
              });

              await safeUpdateAttempt(
                reconciliation.reversed && !reconciliation.requiresManualAction
                  ? 'reversed'
                  : 'reconciliation_pending',
                {
                  transactionId: paymentResult.transactionId || null,
                  gatewayStatus: reconciliation.status,
                  returnCode: reconciliation.returnCode || null,
                  returnMessage: reconciliation.returnMessage || null,
                }
              );

              return {
                status: 502,
                body: {
                  error: rpcErr?.message || 'Erro ao confirmar pagamento e liberar acessos no banco de dados.',
                  code: 'PAYMENT_CONFIRMATION_FAILED',
                  transaction_id: paymentResult.transactionId || null,
                  reconciliation,
                },
              };
            }

            await safeUpdateAttempt('approved', {
              transactionId: paymentResult.transactionId || null,
              gatewayStatus: 'Approved',
              returnCode: paymentResult.returnCode || '00',
              returnMessage: paymentResult.returnMessage || null,
            });

            if (order.coupon_code) {
              try {
                const { data: couponRow } = await sb
                  .from('coupons')
                  .select('id, used_count')
                  .eq('code', order.coupon_code)
                  .maybeSingle();
                if (couponRow) {
                  await sb
                    .from('coupons')
                    .update({ used_count: Number(couponRow.used_count || 0) + 1, updated_at: new Date().toISOString() })
                    .eq('id', couponRow.id);
                }
              } catch {
                // Incremento de cupom não bloqueia entrega do acesso já pago
              }
            }

            const grants = Array.isArray(rpcResult?.access_grants) ? rpcResult.access_grants : [];
            const expIds = grants.map((g: any) => Number(g.experience_id)).filter(Boolean);
            let expDetails: any[] = [];
            if (expIds.length > 0) {
              const { data: exps } = await sb.from('experiences').select('id, title, type').in('id', expIds);
              expDetails = exps || [];
            }

            const grantedExperiences = grants.map((g: any) => {
              const exp = expDetails.find((e: any) => Number(e.id) === Number(g.experience_id));
              return {
                id: g.experience_id,
                title: exp?.title || `Experiência #${g.experience_id}`,
                type: exp?.type || 'journey',
              };
            });

            await logAuditEvent(sb, {
              actor: { id: order.user_id, name: customer.name, email: customer.email },
              action: 'ACCESS_GRANTED_ORDER',
              entityType: 'order',
              entityId: order.id,
              details: {
                order_id: order.id,
                total_amount: Number(order.total_amount),
                experiences_granted: expIds,
              },
            });

            return {
              status: 200,
              body: {
                success: true,
                order_id: order.id,
                status: 'paid',
                transaction_id: paymentResult.transactionId,
                payment_method: normalizedMethod,
                gateway_environment: paymentResult.environment,
                is_sandbox: isSandboxTransaction,
                financial_mode: financialMode,
                live_production_settlement: liveProductionSettlement,
                granted_experiences: grantedExperiences,
                message: isSandboxTransaction
                  ? 'Pagamento aprovado em ambiente Sandbox (homologação — sem cobrança financeira real).'
                  : 'Pagamento aprovado com sucesso! Seus acessos já estão liberados.',
              },
            };
          }

          // PIX pendente
          const { error: pixErr } = await sb.from('payments').insert([{
            order_id: order.id,
            provider: 'rede',
            payment_method: normalizedMethod,
            installments: 1,
            status: 'pending',
            amount: Number(order.total_amount),
            gateway_transaction_id: paymentResult.transactionId || null,
            gateway_response: paymentResult,
            paid_at: null,
          }]);

          if (pixErr) {
            return {
              status: 500,
              body: {
                error: `Erro ao registrar pagamento PIX no Supabase: ${pixErr.message}`,
                code: 'DATABASE_ERROR',
              },
            };
          }

          return {
            status: 200,
            body: {
              success: true,
              order_id: order.id,
              status: 'pending',
              transaction_id: paymentResult.transactionId,
              payment_method: normalizedMethod,
              pix_qr_code: paymentResult.pixQrCode,
              pix_qr_code_text: paymentResult.pixQrCodeText,
              granted_experiences: [],
              message: 'Pedido criado. Aguardando pagamento via PIX.',
            },
          };
        }

        // Modo offline local (exclusivamente fora de produção / Vercel)
        const paymentId = Date.now();
        const newPayment: any = {
          id: paymentId,
          order_id: order.id,
          provider: 'rede',
          payment_method: normalizedMethod,
          installments: chosenInstallments,
          status: paymentResult.status === 'Approved' ? 'completed' : 'pending',
          amount: order.total_amount,
          gateway_transaction_id: paymentResult.transactionId,
          paid_at: paymentResult.status === 'Approved' ? new Date().toISOString() : undefined,
          created_at: new Date().toISOString(),
        };

        order.payment = newPayment;

        let grantedExperiences: any[] = [];
        if (paymentResult.status === 'Approved') {
          order.status = 'paid';
          order.updated_at = new Date().toISOString();

          const exps = await getFallbackExperiences();
          const grants = await grantAccessForPaidOrder(null, order);
          grantedExperiences = grants.map(g => {
            const exp = exps.find((e: any) => Number(e.id) === Number(g.experience_id));
            return {
              id: g.experience_id,
              title: exp?.title || `Experiência #${g.experience_id}`,
              type: exp?.type || 'journey',
            };
          });
        }

        if (paymentResult.status === 'Approved') {
          await safeUpdateAttempt('approved', {
            transactionId: paymentResult.transactionId || null,
            gatewayStatus: 'Approved',
            returnCode: paymentResult.returnCode || '00',
            returnMessage: paymentResult.returnMessage || null,
          });
        }

        return {
          status: 200,
          body: {
            success: true,
            order_id: order.id,
            status: order.status,
            transaction_id: paymentResult.transactionId,
            payment_method: newPayment.payment_method,
            gateway_environment: paymentResult.environment,
            is_sandbox: isSandboxTransaction,
            financial_mode: financialMode,
            live_production_settlement: liveProductionSettlement,
            pix_qr_code: paymentResult.pixQrCode,
            pix_qr_code_text: paymentResult.pixQrCodeText,
            granted_experiences: grantedExperiences,
            message: paymentResult.status === 'Approved'
              ? isSandboxTransaction
                ? 'Pagamento aprovado em ambiente Sandbox (homologação — sem cobrança financeira real).'
                : 'Pagamento aprovado com sucesso! Seus acessos já estão liberados.'
              : 'Pedido criado. Aguardando pagamento via PIX.',
          },
        };
      })();
    } catch (err: any) {
      if (err instanceof IdempotencyStoreUnavailableError) {
        outcome = {
          status: 503,
          body: {
            error: err.message,
            code: err.code,
          },
        };
      } else {
        outcome = {
          status: err?.statusCode || 500,
          body: { error: err?.message || 'Erro ao processar pagamento' },
        };
      }
    } finally {
      if (lock) {
        await lock.release();
      }
    }

    return res.status(outcome.status).json(outcome.body);
  });

  /**
   * POST /api/checkout/orders/:id/confirm-sandbox-pix
   * Permite confirmar pagamento PIX pendente exclusivamente em ambiente Sandbox sem credenciais de produção
   */
  router.post('/checkout/orders/:id/confirm-sandbox-pix', requireAuth, async (req: Request, res: Response) => {
    try {
      if (!redeService.isSandboxPixConfirmationEnabled()) {
        return res.status(403).json({
          error: 'Confirmação manual de PIX sandbox indisponível neste ambiente.',
          code: 'SANDBOX_PIX_DISABLED',
        });
      }

      const orderId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const { data: order } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
        if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });
        if (Number(order.user_id) !== Number(req.user!.id) && req.user!.role !== 'admin') {
          return res.status(403).json({ error: 'Sem permissão para confirmar este pedido' });
        }
        if (order.status === 'paid') {
          return res.json({ success: true, order_id: orderId, status: 'paid', granted_experiences: [] });
        }

        const { data: rpcResult, error: rpcErr } = await sb.rpc('confirm_order_payment', {
          p_payload: {
            order_id: orderId,
            payment_method: 'pix',
            installments: 1,
            amount: Number(order.total_amount),
            provider: 'rede',
            gateway_transaction_id: `PIX-SANDBOX-${Date.now()}`,
            gateway_response: { sandbox_confirmed: true },
          },
        });
        if (rpcErr) return res.status(400).json({ error: rpcErr.message });

        const grants = Array.isArray(rpcResult?.access_grants) ? rpcResult.access_grants : [];
        return res.json({
          success: true,
          order_id: orderId,
          status: 'paid',
          granted_experiences: grants.map((g: any) => ({ id: g.experience_id })),
          message: 'Pagamento PIX confirmado (Sandbox)! Seus acessos foram liberados.',
        });
      }

      const order = IN_MEMORY_ORDERS.find(o => o.id === orderId);
      if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });
      if (Number(order.user_id) !== Number(req.user!.id) && req.user!.role !== 'admin') {
        return res.status(403).json({ error: 'Sem permissão para confirmar este pedido' });
      }

      order.status = 'paid';
      order.updated_at = new Date().toISOString();
      if (order.payment) {
        order.payment.status = 'completed';
        order.payment.paid_at = new Date().toISOString();
      }

      const exps = await getFallbackExperiences();
      const grants = await grantAccessForPaidOrder(null, order);
      const grantedExperiences = grants.map(g => {
        const exp = exps.find((e: any) => Number(e.id) === Number(g.experience_id));
        return { id: g.experience_id, title: exp?.title || `Experiência #${g.experience_id}`, type: exp?.type || 'journey' };
      });

      res.json({
        success: true,
        order_id: order.id,
        status: 'paid',
        granted_experiences: grantedExperiences,
        message: 'Pagamento PIX confirmado (Sandbox)! Seus acessos foram liberados.',
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao confirmar PIX' });
    }
  });

  /**
   * GET /api/orders/:id
   * Consulta recibo e status do pedido
   */
  router.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
    try {
      const orderId = Number(req.params.id);
      const sb = getSupabase();

      if (sb) {
        const { data: order, error } = await sb
          .from('orders')
          .select('*')
          .eq('id', orderId)
          .maybeSingle();

        if (error) return res.status(500).json({ error: `Erro ao consultar pedido: ${error.message}` });
        if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });

        if (Number(order.user_id) !== Number(req.user!.id) && req.user!.role !== 'admin' && req.user!.role !== 'teacher') {
          return res.status(403).json({ error: 'Acesso não autorizado aos detalhes deste pedido' });
        }

        const [{ data: items }, { data: payments }] = await Promise.all([
          sb.from('order_items').select('*').eq('order_id', orderId),
          sb.from('payments').select('*').eq('order_id', orderId).order('id', { ascending: false }),
        ]);

        return res.json({
          ...order,
          items: items || [],
          payment: (payments && payments[0]) || null,
          payments: payments || [],
        });
      }

      const order = IN_MEMORY_ORDERS.find(o => o.id === orderId);
      if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });

      if (order.user_id !== req.user!.id && req.user!.role !== 'admin' && req.user!.role !== 'teacher') {
        return res.status(403).json({ error: 'Acesso não autorizado aos detalhes deste pedido' });
      }

      res.json(order);
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao consultar pedido' });
    }
  });

  return router;
}
