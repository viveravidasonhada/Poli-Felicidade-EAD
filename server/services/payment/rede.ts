/**
 * ==============================================================================
 * SERVIÇO DE INTEGRAÇÃO COM A REDE / e.Rede v2 (OAUTH 2.0)
 * ==============================================================================
 * Contrato oficial e.Rede v2 com OAuth 2.0 (Client Credentials):
 *  - Sandbox OAuth:  https://rl7-sandbox-api.useredecloud.com.br/oauth2/token
 *  - Sandbox API:    https://sandbox-erede.useredecloud.com.br/v2
 *  - Produção OAuth: https://api.userede.com.br/redelabs/oauth2/token
 *  - Produção API:   https://api.userede.com.br/erede/v2
 *
 * Regras de segurança (Fase 1):
 *  - Credenciais lidas exclusivamente das variáveis de ambiente do servidor.
 *  - Zero fallback silencioso ou geração de tokens/aprovações simuladas.
 *  - Timeout explícito via AbortController em todas as chamadas HTTP.
 *  - Nunca expõe Client Secret, access_token, PAN ou CVV em retornos/logs.
 * ==============================================================================
 */

export type RedeEnvironment = 'sandbox' | 'production';

export type RedeErrorCode =
  | 'REDE_CREDENTIALS_MISSING'
  | 'REDE_AUTH_FAILED'
  | 'REDE_TIMEOUT'
  | 'REDE_COMMUNICATION_ERROR'
  | 'PAYMENT_DENIED'
  | 'INVALID_TRANSACTION_REQUEST'
  | 'PIX_UNAVAILABLE_IN_PRODUCTION';

export interface RedeConfig {
  environment: RedeEnvironment;
  merchantId: string;
  clientId: string;
  clientSecret: string;
}

export type RedeFinancialMode = 'sandbox_test' | 'live_production';

export interface RedeConfigSummary {
  provider: 'rede';
  environment: RedeEnvironment;
  deploymentEnvironment: 'production' | 'preview' | 'development';
  isSandbox: boolean;
  financialMode: RedeFinancialMode;
  configSource: 'environment_variables';
  readOnly: true;
  merchantIdConfigured: boolean;
  merchantIdMasked: string;
  clientIdConfigured: boolean;
  clientIdMasked: string;
  clientSecretConfigured: boolean;
  credentialsComplete: boolean;
  missingVariables: string[];
  apiBaseUrl: string;
  authBaseUrl: string;
}

export interface RedePaymentCapabilities {
  provider: 'rede';
  environment: RedeEnvironment;
  deployment_environment: 'production' | 'preview' | 'development';
  is_sandbox: boolean;
  financial_mode: RedeFinancialMode;
  credit_card: true;
  pix: boolean;
  pix_sandbox_confirmation: boolean;
  pix_unavailable_reason: string | null;
}

export interface RedeReferenceLookupResult {
  found: boolean;
  notFound: boolean;
  environment: RedeEnvironment;
  reference: string;
  transaction?: RedeTransactionResult;
  returnCode?: string;
  returnMessage?: string;
  errorCode?: RedeErrorCode;
  httpStatus?: number;
}

export interface RedeCardPaymentPayload {
  orderId: string | number;
  amount: number; // Em reais (ex: 497.00)
  installments?: number;
  capture?: boolean;
  cardNumber: string;
  cardHolderName: string;
  expirationMonth: string | number;
  expirationYear: string | number;
  securityCode: string;
  customer: {
    name: string;
    email: string;
    document?: string;
  };
}

export interface RedePixPaymentPayload {
  orderId: string | number;
  amount: number;
  reference?: string;
  expirationMinutes?: number;
  customer: {
    name: string;
    email: string;
    document?: string;
  };
}

export interface RedeTransactionResult {
  success: boolean;
  provider: 'rede';
  environment: RedeEnvironment;
  isSandbox?: boolean;
  financialMode?: RedeFinancialMode;
  kind?: 'credit' | 'pix';
  transactionId: string;
  reference?: string;
  authorizationCode?: string;
  nsu?: string;
  refundId?: string;
  status: 'Approved' | 'Pending' | 'Denied' | 'Refunded' | 'Cancelled' | 'Expired' | 'Error';
  amount: number;
  returnCode?: string;
  returnMessage?: string;
  errorCode?: RedeErrorCode;
  httpStatus?: number;
  requestSent?: boolean;
  pixTxId?: string;
  pixE2eId?: string;
  pixQrCode?: string;
  pixQrCodeText?: string;
  pixExpiresAt?: string;
  rawResponse?: Record<string, any>;
}

/**
 * Garante de forma inequívoca que apenas uma transação aprovada em ambiente
 * REDE_ENVIRONMENT=production com returnCode '00' e TID válido pode ser
 * interpretada como liquidação financeira real de produção.
 * Credenciais/transações Sandbox NUNCA satisfazem esta verificação.
 */
export function isLiveProductionFinancialApproval(
  result: RedeTransactionResult | null | undefined
): boolean {
  if (!result) return false;
  return (
    result.success === true &&
    result.status === 'Approved' &&
    result.environment === 'production' &&
    result.isSandbox === false &&
    result.financialMode === 'live_production' &&
    result.returnCode === '00' &&
    typeof result.transactionId === 'string' &&
    result.transactionId.trim().length > 0
  );
}

export interface RedeConnectionTestResult {
  success: boolean;
  authenticated: boolean;
  mode: 'real_oauth' | 'unconfigured';
  environment: RedeEnvironment;
  code: 'OK' | RedeErrorCode;
  message: string;
  details: {
    configSource: 'environment_variables';
    merchantIdConfigured: boolean;
    clientIdConfigured: boolean;
    clientSecretConfigured: boolean;
    authUrl: string;
    apiBaseUrl: string;
    expiresInSeconds?: number;
    httpStatus?: number;
    checkedAt: string;
  };
}

export class RedeGatewayError extends Error {
  public readonly code: RedeErrorCode;
  public readonly httpStatus?: number;

