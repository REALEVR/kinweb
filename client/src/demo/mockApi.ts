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

interface Found { id: string; displayName: string }
const responses = snapshot.responses as unknown as Record<AccountKey, Record<string, Recorded> & {
  __searchable: Found[];
  /** The answers that differ once this account has the extended tree. */
  __pass?: Record<string, Recorded> & { __searchable: Found[] };
}>;
const accounts = snapshot.accounts as Record<string, { email: string; user: unknown }>;

/** Matches the seed's invented contact for David. */
const INVENTED_CONTACT = {
  phone: "+256700000000", email: "david.emergency@example.com",
  note: "If I don't answer, ask for Ruth. Allergic to penicillin.",
};
const opened = new Map<string, string>();
const passes = new Map<string, string>();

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

  // Two things work here so that they can be seen whole: opening an emergency
  // contact, and paying for the extended tree, without any money. Both are
  // forgotten when the page is reloaded.
  const emergency = url.pathname.match(/^\/api\/people\/([^/]+)\/emergency(\/open)?$/);
  if (emergency) {
    const [, id, open] = emergency;
    const recorded = r[`/api/people/${id}/emergency`]?.body as { role?: string } | undefined;
    if (recorded?.role === "relative") {
      if (method === "POST" && open) opened.set(`${key}:${id}`, new Date(Date.now() + 72 * 3_600_000).toISOString());
      const until = opened.get(`${key}:${id}`);
      if (method === "GET" || open) return { status: 200, body: { ...recorded, access: until ? { ...INVENTED_CONTACT, until } : null } };
    }
  }
  const pass = r["/api/tree-pass"]?.body as object | undefined;
  if (pass && method === "POST" && url.pathname === "/api/tree-pass/checkout") {
    passes.set(key, new Date(Date.now() + 365 * 86_400_000).toISOString());
    return { status: 201, body: { ref: "demo" } };
  }
  const until = passes.get(key);
  if (until && url.pathname === "/api/tree-pass/payments/demo/check") {
    return { status: 200, body: { status: "PAID", ref: "demo", until } };
  }
  if (pass && url.pathname === "/api/tree-pass") {
    return { status: 200, body: { ...pass, paymentsOn: true, until: until ?? null, canRenew: false } };
  }
  if (method !== "GET") return { status: 403, body: { error: DEMO_NOTE } };

  if (url.pathname === "/api/people/search") {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const results = q.length < 2 ? [] : ((until && r.__pass?.__searchable) || r.__searchable).filter((p) => p.displayName.toLowerCase().includes(q));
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
  return (until ? r.__pass?.[path] : undefined) ?? r[path] ?? { status: 404, body: { error: "Not found." } };
}
