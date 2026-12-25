import crypto from "crypto";
import { env } from "../../../config/env";
import { PaymentInstruction, PaymentProvider } from "../ports";

/**
 * Collecting money through CCPayment hosted checkout (crypto).
 *
 * Flow (official docs, docs.ccpayment.com):
 *  1. Server creates an invoice: POST /ccpayment/v2/createInvoiceUrl,
 *     signed HMAC-SHA256(appSecret, appId + timestamp + body), headers
 *     Appid / Timestamp (10-digit seconds) / Sign / User-Agent.
 *     Price is denominated in INR via priceFiatId (resolved from
 *     getFiatList), so the pack price the buyer saw is the price charged;
 *     CCPayment locks the crypto rate on its checkout page.
 *  2. Buyer pays on CCPayment's hosted page, choosing coin + network.
 *  3. CCPayment sends an ApiDeposit webhook. The webhook alone NEVER
 *     credits coins here: it only triggers a signed server-to-server
 *     getInvoiceOrderInfo lookup, and coins move only when that lookup
 *     shows totalPaidValue >= price with a Success, non-risky payment.
 *     A forged webhook can therefore do nothing but make us ask
 *     CCPayment a question whose answer we trust.
 *  4. Crediting itself is idempotent (order claim in CoinService), so
 *     webhook retries / duplicate notifications credit exactly once.
 *
 * Without CCPAYMENT_APP_ID / CCPAYMENT_APP_SECRET the provider reports
 * not-configured: buying stays hidden and the UI says payment setup is
 * pending. No fake success, ever.
 */

const BASE = "https://ccpayment.com/ccpayment/v2";

interface CcResponse<T> {
  code?: number;
  msg?: string;
  data?: T;
}

export interface CcInvoiceInfo {
  orderId: string;
  price: string;
  priceSymbol?: string;
  totalPaidValue?: string;
  paidList?: Array<{
    recordId: string;
    status: string;
    isFlaggedAsRisky?: boolean;
    paidValue?: string;
  }>;
}

export class CcpaymentPaymentProvider implements PaymentProvider {
  readonly id = "ccpayment";
  readonly confirmsAutomatically = true;

  private fiatIdCache: { symbol: string; fiatId: number } | null = null;

  isConfigured(): boolean {
    return Boolean(env.CCPAYMENT_APP_ID && env.CCPAYMENT_APP_SECRET);
  }

