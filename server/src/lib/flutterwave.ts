/** The two Flutterwave v3 calls we make: open a hosted checkout, check a charge. */
import { timingSafeEqual, createHash } from "node:crypto";
import { env } from "./env";
import type { VerifiedCharge } from "./emergencyRules";

/** Both are needed: without our own address nobody could come back to what they paid for. */
export const paymentsOn = () => !!env.flutterwave.secretKey && !!env.publicUrl;

export class PaymentProviderError extends Error {}

async function call(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${env.flutterwave.baseUrl}/v3${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${env.flutterwave.secretKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PaymentProviderError("Flutterwave didn't answer.");
  }
  const body = (await res.json().catch(() => ({}))) as { status?: string; message?: string; data?: Record<string, unknown> };
  if (!res.ok || body.status !== "success" || !body.data) {
    throw new PaymentProviderError(`Flutterwave answered ${res.status}: ${body.message ?? "no message"}`);
  }
  return body.data;
}

/** Opens a hosted checkout and returns its address. Card details never touch us. */
export async function openCheckout(o: {
  txRef: string; cents: number; currency: string; redirectUrl: string; email: string; name: string;
}): Promise<string> {
  const data = await call("/payments", {
    method: "POST",
    body: JSON.stringify({
      tx_ref: o.txRef,
      amount: (o.cents / 100).toFixed(2),
      currency: o.currency,
      redirect_url: o.redirectUrl,
      customer: { email: o.email, name: o.name },
      // Says nothing about whose contact it is: that isn't Flutterwave's to know.
      customizations: { title: "My Family Tree", description: "Emergency contact access" },
    }),
  });
  const link = String(data.link ?? "");
  if (!/^https:\/\//.test(link) && env.isProduction) throw new PaymentProviderError("Flutterwave sent no checkout link.");
  return link;
}

/** Flutterwave's own record of a charge: the only thing that proves payment. */
export async function verifyCharge(transactionId: string): Promise<VerifiedCharge> {
  const d = await call(`/transactions/${encodeURIComponent(transactionId)}/verify`);
  return { status: String(d.status), tx_ref: String(d.tx_ref), amount: Number(d.amount), currency: String(d.currency) };
}

/** Whether a webhook carries the secret hash set in the Flutterwave dashboard. */
export function isGenuineWebhook(header: string | undefined): boolean {
  const expected = env.flutterwave.webhookHash;
  if (!expected || !header) return false;
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(header), h(expected));
}
