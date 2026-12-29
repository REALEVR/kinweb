/** The rules for the paid extended tree, pure and tested (passRules.test.ts). */

export const PRICE = { cents: 1000, currency: "USD" } as const;
export const PASS_DAYS = 365;
/** It never renews by itself, so people can renew a little early. */
export const RENEW_WITHIN_DAYS = 30;
const DAY = 86_400_000;

export interface VerifiedCharge { status: string; tx_ref: string; amount: number; currency: string }

/** Whether Flutterwave's own record of a charge really pays for this pass. */
export function paysFor(c: VerifiedCharge, p: { id: string; amountCents: number; currency: string }): boolean {
  return c.status === "successful" && c.tx_ref === p.id && c.currency === p.currency &&
    Number.isFinite(c.amount) && Math.round(c.amount * 100) >= p.amountCents;
}

/** A year from now, or from the end of the pass they already have. */
export function passEnds(now: Date, current: Date | null): Date {
  return new Date(Math.max(now.getTime(), current?.getTime() ?? 0) + PASS_DAYS * DAY);
}

/** Why this person can't buy a pass now, or null if they can. */
export function whyNotBuy(o: { until: Date | null; available: number; now?: Date }): string | null {
  const now = o.now ?? new Date();
  const active = o.until !== null && o.until > now;
  if (active && o.until!.getTime() - now.getTime() > RENEW_WITHIN_DAYS * DAY) return "You already have the extended tree.";
  // Never sell an empty box.
  if (!active && o.available === 0) return "There's nobody further out in your family to show yet, so there's nothing to pay for.";
  return null;
}
