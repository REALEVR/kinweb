# My Family Tree

A global, crowdsourced family-heritage platform. Claim your profile, connect your relatives, and watch your family tree grow organically — like a spider web, one true connection at a time.

The product was called Kinweb until December 2026. The repository, package names, database name and a few internal identifiers (such as the sign-in storage key and the invite-token purpose) still say `kinweb`; renaming those would sign everyone out and break invites already sent.

Full project brief: [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md).

## Status

Working prototype. Sign up, add yourself, add relatives, and browse the family three ways:

- **Family tree:** a generational chart with ancestors above, descendants below, and couples joined. Every card is labelled with its relationship to you ("Grandparent", "Sibling-in-law") and re-centres the tree when selected.
- **Web:** the force-directed "spider web" from the brief, with pan and zoom, and **Save as image** for sharing.
- **List:** the same people as cards.

Relatives **confirm** each relationship. Unconfirmed lines are drawn lighter, and **My family** lists what's waiting on you. Anyone can **invite** a relative to claim the profile they made for them, with a link that works once and can be sent on WhatsApp or by email.

When the same person has been added twice, by different relatives, My Family Tree spots it and asks the family: **My family** shows the two profiles side by side to compare. A merge needs a yes for each profile, from the person themselves or their family. Someone who signed up before being invited can **combine** their own profile with the one their family made.

Anyone can ask for a profile about them to be hidden, without an account, at `/remove`. It's hidden at once, and a moderator then decides the request in the **moderation console** (`/moderation`): keep it hidden, delete it for good, or reject it and restore the profile. Moderators can also undo a wrong merge, and everything they do is logged.

A full review of the codebase, covering what was found, what was fixed, and the open decisions, is in [`docs/REVIEW.md`](docs/REVIEW.md).

**No real user data should enter this system until Legal has reviewed the brief's privacy section.** That review is a prerequisite in the brief, and nothing here substitutes for it.

## The privacy model is code, not policy

The brief calls privacy "the load-bearing wall", so it is built as one. Every read of a `Person` goes through [`server/src/lib/visibility.ts`](server/src/lib/visibility.ts), and the rules are enforced there rather than trusted to callers:

| Rule | Where |
|---|---|
| New profiles default to **family-only**, never public | schema default + `effectiveTier` |
| Outside their family, a living person shows as **"Private relative"**, with no name and no dates | `projectPerson` |
| Only people inside your own family circle can be added to or extended, and never a locked profile | `mayAddRelativeTo`, `mayEditDetails` |
| Under-18s are **never** public and **never** searchable — by anyone, including family | `isKnownMinor`, `isSearchable` |
| A minor's photo needs a guardian account attached | `mayShowPhoto` |
| Anyone can request lockdown **without an account** | `POST /api/erasure` |
| Moderators decide removals but never about their own family, and every decision is logged | `lib/moderation.ts`, `ModerationAction` |
| A locked node discloses nothing but keeps its edges | `projectPerson` |
| Cause-of-death stays freeform text, never structured health data | `Person.deceasedNotes` |
| Duplicates are merged only with a yes for **each** profile, never automatically | `maySpeakForInMerge`, `approveSuggestion` |
| A possible duplicate is never shown if it would reveal a living stranger | `mayShowAsMergeCandidate` |
| A merge never widens visibility, and a locked profile can't be merged | `planFields`, `mergeBlock` |
| A relationship is confirmed by the people in it, or by enough close relatives, never by one person alone | `confirmationState` |
| Only living adults (or people of unknown age) can claim a profile, and only through an invite from family | `mayBeClaimed`, `mayInviteToClaim` |

Two decisions worth knowing about, both deliberately conservative:

- **Unknown birth year is not treated as adult.** We cannot prove a living person with no recorded birth year is over 18, so they cannot go public. The cost is that a claimant supplies a birth year before opting in; deceased profiles — the main genealogical value — are unaffected.
- **Erasure locks first, adjudicates second.** A wrongly-locked node is a reversible inconvenience; a slowly-locked one exposes someone who asked not to be listed.

`npm test -w server` covers all of the above: 84 cases. `npm test -w client` covers the kinship labels, the tree layout, the duplicate-review text and the console's helpers.

