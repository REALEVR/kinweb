import React, { createContext, useContext, useEffect, useState } from "react";
import { getSession, sb, signOut } from "./api";
import { useQueryClient } from "@tanstack/react-query";

type AuthState =
  | { type: "loading" }
  | { type: "unauthenticated" }
  | { type: "authenticated"; user: { id: string; displayName: string; email: string } };

const Ctx = createContext<{ authState: AuthState; logout: () => Promise<void> }>({
  authState: { type: "loading" },
  logout: async () => {},
});

type SessionUser = { id: string; email?: string; user_metadata?: Record<string, unknown> };
const toState = (u: SessionUser | null | undefined): AuthState =>
  u
    ? {
        type: "authenticated",
        user: {
          id: u.id,
          email: u.email ?? "",
          displayName: String(u.user_metadata?.full_name || u.user_metadata?.name || (u.email ?? "").split("@")[0] || ""),
        },
      }
    : { type: "unauthenticated" };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({ type: "loading" });
  const qc = useQueryClient();
  useEffect(() => {
    getSession().then((s) => setAuthState(toState(s?.user)), () => setAuthState({ type: "unauthenticated" }));
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") return;
      setAuthState((prev) => {
        const next = toState(session?.user);
        if (prev.type === "authenticated" && next.type === "authenticated" && prev.user.id === next.user.id) return prev;
        return next;
      });
      if (event === "SIGNED_OUT") qc.clear();
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);
  const logout = async () => {
    await signOut();
    setAuthState({ type: "unauthenticated" });
    qc.clear();
  };
  return <Ctx.Provider value={{ authState, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
