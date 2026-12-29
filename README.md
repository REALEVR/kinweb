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

`npm test -w server` covers all of the above. `npm test -w client` covers the kinship labels, the tree layout, the duplicate-review text and the console's helpers.

## The extended tree and payments

Close family is free: partners, parents, grandparents, siblings, aunts and uncles, first cousins, nieces and nephews, children down to great-grandchildren, their partners, and a partner's own parents, siblings and children (`server/src/lib/kin.ts`). So is anyone you added yourself, until they claim their profile.

A **tree pass** costs **US$10 for a year**, paid through Flutterwave, and shows further out in the same family. It doesn't renew by itself. Paying never reveals private details:

- Someone living is shown only if they claimed their profile, are an adult, and agreed to be seen by distant relatives ("Distant relatives" on their own page). Everyone else living stays "Private relative", and agreement can be withdrawn at any time.
- People who have died are shown, without the notes on how they died. Anyone recorded as dying under 18 isn't.
- It only ever allows looking. Editing, adding, inviting, merging and emergency contacts still need close family.
- It isn't offered to someone it would show nobody to.

The rules are `mayShowInExtendedTree` in `server/src/lib/visibility.ts` and `server/src/lib/passRules.ts`, with tests. A payment counts only when Flutterwave's own record of it says it succeeded, in full, in dollars, for that pass. What the browser or a webhook says is never enough.

`npm run passes -w server -- list` shows who has paid. To refund someone, refund them in the Flutterwave dashboard, then run `npm run passes -w server -- refunded <reference>`, which ends the pass. `grant <email>` gives a free year.

To switch payments on, set `FLW_SECRET_KEY` and `FLW_WEBHOOK_HASH` (see [Deployment](#deployment); use test keys first). Until then, nobody can pay. The Flutterwave account must be enabled for international cards to take payments from other countries. If its dashboard passes fees to customers, they pay slightly more than $10.

## Emergency contacts

A person can leave a phone number, email and note for emergencies. It never appears on their profile. Close relatives can open it for 72 hours, free, after saying what the emergency is. The person sees who looked, when and why, and can stop sharing at any time. The rules are in `server/src/lib/emergencyRules.ts`, with tests:

- Only the person themselves can add a contact, once they've claimed their profile and its birth year shows they're an adult. Saving it needs their explicit agreement.
- Only close family can open it, and only when every relationship between them has been confirmed. Nobody else is told that it exists, and a tree pass makes no difference.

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

My Family Tree runs on AWS Lambda in Frankfurt, next to its database. The server also serves the built client, so there is one address and no cross-site setup. [`deploy-aws.yml`](.github/workflows/deploy-aws.yml) publishes every push to `main`, once AWS is set up.

**Cost.** Lambda's free allowance is 1 million requests and 400,000 GB-seconds a month. The template also sets up an email alert at 1 US dollar of Lambda spending in a month.

**Database.** The tables live in a private `kinweb` schema inside the Supabase project `swapa`. The server signs in as `kinweb_app`, a role that owns that schema and nothing else, so it can't read Swapa's data, and Swapa's API can't reach My Family Tree's.

### Set up once

1. **AWS:** create a CloudFormation stack named `kinweb` in **Europe (Frankfurt)** from [`deploy/aws/kinweb.yaml`](deploy/aws/kinweb.yaml). Its outputs give the site address and the deploy role.
2. **Database password:** in Supabase's SQL editor, use a long random password with letters and numbers only:
   `alter role kinweb_app with login password '...';`
3. **GitHub secret** `DATABASE_URL`. Copy the host from Supabase's **Connect → Session pooler**:
   `postgresql://kinweb_app.<project-ref>:<password>@<pooler-host>:5432/postgres?schema=kinweb`
4. **GitHub variables:** `AWS_DEPLOY_ROLE` (from step 1) and `GOOGLE_CLIENT_ID` (public).
5. Run **Deploy to AWS** under Actions. It updates the database, settings and code. It makes the sign-in secret itself, once.
6. **Google sign-in:** add the site address, without the final slash, to that client's *Authorized JavaScript origins* in Google Cloud. No redirect address or client secret is needed. Without `GOOGLE_CLIENT_ID` the button is hidden and email sign-in still works.
7. **Payments:** add the GitHub secrets `FLW_SECRET_KEY` (a Flutterwave **test** key first) and `FLW_WEBHOOK_HASH` (a long random text), and run the deployment again. In Flutterwave under Settings > Webhooks, enter `<site address>/api/payments/flutterwave/webhook` and the same text as the secret hash. Payments stay off until both are set.
8. **Own address (optional),** such as `family.realevr.com`:
   - Enter it as `DomainName` when creating or updating the stack. The stack then waits for its certificate.
   - In AWS Certificate Manager (Frankfurt), open the certificate and add its CNAME record to the domain's DNS. In Cloudflare set it to **DNS only**.
   - When the stack finishes, add a CNAME record from the address to the `DomainTarget` output, also **DNS only**: proxied, every visitor would seem to come from Cloudflare and share one rate limit.
   - Set the GitHub variable `PUBLIC_URL` to `https://family.realevr.com`, so people come back there after paying, and add it to Google's *Authorized JavaScript origins*.
   - The Flutterwave webhook is then `https://family.realevr.com/api/payments/flutterwave/webhook`.

No AWS keys are stored in GitHub: AWS accepts deployments only from this repository's `main` branch, and only for this one function.

### Google and existing accounts

If someone already has a password account, Google with the same email does **not** open it: they are asked for the password. My Family Tree doesn't confirm email addresses at sign-up, so linking the two automatically would let a stranger register someone's address first and then share their account.

## Demo build

`npm run build:demo -w client` builds a standalone copy of the app into `client/dist-demo/`. It needs no server: it answers from `client/src/demo/snapshot.json`, which is a recording of the seed's invented families as each sample account (Amina, David, the moderator, and a signed-out visitor) is allowed to see them. A banner on every page says that the families are invented and nothing is saved, and lets visitors switch accounts. Every change is turned down with a note, except opening an emergency contact and paying for the extended tree, which are acted out without taking any money.

To refresh the snapshot after changing the seed or the API, reset the database, start the API (`npm run dev`), then run `npm run demo:snapshot -w client`.

