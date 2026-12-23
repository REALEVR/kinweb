import React, { useEffect, useMemo, useState } from "react";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select, ToggleGroup, ToggleGroupItem, toast } from "./ui";
import { PersonFields, draftToInput, emptyDraft, type PersonDraft } from "./PersonFields";
import { firstName, lifespan, type Graph } from "../lib/familyGraph";
import { useAddRelative } from "../lib/useTree";
import type { Person, Relation } from "../lib/types";
import styles from "./AddRelativeDialog.module.css";

const LABELS: Record<Relation, string> = { PARENT: "Parent", CHILD: "Child", SPOUSE: "Partner", SIBLING: "Sibling" };

type Props = {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  anchor: Person;
  persons: Person[];
  graph: Graph;
  onAdded: (id: string) => void;
  className?: string;
};

export const AddRelativeDialog: React.FC<Props> = ({ open, onOpenChange, anchor, persons, graph: g, onAdded, className }) => {
  const [relation, setRelation] = useState<Relation>("PARENT");
  const [mode, setMode] = useState<"new" | "link">("new");
  const [draft, setDraft] = useState<PersonDraft>(emptyDraft());
  const [existingId, setExistingId] = useState<string>("");
  const [coParents, setCoParents] = useState<string[]>([]);
  const [partnerOf, setPartnerOf] = useState(true);
  const [shareParents, setShareParents] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const add = useAddRelative();
  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const nm = (id: string) => byId.get(id)?.name ?? "Someone";
  const spouses = g.spouses(anchor.id);
  const parents = g.parents(anchor.id);
  const others = persons.filter((p) => p.id !== anchor.id).sort((a, b) => a.name.localeCompare(b.name));
  const dup = mode === "new" && draft.name.trim().length > 1
    ? others.find((p) => p.name.toLowerCase() === draft.name.trim().toLowerCase())
    : undefined;

  useEffect(() => {
    if (!open) return;
    setRelation("PARENT"); setMode("new"); setDraft(emptyDraft()); setExistingId(""); setError(null);
    setCoParents(g.spouses(anchor.id)); setPartnerOf(true); setShareParents(true);
  }, [open, anchor.id, g]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let newPerson;
    if (mode === "new") {
      const v = draftToInput(draft);
      if (typeof v === "string") return setError(v);
      newPerson = v;
    } else if (!existingId) return setError("Choose someone from your tree.");
    const partnerTarget = relation === "PARENT" && parents.length === 1 && partnerOf ? parents[0] : undefined;
    add.mutate(
      {
        anchorId: anchor.id,
        relation,
        newPerson,
        existingId: mode === "link" ? existingId : undefined,
        coParentIds: relation === "CHILD" ? coParents : undefined,
        partnerOfId: partnerTarget,
        shareParents: relation === "SIBLING" ? shareParents : undefined,
      },
      {
        onSuccess: ({ personId }) => {
          const name = mode === "new" ? newPerson!.name : nm(existingId);
          toast.success(`${name} added as ${firstName(anchor.name)}'s ${LABELS[relation].toLowerCase()}`);
          onOpenChange(false);
          onAdded(personId);
        },
        onError: (err) => setError(err.message),
      }
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${styles.content} ${className ?? ""}`}>
        <form onSubmit={submit} className={styles.form}>
          <DialogHeader>
            <DialogTitle>Add a relative of {anchor.name}</DialogTitle>
            <DialogDescription>They are {firstName(anchor.name)}'s:</DialogDescription>
          </DialogHeader>
          <ToggleGroup value={relation} onValueChange={(v) => v && setRelation(v as Relation)} aria-label="Relationship">
            {(Object.keys(LABELS) as Relation[]).map((r) => (
              <ToggleGroupItem key={r} value={r}>{LABELS[r]}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup value={mode} onValueChange={(v) => v && setMode(v as "new" | "link")} aria-label="Who" size="sm">
            <ToggleGroupItem value="new">Someone new</ToggleGroupItem>
            <ToggleGroupItem value="link" disabled={!others.length}>Someone already here</ToggleGroupItem>
          </ToggleGroup>

          {mode === "new" ? (
            <>
              <PersonFields value={draft} onChange={setDraft} autoFocus />
              {dup && (
                <div className={styles.warn}>
                  <span>{dup.name} is already in your tree{lifespan(dup) ? ` (${lifespan(dup)})` : ""}. Is this the same person?</span>
                  <Button size="sm" variant="outline" onClick={() => { setMode("link"); setExistingId(dup.id); }}>Link them instead</Button>
                </div>
              )}
            </>
          ) : (
            <Select value={existingId} onChange={(e) => setExistingId(e.target.value)} aria-label="Choose a person">
              <option value="" disabled>Choose a person</option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{lifespan(p) ? ` · ${lifespan(p)}` : ""}</option>
              ))}
            </Select>
          )}

          {relation === "CHILD" && spouses.map((s) => (
            <label key={s} className={styles.check}>
              <Checkbox checked={coParents.includes(s)} onChange={(e) => setCoParents(e.target.checked ? [...coParents, s] : coParents.filter((x) => x !== s))} />
              Also {nm(s)}'s child
            </label>
          ))}
          {relation === "SIBLING" && parents.length > 0 && (
            <label className={styles.check}>
              <Checkbox checked={shareParents} onChange={(e) => setShareParents(e.target.checked)} />
              Same parents as {firstName(anchor.name)} ({parents.map(nm).join(" and ")})
            </label>
          )}
          {relation === "PARENT" && parents.length === 1 && (
            <label className={styles.check}>
              <Checkbox checked={partnerOf} onChange={(e) => setPartnerOf(e.target.checked)} />
              Partner of {nm(parents[0])}
            </label>
          )}
          {error && <p className={styles.error}>{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={add.isPending}>{add.isPending ? "Adding…" : "Add to the tree"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
