# FamilyTree

Build your family tree: add yourself, then parents, children, partners and siblings, with birth and death years (approximate allowed), clan or lineage, home place and notes. See the family as a generational **tree** or a **web** of connections. Each person's panel shows close family and wider family (grandparents, cousins, in-laws). Every tree is private to the person who made it.

Run by RealEVR Technologies Ltd, National ICT Innovation Hub, Nakawa, Kampala.

This folder is FamilyTree's new home, moved off Floot (`familytree.floot.app`). It's separate from the older Kinweb prototype in the rest of this repository, which it doesn't touch.

## What it does

- **Sign in with Google** (the only way in).
- **Start with you**, then add relatives: parent, child, partner or sibling, someone new or someone already in the tree. A person can have at most two parents, nobody can be their own ancestor, and a name that's already in the tree gets a "link them instead" suggestion.
- Edit, remove and unlink people; **delete the whole tree** (type DELETE).
- Search by name, clan or home place. Zoom and fit.
- **Invite a relative**: a personal link to copy or send on WhatsApp, and a count of who joined through it.
- **Send feedback.**
- Accounts listed in `admin_emails` see app-wide counts: sign-ups, joins through invite links, feedback notes.
- Light and dark, following the device.

## How it's built

- A static React app (Vite, TypeScript), published to GitHub Pages by `.github/workflows/familytree-pages.yml`.
- [Supabase](https://supabase.com) project `familytree` (`xkdlqxszhvzjmugqunaw`, REALEVR's Org, eu-central-1, free plan) for sign-in and the database.
- The rules live in the database (`supabase/migrations/`): row-level security keeps every row to its owner, and adding relatives goes through the `add_relative` function, which checks the rules. The browser can't get round them.

```
src/App.tsx              welcome, start-with-you, the tree screen
src/components/          family drawing, dialogs, small UI kit
src/lib/api.ts           every call to Supabase
src/lib/familyGraph.ts   relationships, kinship labels, tree and web layout
src/lib/config.ts        Supabase project address and publishable key
supabase/migrations/     tables, rules and functions
```

## Trees moved from Floot

Trees from the Floot app wait in `legacy_persons` / `legacy_relationships` under their owner's email. The first time that person signs in here with the same Google account, `claim_legacy_tree()` moves the tree into their account.

## One-time setup

1. **GitHub Pages.** In REALEVR/kinweb: *Settings → Pages → Build and deployment → Source: GitHub Actions*. Then re-run the latest *FamilyTree to GitHub Pages* workflow. The site is at `https://realevr.github.io/kinweb/`.
2. **Google sign-in.** Follow [docs/google-sign-in.md](docs/google-sign-in.md).
3. **Admins.** In the Supabase SQL editor: `insert into admin_emails (email) values ('you@example.com');`

The publishable key in `src/lib/config.ts` is meant to be public. Never put the secret or `service_role` key in the app.

## Run it locally

```bash
cd familytree
npm install
npm run dev     # http://localhost:5173
npm run build   # typecheck + build to dist/
```