## Emergency contacts and payments

A person can leave a phone number, email and note for emergencies. It never appears on their profile. A relative in their family web can pay **US$10** through Flutterwave to see it for 72 hours, after saying what the emergency is. The person sees who looked, when and why, and can stop sharing at any time.

The rules are in `server/src/lib/emergencyRules.ts`, with tests:

- Only the person themselves can add a contact, once they've claimed their profile and its birth year shows they're an adult. Saving it needs their explicit agreement.
- Only relatives can buy it. A stranger can't at any price, even from a public profile, and isn't told that it exists.
- A payment counts only when Flutterwave's own record of it says it succeeded, in full, in dollars, for that unlock. What the browser or a webhook says is never enough.
- If the contact is withdrawn after someone paid but before they saw it, the payment is marked for a refund. `npm run refunds -w server -- list` shows them; refund each one in the Flutterwave dashboard, then run `npm run refunds -w server -- done <reference>`.

To switch payments on, set `FLW_SECRET_KEY` and `FLW_WEBHOOK_HASH` on the server (see `server/.env.example`; use test keys first). Until then, nobody can pay and nothing is unlocked. The Flutterwave account must be enabled for international cards to take payments from other countries. If its dashboard passes fees to customers, they pay slightly more than $10.

## Stack

Matches the conventions already used elsewhere in the org, per the brief:

- **Server**: Node, Express, TypeScript, Prisma, Postgres (Neon free tier for hosted trials), JWT auth. In production the API refuses to start without a random `JWT_SECRET` of 32+ characters.
- **Client**: React, Vite, TypeScript, React Router; `d3-force` / `d3-zoom` for the web view (the tree layout is our own, in `client/src/lib/family.ts`)

Deliberately **not** a graph database. The brief calls for a relational store with application-level traversal; a bounded BFS (`server/src/lib/graph.ts`) handles the first hundreds of thousands of profiles. Revisit only if traversal is a measured bottleneck.

## Quick start

```bash
npm install

cp server/.env.example server/.env
cp client/.env.example client/.env

# Needs a Postgres. Quickest:
#   docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=kinweb postgres:16-alpine
npm run db:migrate
npm run db:seed        # a small invented family that demonstrates every privacy tier

npm run dev            # API on :4000, client on :5173
```

The seed has three accounts, all with password `password123`: `amina@example.com`, `david@example.com`, and `moderator@example.com`, which opens the moderation console. Grant the role to another account with `npm run moderator -w server -- grant <email>`. It is throwaway demo data — no real person is represented, and those credentials must not be reused anywhere.

Worth doing once seeded: search as a signed-out visitor. `Nakato` returns a public profile. `Mukasa` returns nothing, because living relatives are family-only. `Grace` returns nothing, because she is 10. Open Amina's profile while signed out: her deceased grandparents are named, and every living relative shows as "Private relative". Then sign in as Amina and see the same tree in full.

To try confirmation and claiming: sign in as David, and his grandparents' relationships wait for him under **Needs your confirmation**. Sign in as Amina, open her mother Sarah, and choose **Invite to claim**. Open the link in a private window, create an account, and claim the profile. Sarah's relationships then wait for her review.

## Deployment

Client is a static Vite SPA and deploys to Vercel — set root directory to `client`, and `VITE_API_BASE_URL` to the API's public URL. `client/vercel.json` handles SPA routing.

The API needs a normal always-on host (Render/Railway/Fly free tiers all work) and a Neon Postgres URL. Use Neon's **pooled** connection string for the app and the **direct** one for `prisma migrate`.

## Demo build

`npm run build:demo -w client` builds a standalone copy of the app into `client/dist-demo/`. It needs no server: it answers from `client/src/demo/snapshot.json`, which is a recording of the seed's invented families as each sample account (Amina, David, the moderator, and a signed-out visitor) is allowed to see them. A banner on every page says that the families are invented and nothing is saved, and lets visitors switch accounts. Every change is turned down with a note, except unlocking an emergency contact, which is acted out without taking any money.

To refresh the snapshot after changing the seed or the API, reset the database, start the API (`npm run dev`), then run `npm run demo:snapshot -w client`.