  constructor(code: RedeErrorCode, message: string, httpStatus?: number) {
    super(message);
    this.name = 'RedeGatewayError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface RedeServiceOptions {
  fetchFn?: typeof fetch;
  envProvider?: () => NodeJS.ProcessEnv;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const TOKEN_SAFETY_MARGIN_MS = 60_000;
const DEFAULT_TOKEN_EXPIRY_SECONDS = 1440; // 24 minutos (padrão oficial e.Rede OAuth 2.0)

const ENDPOINTS: Record<RedeEnvironment, { authUrl: string; apiBaseUrl: string }> = {
  sandbox: {
    authUrl: 'https://rl7-sandbox-api.useredecloud.com.br/oauth2/token',
    apiBaseUrl: 'https://sandbox-erede.useredecloud.com.br/v2',
  },
  production: {
    authUrl: 'https://api.userede.com.br/redelabs/oauth2/token',
    apiBaseUrl: 'https://api.userede.com.br/erede/v2',
  },
};

function maskValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function buildOrderReference(orderId: string | number): string {
  const cleaned = String(orderId).trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned) return 'ORD-0';
  const withPrefix = cleaned.toUpperCase().startsWith('ORD-') ? cleaned : `ORD-${cleaned}`;
  return withPrefix.slice(0, 50);
}

function sanitizeReferenceInput(reference: string): string {
  return String(reference || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50);
}

const DEFAULT_PIX_EXPIRATION_MINUTES = 30;

function formatRedePixDateTimeSaoPaulo(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const lookup = (type: string) => parts.find(p => p.type === type)?.value || '00';
  const hour = lookup('hour') === '24' ? '00' : lookup('hour');
  return `${lookup('year')}-${lookup('month')}-${lookup('day')}T${hour}:${lookup('minute')}:${lookup('second')}`;
}

function parseRedePixExpirationToIso(raw: unknown, fallbackDate: Date): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    return fallbackDate.toISOString();
  }
  const trimmed = raw.trim();
  const hasOffset = /([zZ]|[+-]\d{2}:\d{2})$/.test(trimmed);
  const candidate = hasOffset ? trimmed : `${trimmed}-03:00`;
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) {
    return fallbackDate.toISOString();
  }
  return parsed.toISOString();
}

function normalizePixQrImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `data:image/png;base64,${trimmed}`;
}

function normalizeRedeStatus(
  rawStatus: unknown,
  returnCode?: string,
  refunds?: unknown,
  options?: { isPix?: boolean }
): RedeTransactionResult['status'] {
  if (Array.isArray(refunds) && refunds.length > 0) {
    const hasCompletedRefund = refunds.some((r: any) => {
      const s = typeof r?.status === 'string' ? r.status.trim().toLowerCase() : '';
      return s === 'done' || s === 'refunded' || s === 'approved' || s === 'canceled' || s === 'cancelled';
    });
    if (hasCompletedRefund) return 'Refunded';
  }
  const normalized = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  if (normalized === 'approved' || normalized === 'paid' || normalized === 'concluded' || normalized === 'settled' || normalized === 'captured') {
    return 'Approved';
  }
  if (normalized === 'pending' || normalized === 'waiting' || normalized === 'waiting_payment' || normalized === 'created') {
    return 'Pending';
  }
  if (normalized === 'expired') {
    return 'Expired';
  }
  if (normalized === 'denied' || normalized === 'declined' || normalized === 'refused' || normalized === 'rejected') {
    return 'Denied';
  }
  if (normalized === 'canceled' || normalized === 'cancelled') {
    return 'Cancelled';
  }
  if (normalized === 'refunded' || normalized === 'devolved' || normalized === 'returned') {
    return 'Refunded';
  }
  // NUNCA promove PIX para Approved apenas pelo returnCode === '00' (criação de QR Code retorna '00' com status Pending)
  if (!options?.isPix && returnCode === '00') {
    return 'Approved';
  }
  return 'Error';
}

export class RedePaymentService {
  private readonly fetchFn: typeof fetch;
  private readonly envProvider: () => NodeJS.ProcessEnv;
  private readonly timeoutMs: number;
  private cachedToken: { cacheKey: string; token: string; expiresAt: number } | null = null;

