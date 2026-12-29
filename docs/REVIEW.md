# My Family Tree review — December 2026

A review of the codebase at `bdc6e4b`, done the way an outside senior consultant would: run the product, try to break it, compare it with the brief, fix what blocks a trial, and leave a clear list of what the team still has to decide.

## Summary

The foundations are better than most early products. The privacy rules are written as code with tests, not as policy. But the review found **two critical privacy holes**, both now fixed: the public could see children's names, and any signed-up stranger could change anyone's family tree. The product's core feature, the family tree itself, didn't exist yet. Profiles were a list of cards. That is now built: a tree view, a web view, and a list view.

**Verdict:** ready for a closed trial with invented or consenting data. Still **not** ready for real families' data until Legal has signed off. The brief says so, and nothing here changes that.

## Findings

Severity: **Critical** means it exposes people's data or lets strangers change it. **High** means it breaks a promise the brief makes. **Medium** means it hurts quality or operations. **Low** is polish.

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Critical | **Children's and living relatives' names leaked to the public.** A "limited" profile still carried its real name, and `/api/people/:id/web` returned a two-step neighbourhood to anyone. A signed-out visitor to a public profile could read the name of a 10-year-old two steps away. | **Fixed.** Outside their family, living people now show as "Private relative" (the usual genealogy convention). Deceased people keep their names so trees can still be browsed. If a viewer can't see a profile, they can't map the family around it either. 4 new tests. |
| 2 | Critical | **Any account could write to any tree.** `POST /:id/relatives` checked only that the caller was signed in. A stranger could attach a "parent born in 2030" to anyone, including a profile locked at its subject's request. That's a data-quality problem, and a harassment risk for real families. | **Fixed.** A new write gate (`mayAddRelativeTo`, `mayEditDetails`) allows adding only inside the viewer's own family circle, and never to a locked profile. 5 new tests. |
| 3 | High | **The removal flow had no user interface.** The brief says it needs "an honest, working flow from day one". The API existed, but nothing in the app linked to it. | **Fixed.** `/remove` and `/remove/:id` work without an account and explain exactly what happens. Every profile and the footer link to it. |
| 4 | High | **No family tree.** The brief's "daily-use tool" (tree) and "signature moment" (web) were both missing. | **Built.** Generational tree (`FamilyTree`), force-directed web with zoom and "Save as image" (`FamilyWeb`), and a list view. Kinship labels such as "Grandparent" and "Sibling-in-law" are gender-neutral. 11 layout tests. |
| 5 | High | **The web endpoint dropped edges between people at the edge of the view**, such as a grandparent couple, or a niece and her mother. The tree showed children with one parent. | **Fixed.** The endpoint now returns every edge among the people it returns. |
| 6 | High | **The privacy toggle could mislead.** It said "Public" whenever the owner asked for it, even when the privacy gate was keeping the profile family-only (for example, no birth year recorded). | **Fixed.** The API now returns the effective visibility, and the UI explains why a profile is held back. |
| 7 | High | **Known vulnerabilities in production dependencies** (body-parser, qs, react-router, semver). | **Fixed.** A non-breaking `npm audit fix`, then zod upgraded from v3 to v4. `npm audit --omit=dev` now reports 0 vulnerabilities. |
| 8 | Medium | **No rate limits.** Login could be brute-forced. The removal endpoint locks a profile immediately and needs no account (the right call), but that means one script could lock the whole graph. | **Fixed** with a small in-memory limiter on login, register and removal. Move it to a shared store (Redis or Postgres) before running more than one API instance. |
| 9 | Medium | **The JWT secret fell back to `dev-only-change-me` in production.** Anyone who knew it could sign in as any user. | **Fixed.** The API refuses to start in production without a random secret of 32+ characters. |
| 10 | Medium | **Impossible dates were accepted** (born in 2031, died before birth). This matters for privacy, not just tidiness: a future birth year makes someone count as a minor, and a death year relaxes several rules. | **Fixed.** Validated on create, add and edit. |
| 11 | Medium | **Orphan profiles.** `POST /api/people` without `claimAsSelf` created a person linked to nobody, invisible even to the person who made it. Users could also claim several "self" profiles. | **Fixed.** One self-profile per account. Everyone else enters the graph attached to a relative. |
| 12 | Medium | **Typos couldn't be fixed.** Profiles had no way to edit details. | **Fixed.** `PATCH /api/people/:id`, for the claimant, or for whoever added an unclaimed profile. |
| 13 | Low | UX and accessibility gaps: no keyboard focus styles, no skip link, no page titles, no 404 page, "Failed to fetch" shown as an error, an old search response could overwrite a newer one, and dark mode had unreadable buttons. | **Fixed.** |
| 14 | Low | `robots` not set. The brief says not to index anything before the privacy model is approved. | **Fixed:** `noindex, nofollow` until Legal signs off. |

