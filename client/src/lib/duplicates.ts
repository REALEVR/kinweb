import type { MergeSuggestionView } from "./api";

/** Plain-language reasons the two profiles look alike. */
export function matchReasons(s: MergeSuggestionView): string[] {
  const a = s.a.person;
  const b = s.b.person;
  const words = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean).sort().join(" ");
  const out: string[] = [];
  if (a.displayName === b.displayName) out.push("Same name");
  else if (words(a.displayName) === words(b.displayName)) out.push("Same name, in a different order");
  else out.push("Similar name");
  if (a.birthYear && b.birthYear) out.push(a.birthYear === b.birthYear ? `both born ${a.birthYear}` : `born ${a.birthYear} and ${b.birthYear}`);
  if (a.deathYear && b.deathYear && a.deathYear === b.deathYear) out.push(`both died ${a.deathYear}`);
  if (s.sharedRelatives > 0) out.push(s.sharedRelatives === 1 ? "a relative in common" : `${s.sharedRelatives} relatives in common`);
  return out;
}

/**
 * The profile whose name and years are kept where the two disagree. Mirrors
 * the server's chooseSurvivor: the claimed one, else the one with more
 * relationships. Null on a tie (the server then keeps the older one).
 */
export function likelySurvivor(s: MergeSuggestionView): string | null {
  if (s.a.claimed !== s.b.claimed) return (s.a.claimed ? s.a : s.b).person.displayName;
  if (s.a.relatives.length !== s.b.relatives.length) {
    return (s.a.relatives.length > s.b.relatives.length ? s.a : s.b).person.displayName;
  }
  return null;
}

/** Where the approvals stand, from this user's point of view. */
export function approvalText(s: MergeSuggestionView): string | null {
  if (!s.approvedByMe) return null;
  const waiting = (["A", "B"] as const).filter((k) => !s.covered.includes(k));
  if (!waiting.length) return null;
  const side = waiting[0] === "A" ? s.a : s.b;
  return side.claimed
    ? `You said they're the same person. Waiting for ${side.person.displayName} to agree.`
    : `You said they're the same person. Waiting for someone in ${side.person.displayName}'s family to agree.`;
}