  constructor(options: RedeServiceOptions = {}) {
    this.fetchFn = options.fetchFn || globalThis.fetch.bind(globalThis);
    this.envProvider = options.envProvider || (() => process.env);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /**
   * Lê a configuração exclusivamente das variáveis de ambiente do servidor.
   * Não mantém credenciais editáveis em memória temporária.
   */
  public readEnvConfig(): RedeConfig {
    const env = this.envProvider();
    const rawEnv = (env.REDE_ENVIRONMENT || '').trim().toLowerCase();
    const environment: RedeEnvironment = rawEnv === 'production' ? 'production' : 'sandbox';

    return {
      environment,
      merchantId: (env.REDE_MERCHANT_ID || '').trim(),
      clientId: (env.REDE_CLIENT_ID || '').trim(),
      clientSecret: (env.REDE_CLIENT_SECRET || '').trim(),
    };
  }

  public clearTokenCache(): void {
    this.cachedToken = null;
  }

  public getBaseUrl(environment?: RedeEnvironment): string {
    const env = environment || this.readEnvConfig().environment;
    return ENDPOINTS[env].apiBaseUrl;
  }

  public getAuthUrl(environment?: RedeEnvironment): string {
    const env = environment || this.readEnvConfig().environment;
    return ENDPOINTS[env].authUrl;
  }

  public getDeploymentEnvironment(): 'production' | 'preview' | 'development' {
    const env = this.envProvider();
    const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
    if (vercelEnv === 'production') return 'production';
    if (vercelEnv === 'preview') return 'preview';
    return 'development';
  }

  public isVercelProductionDeployment(): boolean {
    return this.getDeploymentEnvironment() === 'production';
  }

  public getConfigSummary(): RedeConfigSummary {
    const cfg = this.readEnvConfig();
    const deploymentEnvironment = this.getDeploymentEnvironment();
    const isSandbox = cfg.environment !== 'production';
    const financialMode: RedeFinancialMode = isSandbox ? 'sandbox_test' : 'live_production';
    const missingVariables: string[] = [];
    if (!cfg.merchantId) missingVariables.push('REDE_MERCHANT_ID');
    if (!cfg.clientId) missingVariables.push('REDE_CLIENT_ID');
    if (!cfg.clientSecret) missingVariables.push('REDE_CLIENT_SECRET');

    return {
      provider: 'rede',
      environment: cfg.environment,
      deploymentEnvironment,
      isSandbox,
      financialMode,
      configSource: 'environment_variables',
      readOnly: true,
      merchantIdConfigured: Boolean(cfg.merchantId),
      merchantIdMasked: maskValue(cfg.merchantId),
      clientIdConfigured: Boolean(cfg.clientId),
      clientIdMasked: maskValue(cfg.clientId),
      clientSecretConfigured: Boolean(cfg.clientSecret),
      credentialsComplete: missingVariables.length === 0,
      missingVariables,
      apiBaseUrl: this.getBaseUrl(cfg.environment),
      authBaseUrl: this.getAuthUrl(cfg.environment),
    };
  }

  /**
   * Habilita PIX oficial e.Rede v2 (OAuth 2.0 via POST /v2/transactions com kind='pix'):
   *  - Exige credenciais OAuth completas configuradas no servidor.
   *  - Em produção financeira (REDE_ENVIRONMENT=production) ou deployment Vercel Production,
   *    exige ativação explícita via REDE_PIX_ENABLED=true para nunca habilitar cobranças reais por acidente.
   *  - Em Sandbox (development / Vercel preview), fica disponível por padrão salvo REDE_PIX_ENABLED=false.
   */
  public isPixEnabled(): boolean {
    const env = this.envProvider();
    const cfg = this.readEnvConfig();
    const credentialsReady = Boolean(cfg.merchantId && cfg.clientId && cfg.clientSecret);
    if (!credentialsReady) return false;

    const flag = (env.REDE_PIX_ENABLED || '').trim().toLowerCase();
    if (flag === 'false' || flag === '0' || flag === 'off' || flag === 'no') {
      return false;
    }

    if (cfg.environment === 'production' || this.isVercelProductionDeployment()) {
      return flag === 'true' || flag === '1' || flag === 'yes' || flag === 'on';
    }

    return true;
  }

  /**
   * Confirmação manual/simulada de PIX desabilitada definitivamente em TODOS os ambientes.
   * A liquidação PIX ocorre exclusivamente via webhook oficial ou consulta real na API e.Rede v2.
   */
  public isSandboxPixConfirmationEnabled(): boolean {
    return false;
  }

  public getPixExpirationMinutes(): number {
    const raw = Number((this.envProvider().REDE_PIX_EXPIRATION_MINUTES || '').trim());
    if (Number.isFinite(raw) && raw >= 5 && raw <= 1440) {
      return Math.trunc(raw);
    }
    return DEFAULT_PIX_EXPIRATION_MINUTES;
  }

  public getWebhookAuthToken(): string {
    return (this.envProvider().REDE_WEBHOOK_AUTH_TOKEN || '').trim();
  }

  public getPaymentCapabilities(): RedePaymentCapabilities {
    const cfg = this.readEnvConfig();
    const deploymentEnv = this.getDeploymentEnvironment();
    const isSandbox = cfg.environment !== 'production';
    const pixEnabled = this.isPixEnabled();
    const flag = (this.envProvider().REDE_PIX_ENABLED || '').trim().toLowerCase();
    const credentialsReady = Boolean(cfg.merchantId && cfg.clientId && cfg.clientSecret);

    let pixUnavailableReason: string | null = null;
    if (!pixEnabled) {
      if (!credentialsReady) {
        pixUnavailableReason = 'Pagamento via PIX indisponível porque as credenciais OAuth 2.0 da Rede não estão configuradas.';
      } else if (flag === 'false' || flag === '0' || flag === 'off' || flag === 'no') {
        pixUnavailableReason = 'Pagamento via PIX desabilitado pela configuração do ambiente (REDE_PIX_ENABLED=false).';
      } else {
        pixUnavailableReason = 'Pagamento via PIX requer ativação explícita (REDE_PIX_ENABLED=true) neste ambiente. Utilize Cartão de Crédito.';
      }
    }

    return {
      provider: 'rede',
      environment: cfg.environment,
      deployment_environment: deploymentEnv,
      is_sandbox: isSandbox,
      financial_mode: isSandbox ? 'sandbox_test' : 'live_production',
      credit_card: true,
      pix: pixEnabled,
      pix_sandbox_confirmation: this.isSandboxPixConfirmationEnabled(),
      pix_unavailable_reason: pixUnavailableReason,
    };
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      return await this.fetchFn(url, {
        ...init,
        signal: controller.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        throw new RedeGatewayError(
          'REDE_TIMEOUT',
          `Tempo limite excedido (${this.timeoutMs}ms) na comunicação com a Rede.`
        );
      }
      throw new RedeGatewayError(
        'REDE_COMMUNICATION_ERROR',
        `Falha de comunicação com a Rede: ${err?.message || 'erro de rede'}`
      );
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  private async parseJsonSafely(response: Response): Promise<Record<string, any>> {
    const rawText = await response.text();
    if (!rawText) return {};
    try {
      const parsed = JSON.parse(rawText);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return { rawText: rawText.slice(0, 300) };
    }
  }

  /**
   * Obtém access_token OAuth 2.0 real da Rede (Client Credentials).
   * Nunca gera token fictício ou fallback silencioso em caso de ausência ou falha.
   */
  public async getAccessToken(options?: { forceRefresh?: boolean }): Promise<{
    accessToken: string;
    expiresInSeconds: number;
    environment: RedeEnvironment;
  }> {
    const cfg = this.readEnvConfig();

    if (!cfg.clientId || !cfg.clientSecret) {
      throw new RedeGatewayError(
        'REDE_CREDENTIALS_MISSING',
        'Credenciais OAuth 2.0 da Rede (REDE_CLIENT_ID e REDE_CLIENT_SECRET) não estão configuradas nas variáveis de ambiente do servidor.'
      );
    }

    const cacheKey = `${cfg.environment}:${cfg.clientId}`;
    if (
      !options?.forceRefresh &&
      this.cachedToken &&
      this.cachedToken.cacheKey === cacheKey &&
      this.cachedToken.expiresAt > Date.now()
    ) {
      return {
        accessToken: this.cachedToken.token,
        expiresInSeconds: Math.max(1, Math.round((this.cachedToken.expiresAt - Date.now()) / 1000)),
        environment: cfg.environment,
      };
    }

    const credentials = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    const authUrl = this.getAuthUrl(cfg.environment);

    const response = await this.fetchWithTimeout(authUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Authorization: `Basic ${credentials}`,
      },
      body: 'grant_type=client_credentials',
    });

    const data = await this.parseJsonSafely(response);

    if (!response.ok) {
      this.cachedToken = null;
      const reason = data.error_description || data.error || data.returnMessage || `HTTP ${response.status}`;
      throw new RedeGatewayError(
        'REDE_AUTH_FAILED',
        `Falha na autenticação OAuth 2.0 com a Rede (${cfg.environment}): ${reason}`,
        response.status
      );
    }

    const accessToken = typeof data.access_token === 'string' ? data.access_token.trim() : '';
    if (!accessToken) {
      this.cachedToken = null;
      throw new RedeGatewayError(
        'REDE_AUTH_FAILED',
        'A Rede não retornou um access_token válido na resposta OAuth 2.0.',
        response.status
      );
    }

    const expiresInSeconds = Number(data.expires_in) > 0 ? Number(data.expires_in) : DEFAULT_TOKEN_EXPIRY_SECONDS;
    const ttlMs = Math.max(0, expiresInSeconds * 1000 - TOKEN_SAFETY_MARGIN_MS);
    this.cachedToken = {
      cacheKey,
      token: accessToken,
      expiresAt: Date.now() + ttlMs,
    };

    return {
      accessToken,
      expiresInSeconds,
      environment: cfg.environment,
    };
  }

  /**
   * Autoriza (e captura quando capture !== false) pagamento via Cartão de Crédito na API e.Rede v2.
   * Nunca aprova transação sem confirmação explícita da Rede (HTTP 2xx + returnCode === '00').
   */
  public async processCreditCardPayment(payload: RedeCardPaymentPayload): Promise<RedeTransactionResult> {
    const cfg = this.readEnvConfig();
    const amountInCents = Math.round(Number(payload.amount) * 100);

    if (!Number.isFinite(amountInCents) || amountInCents <= 0) {
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: '',
        status: 'Error',
        amount: Number(payload.amount) || 0,
        errorCode: 'INVALID_TRANSACTION_REQUEST',
        requestSent: false,
        returnMessage: 'Valor da transação inválido para processamento na Rede.',
      };
    }

    let authResult: { accessToken: string; environment: RedeEnvironment };
    try {
      authResult = await this.getAccessToken();
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_AUTH_FAILED', err?.message || 'Erro ao autenticar na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: '',
        status: 'Error',
        amount: payload.amount,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        requestSent: false,
        returnMessage: gatewayErr.message,
      };
    }

