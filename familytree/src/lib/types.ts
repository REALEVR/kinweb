export type RelationshipType = "PARENT" | "SIBLING" | "SPOUSE";

export type Person = {
  id: string;
  name: string;
  birthYear: number | null;
  birthApprox: boolean;
  deceased: boolean;
  deathYear: number | null;
  deathApprox: boolean;
  clan: string | null;
  place: string | null;
  notes: string | null;
  deathNotes: string | null;
  isSelf: boolean;
  createdAt: string;
  updatedAt: string;
};

/** PARENT: personA is the parent of personB. */
export type Relationship = { id: string; type: RelationshipType; personAId: string; personBId: string; createdAt: string };

/** What a person form sends. */
export type PersonInput = {
  name: string;
  birthYear: number | null;
  birthApprox: boolean;
  deceased: boolean;
  deathYear: number | null;
  deathApprox: boolean;
  clan: string | null;
  place: string | null;
  notes: string | null;
  deathNotes: string | null;
};

export const RELATIONS = ["PARENT", "CHILD", "SPOUSE", "SIBLING"] as const;
export type Relation = (typeof RELATIONS)[number];

export type RelativeInput = {
  anchorId: string;
  relation: Relation;
  existingId?: string;
  newPerson?: PersonInput;
  coParentIds?: string[];
  partnerOfId?: string;
  shareParents?: boolean;
};

export type RemoveInput =
  | { kind: "person"; id: string }
  | { kind: "relationship"; id: string }
  | { kind: "everything"; confirm: "DELETE" };

export type OwnerStats = { signups: number; referrals: number; feedback: number };
export type TreeData = { persons: Person[]; relationships: Relationship[]; signupCount: number | null };
export type MyInvite = { code: string; joinedCount: number; owner: OwnerStats | null };
