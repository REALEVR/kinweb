import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEMO_ACCOUNTS } from "../demo/mockApi";

/**
 * Shown on every page of the demo build. It says plainly that the families
 * are invented and nothing is saved, and lets a visitor switch between the
 * sample accounts to see how the privacy rules change what each person sees.
 */
export function DemoBanner() {
  const { user, signIn, signOut } = useAuth();
  const navigate = useNavigate();
  const current = user ? DEMO_ACCOUNTS.find((a) => user.email.startsWith(a.key))?.key : "anon";

  async function become(key: string) {
    if (key === "anon") { signOut(); navigate("/"); return; }
    await signIn(`${key}@example.com`, "password123");
    navigate(key === "moderator" ? "/moderation" : "/me");
  }

  return (
    <div className="demo-banner" role="note">
      <div className="demo-inner">
        <p><strong>Demo.</strong> Every family here is invented, and nothing you do is saved.</p>
        <div className="demo-switch" role="group" aria-label="See it as">
          <span>See it as</span>
          {DEMO_ACCOUNTS.map((a) => (
            <button key={a.key} type="button" title={a.who}
              className={current === a.key ? "demo-on" : undefined} aria-pressed={current === a.key}
              onClick={() => become(a.key)}>{a.label}</button>
          ))}
          <button type="button" className={current === "anon" ? "demo-on" : undefined} aria-pressed={current === "anon"}
            title="What anyone on the internet would see" onClick={() => become("anon")}>Signed out</button>
        </div>
      </div>
    </div>
  );
}
