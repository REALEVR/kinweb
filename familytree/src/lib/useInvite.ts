import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { claimInvite, inviteLookup, myInvite, sendFeedback } from "./api";

const STORAGE_KEY = "familytree.invite";
const CODE_RE = /^[a-z0-9]{6,16}$/;

/** Reads ?invite=CODE from the address, remembers it for after sign-in, and returns the code (if any). */
export function readInviteCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("invite")?.trim().toLowerCase() ?? "";
    if (CODE_RE.test(fromUrl)) {
      window.localStorage.setItem(STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const saved = window.localStorage.getItem(STORAGE_KEY) ?? "";
    return CODE_RE.test(saved) ? saved : null;
  } catch {
    return null;
  }
}

function forgetInviteCode() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    const url = new URL(window.location.href);
    if (url.searchParams.has("invite")) {
      url.searchParams.delete("invite");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  } catch {
    /* ignore */
  }
}

export const useInviteLookup = (code: string | null) =>
  useQuery({
    queryKey: ["invite-lookup", code],
    queryFn: () => inviteLookup(code!),
    enabled: !!code,
    staleTime: Infinity,
    retry: false,
  });

export const useMyInvite = (enabled: boolean) =>
  useQuery({ queryKey: ["invite-mine"], queryFn: () => myInvite(), enabled, staleTime: 60_000 });

/** After sign-in, records once that this person joined through someone's link. */
export function useClaimInviteOnce() {
  const done = useRef(false);
  const claim = useMutation({ mutationFn: (code: string) => claimInvite(code) });
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const code = readInviteCode();
    if (!code) return;
    claim.mutate(code, { onSettled: () => forgetInviteCode() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export const useSendFeedback = () => useMutation({ mutationFn: (i: { message: string }) => sendFeedback(i) });

export function inviteLink(code: string) {
  return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(code)}`;
}

export function inviteMessage(link: string) {
  return `I've started our family tree on FamilyTree. Start yours too and add the relatives, clans and home places you know. It's free and private: ${link}`;
}
