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

import { Router, Request, Response } from 'express';
import { redeService } from '../services/payment/rede.js';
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

export function createCommercialRouter(getSupabase: () => any, SEED_EXPERIENCES: any[], optionalAuth: any, requireAuth: any) {
  const router = Router();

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
  router.get('/products', optionalAuth, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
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
  router.get('/products/:slugOrId', optionalAuth, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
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
  router.get('/offers/:idOrSlug', optionalAuth, async (req: Request, res: Response) => {
    try {
      const sb = getSupabase();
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
  router.get('/experiences/:id/offers', optionalAuth, async (req: Request, res: Response) => {
    try {
      const expId = Number(req.params.id);
      if (!expId || isNaN(expId)) {
        return res.status(400).json({ error: 'ID de experiência inválido' });
      }
      const sb = getSupabase();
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
  router.post('/checkout/validate-coupon', optionalAuth, async (req: Request, res: Response) => {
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

      if (paymentMethod && paymentMethod !== 'credit_card' && paymentMethod !== 'pix') {
        return res.status(400).json({
          error: `Método de pagamento "${paymentMethod}" não é suportado pela integração atual do gateway e.Rede (disponíveis: Cartão de Crédito e PIX).`,
        });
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
    try {
      const { orderId, paymentMethod, cardData, customerData } = req.body;
      const numericOrderId = Number(orderId);
      if (!numericOrderId) {
        return res.status(400).json({ error: 'ID do pedido é obrigatório' });
      }

      const sb = getSupabase();
      let order: any = null;

      if (sb) {
        const { data: dbOrder, error: orderErr } = await sb
          .from('orders')
          .select('*')
          .eq('id', numericOrderId)
          .maybeSingle();

        if (orderErr) {
          return res.status(500).json({ error: `Erro ao consultar pedido no Supabase: ${orderErr.message}` });
        }
        order = dbOrder;
      } else {
        order = IN_MEMORY_ORDERS.find(o => o.id === numericOrderId);
      }

      if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });

      if (Number(order.user_id) !== Number(req.user!.id) && req.user!.role !== 'admin') {
        return res.status(403).json({ error: 'Você não tem permissão para realizar o pagamento deste pedido' });
      }

      if (order.status === 'paid') {
        return res.status(400).json({ error: 'Este pedido já foi pago e os acessos já foram liberados' });
      }
      if (order.status !== 'pending') {
        return res.status(400).json({ error: `Não é possível pagar pedido com status "${order.status}".` });
      }

      if (paymentMethod !== 'credit_card' && paymentMethod !== 'pix') {
        return res.status(400).json({
          error: `A forma de pagamento "${paymentMethod}" não é suportada pela integração atual do gateway e.Rede (disponíveis: Cartão de Crédito e PIX).`,
          code: 'PAYMENT_METHOD_UNSUPPORTED',
        });
      }
      const normalizedMethod = paymentMethod;
      const allowedMethods: string[] = Array.isArray(order.access_conditions_snapshot?.accepted_payment_methods)
        ? order.access_conditions_snapshot.accepted_payment_methods
        : ['credit_card', 'pix'];

      if (!allowedMethods.includes(normalizedMethod)) {
        return res.status(400).json({
          error: `A forma de pagamento "${normalizedMethod}" não é permitida pela oferta deste pedido.`,
          code: 'PAYMENT_METHOD_NOT_ALLOWED',
        });
      }

      const maxAllowedInstallments = Number(order.max_installments_snapshot || 12);
      const allowCash = order.access_conditions_snapshot?.allow_cash_payment !== false;
      const chosenInstallments = normalizedMethod === 'pix'
        ? 1
        : Math.max(1, Math.min(maxAllowedInstallments, Number(cardData?.installments || order.installments_chosen || 1)));

      if (normalizedMethod === 'credit_card' && !allowCash && chosenInstallments < 2) {
        return res.status(400).json({
          error: 'Esta oferta exige pagamento parcelado no cartão (mínimo 2x).',
        });
      }

      const customer = {
        name: customerData?.name || order.user?.name || req.user!.name || 'Aluna Poli',
        email: customerData?.email || order.user?.email || req.user!.email || 'aluna@polifelicidade.com.br',
        document: customerData?.document || '11122233344',
      };

      let paymentResult: any;

      if (normalizedMethod === 'pix') {
        paymentResult = await redeService.processPixPayment({
          orderId: order.id,
          amount: Number(order.total_amount),
          customer,
        });
      } else {
        paymentResult = await redeService.processCreditCardPayment({
          orderId: order.id,
          amount: Number(order.total_amount),
          installments: chosenInstallments,
          cardNumber: cardData?.cardNumber || '4444444444444444',
          cardHolderName: cardData?.cardHolderName || customer.name,
          expirationMonth: cardData?.expirationMonth || '12',
          expirationYear: cardData?.expirationYear || '2028',
          securityCode: cardData?.securityCode || '123',
          customer,
        });
      }

      if (!paymentResult.success && paymentResult.status !== 'Pending') {
        return res.status(400).json({
          error: paymentResult.returnMessage || 'Pagamento recusado pela Rede',
          code: 'PAYMENT_DENIED',
          details: paymentResult,
        });
      }

      if (sb) {
        if (paymentResult.status === 'Approved') {
          const { data: rpcResult, error: rpcErr } = await sb.rpc('confirm_order_payment', {
            p_payload: {
              order_id: order.id,
              payment_method: normalizedMethod,
              installments: chosenInstallments,
              amount: Number(order.total_amount),
              provider: 'rede',
              gateway_transaction_id: paymentResult.transactionId || null,
              gateway_response: paymentResult,
            },
          });

          if (rpcErr) {
            return res.status(400).json({ error: rpcErr.message || 'Erro ao confirmar pagamento no banco de dados' });
          }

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

          return res.json({
            success: true,
            order_id: order.id,
            status: 'paid',
            transaction_id: paymentResult.transactionId,
            payment_method: normalizedMethod,
            granted_experiences: grantedExperiences,
            message: 'Pagamento aprovado com sucesso! Seus acessos já estão liberados.',
          });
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
          return res.status(500).json({ error: `Erro ao registrar pagamento PIX no Supabase: ${pixErr.message}` });
        }

        return res.json({
          success: true,
          order_id: order.id,
          status: 'pending',
          transaction_id: paymentResult.transactionId,
          payment_method: normalizedMethod,
          pix_qr_code: paymentResult.pixQrCode,
          pix_qr_code_text: paymentResult.pixQrCodeText,
          granted_experiences: [],
          message: 'Pedido criado. Aguardando pagamento via PIX.',
        });
      }

      // Modo offline (sem Supabase)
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

      return res.json({
        success: true,
        order_id: order.id,
        status: order.status,
        transaction_id: paymentResult.transactionId,
        payment_method: newPayment.payment_method,
        pix_qr_code: paymentResult.pixQrCode,
        pix_qr_code_text: paymentResult.pixQrCodeText,
        granted_experiences: grantedExperiences,
        message: paymentResult.status === 'Approved'
          ? 'Pagamento aprovado com sucesso! Seus acessos já estão liberados.'
          : 'Pedido criado. Aguardando pagamento via PIX.',
      });
    } catch (err: any) {
      res.status(err?.statusCode || 500).json({ error: err?.message || 'Erro ao processar pagamento' });
    }
  });

  /**
   * POST /api/checkout/orders/:id/confirm-sandbox-pix
   * Permite confirmar pagamento PIX pendente exclusivamente em ambiente Sandbox sem credenciais de produção
   */
  router.post('/checkout/orders/:id/confirm-sandbox-pix', requireAuth, async (req: Request, res: Response) => {
    try {
      const configSummary = redeService.getConfigSummary();
      if (configSummary.environment !== 'sandbox' || configSummary.clientSecretConfigured) {
        return res.status(403).json({ error: 'Confirmação sandbox indisponível neste ambiente.' });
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