  /** Signed POST to CCPayment. Body string is signed exactly as sent. */
  private async call<T>(method: string, payload: Record<string, unknown> | null): Promise<T> {
    if (!this.isConfigured()) throw new Error("CCPayment is not configured");
    const body = payload ? JSON.stringify(payload) : "";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const sign = crypto
      .createHmac("sha256", env.CCPAYMENT_APP_SECRET)
      .update(env.CCPAYMENT_APP_ID + timestamp + body)
      .digest("hex");
    const response = await fetch(`${BASE}/${method}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json;charset=utf-8",
        Appid: env.CCPAYMENT_APP_ID,
        Timestamp: timestamp,
        Sign: sign,
        "User-Agent": "NoirChat/1.0",
      },
      body: body || undefined,
    });
    const data = (await response.json().catch(() => ({}))) as CcResponse<T>;
    if (!response.ok || data.code !== 10000 || !data.data) {
      throw new Error(
        `CCPayment ${method} failed: ${data.msg ?? response.status}`,
      );
    }
    return data.data;
  }

  /** INR fiat id from getFiatList (cached). Null if INR is not offered. */
  private async inrFiatId(): Promise<number | null> {
    if (this.fiatIdCache?.symbol === "INR") return this.fiatIdCache.fiatId;
    const data = await this.call<{ fiats: Array<{ fiatId: number; symbol: string }> }>(
      "getFiatList",
      null,
    );
    const inr = data.fiats?.find((f) => f.symbol === "INR");
    if (!inr) return null;
    this.fiatIdCache = { symbol: "INR", fiatId: inr.fiatId };
    return inr.fiatId;
  }

  async instructionFor(order: {
    id: string;
    amountPaise: number;
    description: string;
  }): Promise<PaymentInstruction> {
    if (!this.isConfigured()) throw new Error("CCPayment is not configured");
    const rupees = (order.amountPaise / 100).toFixed(2);

    // Denominate in INR so the charged price equals the displayed price.
    // If INR denomination is unavailable on the account, fall back to a
    // USDT-denominated price using the operator-set rate; never guess a
    // rate silently — without CCPAYMENT_INR_PER_USDT we fail loudly.
    const fiatId = await this.inrFiatId().catch(() => null);
    let priceFields: Record<string, unknown>;
    if (fiatId) {
      priceFields = { price: rupees, priceFiatId: String(fiatId) };
    } else if (env.CCPAYMENT_INR_PER_USDT > 0) {
      const usdt = (order.amountPaise / 100 / env.CCPAYMENT_INR_PER_USDT).toFixed(2);
      priceFields = { price: usdt, priceCoinId: "1280" }; // USDT
    } else {
      throw new Error(
        "CCPayment INR denomination unavailable and CCPAYMENT_INR_PER_USDT is not set",
      );
    }

    const site = env.CLIENT_URL.replace(/\/$/, "");
    const data = await this.call<{ invoiceUrl: string }>("createInvoiceUrl", {
      orderId: order.id,
      product: order.description.slice(0, 120),
      returnUrl: `${site}/coins`,
      closeUrl: `${site}/coins`,
      expiredAt: Math.floor(Date.now() / 1000) + 60 * 60,
      ...priceFields,
    });
    if (!data.invoiceUrl) throw new Error("CCPayment did not return a checkout URL");

    return {
      kind: "gateway",
      provider: this.id,
      keyId: "",
      gatewayOrderId: order.id,
      checkoutUrl: data.invoiceUrl,
      amountPaise: order.amountPaise,
      amountRupees: rupees,
      currency: "INR",
      reference: order.id,
    };
  }

  isPlausibleReference(value: string): boolean {
    return /^[A-Za-z0-9_-]{6,64}$/.test(value.trim());
  }

  /** Authoritative order state, straight from CCPayment. */
  async getInvoiceOrderInfo(orderId: string): Promise<CcInvoiceInfo> {
    return this.call<CcInvoiceInfo>("getInvoiceOrderInfo", { orderId });
  }

  /**
   * Has this order really been paid in full?
   * Success + not risky + total paid covers the price (small tolerance
   * for rate rounding on the checkout page).
   */
  static isPaidInFull(info: CcInvoiceInfo): boolean {
    const price = Number(info.price);
    const paid = Number(info.totalPaidValue ?? "0");
    if (!Number.isFinite(price) || !Number.isFinite(paid) || price <= 0) return false;
    const hasGoodPayment = (info.paidList ?? []).some(
      (p) => p.status === "Success" && p.isFlaggedAsRisky !== true,
    );
    return hasGoodPayment && paid >= price * 0.99;
  }

  /**
   * Best-effort webhook signature check (same HMAC scheme as API calls:
   * appId + timestamp + rawBody). The result is only logged by the
   * route — crediting always waits for getInvoiceOrderInfo above, so a
   * signature-scheme difference can never credit or block a real payment.
   */
  verifyWebhookSignature(rawBody: Buffer, timestamp: string, sign: string): boolean {
    const secret = env.CCPAYMENT_WEBHOOK_SECRET || env.CCPAYMENT_APP_SECRET;
    if (!secret || !timestamp || !sign) return false;
    const expected = crypto
      .createHmac("sha256", secret)
      .update(env.CCPAYMENT_APP_ID + timestamp)
      .update(rawBody)
      .digest("hex");
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(sign, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}
