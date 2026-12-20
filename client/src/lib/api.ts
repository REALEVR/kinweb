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
    throw new ApiError("Can't reach Kinweb right now. Check your connection and try again.", 0);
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
  deceasedNotes?: string | null;
  photoUrl?: string | null;
  verified?: boolean;
  claimed?: boolean;
}

export interface WebEdge { a: string; b: string; type: string; confirmed: boolean }

export interface ProfileResponse {
  person: PersonView;
  mine: boolean;
  canAddRelative: boolean;
  canEdit: boolean;
  privacyTier?: string;
  effectiveTier?: string;
}

export function lifespan(p: PersonView): string | null {
  if (p.visibility !== "FULL") return null;
  if (!p.birthYear && !p.deathYear) return null;
  if (p.deathYear) return `${p.birthYear ?? "?"} – ${p.deathYear}`;
  return `b. ${p.birthYear}`;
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
