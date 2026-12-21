import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";

interface GoogleId {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode: "popup" }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
}
declare global {
  interface Window { google?: { accounts?: { id?: GoogleId } } }
}

let script: Promise<GoogleId> | null = null;
function loadGoogle(): Promise<GoogleId> {
  script ??= new Promise<GoogleId>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => {
      const id = window.google?.accounts?.id;
      if (id) resolve(id); else reject(new Error("Google sign-in didn't load"));
    };
    s.onerror = () => { script = null; s.remove(); reject(new Error("Google sign-in didn't load")); };
    document.head.appendChild(s);
  });
  return script;
}

/** Google's own sign-in button. Shows nothing when Google is off or blocked: email still works. */
export function GoogleButton({ onCredential }: { onCredential: (credential: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(onCredential);
  latest.current = onCredential;
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const { googleClientId } = await api<{ googleClientId: string | null }>("/api/config");
      if (!googleClientId || !live) return;
      const id = await loadGoogle();
      if (!live || !box.current) return;
      id.initialize({ client_id: googleClientId, ux_mode: "popup", callback: (r) => latest.current(r.credential) });
      box.current.replaceChildren();
      id.renderButton(box.current, {
        theme: "outline", size: "large", text: "continue_with", logo_alignment: "left",
        width: Math.min(400, Math.max(200, box.current.parentElement?.clientWidth ?? 300)),
      });
      setShown(true);
    })().catch(() => { /* the email form is always there */ });
    return () => { live = false; };
  }, []);

  return (
    <>
      <div ref={box} className="google-button" />
      {shown && <p className="or"><span>or use your email</span></p>}
    </>
  );
}