## Decisions for the team

These are judgement calls rather than bugs, so they belong to the people named.

1. **Should a public tree show "Private relative" placeholders at all? (Legal + Product)** The public can currently see *that* Amina has a sibling who has a child, but not who they are. Ancestry and MyHeritage do the same. A stricter option is to hide living people completely from non-family. That's a one-line change in `projectPerson`, but it makes public trees look broken.
2. **Deceased relatives can never be made public. (Product)** Only a claimant can make a profile public, and the dead can't claim. So the "main source of genealogical value" stays family-only forever. Options: let the person who added a deceased profile publish it after a waiting period, or let a majority of linked relatives do so.
3. **Removal locks first and is reviewed afterwards. (Ops)** The moderation console now does the review (see the update below), but someone still needs to own the queue before real users arrive. Requests should be decided within a set time, and nothing yet alerts anyone when one comes in.
4. **Who "family-only" means. (Legal)** It was everyone within 3 links. It is now close family by kinship, up to first cousins (`server/src/lib/kin.ts`). It's worth confirming that this matches what users will expect.
5. **How many relatives must confirm a relationship? (Product)** The brief says "a majority of linked relatives". As built, the people who count are those with an account within two steps. A strict majority of them is required, but never fewer than 2 and **never more than 3**. Without the cap, a strict majority in a large clan would almost never be reached, and the feature would be dead in the communities My Family Tree is launching with. The rule is in one function, `confirmationState` in `server/src/lib/confirmation.ts`, so it's easy to change.
6. **Claiming makes your own word required. (Product)** When someone claims their profile, their relationships go back to "waiting on them", even ones relatives had already confirmed. Nobody stays confirmed as someone's parent without saying so themselves. Those relationships are first in their list to review, but their tree looks less confirmed for a moment right after claiming.
7. **Invite links are the only way to claim. (Product + Legal)** A family member who can see the profile creates a link and sends it. Whoever opens it can claim the profile, so a forwarded link reaches the wrong person. Safeguards: a link works once and expires after 14 days, the inviter must still be family when it's used, minors' and deceased people's profiles can't be claimed, and every claim is recorded with its inviter (`ClaimRequest.invitedByUserId`). There's no way yet for a relative to take over a deceased or minor relative's profile as its steward.
8. **Merging two profiles joins two families. (Product + Legal)** Once Paul's "Namusoke Florence" and Amina's "Florence Namusoke" are merged, Paul is within three steps of Amina's parents and can see their family-only profiles. That is what a merge is for, but it's a disclosure, so it needs a yes for *each* profile. A claimed profile is spoken for only by its owner. An unclaimed one is spoken for by its family. One person often covers both sides, as when Amina finds her grandmother entered twice. Any "different people" ends the suggestion for good. One question for the team: is family consent enough for an unclaimed living person, or should only deceased profiles merge that way? A wrong merge can now be undone by a moderator.
9. **Living strangers' duplicates are never suggested across families. (Legal)** Telling someone "a profile matching your mother exists in a family you can't see" would itself be a disclosure. Such a pair is recorded but shown to nobody. The way it gets resolved is the invite: a relative invites the person, and if that person already has their own profile, they can **combine and claim**. That way the person themselves decides.
10. **What an erasure keeps. (Legal)** Deleting a profile wipes its name, dates, notes and photo. It also wipes duplicates merged into it, notes left when it was claimed, and the snapshot stored with any merge. The profile becomes a locked placeholder, so relatives' trees don't break. Three things are kept on purpose:
    - the request's own reason and contact email, as the record that the request was honoured;
    - the relationships, which also belong to the relatives at the other end;
    - the log entry, which holds ids and counts only.

    Legal should confirm that this is the right line, and set how long the request record is kept.
