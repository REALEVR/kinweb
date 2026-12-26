import { OAuth2Client } from "google-auth-library";
import { env } from "./env";

export interface GoogleProfile { googleId: string; email: string; name: string | null }

const client = new OAuth2Client();

/**
 * Checks the ID token Google's button hands the browser: signature, expiry,
 * issuer, and that it was issued for this app. Returns null for anything else,
 * including a Google account whose email address isn't verified.
 */
export async function verifyGoogleCredential(credential: string): Promise<GoogleProfile | null> {
  if (!env.googleClientId) return null;
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: env.googleClientId });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || p.email_verified !== true) return null;
    return { googleId: p.sub, email: p.email.toLowerCase(), name: p.name ?? null };
  } catch {
    return null;
  }
}

export type GoogleDecision = "SIGN_IN" | "CREATE" | "USE_PASSWORD";

/**
 * Which account a verified Google profile opens.
 *
 * An existing password account with the same email is NOT linked automatically.
 * Kinweb doesn't confirm email addresses at sign-up, so a stranger could register
 * someone else's address first, wait for them to arrive with Google, and share the
 * account, and the family in it, with them.
 */
export function decideGoogleSignIn(byGoogleId: object | null, byEmail: object | null): GoogleDecision {
  if (byGoogleId) return "SIGN_IN";
  return byEmail ? "USE_PASSWORD" : "CREATE";
}
