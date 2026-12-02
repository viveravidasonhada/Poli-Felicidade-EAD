import type { CommercialPaymentMethod } from '../types/ecosystem';

export interface CheckoutCardFormData {
  cardNumber: string;
  cardHolderName: string;
  expirationMonth: string;
  expirationYear: string;
  securityCode: string;
  installments: number;
}

export interface PaymentCapabilities {
  provider: 'rede';
  environment: 'sandbox' | 'production';
  deployment_environment?: 'production' | 'preview' | 'development';
  is_sandbox?: boolean;
  financial_mode?: 'sandbox_test' | 'live_production';
  credit_card: boolean;
  pix: boolean;
  pix_sandbox_confirmation: boolean;
  pix_unavailable_reason: string | null;
}

export const DEFAULT_FAIL_CLOSED_CAPABILITIES: PaymentCapabilities = {
  provider: 'rede',
  environment: 'production',
  deployment_environment: 'production',
  is_sandbox: false,
  financial_mode: 'live_production',
  credit_card: true,
  pix: false,
  pix_sandbox_confirmation: false,
  pix_unavailable_reason: null,
};

/**
 * Remove PAN (número do cartão) e CVV (código de segurança) do estado em memória
 * imediatamente após o envio da requisição — inclusive em caso de erro.
 */
export function clearSensitiveCardFields<
  T extends { cardNumber: string; securityCode: string }
>(card: T): T {
  return {
    ...card,
    cardNumber: '',
    securityCode: '',
  };
}

/**
 * Filtra os meios de pagamento permitidos pela oferta com base nas capacidades
 * autoritativas retornadas pelo backend (/api/checkout/payment-capabilities).
 */
export function filterEnabledPaymentMethods(
  offerMethods: CommercialPaymentMethod[] | undefined | null,
  capabilities: PaymentCapabilities
): CommercialPaymentMethod[] {
  const base: CommercialPaymentMethod[] =
    Array.isArray(offerMethods) && offerMethods.length > 0
      ? offerMethods
      : ['credit_card', 'pix'];

  const filtered = base.filter(method => {
    if (method === 'pix') return capabilities.pix === true;
    if (method === 'credit_card') return capabilities.credit_card !== false;
    return false;
  });

  return filtered.length > 0 ? filtered : ['credit_card'];
}

export interface SubmitGuard {
  tryAcquire: () => boolean;
  release: () => void;
  isLocked: () => boolean;
}

/**
 * Guarda síncrona contra duplo clique no botão de pagamento,
 * impedindo submissões paralelas antes do ciclo de re-render do React.
 */
export function createSubmitGuard(): SubmitGuard {
  let locked = false;
  return {
    tryAcquire() {
      if (locked) return false;
      locked = true;
      return true;
    },
    release() {
      locked = false;
    },
    isLocked() {
      return locked;
    },
  };
}

/**
 * Executa o fluxo de envio de pagamento garantindo:
 *  - Bloqueio síncrono de duplo clique via `guard`.
 *  - Limpeza obrigatória de PAN e CVV em `finally` (sucesso ou erro) quando for cartão.
 */
export async function executeProtectedCardSubmit<T>(params: {
  guard: SubmitGuard;
  isCreditCard: boolean;
  run: () => Promise<T>;
  onClearSensitiveFields: () => void;
}): Promise<{ executed: boolean; result?: T }> {
  if (!params.guard.tryAcquire()) {
    return { executed: false };
  }

  try {
    const result = await params.run();
    return { executed: true, result };
  } finally {
    if (params.isCreditCard) {
      params.onClearSensitiveFields();
    }
    params.guard.release();
  }
}