    const sanitizedCardNumber = String(payload.cardNumber).replace(/\D/g, '');
    const expirationMonth = Number(payload.expirationMonth);
    const expirationYear = Number(payload.expirationYear);
    const installments = Math.max(1, Math.trunc(Number(payload.installments || 1)));

    const bodyPayload: Record<string, any> = {
      capture: payload.capture !== false,
      kind: 'credit',
      reference: buildOrderReference(payload.orderId),
      amount: amountInCents,
      installments,
      cardholderName: String(payload.cardHolderName).trim().slice(0, 30),
      cardNumber: sanitizedCardNumber,
      expirationMonth,
      expirationYear,
      securityCode: String(payload.securityCode).trim(),
    };

    try {
      const response = await this.fetchWithTimeout(`${this.getBaseUrl(cfg.environment)}/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${authResult.accessToken}`,
          'Transaction-Response': 'brand-return-opened',
        },
        body: JSON.stringify(bodyPayload),
      });

      if (response.status === 401 || response.status === 403) {
        this.cachedToken = null;
        const data = await this.parseJsonSafely(response);
        return {
          success: false,
          provider: 'rede',
          environment: cfg.environment,
          transactionId: '',
          status: 'Error',
          amount: payload.amount,
          errorCode: 'REDE_AUTH_FAILED',
          httpStatus: response.status,
          requestSent: false,
          returnCode: data.returnCode ? String(data.returnCode) : undefined,
          returnMessage: data.returnMessage || `Token OAuth rejeitado pela Rede (HTTP ${response.status}).`,
        };
      }

      const data = await this.parseJsonSafely(response);
      const returnCode = data.returnCode !== undefined && data.returnCode !== null ? String(data.returnCode) : undefined;
      const brandReturnCode = data.brand?.returnCode !== undefined ? String(data.brand.returnCode) : undefined;
      const returnMessage =
        data.returnMessage ||
        data.brand?.returnMessage ||
        (response.ok ? 'Resposta sem código de aprovação da operadora.' : `Erro da operadora (HTTP ${response.status}).`);
      const tid = typeof data.tid === 'string' ? data.tid : '';
      const authorizationCode = data.authorizationCode || data.brand?.authorizationCode;
      const nsu = data.nsu ? String(data.nsu) : undefined;

      // Aprovação exige HTTP 2xx E returnCode === '00' explícito da Rede
      const isSandbox = cfg.environment !== 'production';
      const financialMode: RedeFinancialMode = isSandbox ? 'sandbox_test' : 'live_production';

      if (response.ok && returnCode === '00') {
        return {
          success: true,
          provider: 'rede',
          environment: cfg.environment,
          isSandbox,
          financialMode,
          transactionId: tid,
          reference: typeof data.reference === 'string' ? data.reference : bodyPayload.reference,
          authorizationCode: authorizationCode ? String(authorizationCode) : undefined,
          nsu,
          status: 'Approved',
          amount: payload.amount,
          returnCode,
          returnMessage: data.returnMessage || 'Transação autorizada pela Rede.',
          httpStatus: response.status,
          requestSent: true,
          rawResponse: data,
        };
      }

      if (response.status >= 500) {
        return {
          success: false,
          provider: 'rede',
          environment: cfg.environment,
          isSandbox,
          financialMode,
          transactionId: tid,
          status: 'Error',
          amount: payload.amount,
          returnCode,
          returnMessage,
          errorCode: 'REDE_COMMUNICATION_ERROR',
          httpStatus: response.status,
          requestSent: true,
          rawResponse: data,
        };
      }

      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode,
        transactionId: tid,
        reference: typeof data.reference === 'string' ? data.reference : bodyPayload.reference,
        status: 'Denied',
        amount: payload.amount,
        returnCode: returnCode || brandReturnCode,
        returnMessage,
        errorCode: 'PAYMENT_DENIED',
        httpStatus: response.status,
        requestSent: true,
        rawResponse: data,
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro de comunicação com a Rede');
      const isSandbox = cfg.environment !== 'production';
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode: isSandbox ? 'sandbox_test' : 'live_production',
        transactionId: '',
        status: 'Error',
        amount: payload.amount,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        requestSent: true,
        returnMessage: gatewayErr.message,
      };
    }
  }

  /**
   * Captura uma transação previamente autorizada com capture: false (PUT /v2/transactions/{tid})
   */
  public async captureTransaction(tid: string, amount?: number): Promise<RedeTransactionResult> {
    const cfg = this.readEnvConfig();
    if (!tid || !tid.trim()) {
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: '',
        status: 'Error',
        amount: amount || 0,
        errorCode: 'INVALID_TRANSACTION_REQUEST',
        returnMessage: 'TID da transação é obrigatório para captura.',
      };
    }

    let authResult: { accessToken: string };
    try {
      authResult = await this.getAccessToken();
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_AUTH_FAILED', err?.message || 'Erro ao autenticar na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: tid,
        status: 'Error',
        amount: amount || 0,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        returnMessage: gatewayErr.message,
      };
    }

    try {
      const bodyPayload = amount !== undefined ? { amount: Math.round(amount * 100) } : {};
      const response = await this.fetchWithTimeout(
        `${this.getBaseUrl(cfg.environment)}/transactions/${encodeURIComponent(tid.trim())}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${authResult.accessToken}`,
            'Transaction-Response': 'brand-return-opened',
          },
          body: JSON.stringify(bodyPayload),
        }
      );

      if (response.status === 401 || response.status === 403) {
        this.cachedToken = null;
      }

      const data = await this.parseJsonSafely(response);
      const returnCode = data.returnCode !== undefined ? String(data.returnCode) : undefined;
      const ok = response.ok && (returnCode === '00' || response.status === 204);
      const isSandbox = cfg.environment !== 'production';

      return {
        success: ok,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode: isSandbox ? 'sandbox_test' : 'live_production',
        transactionId: data.tid || tid,
        authorizationCode: data.authorizationCode || data.brand?.authorizationCode,
        nsu: data.nsu ? String(data.nsu) : undefined,
        status: ok ? 'Approved' : 'Error',
        amount: data.amount ? Number(data.amount) / 100 : amount || 0,
        returnCode,
        returnMessage: data.returnMessage || (ok ? 'Transação capturada com sucesso.' : `Falha ao capturar transação (HTTP ${response.status}).`),
        errorCode: ok ? undefined : response.status === 401 || response.status === 403 ? 'REDE_AUTH_FAILED' : 'REDE_COMMUNICATION_ERROR',
        httpStatus: response.status,
        rawResponse: data,
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro ao capturar transação na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: tid,
        status: 'Error',
        amount: amount || 0,
        errorCode: gatewayErr.code,
        returnMessage: gatewayErr.message,
      };
    }
  }

  /**
   * Gera cobrança PIX oficial na API e.Rede v2 (OAuth 2.0 -> POST /v2/transactions, kind='pix').
   * Retorna exclusivamente o QR Code e código Copia e Cola oficiais da Rede com status Pending.
   * Nunca gera QR Code genérico, simulado ou aprovação antecipada.
   */
  public async processPixPayment(payload: RedePixPaymentPayload): Promise<RedeTransactionResult> {
    const cfg = this.readEnvConfig();
    const isSandbox = cfg.environment !== 'production';
    const financialMode: RedeFinancialMode = isSandbox ? 'sandbox_test' : 'live_production';

    if (!this.isPixEnabled()) {
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode,
        kind: 'pix',
        transactionId: '',
        status: 'Error',
        amount: Number(payload.amount) || 0,
        errorCode: 'PIX_UNAVAILABLE_IN_PRODUCTION',
        requestSent: false,
        returnMessage:
          this.getPaymentCapabilities().pix_unavailable_reason ||
          'Pagamento via PIX indisponível neste ambiente. Utilize Cartão de Crédito.',
      };
    }

    const amountInCents = Math.round(Number(payload.amount) * 100);
    if (!Number.isFinite(amountInCents) || amountInCents <= 0) {
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode,
        kind: 'pix',
        transactionId: '',
        status: 'Error',
        amount: Number(payload.amount) || 0,
        errorCode: 'INVALID_TRANSACTION_REQUEST',
        requestSent: false,
        returnMessage: 'Valor da cobrança PIX inválido para processamento na Rede.',
      };
    }

    let authResult: { accessToken: string; environment: RedeEnvironment };
    try {
      authResult = await this.getAccessToken();
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_AUTH_FAILED', err?.message || 'Erro ao autenticar na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode,
        kind: 'pix',
        transactionId: '',
        status: 'Error',
        amount: payload.amount,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        requestSent: false,
        returnMessage: gatewayErr.message,
      };
    }

    const txReference = payload.reference
      ? sanitizeReferenceInput(payload.reference)
      : buildOrderReference(payload.orderId);
    const expMinutes =
      Number.isFinite(Number(payload.expirationMinutes)) && Number(payload.expirationMinutes) >= 5
        ? Math.min(1440, Math.trunc(Number(payload.expirationMinutes)))
        : this.getPixExpirationMinutes();
    const expiresAtDate = new Date(Date.now() + expMinutes * 60 * 1000);
    const redeDateTimeExpiration = formatRedePixDateTimeSaoPaulo(expiresAtDate);

    const bodyPayload = {
      kind: 'pix',
      reference: txReference,
      amount: amountInCents,
      qrCode: {
        dateTimeExpiration: redeDateTimeExpiration,
      },
    };

    try {
      const response = await this.fetchWithTimeout(`${this.getBaseUrl(cfg.environment)}/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${authResult.accessToken}`,
          'Transaction-Response': 'brand-return-opened',
        },
        body: JSON.stringify(bodyPayload),
      });

      if (response.status === 401 || response.status === 403) {
        this.cachedToken = null;
        const data = await this.parseJsonSafely(response);
        return {
          success: false,
          provider: 'rede',
          environment: cfg.environment,
          isSandbox,
          financialMode,
          kind: 'pix',
          transactionId: '',
          reference: txReference,
          status: 'Error',
          amount: payload.amount,
          errorCode: 'REDE_AUTH_FAILED',
          httpStatus: response.status,
          requestSent: false,
          returnCode: data.returnCode !== undefined ? String(data.returnCode) : undefined,
          returnMessage: data.returnMessage || `Token OAuth rejeitado pela Rede ao gerar PIX (HTTP ${response.status}).`,
        };
      }

      const data = await this.parseJsonSafely(response);
      const qrBlock =
        data.qrCodeResponse && typeof data.qrCodeResponse === 'object'
          ? data.qrCodeResponse
          : data.qrCode && typeof data.qrCode === 'object'
            ? data.qrCode
            : data;

      const returnCode =
        qrBlock.returnCode !== undefined && qrBlock.returnCode !== null
          ? String(qrBlock.returnCode)
          : data.returnCode !== undefined && data.returnCode !== null
            ? String(data.returnCode)
            : undefined;
      const returnMessage =
        qrBlock.returnMessage ||
        data.returnMessage ||
        (response.ok ? 'Cobrança PIX gerada na Rede.' : `Falha ao gerar cobrança PIX na Rede (HTTP ${response.status}).`);

      const tid = String(data.tid || qrBlock.tid || '').trim();
      const txId = String(qrBlock.txId || data.txId || '').trim() || undefined;
      const pixQrCodeText = String(qrBlock.qrCodeData || data.qrCodeData || '').trim() || undefined;
      const pixQrCode = normalizePixQrImage(qrBlock.qrCodeImage || data.qrCodeImage);
      const pixExpiresAt = parseRedePixExpirationToIso(
        qrBlock.dateTimeExpiration || data.dateTimeExpiration,
        expiresAtDate
      );

      if (!response.ok || (returnCode && returnCode !== '00')) {
        return {
          success: false,
          provider: 'rede',
          environment: cfg.environment,
          isSandbox,
          financialMode,
          kind: 'pix',
          transactionId: tid,
          reference: data.reference ? String(data.reference) : txReference,
          status: response.status >= 500 ? 'Error' : 'Denied',
          amount: payload.amount,
          returnCode,
          returnMessage,
          errorCode: response.status >= 500 ? 'REDE_COMMUNICATION_ERROR' : 'PAYMENT_DENIED',
          httpStatus: response.status,
          requestSent: true,
          rawResponse: data,
        };
      }

      if (!tid || !pixQrCodeText) {
        return {
          success: false,
          provider: 'rede',
          environment: cfg.environment,
          isSandbox,
          financialMode,
          kind: 'pix',
          transactionId: tid,
          reference: data.reference ? String(data.reference) : txReference,
          status: 'Error',
          amount: payload.amount,
          returnCode,
          returnMessage: 'A Rede não retornou TID ou código Copia e Cola válidos para a cobrança PIX.',
          errorCode: 'REDE_COMMUNICATION_ERROR',
          httpStatus: response.status,
          requestSent: true,
          rawResponse: data,
        };
      }

      // Criação de cobrança PIX sempre nasce Pendente até confirmação real por Webhook ou Consulta
      return {
        success: true,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode,
        kind: 'pix',
        transactionId: tid,
        reference: data.reference ? String(data.reference) : txReference,
        status: 'Pending',
        amount: data.amount ? Number(data.amount) / 100 : payload.amount,
        returnCode: returnCode || '00',
        returnMessage,
        httpStatus: response.status,
        requestSent: true,
        pixTxId: txId,
        pixQrCode,
        pixQrCodeText,
        pixExpiresAt,
        rawResponse: data,
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro ao comunicar com a Rede ao gerar PIX');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode,
        kind: 'pix',
        transactionId: '',
        reference: txReference,
        status: 'Error',
        amount: payload.amount,
        errorCode: gatewayErr.code,
        requestSent: gatewayErr.code === 'REDE_TIMEOUT',
        returnMessage: gatewayErr.message,
      };
    }
  }

  /**
   * Consulta status real de uma transação na API e.Rede v2 (GET /v2/transactions/{tid})
   */
  public async getTransaction(tid: string): Promise<RedeTransactionResult> {
    const cfg = this.readEnvConfig();
    if (!tid || !tid.trim()) {
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: '',
        status: 'Error',
        amount: 0,
        errorCode: 'INVALID_TRANSACTION_REQUEST',
        returnMessage: 'TID da transação é obrigatório para consulta.',
      };
    }

    let authResult: { accessToken: string };
    try {
      authResult = await this.getAccessToken();
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_AUTH_FAILED', err?.message || 'Erro ao autenticar na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: tid,
        status: 'Error',
        amount: 0,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        returnMessage: gatewayErr.message,
      };
    }

    try {
      const response = await this.fetchWithTimeout(
        `${this.getBaseUrl(cfg.environment)}/transactions/${encodeURIComponent(tid.trim())}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${authResult.accessToken}`,
            'Transaction-Response': 'brand-return-opened',
          },
        }
      );

      if (response.status === 401 || response.status === 403) {
        this.cachedToken = null;
      }

      const data = await this.parseJsonSafely(response);
      const authBlock = data.authorization && typeof data.authorization === 'object' ? data.authorization : data;
      const qrBlock =
        (data.qrCodeResponse && typeof data.qrCodeResponse === 'object' ? data.qrCodeResponse : null) ||
        (authBlock?.qrCodeResponse && typeof authBlock.qrCodeResponse === 'object' ? authBlock.qrCodeResponse : null);
      const isPix = Boolean(
        qrBlock ||
        String(data.kind || authBlock.kind || '').trim().toLowerCase() === 'pix' ||
        data.txId ||
        authBlock.txId
      );
      const returnCode =
        qrBlock?.returnCode !== undefined
          ? String(qrBlock.returnCode)
          : authBlock.returnCode !== undefined
            ? String(authBlock.returnCode)
            : data.returnCode !== undefined
              ? String(data.returnCode)
              : undefined;
      const rawAmount = qrBlock?.amount ?? authBlock.amount ?? data.amount ?? 0;
      const refundsList = Array.isArray(data.refunds)
        ? data.refunds
        : Array.isArray(authBlock.refunds)
          ? authBlock.refunds
          : Array.isArray(qrBlock?.refunds)
            ? qrBlock.refunds
            : undefined;
      const firstRefundId = Array.isArray(refundsList) && refundsList[0]?.refundId ? String(refundsList[0].refundId) : undefined;
      const isSandbox = cfg.environment !== 'production';
      const rawStatus = qrBlock?.status ?? authBlock.status ?? data.status;
      const normalizedStatus =
        response.ok && returnCode !== '78'
          ? normalizeRedeStatus(rawStatus, returnCode, refundsList, { isPix })
          : 'Error';

      return {
        success: response.ok && returnCode !== '78' && normalizedStatus !== 'Error',
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode: isSandbox ? 'sandbox_test' : 'live_production',
        kind: isPix ? 'pix' : 'credit',
        transactionId: String(qrBlock?.tid || authBlock.tid || data.tid || tid),
        reference:
          authBlock.reference || data.reference
            ? String(authBlock.reference || data.reference)
            : undefined,
        authorizationCode: authBlock.authorizationCode || data.authorizationCode || data.brand?.authorizationCode,
        nsu: authBlock.nsu || data.nsu ? String(authBlock.nsu || data.nsu) : undefined,
        refundId: firstRefundId,
        status: normalizedStatus,
        amount: Number(rawAmount) ? Number(rawAmount) / 100 : 0,
        returnCode,
        returnMessage:
          qrBlock?.returnMessage ||
          authBlock.returnMessage ||
          data.returnMessage ||
          (response.ok ? 'Consulta concluída.' : `Falha ao consultar transação (HTTP ${response.status}).`),
        errorCode:
          response.ok && returnCode !== '78'
            ? undefined
            : response.status === 401 || response.status === 403
              ? 'REDE_AUTH_FAILED'
              : 'REDE_COMMUNICATION_ERROR',
        httpStatus: response.status,
        pixTxId: String(qrBlock?.txId || authBlock?.txId || data.txId || '').trim() || undefined,
        pixE2eId:
          String(
            qrBlock?.endToEndId ||
              qrBlock?.e2eId ||
              authBlock?.endToEndId ||
              authBlock?.e2eId ||
              data.endToEndId ||
              data.e2eId ||
              ''
          ).trim() || undefined,
        pixQrCode: normalizePixQrImage(qrBlock?.qrCodeImage || authBlock?.qrCodeImage || data.qrCodeImage),
        pixQrCodeText: String(qrBlock?.qrCodeData || authBlock?.qrCodeData || data.qrCodeData || '').trim() || undefined,
        pixExpiresAt:
          qrBlock?.dateTimeExpiration || authBlock?.dateTimeExpiration || data.dateTimeExpiration
            ? parseRedePixExpirationToIso(
                qrBlock?.dateTimeExpiration || authBlock?.dateTimeExpiration || data.dateTimeExpiration,
                new Date()
              )
            : undefined,
        rawResponse: data,
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro ao consultar transação na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: tid,
        status: 'Error',
        amount: 0,
        errorCode: gatewayErr.code,
        returnMessage: gatewayErr.message,
      };
    }
  }

  /**
   * Consulta transação na API e.Rede v2 por `reference` (GET /v2/transactions?reference={reference}).
   * Contrato oficial e.Rede v2:
   *  - HTTP 200 com `authorization` / `qrCodeResponse` / `tid`: transação encontrada (`found: true`).
   *  - HTTP 404 ou `returnCode: '78'` ("Transaction does not exist"): confirmadamente inexistente (`notFound: true`).
   *  - Falhas de OAuth, timeout ou 5xx: resultado desconhecido (`found: false, notFound: false`) — nunca assumir inexistência!
   */
  public async getTransactionByReference(reference: string): Promise<RedeReferenceLookupResult> {
    const cfg = this.readEnvConfig();
    const sanitizedRef = sanitizeReferenceInput(reference);

    if (!sanitizedRef) {
      return {
        found: false,
        notFound: false,
        environment: cfg.environment,
        reference: '',
        errorCode: 'INVALID_TRANSACTION_REQUEST',
        returnMessage: 'Reference da transação é obrigatória para consulta na Rede.',
      };
    }

    let authResult: { accessToken: string };
    try {
      authResult = await this.getAccessToken();
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_AUTH_FAILED', err?.message || 'Erro ao autenticar na Rede');
      return {
        found: false,
        notFound: false,
        environment: cfg.environment,
        reference: sanitizedRef,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        returnMessage: gatewayErr.message,
      };
    }

    try {
      const response = await this.fetchWithTimeout(
        `${this.getBaseUrl(cfg.environment)}/transactions?reference=${encodeURIComponent(sanitizedRef)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${authResult.accessToken}`,
            'Transaction-Response': 'brand-return-opened',
          },
        }
      );

      if (response.status === 401 || response.status === 403) {
        this.cachedToken = null;
        const data = await this.parseJsonSafely(response);
        return {
          found: false,
          notFound: false,
          environment: cfg.environment,
          reference: sanitizedRef,
          errorCode: 'REDE_AUTH_FAILED',
          httpStatus: response.status,
          returnCode: data.returnCode !== undefined ? String(data.returnCode) : undefined,
          returnMessage: data.returnMessage || `Token OAuth rejeitado ao consultar reference (HTTP ${response.status}).`,
        };
      }

      const data = await this.parseJsonSafely(response);
      const authBlock = data.authorization && typeof data.authorization === 'object' ? data.authorization : data;
      const qrBlock =
        (data.qrCodeResponse && typeof data.qrCodeResponse === 'object' ? data.qrCodeResponse : null) ||
        (authBlock?.qrCodeResponse && typeof authBlock.qrCodeResponse === 'object' ? authBlock.qrCodeResponse : null);
      const isPix = Boolean(
        qrBlock ||
        String(data.kind || authBlock.kind || '').trim().toLowerCase() === 'pix' ||
        data.txId ||
        authBlock.txId
      );
      const returnCode =
        qrBlock?.returnCode !== undefined
          ? String(qrBlock.returnCode)
          : authBlock.returnCode !== undefined
            ? String(authBlock.returnCode)
            : data.returnCode !== undefined
              ? String(data.returnCode)
              : undefined;
      const returnMessage = qrBlock?.returnMessage || authBlock.returnMessage || data.returnMessage;

      // Código oficial e.Rede 78 (ou HTTP 404): transação confirmadamente inexistente
      if (response.status === 404 || returnCode === '78') {
        return {
          found: false,
          notFound: true,
          environment: cfg.environment,
          reference: sanitizedRef,
          returnCode: returnCode || '78',
          returnMessage: returnMessage || 'Transação não encontrada na Rede para esta referência.',
          httpStatus: response.status,
        };
      }

      if (!response.ok) {
        return {
          found: false,
          notFound: false,
          environment: cfg.environment,
          reference: sanitizedRef,
          returnCode,
          returnMessage: returnMessage || `Falha ao consultar transação por referência (HTTP ${response.status}).`,
          errorCode: 'REDE_COMMUNICATION_ERROR',
          httpStatus: response.status,
        };
      }

      const tid = String(qrBlock?.tid || authBlock.tid || data.tid || '').trim();
      const rawAmount = qrBlock?.amount ?? authBlock.amount ?? data.amount ?? 0;
      const refundsList = Array.isArray(data.refunds)
        ? data.refunds
        : Array.isArray(authBlock.refunds)
          ? authBlock.refunds
          : Array.isArray(qrBlock?.refunds)
            ? qrBlock.refunds
            : undefined;
      const firstRefundId = Array.isArray(refundsList) && refundsList[0]?.refundId ? String(refundsList[0].refundId) : undefined;
      const rawStatus = qrBlock?.status ?? authBlock.status ?? data.status;
      const normalizedStatus = normalizeRedeStatus(rawStatus, returnCode, refundsList, { isPix });
      const isSandbox = cfg.environment !== 'production';

      const transaction: RedeTransactionResult = {
        success: normalizedStatus === 'Approved' || (isPix && normalizedStatus === 'Pending'),
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode: isSandbox ? 'sandbox_test' : 'live_production',
        kind: isPix ? 'pix' : 'credit',
        transactionId: tid,
        reference: authBlock.reference || data.reference ? String(authBlock.reference || data.reference) : sanitizedRef,
        authorizationCode: authBlock.authorizationCode || data.authorizationCode || data.brand?.authorizationCode,
        nsu: authBlock.nsu || data.nsu ? String(authBlock.nsu || data.nsu) : undefined,
        refundId: firstRefundId,
        status: normalizedStatus,
        amount: Number(rawAmount) ? Number(rawAmount) / 100 : 0,
        returnCode,
        returnMessage: returnMessage || 'Transação localizada na Rede.',
        httpStatus: response.status,
        pixTxId: String(qrBlock?.txId || authBlock?.txId || data.txId || '').trim() || undefined,
        pixE2eId:
          String(
            qrBlock?.endToEndId ||
              qrBlock?.e2eId ||
              authBlock?.endToEndId ||
              authBlock?.e2eId ||
              data.endToEndId ||
              data.e2eId ||
              ''
          ).trim() || undefined,
        pixQrCode: normalizePixQrImage(qrBlock?.qrCodeImage || authBlock?.qrCodeImage || data.qrCodeImage),
        pixQrCodeText: String(qrBlock?.qrCodeData || authBlock?.qrCodeData || data.qrCodeData || '').trim() || undefined,
        pixExpiresAt:
          qrBlock?.dateTimeExpiration || authBlock?.dateTimeExpiration || data.dateTimeExpiration
            ? parseRedePixExpirationToIso(
                qrBlock?.dateTimeExpiration || authBlock?.dateTimeExpiration || data.dateTimeExpiration,
                new Date()
              )
            : undefined,
        rawResponse: data,
      };

      return {
        found: true,
        notFound: false,
        environment: cfg.environment,
        reference: sanitizedRef,
        transaction,
        returnCode,
        returnMessage: transaction.returnMessage,
        httpStatus: response.status,
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro ao consultar transação por referência na Rede');
      return {
        found: false,
        notFound: false,
        environment: cfg.environment,
        reference: sanitizedRef,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        returnMessage: gatewayErr.message,
      };
    }
  }

  /**
   * Estorna ou cancela uma transação na API e.Rede v2 (POST /v2/transactions/{tid}/refunds)
   * Códigos oficiais e.Rede:
   *  - 359: estorno concluído de forma síncrona (Refunded)
   *  - 360: solicitação de estorno aceita em processamento D+1 (Pending)
   *  - 00:  sucesso genérico (Refunded)
   */
  public async refundTransaction(tid: string, amount?: number): Promise<RedeTransactionResult> {
    const cfg = this.readEnvConfig();
    if (!tid || !tid.trim()) {
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: '',
        status: 'Error',
        amount: amount || 0,
        errorCode: 'INVALID_TRANSACTION_REQUEST',
        returnMessage: 'TID da transação é obrigatório para estorno.',
      };
    }

    let authResult: { accessToken: string };
    try {
      authResult = await this.getAccessToken();
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_AUTH_FAILED', err?.message || 'Erro ao autenticar na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: tid,
        status: 'Error',
        amount: amount || 0,
        errorCode: gatewayErr.code,
        httpStatus: gatewayErr.httpStatus,
        returnMessage: gatewayErr.message,
      };
    }

    try {
      const bodyPayload = amount !== undefined ? { amount: Math.round(amount * 100) } : {};
      const response = await this.fetchWithTimeout(
        `${this.getBaseUrl(cfg.environment)}/transactions/${encodeURIComponent(tid.trim())}/refunds`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${authResult.accessToken}`,
            'Transaction-Response': 'brand-return-opened',
          },
          body: JSON.stringify(bodyPayload),
        }
      );

      if (response.status === 401 || response.status === 403) {
        this.cachedToken = null;
      }

      const data = await this.parseJsonSafely(response);
      const returnCode = data.returnCode !== undefined ? String(data.returnCode) : undefined;
      const isImmediateRefund = response.ok && (returnCode === '359' || returnCode === '00');
      const isQueuedRefund = response.ok && returnCode === '360';
      const refundSuccess = isImmediateRefund || isQueuedRefund;
      const isSandbox = cfg.environment !== 'production';

      return {
        success: refundSuccess,
        provider: 'rede',
        environment: cfg.environment,
        isSandbox,
        financialMode: isSandbox ? 'sandbox_test' : 'live_production',
        transactionId: data.tid || tid,
        refundId: data.refundId ? String(data.refundId) : undefined,
        nsu: data.nsu ? String(data.nsu) : undefined,
        status: isImmediateRefund ? 'Refunded' : isQueuedRefund ? 'Pending' : 'Error',
        amount: amount || (data.amount ? Number(data.amount) / 100 : 0),
        returnCode,
        returnMessage:
          data.returnMessage ||
          (isImmediateRefund
            ? 'Estorno concluído com sucesso na Rede.'
            : isQueuedRefund
              ? 'Solicitação de estorno aceita pela Rede (processamento assíncrono).'
              : `Falha ao estornar transação na Rede (HTTP ${response.status}).`),
        errorCode: refundSuccess
          ? undefined
          : response.status === 401 || response.status === 403
            ? 'REDE_AUTH_FAILED'
            : 'REDE_COMMUNICATION_ERROR',
        httpStatus: response.status,
        rawResponse: data,
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro ao estornar na Rede');
      return {
        success: false,
        provider: 'rede',
        environment: cfg.environment,
        transactionId: tid,
        status: 'Error',
        amount: amount || 0,
        errorCode: gatewayErr.code,
        returnMessage: gatewayErr.message,
      };
    }
  }

  /**
   * Testa a autenticação OAuth 2.0 real com a Rede (forçando nova requisição sem cache).
   * Nunca retorna falso positivo quando credenciais estão ausentes ou inválidas.
   */
  public async testConnection(): Promise<RedeConnectionTestResult> {
    const summary = this.getConfigSummary();
    const checkedAt = new Date().toISOString();

    if (!summary.clientIdConfigured || !summary.clientSecretConfigured) {
      return {
        success: false,
        authenticated: false,
        mode: 'unconfigured',
        environment: summary.environment,
        code: 'REDE_CREDENTIALS_MISSING',
        message:
          'Credenciais OAuth 2.0 não configuradas nas variáveis de ambiente do servidor (REDE_CLIENT_ID e REDE_CLIENT_SECRET). Nenhuma simulação foi executada.',
        details: {
          configSource: 'environment_variables',
          merchantIdConfigured: summary.merchantIdConfigured,
          clientIdConfigured: summary.clientIdConfigured,
          clientSecretConfigured: summary.clientSecretConfigured,
          authUrl: summary.authBaseUrl,
          apiBaseUrl: summary.apiBaseUrl,
          checkedAt,
        },
      };
    }

    try {
      const auth = await this.getAccessToken({ forceRefresh: true });
      return {
        success: true,
        authenticated: true,
        mode: 'real_oauth',
        environment: auth.environment,
        code: 'OK',
        message: `Autenticação OAuth 2.0 real validada com sucesso na Rede (${auth.environment}).`,
        details: {
          configSource: 'environment_variables',
          merchantIdConfigured: summary.merchantIdConfigured,
          clientIdConfigured: summary.clientIdConfigured,
          clientSecretConfigured: summary.clientSecretConfigured,
          authUrl: summary.authBaseUrl,
          apiBaseUrl: summary.apiBaseUrl,
          expiresInSeconds: auth.expiresInSeconds,
          checkedAt,
        },
      };
    } catch (err: any) {
      const gatewayErr = err instanceof RedeGatewayError
        ? err
        : new RedeGatewayError('REDE_COMMUNICATION_ERROR', err?.message || 'Erro desconhecido no teste de conexão.');
      return {
        success: false,
        authenticated: false,
        mode: 'real_oauth',
        environment: summary.environment,
        code: gatewayErr.code,
        message: gatewayErr.message,
        details: {
          configSource: 'environment_variables',
          merchantIdConfigured: summary.merchantIdConfigured,
          clientIdConfigured: summary.clientIdConfigured,
          clientSecretConfigured: summary.clientSecretConfigured,
          authUrl: summary.authBaseUrl,
          apiBaseUrl: summary.apiBaseUrl,
          httpStatus: gatewayErr.httpStatus,
          checkedAt,
        },
      };
    }
  }
}

export const redeService = new RedePaymentService();
