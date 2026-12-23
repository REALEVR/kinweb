import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "./lib/useAuth";
import { useRemove, useSavePerson, useTree } from "./lib/useTree";
import { buildGraph, firstName, initials, lifespan, relationsOf, type Graph } from "./lib/familyGraph";
import { FamilyCanvas } from "./components/FamilyCanvas";
import { AddRelativeDialog } from "./components/AddRelativeDialog";
import { PersonFields, draftFromPerson, draftToInput, emptyDraft, type PersonDraft } from "./components/PersonFields";
import { GoogleButton } from "./components/GoogleButton";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Spinner, ToggleGroup, ToggleGroupItem, toast } from "./components/ui";
import { InviteDialog } from "./components/InviteDialog";
import { FeedbackDialog } from "./components/FeedbackDialog";
import { readInviteCode, useClaimInviteOnce, useInviteLookup } from "./lib/useInvite";
import type { Person, Relationship } from "./lib/types";
import styles from "./App.module.css";

const WORDMARK = "familytree-wordmark.png";

const WebArt = () => {
  const ns: [number, number, number?][] = [[230, 200, 1], [130, 90], [330, 90], [90, 300], [230, 330], [370, 300], [60, 170], [400, 180], [230, 60]];
  const es = [[0, 1], [0, 2], [1, 2], [0, 3], [0, 4], [0, 5], [1, 6], [2, 7], [1, 8], [2, 8], [4, 5], [3, 4]];
  return (
    <svg viewBox="0 0 460 400" className={styles.art} role="img" aria-label="A family drawn as a web of connected people">
      {es.map(([a, b], i) => <line key={i} x1={ns[a][0]} y1={ns[a][1]} x2={ns[b][0]} y2={ns[b][1]} className={styles.artLine} />)}
      {ns.map(([x, y, s], i) => <circle key={i} cx={x} cy={y} r={s ? 34 : 22} className={s ? styles.artSelf : styles.artNode} />)}
      <text x={230} y={207} textAnchor="middle" className={styles.artYou}>You</text>
    </svg>
  );
};

function Welcome() {
  const [code] = useState(() => readInviteCode());
  const lookup = useInviteLookup(code);
  const inviter = lookup.data?.inviterFirstName;
  return (
    <div className={styles.welcome}>
      <WebArt />
      <div className={styles.welcomeText}>
        <img src={WORDMARK} alt="FamilyTree, know your roots" className={styles.wordmarkBig} width={1856} height={600} />
        {inviter && <p className={styles.invited}>{inviter} invited you to start your family tree.</p>}
        <h1 className={styles.h1}>Your family web, one true connection at a time</h1>
        <p className={styles.lead}>Add yourself, then your parents, children, partner and siblings. Keep their names, clans, home places and stories in one tree you can show your children anytime.</p>
        <GoogleButton className={styles.google} />
        <p className={styles.note}>Free to use. Your tree is private to you: nobody else can see it.</p>
      </div>
    </div>
  );
}

function CreateSelf({ defaultName }: { defaultName: string }) {
  const [draft, setDraft] = useState<PersonDraft>(emptyDraft(defaultName));
  const [error, setError] = useState<string | null>(null);
  const save = useSavePerson();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = draftToInput(draft);
    if (typeof v === "string") return setError(v);
    save.mutate({ ...v, isSelf: true }, { onError: (err) => setError(err.message) });
  };
  return (
    <div className={styles.welcome}>
      <WebArt />
      <form className={styles.selfForm} onSubmit={submit}>
        <h1 className={styles.h1}>Start with you</h1>
        <p className={styles.lead}>You are the centre of your web. Add yourself first, then connect your relatives.</p>
        <PersonFields value={draft} onChange={setDraft} />
        {error && <p className={styles.error}>{error}</p>}
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Create my tree"}</Button>
      </form>
    </div>
  );
}