11. **One moderator decides alone. (Ops + Legal)** Any moderator can delete a profile for good. Safeguards:
    - Moderators can't decide about their own family.
    - Every action is logged with their name.
    - Rejecting a request and undoing a merge require a reason.

    For permanent deletion, a second moderator's sign-off may be worth it once there's a team. Moderators also see names and years of family-only profiles, never bios, notes or the family around them. Legal should confirm that access is acceptable, and moderators need a written policy before they start.

## Recommended next steps, in priority order

1. ~~**Merge review.**~~ Done: see the update below.
2. ~~**A moderation console.**~~ Done: see the update below. Next for it: an email to the requester when a request is decided, and an alert when one arrives.
3. **Session hardening.** The token sits in `localStorage`, so any XSS bug exposes it. Move it to an `httpOnly` cookie (the server already reads one) once the client and API share a domain.
4. **Photos.** `photoUrl` is accepted but there's no upload. Uploads also need EXIF stripping and the guardian rule for minors' photos.
5. **Performance, only when measured.** The bounded breadth-first search is fine at this scale, as the brief says. A recursive CTE is the next step if traversal ever shows up as slow.

## Update: relationship confirmation and claim flows

Built after this review, as its first recommended step.

- **Confirming.** Relatives near a relationship confirm it ("Yes, that's right"). It counts as confirmed under the rule in decision 5. Adding a relative counts as your own confirmation. Lines nobody has confirmed are drawn lighter in the tree. The List view shows each relationship's status and what's still needed.
- **"Needs your confirmation".** The panel at the top of My family lists everything waiting on your word, with text such as "Only your confirmation is missing".
- **"That's not right".** The people in a relationship can remove it, confirmed or not. Whoever added it can undo it while it's unconfirmed.
- **Claiming.** "Invite to claim" creates a link (copy, WhatsApp, email). The invited person sees whose profile it is and who sent it, signs up, and comes straight back to claim it. They land on My family with their relationships waiting for review.
- **Tests.** 18 new server tests cover the confirmation rule, the removal rule, claim eligibility, and invite tokens (an invite can't be used to sign in, and a login token can't be used as an invite). The full flow was run in a browser: David reviews his list, Amina invites Sarah, Sarah signs up through the link, claims, and confirms, a reused link is refused, and a wrong sibling is removed.

## Update: merge review for duplicate profiles

Built as the second update, after confirmation and claim flows.

