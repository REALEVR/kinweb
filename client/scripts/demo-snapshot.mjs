// Records what the API answers for each sample account, so the demo build can
// run in a browser with no server. Run against a freshly seeded local API:
//
//   npx prisma migrate reset --force -w server   (or: npm run seed -w server)
//   npm run dev                                  (API on :4000)
//   node client/scripts/demo-snapshot.mjs
//
// It only ever reads, so the snapshot is the seed's invented families exactly
// as each account is allowed to see them, privacy rules included.
import { writeFileSync } from "node:fs";

const API = process.env.API ?? "http://localhost:4000";
const OUT = new URL("../src/demo/snapshot.json", import.meta.url);
// Signed-out visitors last, so they're asked about every profile the
// accounts reached (and see only what the privacy rules allow).
const ACCOUNTS = {
  amina: "amina@example.com",
  david: "david@example.com",
  moderator: "moderator@example.com",
  anon: null,
};

async function call(path, token, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const snapshot = { accounts: {}, responses: {} };
const allIds = new Set();
const words = new Set();

for (const [key, email] of Object.entries(ACCOUNTS)) {
  let token = null;
  if (email) {
    const login = await call("/api/auth/login", null, { method: "POST", body: JSON.stringify({ email, password: "password123" }) });
    if (login.status !== 200) throw new Error(`Can't sign in as ${email}: ${JSON.stringify(login.body)}`);
    token = login.body.token;
    snapshot.accounts[key] = { email, user: login.body.user };
  }
  const r = (snapshot.responses[key] = {});
  const get = async (path) => (r[path] = await call(path, token));

  await get("/api/auth/me");
  if (token) {
    for (const p of ["/api/people/mine", "/api/me/pending", "/api/merges"]) await get(p);
    const mod = await get("/api/moderation/summary");
    if (mod.status === 200) {
      for (const s of ["PENDING", "HONOURED", "REJECTED"]) await get(`/api/moderation/removals?status=${s}`);
      await get("/api/moderation/merges?q=");
      await get("/api/moderation/log");
    }
  }

  // Walk the family outward from what this account can see.
  const queue = [];
  const mine = r["/api/people/mine"]?.body;
  for (const p of mine?.people ?? mine?.profiles ?? []) queue.push(p.id ?? p.person?.id);
  if (mine?.person?.id) queue.push(mine.person.id);
  for (const id of allIds) queue.push(id);
  const seen = new Set();
  while (queue.length) {
    const id = queue.shift();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    allIds.add(id);
    await get(`/api/people/${id}`);
    const web = await get(`/api/people/${id}/web`);
    await get(`/api/people/${id}/relationships`);
    await get(`/api/people/${id}/emergency`);
    for (const n of web.body?.nodes ?? []) {
      queue.push(n.id);
      for (const w of String(n.displayName ?? "").toLowerCase().split(/\s+/)) if (w.length >= 2) words.add(w);
    }
  }
  snapshot.responses[key].__ids = [...seen];
}

// Search: the demo answers any query by filtering the union of these results,
// which is what the server does too (a case-insensitive "contains").
for (const key of Object.keys(ACCOUNTS)) {
  const token = key === "anon" ? null : (await call("/api/auth/login", null, {
    method: "POST", body: JSON.stringify({ email: ACCOUNTS[key], password: "password123" }),
  })).body.token;
  const found = new Map();
  for (const w of words) {
    const { body } = await call(`/api/people/search?q=${encodeURIComponent(w)}`, token);
    for (const p of body.results ?? []) found.set(p.id, p);
  }
  snapshot.responses[key].__searchable = [...found.values()];
  delete snapshot.responses[key].__ids;
}

writeFileSync(OUT, JSON.stringify(snapshot));
const size = Object.values(snapshot.responses).reduce((n, r) => n + Object.keys(r).length, 0);
console.log(`Wrote ${size} responses for ${Object.keys(ACCOUNTS).length} accounts to ${OUT.pathname}`);
