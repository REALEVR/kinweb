# Set up "Continue with Google" for FamilyTree

Google sign-in is switched on in the Supabase dashboard, with a Google OAuth client's ID and secret. The secret never goes in the app or this repository.

| What | Value |
| --- | --- |
| The app | `https://realevr.github.io/kinweb/` |
| Supabase project | `familytree` (`xkdlqxszhvzjmugqunaw`) |
| Supabase callback | `https://xkdlqxszhvzjmugqunaw.supabase.co/auth/v1/callback` |

## 1. A Google OAuth client

**Quickest: reuse the Google client you already have for Swapa.** In [Google Cloud → Clients](https://console.cloud.google.com/auth/clients), open that web client and:

- under *Authorized JavaScript origins*, make sure `https://realevr.github.io` is there;
- under *Authorized redirect URIs*, add `https://xkdlqxszhvzjmugqunaw.supabase.co/auth/v1/callback`.

Save. Google's account screen will then show that Google project's app name (for example "Swapa").

**Better for launch: a FamilyTree client of its own**, so Google's screen says FamilyTree. Create a Google Cloud project named FamilyTree, set up the Google Auth Platform (app name FamilyTree, audience External, scopes `openid`, `userinfo.email`, `userinfo.profile` only), then create a *Web application* client with the origin and redirect URI above. Publish the app (*Audience → Publish app*) so anyone with a Google account can sign in, not only test users.

## 2. Turn Google on in Supabase

1. [Supabase dashboard](https://supabase.com/dashboard) → project **familytree** → *Authentication → Sign In / Providers → Google*.
2. Switch it on, paste the **Client ID** and **Client secret**, and save.
3. Switch the **Email** provider off on the same page, so nobody can make a password account outside the app.

## 3. Allowed addresses

*Authentication → URL Configuration*:

- **Site URL:** `https://realevr.github.io/kinweb/`
- **Redirect URLs:** add `https://realevr.github.io/kinweb/**` (and `http://localhost:5173/**` for local work).

## 4. Try it

Open the app, press **Continue with Google**, pick your account. You should land on "Start with you", or on your tree if you had one on Floot.

| What you see | What to fix |
| --- | --- |
| `Unsupported provider: provider is not enabled` | Google isn't switched on in Supabase, or wasn't saved. |
| Google: `Error 400: redirect_uri_mismatch` | The redirect URI in Google must be exactly the Supabase callback above. |
| "Access blocked … has not completed the Google verification process" | The Google app is in Testing and that account isn't a test user. Add it, or publish the app. |
| Back on the app but not signed in | Add the app's address under Supabase *Redirect URLs*. |