- **Finding duplicates.** Whenever a profile is created, or its name or years change, it is compared with others (`server/src/lib/match.ts`). Names match regardless of word order or accents ("Nabirye Esther" matches "Esther Nabirye"). Years and shared relatives add to the score. Some things rule a match out completely: birth years more than 5 apart, death years more than 2 apart, two profiles claimed by different people, or two profiles related to each other. The old check (exact name only, shown to whoever added the profile) is gone. It told the adder that someone with that name existed anywhere on My Family Tree, even in a family they couldn't see.
- **Reviewing.** "Possible duplicates" on My family shows the two profiles side by side: dates, notes, relatives, and the reasons they look alike. The choices are "Same person" (with a confirm step) or "Different people". The rules are in decision 8.
- **Merging** (`server/src/lib/mergePlan.ts`, `server/src/lib/merge.ts`) happens in one transaction. Relationships move to the surviving profile. A relationship recorded on both profiles folds into one and keeps every confirmation. Empty fields are filled in, and differing notes are both kept. The result is public only if both profiles were. Merges that can't be right are refused: two people who would become each other's parent, or a locked profile. The merged profile is hidden, not deleted, and its old links redirect.
- **Combine and claim.** Someone who signed up first and then got an invite is no longer stuck with two profiles. The invite page offers to combine them. Their own details win, and the family's links stay intact.
- **Removal still wins.** A removal request made through either profile's id locks the survivor, and the hidden duplicate too.
- **Tests.** 26 new server tests: matching, merge planning, and who may speak for a profile. 5 new client tests. Checked in a browser: Amina merges her grandmother, the old link redirects, and Ruth combines her own profile with the one Amina made. Checked against the API: a stranger sees and can do nothing. Paul's yes alone doesn't merge, and Amina's completes it. A "different people" answer is final. And a stranger who makes a profile named like Amina's living mother is shown nothing, nor is Amina.

## Update: moderation console

Built as the third update, at `/moderation`, for accounts with the moderator role.

- **Who's a moderator.** The role is stored on the account and granted only from the server (`npm run moderator -w server -- grant <email>`), never through the app. It's checked against the database on every request, so revoking it takes effect at once. Anyone else gets a 404, and the link isn't shown to them.
- **Removal requests.** Waiting requests are listed oldest first. Each shows:
  - the profile's name and years, whether it's claimed, and how many relationships it has;
  - the reason given, and how to reply;
  - plain evidence about who asked: the claimant, the guardian, the person who added the profile, or someone without an account.

  The decisions:
  - **Keep it hidden** confirms a lockdown.
  - **Delete permanently** (with a confirm step) wipes the personal data, as in decision 10.
  - **Reject** (a reason is required) unlocks the profile. It goes back to exactly how visible it was before, because the tier is now recorded when a request locks a profile. If another request still stands, or there's no record of the old tier, it stays locked rather than guessing.
- **Undoing merges.** Merges are listed newest first, with a name search. "Undo merge" puts every relationship back where it was, takes back details and confirmations the merge copied across, and returns a combined claim to the profile it came from. The pair is never suggested again. What people changed after the merge stays as they left it: a relationship removed since stays removed. Undoing never widens visibility.
- **The log** lists every decision, with who made it and their reason. It holds ids and counts, never erased details.
- **Bug fixed along the way.** When someone combined their own profile with the one their family made, the merge didn't record that the name had changed. An undo would have left the family's profile with the person's chosen name. The new undo test caught it.
- **Tests.** 12 new server tests: the reject and unlock rule, erasure, the merge record scrub, the evidence text, and the undo plan. 2 new client tests. Checked against the API:
  - a non-moderator gets 404, and a revoked moderator is refused at once;
  - rejecting a request restores Florence as public;
  - deleting wipes the profile, its merged duplicate and the merge record, after which undo is refused;
  - undoing Esther's merge restores Sarah's three parent links and David's confirmation;
  - undoing Ruth's combine gives her claim back;
  - a moderator can't act on their own family.

  Run in a browser at desktop and phone widths, with no console errors.

## How this was checked

- `npm test -w server`: 28 privacy and permission tests, up from 19.
- `npm test -w client`: 11 kinship and layout tests, new and added to CI.
- Typecheck and production build for both workspaces.
- End-to-end in a real browser against a seeded Postgres: sign up, create a profile, add four relatives, reject a future birth year, switch views with the keyboard, export the web as a PNG, edit details, go public, request removal, see the locked node in the tree, 404 page. Checked at desktop and mobile widths, in light and dark mode.
- The API was attacked directly as a stranger and as a signed-out visitor. Every hole in the findings table now returns 403, 400 or 429, or shows only "Private relative".
