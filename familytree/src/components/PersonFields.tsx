import React from "react";
import { Checkbox, Input, Textarea } from "./ui";
import type { Person, PersonInput } from "../lib/types";
import styles from "./PersonFields.module.css";

export type PersonDraft = {
  name: string; birthYear: string; birthApprox: boolean; deceased: boolean; deathYear: string;
  deathApprox: boolean; clan: string; place: string; notes: string; deathNotes: string;
};

export const emptyDraft = (name = ""): PersonDraft => ({
  name, birthYear: "", birthApprox: false, deceased: false, deathYear: "", deathApprox: false,
  clan: "", place: "", notes: "", deathNotes: "",
});

export const draftFromPerson = (p: Person): PersonDraft => ({
  name: p.name, birthYear: p.birthYear ? String(p.birthYear) : "", birthApprox: p.birthApprox,
  deceased: p.deceased, deathYear: p.deathYear ? String(p.deathYear) : "", deathApprox: p.deathApprox,
  clan: p.clan ?? "", place: p.place ?? "", notes: p.notes ?? "", deathNotes: p.deathNotes ?? "",
});

const year = (s: string) => { const n = parseInt(s, 10); return Number.isFinite(n) ? n : null; };
const text = (s: string) => s.trim() || null;
const THIS_YEAR = new Date().getFullYear();

/** Turns the form into what the server takes, or returns a message saying what to fix. */
export function draftToInput(d: PersonDraft): PersonInput | string {
  if (!d.name.trim()) return "A name is needed.";
  const b = year(d.birthYear), dy = d.deceased ? year(d.deathYear) : null;
  if (b !== null && (b < 1000 || b > THIS_YEAR)) return "The birth year doesn't look right.";
  if (dy !== null && (dy < 1000 || dy > THIS_YEAR)) return "The year of death doesn't look right.";
  if (b !== null && dy !== null && dy < b) return "The year of death is before the birth year.";
  return {
    name: d.name.trim(), birthYear: b, birthApprox: d.birthApprox, deceased: d.deceased, deathYear: dy,
    deathApprox: d.deceased && d.deathApprox, clan: text(d.clan), place: text(d.place), notes: text(d.notes),
    deathNotes: d.deceased ? text(d.deathNotes) : null,
  };
}

export const PersonFields: React.FC<{
  value: PersonDraft;
  onChange: (d: PersonDraft) => void;
  autoFocus?: boolean;
  className?: string;
}> = ({ value: d, onChange, autoFocus, className }) => {
  const set = <K extends keyof PersonDraft>(k: K, v: PersonDraft[K]) => onChange({ ...d, [k]: v });
  return (
    <div className={`${styles.fields} ${className ?? ""}`}>
      <label className={styles.label}>
        Full name
        <Input value={d.name} maxLength={120} autoFocus={autoFocus} onChange={(e) => set("name", e.target.value)} />
      </label>
      <div className={styles.row}>
        <label className={styles.label}>
          Birth year
          <Input inputMode="numeric" value={d.birthYear} maxLength={4} onChange={(e) => set("birthYear", e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className={styles.check}>
          <Checkbox checked={d.birthApprox} onChange={(e) => set("birthApprox", e.target.checked)} /> Year is approximate
        </label>
      </div>
      <label className={styles.check}>
        <Checkbox checked={d.deceased} onChange={(e) => set("deceased", e.target.checked)} /> Has passed away
      </label>
      {d.deceased && (
        <div className={styles.row}>
          <label className={styles.label}>
            Year of death
            <Input inputMode="numeric" value={d.deathYear} maxLength={4} onChange={(e) => set("deathYear", e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className={styles.check}>
            <Checkbox checked={d.deathApprox} onChange={(e) => set("deathApprox", e.target.checked)} /> Year is approximate
          </label>
        </div>
      )}
      <div className={styles.row}>
        <label className={styles.label}>
          Clan or lineage
          <Input value={d.clan} maxLength={120} onChange={(e) => set("clan", e.target.value)} />
        </label>
        <label className={styles.label}>
          Home place
          <Input value={d.place} maxLength={120} onChange={(e) => set("place", e.target.value)} />
        </label>
      </div>
      <label className={styles.label}>
        Notes
        <Textarea rows={2} value={d.notes} maxLength={2000} onChange={(e) => set("notes", e.target.value)} />
      </label>
      {d.deceased && (
        <label className={styles.label}>
          About their passing <span className={styles.hint}>optional, in your own words</span>
          <Textarea rows={2} value={d.deathNotes} maxLength={2000} onChange={(e) => set("deathNotes", e.target.value)} />
        </label>
      )}
    </div>
  );
};
