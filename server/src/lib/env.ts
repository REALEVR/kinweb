import "dotenv/config";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const DEV_SECRET = "dev-only-change-me";
const isProduction = process.env.NODE_ENV === "production";

// A guessable signing secret means anyone can mint a token for any user, and
// with it read every family-only profile. Refuse to start rather than run so.
if (isProduction && (!process.env.JWT_SECRET || process.env.JWT_SECRET === DEV_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error("JWT_SECRET must be set to a random value of 32+ characters in production (openssl rand -base64 32).");
}

export const env = {
  isProduction,
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: required("JWT_SECRET", DEV_SECRET),
  /** Another site allowed to call the API. False in production unless set: the server serves the client itself. */
  clientOrigin: process.env.CLIENT_ORIGIN || (isProduction ? false : "http://localhost:5173"),
  /** Google OAuth web client ID. Public, not a secret. Google sign-in is off without it. */
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || null,
  /** How many graph hops count as "family" for FAMILY_ONLY visibility. */
  familyDegrees: Number(process.env.FAMILY_DEGREES ?? 3),
};
