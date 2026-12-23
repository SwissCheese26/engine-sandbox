// Karriere (#199): the Sandbox and the career never share per-vehicle state. Every Sandbox store (vehicle setup,
// gear ratios, final drive, tyres, drive swap, E-Tuner, environment, assists, tank, trip computer, own vehicle) reads
// and writes through gameStorage(). A career drive switches it to a fresh in-memory storage for its App, so the career
// car starts in factory state (plus the career's own parts) and nothing of the drive reaches the Sandbox.
// Global preferences (settings, units, designs) and the career save itself always use localStorage directly.

/** In-memory Storage: what a career drive's App writes lives only as long as the drive. */
export class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

let scope: Storage | null = null;

/** The storage of the Sandbox stores: localStorage, or the running career drive's own one. */
export function gameStorage(): Storage | null {
  if (scope) return scope;
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Whether a career drive's storage is active (its App must not read the Sandbox's state). */
export function inCareerScope(): boolean {
  return scope !== null;
}

/** Starts a career drive's own storage; the returned function ends it (after the drive's App is disposed). */
export function enterCareerScope(st: Storage = new MemoryStorage()): () => void {
  scope = st;
  return () => {
    if (scope === st) scope = null;
  };
}
