import jwt from "jsonwebtoken";
import { env } from "./env";

/**
 * Invite-to-claim links. A relative who can see an unclaimed profile creates a
 * link and sends it to the person it describes; opening it lets them claim the
 * profile as themselves. This is the brief's growth loop ("each linked relative
 * is invited to claim their own profile").
 *
 * Signed with a key derived from JWT_SECRET but distinct from it, so an invite
 * can never be replayed as a login token, or a login token as an invite.
 */

export interface ClaimInvite {
  personId: string;
  invitedBy: string;
}

const PURPOSE = "kinweb-claim-invite";
export const INVITE_TTL_DAYS = 14;
const key = () => `${env.jwtSecret}:${PURPOSE}`;

export function signInvite(i: ClaimInvite): string {
  return jwt.sign({ p: i.personId, by: i.invitedBy, purpose: PURPOSE }, key(), {
    expiresIn: `${INVITE_TTL_DAYS}d`,
  });
}

export type InviteCheck =
  | { ok: true; invite: ClaimInvite }
  | { ok: false; reason: "expired" | "invalid" };

export function verifyInvite(token: string): InviteCheck {
  try {
    const d = jwt.verify(token, key()) as { p?: unknown; by?: unknown; purpose?: unknown };
    if (d.purpose !== PURPOSE || typeof d.p !== "string" || typeof d.by !== "string") {
      return { ok: false, reason: "invalid" };
    }
    return { ok: true, invite: { personId: d.p, invitedBy: d.by } };
  } catch (err) {
    return { ok: false, reason: err instanceof jwt.TokenExpiredError ? "expired" : "invalid" };
  }
}