function PersonPanel({ person, persons, relationships, graph: g, onSelect, onAdd, onEdit, onRemove }: {
  person: Person; persons: Person[]; relationships: Relationship[]; graph: Graph;
  onSelect: (id: string) => void; onAdd: () => void; onEdit: () => void; onRemove: () => void;
}) {
  const remove = useRemove();
  const byId = new Map(persons.map((p) => [p.id, p]));
  const nm = (id: string) => byId.get(id)?.name ?? "Someone";
  const rel = relationsOf(person.id, g);
  const order: Record<string, number> = { P: 0, S: 1, B: 2, C: 3 };
  const close = rel.filter((r) => r.path.length === 1).sort((a, b) => order[a.path] - order[b.path] || nm(a.id).localeCompare(nm(b.id)));
  const wide = rel.filter((r) => r.path.length > 1);
  const self = persons.find((p) => p.isSelf);
  const yours = self && self.id !== person.id ? relationsOf(self.id, g).find((r) => r.id === person.id) : undefined;
  const edgeFor = (otherId: string, path: string) =>
    relationships.find((r) => {
      if (path === "P") return r.type === "PARENT" && r.personAId === otherId && r.personBId === person.id;
      if (path === "C") return r.type === "PARENT" && r.personAId === person.id && r.personBId === otherId;
      const t = path === "S" ? "SPOUSE" : "SIBLING";
      return r.type === t && ((r.personAId === person.id && r.personBId === otherId) || (r.personBId === person.id && r.personAId === otherId));
    });
  const age = !person.deceased && person.birthYear ? new Date().getFullYear() - person.birthYear : null;
  const facts: [string, string | null][] = [
    [person.deceased ? "Lived" : "Born", lifespan(person).replace(/^Born /, "") || null],
    ["Age", age !== null && age >= 0 ? String(age) : null],
    ["Clan", person.clan], ["Home place", person.place], ["Notes", person.notes],
    ["About their passing", person.deceased ? person.deathNotes : null],
  ];
  return (
    <div>
      <div className={styles.ph}>
        <div className={styles.avatar} aria-hidden="true">{initials(person.name)}</div>
        <div>
          <h2 className={styles.h2}>{person.name}{person.isSelf && <span className={styles.tag}>you</span>}</h2>
          <p className={styles.sub}>{yours ? `Your ${yours.label.toLowerCase()}` : lifespan(person) || "No dates yet"}</p>
        </div>
      </div>
      <dl className={styles.facts}>
        {facts.filter(([, v]) => v).map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}
      </dl>
      <div className={styles.acts}>
        <Button onClick={onAdd}>+ Add relative</Button>
        <Button variant="outline" onClick={onEdit}>Edit</Button>
        {!person.isSelf && <Button variant="ghost" onClick={onRemove}>Remove</Button>}
      </div>
      <h3 className={styles.h3}>Close family ({close.length})</h3>
      {close.length ? close.map((r) => {
        const e = edgeFor(r.id, r.path);
        return (
          <div key={r.id} className={styles.rl}>
            <button className={styles.go} onClick={() => onSelect(r.id)}>
              <span>{nm(r.id)}</span><small>{r.label}{byId.get(r.id)?.deceased ? " · passed away" : ""}</small>
            </button>
            {e && (
              <button className={styles.x} aria-label={`Unlink ${nm(r.id)}`} title="Unlink" disabled={remove.isPending}
                onClick={() => remove.mutate({ kind: "relationship", id: e.id }, {
                  onSuccess: () => toast(`Unlinked ${nm(r.id)} from ${firstName(person.name)}`),
                  onError: (err) => toast.error(err.message),
                })}>×</button>
            )}
          </div>
        );
      }) : <p className={styles.empty}>No close family yet. Add {firstName(person.name)}'s parents, children, partner or siblings.</p>}
      {wide.length > 0 && (
        <>
          <h3 className={styles.h3}>Wider family ({wide.length})</h3>
          {wide.map((r) => (
            <div key={r.id} className={styles.rl}>
              <button className={styles.go} onClick={() => onSelect(r.id)}><span>{nm(r.id)}</span><small>{r.label}</small></button>
            </div>
          ))}
        </>
      )}
      <p className={styles.note}>{persons.length} {persons.length === 1 ? "person" : "people"} in your tree. It is private to you.</p>
    </div>
  );
}

function TreeApp({ displayName }: { displayName: string }) {
  const { logout } = useAuth();
  const tree = useTree(true);
  const persons = tree.data?.persons ?? [];
  const relationships = tree.data?.relationships ?? [];
  const graph = useMemo(() => buildGraph(persons, relationships), [persons, relationships]);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<"tree" | "web">("tree");
  const [zoom, setZoom] = useState(1);
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<PersonDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [wipeText, setWipeText] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  useClaimInviteOnce();
  const stage = useRef<HTMLDivElement>(null);
  const save = useSavePerson();
  const remove = useRemove();
  const movedIn = tree.data?.movedIn ?? 0;
  useEffect(() => {
    if (movedIn > 0) toast.success("Your tree from the old FamilyTree is here.");
  }, [movedIn]);

  if (tree.isPending) return <div className={styles.center}><Spinner /></div>;
  if (tree.isError) return <div className={styles.center}><p className={styles.error}>{tree.error.message}</p><Button onClick={() => tree.refetch()}>Try again</Button></div>;
  if (!persons.length) return <CreateSelf defaultName={displayName} />;

  const self = persons.find((p) => p.isSelf);
  const sel = persons.find((p) => p.id === selected) ?? self ?? persons[0];
  const select = (id: string) => {
    setSelected(id);
    requestAnimationFrame(() => stage.current?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }));
  };
  const matches = q.trim() ? persons.filter((p) => [p.name, p.clan, p.place].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 10) : [];
  const fit = () => {
    const svg = stage.current?.querySelector("svg");
    if (!svg || !stage.current) return;
    const vb = svg.viewBox.baseVal;
    setZoom(Math.max(0.35, Math.min(1.4, (stage.current.clientWidth - 20) / vb.width, (stage.current.clientHeight - 70) / vb.height)));
  };
  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft) return;
    const v = draftToInput(editDraft);
    if (typeof v === "string") return setEditError(v);
    save.mutate({ ...v, id: sel.id }, { onSuccess: () => { setEditDraft(null); toast.success("Saved"); }, onError: (err) => setEditError(err.message) });
  };

  return (
    <div className={styles.app}>
      <header className={styles.top}>
        <div className={styles.brand}><img src={WORDMARK} alt="FamilyTree" className={styles.wordmark} width={1856} height={600} /></div>
        <div className={styles.search}>
          <Input type="search" placeholder="Find a relative" aria-label="Find a relative" value={q} onChange={(e) => setQ(e.target.value)} />
          {q.trim() && (
            <div className={styles.results}>
              {matches.length ? matches.map((p) => (
                <button key={p.id} onClick={() => { setQ(""); select(p.id); }}>{p.name}<small>{lifespan(p) || p.clan || ""}</small></button>
              )) : <p className={styles.empty}>No one by that name yet.</p>}
            </div>
          )}
        </div>
        <ToggleGroup size="sm" value={view} onValueChange={(v) => v && setView(v as "tree" | "web")} aria-label="View">
          <ToggleGroupItem value="tree">Tree</ToggleGroupItem>
          <ToggleGroupItem value="web">Web</ToggleGroupItem>
        </ToggleGroup>
        {tree.data?.signupCount != null && <span className={styles.count} title="People who have signed up">{tree.data.signupCount} signed up</span>}
        <Button variant="outline" size="sm" onClick={() => setInviteOpen(true)}>Invite a relative</Button>
        <Button variant="ghost" size="sm" onClick={() => setMoreOpen(true)}>More</Button>
      </header>
      <main className={styles.main}>
        <section className={styles.stage} ref={stage} aria-label="Family drawing">
          <div className={styles.tools}>
            <Button variant="outline" size="icon" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2.2, z * 1.2))}>+</Button>
            <Button variant="outline" size="icon" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.35, z / 1.2))}>−</Button>
            <Button variant="outline" onClick={fit}>Fit</Button>
            <Button onClick={() => setAddOpen(true)}>+ Add relative</Button>
          </div>
          <FamilyCanvas persons={persons} relationships={relationships} graph={graph} view={view} zoom={zoom} selectedId={sel.id} onSelect={select} />
          <div className={styles.legend}><span><i />Parent and child</span><span><i className={styles.lSp} />Partners</span><span><i className={styles.lSb} />Siblings</span></div>
        </section>
        <aside className={styles.panel}>
          <PersonPanel person={sel} persons={persons} relationships={relationships} graph={graph} onSelect={select}
            onAdd={() => setAddOpen(true)} onEdit={() => { setEditError(null); setEditDraft(draftFromPerson(sel)); }} onRemove={() => setRemoveOpen(true)} />
        </aside>
      </main>

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />

      <AddRelativeDialog open={addOpen} onOpenChange={setAddOpen} anchor={sel} persons={persons} graph={graph} onAdded={select} />

      <Dialog open={!!editDraft} onOpenChange={(o) => !o && setEditDraft(null)}>
        <DialogContent className={styles.dialog}>
          <form onSubmit={saveEdit} className={styles.dform}>
            <DialogHeader><DialogTitle>Edit {sel.name}</DialogTitle></DialogHeader>
            {editDraft && <PersonFields value={editDraft} onChange={setEditDraft} />}
            {editError && <p className={styles.error}>{editError}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditDraft(null)}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {sel.name}?</DialogTitle>
            <DialogDescription>This takes {firstName(sel.name)} out of your tree with all of their links. It can't be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ kind: "person", id: sel.id }, {
              onSuccess: () => { setRemoveOpen(false); setSelected(null); toast(`Removed ${sel.name}`); },
              onError: (err) => toast.error(err.message),
            })}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={moreOpen} onOpenChange={(o) => { setMoreOpen(o); setWipeText(""); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your tree</DialogTitle>
            <DialogDescription>Signed in as {displayName}. {persons.length} people and {relationships.length} links, private to you.</DialogDescription>
          </DialogHeader>
          <Button variant="outline" onClick={() => { setMoreOpen(false); setFeedbackOpen(true); }}>Send feedback</Button>
          <Button variant="outline" onClick={async () => { await logout(); }}>Sign out</Button>
          <h3 className={styles.h3}>Delete my whole tree</h3>
          <p className={styles.sub}>This removes every person and link in your tree. It can't be undone. Type DELETE to confirm.</p>
          <Input value={wipeText} onChange={(e) => setWipeText(e.target.value)} aria-label="Type DELETE to confirm" autoComplete="off" />
          <DialogFooter>
            <Button variant="destructive" disabled={wipeText.trim().toUpperCase() !== "DELETE" || remove.isPending}
              onClick={() => remove.mutate({ kind: "everything", confirm: "DELETE" }, {
                onSuccess: () => { setMoreOpen(false); setSelected(null); toast("Your tree was deleted"); },
                onError: (err) => toast.error(err.message),
              })}>Delete everything</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function IndexPage() {
  const { authState } = useAuth();
  return (
    <>
      {authState.type === "loading" ? (
        <div className={styles.center}><Spinner /></div>
      ) : authState.type === "authenticated" ? (
        <TreeApp displayName={authState.user.displayName} />
      ) : (
        <Welcome />
      )}
    </>
  );
}
