# Kinweb

A global, crowdsourced family-heritage platform. Claim your profile, connect your relatives, and watch your family tree grow organically — like a spider web, one true connection at a time.

Full project brief: [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md).

## Status

Working prototype. Sign up, add yourself, add relatives, and browse the family three ways:

- **Family tree:** a generational chart with ancestors above, descendants below, and couples joined. Every card is labelled with its relationship to you ("Grandparent", "Sibling-in-law") and re-centres the tree when selected.
- **Web:** the force-directed "spider web" from the brief, with pan and zoom, and **Save as image** for sharing.
- **List:** the same people as cards.

Anyone can ask for a profile about them to be hidden, without an account, at `/remove`.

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
| A locked node discloses nothing but keeps its edges | `projectPerson` |
| Cause-of-death stays freeform text, never structured health data | `Person.deceasedNotes` |
| Merge suggestions are surfaced, never auto-applied | `MergeSuggestion.status` |

Two decisions worth knowing about, both deliberately conservative:

- **Unknown birth year is not treated as adult.** We cannot prove a living person with no recorded birth year is over 18, so they cannot go public. The cost is that a claimant supplies a birth year before opting in; deceased profiles — the main genealogical value — are unaffected.
- **Erasure locks first, adjudicates second.** A wrongly-locked node is a reversible inconvenience; a slowly-locked one exposes someone who asked not to be listed.

`npm test -w server` covers all of the above: 28 cases. `npm test -w client` covers the kinship labels and tree layout.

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

The seed signs in as `amina@example.com` / `password123`. It is throwaway demo data — no real person is represented, and those credentials must not be reused anywhere.

Worth doing once seeded: search as a signed-out visitor. `Nakato` returns a public profile. `Mukasa` returns nothing, because living relatives are family-only. `Grace` returns nothing, because she is 10. Open Amina's profile while signed out: her deceased grandparents are named, and every living relative shows as "Private relative". Then sign in as Amina and see the same tree in full.

## Deployment

Kinweb runs on AWS Lambda in Frankfurt, next to its database. The server also serves the built client, so there is one address and no cross-site setup. [`deploy-aws.yml`](.github/workflows/deploy-aws.yml) publishes every push to `main`, once AWS is set up.

**Cost.** Lambda's free allowance is 1 million requests and 400,000 GB-seconds a month. The template also sets up an email alert at 1 US dollar of Lambda spending in a month.

**Database.** The tables live in a private `kinweb` schema inside the Supabase project `swapa`. The server signs in as `kinweb_app`, a role that owns that schema and nothing else, so it can't read Swapa's data, and Swapa's API can't reach Kinweb's.

### Set up once

1. **AWS:** create a CloudFormation stack named `kinweb` in **Europe (Frankfurt)** from [`deploy/aws/kinweb.yaml`](deploy/aws/kinweb.yaml). Its outputs give the site address and the deploy role.
2. **Database password:** in Supabase's SQL editor, use a long random password with letters and numbers only:
   `alter role kinweb_app with login password '...';`
3. **GitHub secret** `DATABASE_URL`. Copy the host from Supabase's **Connect → Session pooler**:
   `postgresql://kinweb_app.<project-ref>:<password>@<pooler-host>:5432/postgres?schema=kinweb`
4. **GitHub variables:** `AWS_DEPLOY_ROLE` (from step 1) and `GOOGLE_CLIENT_ID` (public).
5. Run **Deploy to AWS** under Actions. It updates the database, settings and code. It makes the sign-in secret itself, once.
6. **Google sign-in:** add the site address, without the final slash, to that client's *Authorized JavaScript origins* in Google Cloud. No redirect address or client secret is needed. Without `GOOGLE_CLIENT_ID` the button is hidden and email sign-in still works.

No AWS keys are stored in GitHub: AWS accepts deployments only from this repository's `main` branch, and only for this one function.

### Google and existing accounts

If someone already has a password account, Google with the same email does **not** open it: they are asked for the password. Kinweb doesn't confirm email addresses at sign-up, so linking the two automatically would let a stranger register someone's address first and then share their account.
