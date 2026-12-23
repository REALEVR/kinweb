/**
 * The demo build's stand-in for the server. It answers from a snapshot of the
 * seed's invented families (recorded by scripts/demo-snapshot.mjs), as each
 * sample account was allowed to see them, so the privacy rules shown are the
 * server's own. Nothing is ever written: every change is declined with a note
 * saying this is a demo.
 *
 * Only built into the demo (VITE_DEMO=1); the real app never imports it.
 */
import snapshot from "./snapshot.json";

interface Recorded { status: number; body: unknown }
type AccountKey = keyof typeof snapshot.responses;

export const DEMO_ACCOUNTS = [
  { key: "amina", label: "Amina", who: "has family to confirm and a duplicate to review" },
  { key: "david", label: "David", who: "Amina's brother" },
  { key: "moderator", label: "Moderator", who: "decides removal requests" },
] as const;

export const DEMO_NOTE =
  "This is a demo with invented families, so changes aren't saved. In the real app this would work.";

const responses = snapshot.responses as unknown as Record<AccountKey, Record<string, Recorded> & {
  __searchable: { id: string; displayName: string }[];
}>;
const accounts = snapshot.accounts as Record<string, { email: string; user: unknown }>;

export function demoTokenFor(key: string) { return `demo:${key}`; }

export async function demoFetch(path: string, init: RequestInit, token: string | null): Promise<Recorded> {
  await new Promise((r) => setTimeout(r, 80)); // feel like a network, briefly
  const key = (token?.startsWith("demo:") ? token.slice(5) : "anon") as AccountKey;
  const r = responses[key] ?? responses.anon;
  const method = (init.method ?? "GET").toUpperCase();
  const url = new URL(path, "http://demo");

  if (method === "POST" && url.pathname === "/api/auth/login") {
    const { email, password } = JSON.parse(String(init.body ?? "{}")) as { email?: string; password?: string };
    const match = Object.entries(accounts).find(([, a]) => a.email === String(email ?? "").trim().toLowerCase());
    if (!match || password !== "password123") {
      return { status: 401, body: { error: "In this demo, sign in as one of the sample accounts in the banner above." } };
    }
    return { status: 200, body: { token: demoTokenFor(match[0]), user: match[1].user } };
  }
  if (method === "POST" && url.pathname === "/api/auth/register") {
    return { status: 403, body: { error: "Signing up is off in this demo. Try one of the sample accounts in the banner above." } };
  }
  if (method !== "GET") return { status: 403, body: { error: DEMO_NOTE } };

  if (url.pathname === "/api/people/search") {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const results = q.length < 2 ? [] : r.__searchable.filter((p) => p.displayName.toLowerCase().includes(q));
    return { status: 200, body: { results } };
  }
  if (url.pathname === "/api/moderation/merges" && r["/api/moderation/merges?q="]) {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const all = (r["/api/moderation/merges?q="]!.body as { merges: unknown[] }).merges;
    return { status: 200, body: { merges: q ? all.filter((m) => JSON.stringify(m).toLowerCase().includes(q)) : all } };
  }
  if (url.pathname.startsWith("/api/claims/invite/")) {
    return { status: 404, body: { error: "Invite links don't work in this demo." } };
  }
  return r[path] ?? { status: 404, body: { error: "Not found." } };
}
