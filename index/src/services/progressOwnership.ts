import { STORAGE_KEY, LEGACY_STORAGE_KEY } from "./storage";

export const PROGRESS_OWNER_KEY = "flashKanji.progressOwner.v1";
export const LOCAL_RECOVERY_PREFIX = "flashKanji.progress.stale.v1.";
export const CUSTOMIZATION_KEY = "flashkanji_customization";
export const EVA_KEY = "flashkanji_eva_state_v2";

type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
type Owner = { accountId: string; generation: string };
type Dataset = Record<string, string>;
const localKeys = new Set([STORAGE_KEY, CUSTOMIZATION_KEY, EVA_KEY]);
const ownerSlot = (key: string, owner: Owner | null) => owner ? `${key}.owner.${owner.generation}` : key;

function parseOwner(raw: string | null): Owner | null {
  if (raw === null) return null;
  const value = JSON.parse(raw) as Partial<Owner> | null;
  if (!value || typeof value.accountId !== "string" || !value.accountId || value.accountId.length > 255 ||
    typeof value.generation !== "string" || !/^[a-zA-Z0-9-]{8,100}$/.test(value.generation)) throw new Error("local-owner-changed");
  return { accountId: value.accountId, generation: value.generation };
}
function randomId(): string { return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join(""); }

/** The active marker is a pointer, never the progress payload. Every bound
 * identity generation gets its own slots, so a stale tab cannot overwrite
 * another generation even if ownership changes between check and setItem. */
export class LocalProgressOwnership {
  private raw: string | null = null;
  private owner: Owner | null = null;
  private ready = false;
  private stale = false;
  private recoveryId: string | null = null;
  constructor(private readonly storage: StorageAccess | null, private readonly makeId = randomId) {
    try {
      if (!storage) return;
      this.raw = storage.getItem(PROGRESS_OWNER_KEY);
      this.owner = parseOwner(this.raw);
      if (this.owner) {
        const record = JSON.parse(storage.getItem(ownerSlot(STORAGE_KEY, this.owner)) || "null");
        if (!record || typeof record !== "object" || Array.isArray(record)) return;
      }
      this.ready = true;
    } catch { /* Fail closed, never fall back to another owner's guest data. */ }
  }
  get accountId(): string | null { return this.owner?.accountId || null; }
  canUse(accountId?: string): boolean {
    if (!this.ready || this.stale || !this.storage) return false;
    try {
      if (this.storage.getItem(PROGRESS_OWNER_KEY) !== this.raw) { this.stale = true; return false; }
      return accountId === undefined || this.owner?.accountId === accountId;
    } catch { this.stale = true; return false; }
  }
  read(key: string): string | null {
    if (!this.ready || !this.storage) return null;
    // Bound users must not fall through to guest v1 when a bound slot is absent.
    if (this.owner && key === LEGACY_STORAGE_KEY) return null;
    return this.storage.getItem(ownerSlot(key, this.owner));
  }
  write(key: string, value: string): boolean {
    if (!localKeys.has(key) || !this.canUse() || !this.storage) return false;
    const slot = ownerSlot(key, this.owner);
    try { this.storage.setItem(slot, value); return this.canUse(); }
    catch { return false; }
  }
  /** Stage all values in separate slots before switching the marker. Same
   * identity uses its existing generation. If storage is full, the original
   * active data/marker are untouched; orphan staged values are not deleted. */
  replace(values: Dataset, accountId?: string): boolean {
    if (!this.canUse() || !this.storage || !Object.keys(values).every(key => localKeys.has(key))) return false;
    const storage = this.storage;
    const changed = Boolean(accountId && accountId !== this.owner?.accountId);
    let next = this.owner;
    const prior: {key:string; value:string|null; attempted:string}[] = [];
    try {
      if (changed) {
        next = { accountId: accountId!, generation: this.makeId() };
        if (!parseOwner(JSON.stringify(next))) return false;
        // Never reuse an earlier owner's slot even on an accidental ID collision.
        if ([...localKeys].some(key => storage.getItem(ownerSlot(key, next)) !== null)) return false;
      }
      if (changed && (!(STORAGE_KEY in values) || !(CUSTOMIZATION_KEY in values))) return false;
      const nextRaw = changed ? JSON.stringify(next) : this.raw;
      for (const [key, value] of Object.entries(values)) {
        const slot = ownerSlot(key, next);
        prior.push({ key: slot, value: storage.getItem(slot), attempted: value });
        storage.setItem(slot, value);
      }
      if (!this.canUse()) return false;
      if (changed) {
        storage.setItem(PROGRESS_OWNER_KEY, nextRaw!);
        if (storage.getItem(PROGRESS_OWNER_KEY) !== nextRaw) return false;
        this.raw = nextRaw;
        this.owner = next;
      }
      return this.canUse();
    } catch {
      // Same-generation failure: only restore a value if it is still our exact
      // attempted value and this generation is active. Never write other slots.
      if (!changed && this.canUse()) for (const item of prior.reverse()) {
        try {
          if (storage.getItem(item.key) !== item.attempted) continue;
          if (item.value === null) storage.removeItem(item.key); else storage.setItem(item.key, item.value);
        } catch { /* The controller retains its pre-transfer recovery snapshot. */ }
      }
      return false;
    }
  }
  private get recoveryPrefix(): string {
    // Prior-account local recovery stays available to that same identity, but is
    // never listed or downloaded by an unrelated account's modal.
    return `${LOCAL_RECOVERY_PREFIX}${this.owner ? `account-${encodeURIComponent(this.owner.accountId)}` : "guest"}.`;
  }
  saveRecovery(snapshot: unknown): boolean {
    try {
      if (!this.storage) return false;
      this.recoveryId ||= this.makeId();
      this.storage.setItem(this.recoveryPrefix + this.recoveryId, JSON.stringify({createdAt:new Date().toISOString(),snapshot}));
      return true;
    } catch { return false; }
  }
  hasRecovery(): boolean {
    try { if (this.storage) for (let i=0;i<this.storage.length;i++) if (this.storage.key(i)?.startsWith(this.recoveryPrefix)) return true; }
    catch { /* storage unavailable */ }
    return false;
  }
  readRecoveries(): unknown[] {
    const results: unknown[] = [];
    try {
      if (this.storage) for (let i=0;i<this.storage.length;i++) {
        const key = this.storage.key(i);
        if (!key?.startsWith(this.recoveryPrefix)) continue;
        try { const raw = this.storage.getItem(key); if (raw) results.push(JSON.parse(raw)); } catch { /* retain damaged source */ }
      }
    } catch { /* storage unavailable */ }
    return results;
  }
}
