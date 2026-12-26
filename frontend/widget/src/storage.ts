/** Web storage that keeps working (in memory) when the browser blocks it. */
export class SafeStore {
  private _memory = new Map<string, string>();
  private _area: Storage | null = null;

  /** Without a kind nothing leaves memory; the dashboard preview uses that. */
  constructor(kind?: "localStorage" | "sessionStorage", private _prefix = "") {
    if (!kind) return;
    try {
      const area = window[kind];
      const probe = `${_prefix}probe`;
      area.setItem(probe, "1");
      area.removeItem(probe);
      this._area = area;
    } catch {
      // Blocked: stay in memory.
    }
  }

  get(key: string): string | null {
    try {
      if (this._area) return this._area.getItem(this._prefix + key);
    } catch {}
    return this._memory.get(key) ?? null;
  }

  set(key: string, value: string) {
    this._memory.set(key, value);
    try {
      this._area?.setItem(this._prefix + key, value);
    } catch {}
  }

  remove(key: string) {
    this._memory.delete(key);
    try {
      this._area?.removeItem(this._prefix + key);
    } catch {}
  }
}

/** Short fingerprint, used to ask for consent again when its text changes. */
export function fingerprint(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
