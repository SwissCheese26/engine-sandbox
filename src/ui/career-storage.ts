// Karriere (#42): the career drive keeps the Sandbox's stored state as it was.
import { CAREER_KEY } from "../data/career.ts";
import { SETTINGS_KEY, STORAGE_PREFIX, UNIT_OVERRIDES_KEY } from "./settings.ts";

/** Global preferences and the career itself survive a career drive; everything else belongs to the Sandbox. */
const SHARED_KEYS = new Set([CAREER_KEY, SETTINGS_KEY, UNIT_OVERRIDES_KEY]);

/**
 * The career drive runs a second App, which stores its trip computer, tank, vehicle and route under the Sandbox's
 * keys. Snapshot them before the drive and put them back after it (also on pagehide), so the Sandbox stays as it was.
 */
export function sandboxSnapshot(st: Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem"> | null = safeStorage()): () => void {
  if (!st) return () => {};
  const own = (k: string | null): k is string => !!k && k.startsWith(STORAGE_PREFIX) && !SHARED_KEYS.has(k);
  const snap = new Map<string, string>();
  for (let i = 0; i < st.length; i++) {
    const k = st.key(i);
    if (own(k)) snap.set(k, st.getItem(k) ?? "");
  }
  return () => {
    try {
      const now: string[] = [];
      for (let i = 0; i < st.length; i++) {
        const k = st.key(i);
        if (own(k) && !snap.has(k)) now.push(k);
      }
      for (const k of now) st.removeItem(k);
      for (const [k, v] of snap) st.setItem(k, v);
    } catch {
      /* storage blocked */
    }
  };
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

