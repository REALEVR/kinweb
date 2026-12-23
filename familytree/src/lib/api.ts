// Every call to Supabase goes through here. Functions throw an Error whose message
// is fit to show.
import { createClient, type Session } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";
import type { MyInvite, OwnerStats, Person, PersonInput, Relationship, RelativeInput, RemoveInput, TreeData } from "./types";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
});

function friendly(error: { message?: string } | null | undefined): string {
  const m = error?.message || String(error);
  if (/persons_one_self/.test(m)) return "Your own profile already exists.";
  if (/persons_death_after_birth/.test(m)) return "The year of death is before the birth year.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "FamilyTree can't be reached just now. Check your connection and try again.";
  if (/rate limit|too many/i.test(m)) return "Too many tries. Please wait a few minutes and try again.";
  if (/JWT|not authenticated|permission denied/i.test(m)) return "Your session has ended. Please sign in again.";
  return m;
}

async function run<T>(p: PromiseLike<{ data: T; error: { message?: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(friendly(error));
  return data;
}

type PersonRow = {
  id: string; name: string; birth_year: number | null; birth_approx: boolean; deceased: boolean;
  death_year: number | null; death_approx: boolean; clan: string | null; place: string | null;
  notes: string | null; death_notes: string | null; is_self: boolean; created_at: string; updated_at: string;
};
type RelRow = { id: string; type: Relationship["type"]; person_a_id: string; person_b_id: string; created_at: string };

const toPerson = (r: PersonRow): Person => ({
  id: r.id, name: r.name, birthYear: r.birth_year, birthApprox: r.birth_approx, deceased: r.deceased,
  deathYear: r.death_year, deathApprox: r.death_approx, clan: r.clan, place: r.place, notes: r.notes,
  deathNotes: r.death_notes, isSelf: r.is_self, createdAt: r.created_at, updatedAt: r.updated_at,
});
const toRel = (r: RelRow): Relationship => ({
  id: r.id, type: r.type, personAId: r.person_a_id, personBId: r.person_b_id, createdAt: r.created_at,
});
const toRow = (p: PersonInput) => ({
  name: p.name, birth_year: p.birthYear, birth_approx: p.birthApprox, deceased: p.deceased,
  death_year: p.deceased ? p.deathYear : null, death_approx: p.deceased && p.deathApprox,
  clan: p.clan, place: p.place, notes: p.notes, death_notes: p.deceased ? p.deathNotes : null,
});

// ---- Sign-in (Google only)
const home = () => location.origin + location.pathname;
export const getSession = async (): Promise<Session | null> => (await sb.auth.getSession()).data.session;
async function check(p: PromiseLike<{ error: { message?: string } | null }>) {
  const { error } = await p;
  if (error) throw new Error(friendly(error));
}
export const signInGoogle = () => check(sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: home() } }));
export const signOut = () => check(sb.auth.signOut());

// ---- The tree
let claimed = false;
export async function getTree(): Promise<TreeData & { movedIn: number }> {
  let movedIn = 0;
  if (!claimed) {
    // A tree made on the old Floot app moves in the first time its owner signs in here.
    movedIn = (await run(sb.rpc("claim_legacy_tree"))) as number;
    claimed = true;
  }
  const [persons, rels, stats] = await Promise.all([
    run(sb.from("persons").select("*").order("created_at")),
    run(sb.from("relationships").select("id, type, person_a_id, person_b_id, created_at")),
    run(sb.rpc("owner_stats")),
  ]);
  return {
    persons: (persons as PersonRow[]).map(toPerson),
    relationships: (rels as RelRow[]).map(toRel),
    signupCount: (stats as OwnerStats | null)?.signups ?? null,
    movedIn,
  };
}

export async function savePerson(input: PersonInput & { id?: string; isSelf?: boolean }): Promise<{ person: Person }> {
  const { id, isSelf, ...fields } = input;
  const row = toRow(fields);
  if (id) {
    const data = await run(sb.from("persons").update(row).eq("id", id).select().maybeSingle());
    if (!data) throw new Error("That person is not in your tree.");
    return { person: toPerson(data as PersonRow) };
  }
  const data = await run(sb.from("persons").insert({ ...row, is_self: !!isSelf }).select().single());
  return { person: toPerson(data as PersonRow) };
}

export async function addRelative(i: RelativeInput): Promise<{ personId: string }> {
  const personId = await run(
    sb.rpc("add_relative", {
      p_anchor: i.anchorId,
      p_relation: i.relation,
      p_existing: i.existingId ?? null,
      p_new: i.newPerson ? toRow(i.newPerson) : null,
      p_co_parents: i.coParentIds ?? null,
      p_partner_of: i.partnerOfId ?? null,
      p_share_parents: i.shareParents ?? null,
    })
  );
  return { personId: personId as string };
}

export async function remove(i: RemoveInput): Promise<{ ok: true }> {
  if (i.kind === "everything") {
    await run(sb.rpc("delete_my_tree", { p_confirm: i.confirm }));
  } else if (i.kind === "person") {
    const rows = await run(sb.from("persons").delete().eq("id", i.id).select("id"));
    if (!(rows as unknown[]).length) throw new Error("Your own profile can't be removed on its own. Delete the whole tree instead.");
  } else {
    await run(sb.from("relationships").delete().eq("id", i.id));
  }
  return { ok: true };
}

// ---- Invites and feedback
export async function myInvite(): Promise<MyInvite> {
  const r = (await run(sb.rpc("my_invite"))) as { code: string; joined: number; owner: OwnerStats | null };
  return { code: r.code, joinedCount: Number(r.joined ?? 0), owner: r.owner };
}
export async function inviteLookup(code: string): Promise<{ inviterFirstName: string | null }> {
  return { inviterFirstName: ((await run(sb.rpc("invite_lookup", { p_code: code }))) as string | null) || null };
}
export const claimInvite = async (code: string) => (await run(sb.rpc("claim_invite", { p_code: code }))) as boolean;
export const sendFeedback = async (i: { message: string }) => {
  await run(sb.rpc("send_feedback", { p_message: i.message }));
  return { ok: true as const };
};
