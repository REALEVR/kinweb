import { useEffect } from "react";

/** Sets the tab title. Every page gets one, so history and tabs are legible. */
export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · Kinweb` : "Kinweb — your family web";
  }, [title]);
}
