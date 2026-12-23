/** Types and display helpers for the moderation console. */

export interface ModerationSummary {
  pending: number;
  pendingErase: number;
  oldestPending: string | null;
  mergesLast30Days: number;
}

interface Brief { id: string; displayName: string; birthYear: number | null; deathYear: number | null; claimed: boolean }

export interface RemovalRequest {
  id: string;
  kind: "LOCKDOWN" | "ERASE";
  status: "PENDING" | "HONOURED" | "REJECTED";
  reason: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  contact: string | null;
  requester: string | null;
  person: Brief & { relatives: number; erased: boolean };
  previousTier: string | null;
  otherRequests: number;
  signals: string[];
  ownFamily: boolean;
}

export interface MergeRow {
  id: string;
  status: "ACCEPTED" | "REVERSED";
  resolvedAt: string | null;
  resolvedBy: string | null;
  via: string;
  approvals: number;
  survivor: Brief;
  merged: Brief;
  undoBlocked: string | null;
  ownFamily: boolean;
}

export interface LoggedAction {
  id: string;
  action: string;
  targetId: string;
  note: string | null;
  moderator: string;
  createdAt: string;
}

export const ACTION_LABEL: Record<string, string> = {
  HONOUR_LOCKDOWN: "Kept a profile hidden",
  HONOUR_ERASE: "Deleted a profile's details",
  REJECT_REMOVAL: "Rejected a removal request",
  UNDO_MERGE: "Undid a merge",
};

export const TIER_LABEL: Record<string, string> = {
  PUBLIC: "public",
  FAMILY_ONLY: "family-only",
};

/** "b. 1938", "1938 – 2015", "? – 1998" or "no dates". */
export function lifeText(p: { birthYear: number | null; deathYear: number | null }): string {
  if (p.deathYear) return `${p.birthYear ?? "?"} – ${p.deathYear}`;
  if (p.birthYear) return `b. ${p.birthYear}`;
  return "no dates";
}

/** How long ago, in the units a queue needs: "today", "3 days ago". */
export function ageText(iso: string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (days < 60) return `${weeks} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}
