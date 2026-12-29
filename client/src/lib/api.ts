const BASE = import.meta.env.VITE_API_BASE_URL ?? "";

let token: string | null = null;
try { token = localStorage.getItem("kinweb.token"); } catch { /* private mode */ }

export function setToken(t: string | null) {
  token = t;
  try { t ? localStorage.setItem("kinweb.token", t) : localStorage.removeItem("kinweb.token"); }
  catch { /* ignore */ }
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown> = {}) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (import.meta.env.VITE_DEMO) {
    // The demo build has no server: answer from the recorded sample families.
    const { demoFetch } = await import("../demo/mockApi");
    const { status, body } = await demoFetch(path, init, token);
    if (status >= 400) {
      const b = body as Record<string, unknown>;
      throw new ApiError((b.error as string | undefined) ?? "Something went wrong. Please try again.", status, b);
    }
    return body as T;
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    // fetch only rejects when the request never completed. "Failed to fetch"
    // means nothing to a person, so say what it means.
    throw new ApiError("Can't reach My Family Tree right now. Check your connection and try again.", 0);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError((body.error as string | undefined) ?? "Something went wrong. Please try again.", res.status, body);
  }
  return body as T;
}

/** What the server shows in place of a living, family-only person's name. */
export const PRIVATE_NAME = "Private relative";

export interface PersonView {
  id: string;
  visibility: "FULL" | "LIMITED" | "LOCKED";
  displayName: string;
  birthYear?: number | null;
  deathYear?: number | null;
  bio?: string | null;
  occupation?: string | null;
  residence?: string | null;
  deceasedNotes?: string | null;
  photoUrl?: string | null;
  verified?: boolean;
  claimed?: boolean;
}

export interface WebEdge { id?: string; a: string; b: string; type: string; confirmed: boolean }

/** A relationship's confirmation status, and what the viewer may do about it. */
export interface RelationshipStatus {
  id: string;
  type: string;
  a: string;
  b: string;
  confirmed: boolean;
  have: number;
  need: number;
  /** People at the ends whose own confirmation is still missing. */
  awaiting: PersonView[];
  confirmedByMe: boolean;
  canConfirm: boolean;
  canWithdraw: boolean;
  canRemove: boolean;
}

/** One of a person's own relationships: how `other` relates to them. */
export interface PersonRelationship extends RelationshipStatus {
  relation: "PARENT" | "CHILD" | "SPOUSE" | "SIBLING";
  other: PersonView;
}

export interface PendingConfirmation extends RelationshipStatus {
  personA: PersonView;
  personB: PersonView;
  addedByMe: boolean;
}

/** "Sarah is Amina's parent", "David and Ruth are partners". */
export function describeRelationship(r: { type: string; personA: PersonView; personB: PersonView }): string {
  const a = r.personA.displayName;
  const b = r.personB.displayName;
  if (r.type === "PARENT") return `${a} is ${b}'s parent`;
  if (r.type === "SPOUSE") return `${a} and ${b} are partners`;
  return `${a} and ${b} are siblings`;
}

/** Plain-language status for a relationship that isn't confirmed yet. */
export function waitingText(r: RelationshipStatus): string {
  if (r.confirmed) return "Confirmed";
  const names = r.awaiting.filter((p) => p.visibility === "FULL").map((p) => firstName(p.displayName));
  if (names.length) return `Waiting for ${names.join(" and ")} to confirm`;
  if (r.awaiting.length) return "Waiting for the person themselves to confirm";
  const more = Math.max(r.need - r.have, 1);
  return `Needs ${more} more ${more === 1 ? "relative" : "relatives"} to confirm`;
}

/** Only same-site paths, so a crafted ?next= can't send people elsewhere. */
export function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next;
}

export interface ProfileResponse {
  person: PersonView;
  mine: boolean;
  canAddRelative: boolean;
  canEdit: boolean;
  canInvite: boolean;
  privacyTier?: string;
  effectiveTier?: string;
  /** Yours only: whether you agreed to be seen by distant relatives. */
  extendedVisible?: boolean;
  /** A distant relative the paid extended tree would show. */
  inExtendedTree?: boolean;
}

/** One profile in a possible-duplicate pair, as the viewer may see it. */
export interface MergeSideView {
  person: PersonView;
  claimed: boolean;
  relatives: { relation: string; id: string; displayName: string }[];
}

export type MergeSideKey = "A" | "B";

export interface MergeSuggestionView {
  id: string;
  score: number;
  sharedRelatives: number;
  a: MergeSideView;
  b: MergeSideView;
  /** The profiles this user may speak for. */
  mySides: MergeSideKey[];
  approvedByMe: boolean;
  /** The profiles someone has already said "same person" for. */
  covered: MergeSideKey[];
}

export function lifespan(p: PersonView): string | null {
  if (p.visibility !== "FULL") return null;
  if (!p.birthYear && !p.deathYear) return null;
  if (p.deathYear) return `${p.birthYear ?? "?"} – ${p.deathYear}`;
  return `b. ${p.birthYear}`;
}

/**
 * "About 34". Only years are recorded, so it can be out by one, and it's never
 * worked out for someone whose year of birth we don't have.
 */
export function age(p: PersonView, thisYear = new Date().getFullYear()): string | null {
  if (p.visibility !== "FULL" || !p.birthYear) return null;
  if (p.deathYear) return `Lived about ${p.deathYear - p.birthYear} years`;
  return thisYear - p.birthYear < 1 ? "Under 1" : `About ${thisYear - p.birthYear}`;
}

export interface EmergencyContact { phone: string | null; email: string | null; note: string | null }

export type EmergencyState =
  | { role: "none" }
  | { role: "owner-blocked" }
  | { role: "owner"; hours: number; contact: EmergencyContact | null; seenBy: { id: string; name: string; reason: string; at: string }[] }
  | { role: "relative"; hours: number; access: (EmergencyContact & { until: string }) | null };

/** The paid extended tree: what it costs, what it would open, and until when it's open. */
export interface TreePass {
  price: { amount: number; currency: string; days: number };
  paymentsOn: boolean;
  until: string | null;
  canRenew: boolean;
  opens: { older: number; living: number };
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

export function firstName(name: string): string {
  return name.split(/\s+/)[0] ?? name;
}

export function isPrivate(p: PersonView): boolean {
  return p.visibility === "LIMITED" && p.displayName === PRIVATE_NAME;
}
