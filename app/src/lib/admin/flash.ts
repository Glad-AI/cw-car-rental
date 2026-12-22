/**
 * One sentence carried from one admin screen to the next ("Changes saved.").
 * sessionStorage rather than the URL, so a link can never put words on a
 * back-office page and a reload does not repeat them.
 */
import { useEffect, useState } from "react";

const KEY = "cw-admin-flash";

export function setFlash(message: string): void {
  try {
    sessionStorage.setItem(KEY, message);
  } catch {
    // Storage blocked: the change itself is visible on the page anyway.
  }
}

/** The page's notice line, seeded with whatever the previous screen left. */
export function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    try {
      const message = sessionStorage.getItem(KEY);
      if (message) setNotice(message);
      sessionStorage.removeItem(KEY);
    } catch {
      // See setFlash.
    }
  }, []);
  return [notice, setNotice] as const;
}
