import { applyCloudProgress, mergeProgress, progressForCloud, SyncMergeConflictError, type SyncProgress } from "./accountSyncMerge";

export type AccountStatus = "checking" | "guest" | "needs-bind" | "syncing" | "synced" | "offline" | "deferred" | "error";
export type AccountIdentity = { id: string; provider: string; name: string };
export type AccountProvider = { id: string; label: string };
export type CloudProgress = { version: number; progress: SyncProgress | null };
export type BindChoice = "local" | "merge" | "cloud";
type Binding = { accountId: string; version: number; base: SyncProgress; lastSyncAt: string };
type Backup = { createdAt: string; accountId: string; reason: string; local: SyncProgress; cloud: SyncProgress | null };
export type AccountView = { configured: boolean; communityEnabled: boolean; publicCommunityEnabled?: boolean; analyticsEnabled?: boolean; status: AccountStatus; providers: AccountProvider[]; account: AccountIdentity | null; pending: CloudProgress | null; previousAccount: boolean; lastSyncAt: string | null; problem: string | null; hasBackup: boolean };
export interface SyncStorage { get<T>(key: string): Promise<T | undefined>; put<T>(key: string, value: T): Promise<void>; }

const MAX_SNAPSHOT_BYTES = 1_200_000;
const AUTO_SYNC_DELAY_MS = 120_000;
const PULL_MIN_INTERVAL_MS = 120_000;
const REQUEST_TIMEOUT_MS = 20_000;
const PENDING_LOGOUT_KEY = "flashKanji.account-signout-pending.v1";
function pendingLogout(): string | null {
  try { const id=localStorage.getItem(PENDING_LOGOUT_KEY); return id && id!=="true" ? id : null; }
  catch { return null; }
}
function setPendingLogout(accountId: string | null): void {
  try { if(accountId)localStorage.setItem(PENDING_LOGOUT_KEY,accountId);else localStorage.removeItem(PENDING_LOGOUT_KEY); }
  catch { /* opaque account ID only; no credentials stored */ }
}

/** Progress remains in the existing LocalStorage key. IndexedDB stores only sync metadata, baseline and backups. */
export class IndexedDbSyncStorage implements SyncStorage {
  private opening: Promise<IDBDatabase> | null = null;
  constructor(private readonly name = "flashKanji-account-sync-v1") {}
  private open(): Promise<IDBDatabase> {
    if (this.opening) return this.opening;
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error("backup-unavailable")); return; }
      const request = indexedDB.open(this.name, 1);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("records")) request.result.createObjectStore("records"); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("backup-unavailable"));
      request.onblocked = () => reject(new Error("backup-unavailable"));
    }).catch(error => { this.opening = null; throw error; });
    this.opening = pending;
    return pending;
  }
  async get<T>(key: string): Promise<T | undefined> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly"); const request = tx.objectStore("records").get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => reject(new Error("backup-unavailable"));
      tx.onabort = () => reject(new Error("backup-unavailable"));
    });
  }
  async put<T>(key: string, value: T): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite"); tx.objectStore("records").put(value, key);
      tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(new Error("backup-unavailable"));
    });
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
export function sameProgress(a: unknown, b: unknown): boolean { return canonical(a) === canonical(b); }
export function safeAccountApiBase(raw: unknown, allowLoopbackTest = false): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const url = new URL(raw); const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return "";
    if (url.protocol === "https:" || (allowLoopbackTest && loopback && url.protocol === "http:")) return url.origin;
  } catch { /* configuration error: leave local learning untouched */ }
  return "";
}
function snapshotCloud(value: unknown): SyncProgress {
  const p = progressForCloud(value);
  if (new TextEncoder().encode(JSON.stringify(p)).length > MAX_SNAPSHOT_BYTES) throw new Error("progress-too-large");
  return p;
}
function parseCloud(value: unknown): CloudProgress {
  const record = value as Partial<CloudProgress> | null;
  if (!record || !Number.isSafeInteger(record.version) || Number(record.version) < 0) throw new Error("invalid-cloud-data");
  if (record.progress === null) return { version: Number(record.version), progress: null };
  return { version: Number(record.version), progress: snapshotCloud(record.progress) };
}
function parseAccount(value: unknown): AccountIdentity {
  const a = value as Partial<AccountIdentity> | null;
  if (!a || typeof a.id !== "string" || !a.id || a.id.length > 255 || typeof a.provider !== "string" || typeof a.name !== "string") throw new Error("invalid-account");
  return { id: a.id, provider: a.provider.slice(0, 40), name: a.name.slice(0, 120) };
}
class HttpError extends Error { constructor(readonly status: number, readonly data: unknown) { super(`http-${status}`); } }
function isAccountMismatch(error: unknown): boolean {
  return error instanceof HttpError && error.status === 409 && (error.data as {error?:unknown}|null)?.error === "account_mismatch";
}
const problemOf = (error: unknown) => error instanceof Error ? error.message : "sync-failed";
/** Unset preserves the existing provider discovery contract. An explicitly empty
 * or invalid allowlist denies all new logins, never existing session operations. */
export function parseProviderAllowlist(raw: unknown, allowLoopbackTest = false): ReadonlySet<string> | null {
  if(raw===undefined)return null;
  if(typeof raw!=="string")return new Set();
  const known=new Set(["google","yandex","github","email",...(allowLoopbackTest?["test"]:[])]);
  const ids=raw.split(",").map(id=>id.trim());
  if(ids.some(id=>!known.has(id)))return new Set();
  return new Set(ids);
}

export interface AccountSyncOptions {
  baseUrl: string;
  allowLoopbackTest?: boolean;
  /** Optional build-time restriction on new authentication providers only. */
  providerAllowlist?: string;
  getProgress: () => SyncProgress;
  applyProgress: (progress: SyncProgress) => boolean;
  canApplyProgress: () => boolean;
  /** Optional app persistence guard: false if another tab replaced the canonical snapshot owner. */
  canUseProgress?: (accountId?: string) => boolean;
  /** Explicit binding only: claim owner and apply selected snapshot in one synchronous app operation. */
  claimProgress?: (accountId: string, progress: SyncProgress) => boolean;
  onChange?: (view: AccountView) => void;
  storage?: SyncStorage;
  fetchImpl?: typeof fetch;
  autoDelayMs?: number;
  pullIntervalMs?: number;
}

/** Versioned snapshots, explicit first binding, offline-first. No provider tokens in client state. */
export class BrowserAccountSync {
  readonly apiBase: string;
  private readonly storage: SyncStorage;
  private readonly fetcher: typeof fetch;
  private readonly allowedProviders: ReadonlySet<string>|null;
  private readonly view: AccountView;
  private binding: Binding | null = null;
  private forceRebind = false;
  private busy = false;
  private epoch = 0;
  private lastPullAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private backup: Backup | null = null;
  constructor(private readonly options: AccountSyncOptions) {
    this.apiBase = safeAccountApiBase(options.baseUrl, options.allowLoopbackTest);
    this.storage = options.storage || new IndexedDbSyncStorage();
    this.fetcher = options.fetchImpl || fetch.bind(globalThis);
    const loopback = this.apiBase ? ["127.0.0.1","localhost","[::1]"].includes(new URL(this.apiBase).hostname) : false;
    this.allowedProviders = parseProviderAllowlist(options.providerAllowlist, Boolean(options.allowLoopbackTest&&loopback));
    this.view = { configured: Boolean(this.apiBase), communityEnabled:false, publicCommunityEnabled:false, analyticsEnabled:false, status: this.apiBase ? "checking" : "guest", providers: [], account: null, pending: null, previousAccount: false, lastSyncAt: null, problem: null, hasBackup: false };
  }
  getView(): AccountView { return { ...this.view, providers: this.view.providers.map(provider=>({...provider})) }; }
  private providerAllowed(provider:string):boolean {return (this.allowedProviders===null||this.allowedProviders.has(provider))&&this.view.providers.some(p=>p.id===provider);}
  private notify() { try { this.options.onChange?.(this.getView()); } catch { /* UI may be unmounted */ } }
  private update(patch: Partial<AccountView>) { Object.assign(this.view, patch); this.notify(); }
  private canUseProgress(accountId?:string): boolean { return this.options.canUseProgress?.(accountId) ?? true; }
  private assertProgressOwner(accountId?:string): void { if(!this.canUseProgress(accountId))throw new Error("local-owner-changed"); }
  private setProblem(error: unknown) {
    if(problemOf(error)==="local-owner-changed"){
      this.forceRebind=true;this.binding=null;this.backup=null;this.epoch++;
      if(this.timer){clearTimeout(this.timer);this.timer=null;}
      this.update({status:"error",pending:null,previousAccount:true,lastSyncAt:null,hasBackup:false,problem:"local-owner-changed",communityEnabled:false});
      return;
    }
    if (isAccountMismatch(error)) {
      const retry=!this.forceRebind;
      this.forceRebind=true; this.binding=null; this.backup=null; this.epoch++;
      if(this.timer){clearTimeout(this.timer);this.timer=null;}
      setPendingLogout(null);
      this.update({status:"error",account:null,pending:null,previousAccount:true,lastSyncAt:null,hasBackup:false,problem:"account-changed",communityEnabled:false});
      // Discover the newly authenticated account, but never implicitly bind a stale tab's data to it.
      // Only one rediscovery; if identity changes again, the user must retry explicitly.
      if(retry)queueMicrotask(()=>{void this.initialize();});
      return;
    }
    if (error instanceof HttpError && error.status === 401) {
      if(this.binding||this.view.account)this.forceRebind=true;
      this.binding = null; this.backup=null; this.update({ status: "guest", account: null, pending: null, hasBackup:false, problem: "session-ended" }); return;
    }
    const problem = problemOf(error); const offline = typeof navigator !== "undefined" && !navigator.onLine || problem === "network-unavailable" || problem === "request-timeout";
    this.update({ status: offline ? "offline" : "error", problem });
  }
  private async request(path: string, init: RequestInit = {}, expectedAccountId?: string): Promise<unknown> {
    if (!this.apiBase) throw new Error("sync-unconfigured");
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await this.fetcher(this.apiBase + path, { ...init, credentials: path==="/api/v1/config"?"omit":"include", mode: "cors", cache: "no-store", signal: controller.signal, headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers, ...(expectedAccountId? {"X-FK-Account-ID":expectedAccountId}: {}) } });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new HttpError(response.status, data);
      return data;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (controller.signal.aborted) throw new Error("request-timeout");
      throw new Error("network-unavailable");
    } finally { clearTimeout(timeout); }
  }
  async initialize(): Promise<void> {
    if (!this.apiBase || this.busy) return;
    if (!this.started) {
      this.started = true;
      globalThis.addEventListener?.("online", () => { if (this.view.account && this.binding) void this.syncNow(true); else void this.initialize(); });
      globalThis.addEventListener?.("offline", () => { if (this.view.account) this.update({ status: "offline", problem: "network-unavailable" }); });
      if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && this.view.account && this.binding && Date.now() - this.lastPullAt >= (this.options.pullIntervalMs || PULL_MIN_INTERVAL_MS)) void this.syncNow(true); });
    }
    this.busy = true; const epoch = this.epoch;
    const priorIdentity=this.view.account?.id||this.binding?.accountId;
    this.update({ status: "checking", problem: null, providers:[], communityEnabled:false, analyticsEnabled:false });
    try {
      this.backup=null;
      this.update({hasBackup:false});
      // Public discovery is independent of the local account/learning owner.
      // Do not access private progress or identity until ownership is verified.
      const config = await this.request("/api/v1/config") as { enabled?: boolean; providers?: unknown[]; communityEnabled?: unknown; analyticsEnabled?:unknown };
      if (epoch !== this.epoch) return;
      const providers = config?.enabled===true && Array.isArray(config.providers) ? config.providers.filter((p): p is AccountProvider => !!p && typeof p === "object" && typeof (p as AccountProvider).id === "string" && /^[a-z][a-z0-9-]{0,20}$/.test((p as AccountProvider).id) && typeof (p as AccountProvider).label === "string").filter(p=>this.allowedProviders===null||this.allowedProviders.has(p.id)).map(p => ({id:p.id,label:p.label.slice(0,50)})) : [];
      const communityEnabled=config?.enabled===true&&config?.communityEnabled===true;
      this.update({providers,communityEnabled,publicCommunityEnabled:communityEnabled,analyticsEnabled:config?.enabled===true&&config?.analyticsEnabled===true});
      this.assertProgressOwner();
      const pendingId=pendingLogout();
      if (pendingId) {
        try { await this.request("/api/v1/logout",{method:"POST",body:"{}"},pendingId); setPendingLogout(null); }
        catch (error) {
          if(isAccountMismatch(error)){setPendingLogout(null);this.forceRebind=true;}
          else {this.binding=null;this.update({status:"guest",account:null,pending:null,problem:"logout-server-pending"});return;}
        }
      }
      let account: AccountIdentity;
      try { account = parseAccount(await this.request("/api/v1/me")); }
      catch (error) { if (error instanceof HttpError && error.status === 401) { this.binding = null; this.update({status:"guest",account:null,pending:null,problem:null}); return; } throw error; }
      if (epoch !== this.epoch) return;
      const stored = await this.storage.get<Binding>("binding");
      // Preserve old-format backups, but never expose one account's cloud snapshot in another account.
      const latestKey=`backup:latest:${account.id}`;
      this.backup=await this.storage.get<Backup>(latestKey)||null;
      if(!this.backup){
        const legacy=await this.storage.get<Backup>("backup:latest");
        if(legacy?.accountId===account.id){await this.storage.put(latestKey,legacy);this.backup=legacy;}
      }
      if(this.backup?.accountId!==account.id)this.backup=null;
      this.assertProgressOwner();
      if(priorIdentity&&priorIdentity!==account.id)this.forceRebind=true;
      this.binding = !this.forceRebind && this.canUseProgress(account.id) && stored?.accountId === account.id && Number.isSafeInteger(stored.version) && stored.base ? stored : null;
      this.update({ account, previousAccount: this.forceRebind || Boolean(stored && stored.accountId !== account.id), hasBackup: Boolean(this.backup), lastSyncAt: this.binding?.lastSyncAt || null });
      if (this.binding) {
        this.update({status:"synced",pending:null});
      } else {
        this.assertProgressOwner();
        const remote = parseCloud(await this.request("/api/v1/progress",{},account.id));
        if (epoch !== this.epoch) return;
        this.assertProgressOwner();
        this.update({status:"needs-bind",pending:remote});
      }
    } catch (error) { if (epoch === this.epoch) this.setProblem(error); }
    finally { this.busy = false; }
    if (epoch === this.epoch && this.binding && this.view.account) void this.syncNow(true);
  }
  loginUrl(provider: string): string {
    if (provider === "email" || !this.providerAllowed(provider)) throw new Error("provider-unavailable");
    setPendingLogout(null);
    return `${this.apiBase}/api/v1/auth/${encodeURIComponent(provider)}/start`;
  }
  async requestEmailCode(email: string): Promise<void> {
    if (!this.providerAllowed("email")) throw new Error("provider-unavailable");
    try {
      await this.request("/api/v1/auth/email/start", { method:"POST", body:JSON.stringify({email}) });
    } catch (error) {
      if (error instanceof HttpError && error.status === 400) throw new Error("invalid-email");
      if (error instanceof HttpError && error.status === 429) throw new Error("rate-limited");
      throw error;
    }
  }
  async verifyEmailCode(email: string, code: string): Promise<void> {
    if (!this.providerAllowed("email")) throw new Error("provider-unavailable");
    try {
      await this.request("/api/v1/auth/email/verify", { method:"POST", body:JSON.stringify({email,code}) });
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) throw new Error("invalid-code");
      if (error instanceof HttpError && error.status === 429) throw new Error("rate-limited");
      throw error;
    }
    setPendingLogout(null);
    await this.initialize();
  }
  private async recordBackup(local: SyncProgress, cloud: SyncProgress | null, reason: string, first = false) {
    if (!this.view.account) throw new Error("session-ended");
    const backup: Backup = {createdAt:new Date().toISOString(),accountId:this.view.account.id,reason,local,cloud};
    // Immutable first binding checkpoint per account; last automatic checkpoint separately.
    if (first) {
      const key = `backup:first:${this.view.account.id}`;
      if (!(await this.storage.get(key))) await this.storage.put(key, backup);
    }
    await this.storage.put(`backup:latest:${backup.accountId}`, backup);
    this.backup = backup; this.update({hasBackup:true});
  }
  async downloadBackup(): Promise<{latest: Backup; originalGuest: Backup | null} | null> {
    const account=this.view.account;if(!account||!this.canUseProgress())return null;
    const latest=this.backup?.accountId===account.id?this.backup:await this.storage.get<Backup>(`backup:latest:${account.id}`)||null;
    if(!latest||latest.accountId!==account.id||this.view.account?.id!==account.id||!this.canUseProgress())return null;
    return {latest,originalGuest:await this.storage.get<Backup>(`backup:first:${latest.accountId}`)||null};
  }
  private async persistBinding(remote: CloudProgress, account: AccountIdentity) {
    if (!remote.progress) throw new Error("invalid-cloud-data");
    this.assertProgressOwner(account.id);
    const next: Binding = {accountId:account.id,version:remote.version,base:remote.progress,lastSyncAt:new Date().toISOString()};
    await this.storage.put("binding",next);
    this.assertProgressOwner(account.id);
    this.binding=next; this.forceRebind=false; this.lastPullAt=Date.now();
    this.update({lastSyncAt:next.lastSyncAt,previousAccount:false,pending:null,status:"synced",problem:null});
  }
  private async put(remote: CloudProgress, progress: SyncProgress, accountId: string): Promise<CloudProgress> {
    const data = await this.request("/api/v1/progress", {method:"PUT",body:JSON.stringify({baseVersion:remote.version,progress})},accountId);
    const result = parseCloud(data); if (!result.progress || result.version <= remote.version) throw new Error("invalid-cloud-data"); return result;
  }
  async bind(choice: BindChoice): Promise<void> {
    const account=this.view.account, preview=this.view.pending; if (!account || !preview || this.busy) return;
    if(!this.canUseProgress()){this.setProblem(new Error("local-owner-changed"));return;}
    if (!this.options.canApplyProgress()) { this.update({status:"needs-bind",problem:"return-home-to-bind"}); return; }
    this.busy=true; const epoch=this.epoch; this.update({status:"syncing",problem:null});
    try {
      const remote=parseCloud(await this.request("/api/v1/progress",{},account.id));
      if (epoch!==this.epoch) return;
      this.assertProgressOwner();
      if (remote.version!==preview.version) { this.update({status:"needs-bind",pending:remote,problem:"cloud-changed"}); return; }
      if ((choice==="cloud" || choice==="merge") && !remote.progress || choice==="local" && remote.progress) throw new Error("binding-choice-invalid");
      const local=this.options.getProgress(); const localCloud=snapshotCloud(local);
      await this.recordBackup(local,remote.progress,"first-binding",true);
      this.assertProgressOwner();
      let target: SyncProgress;
      try { target=choice==="cloud" ? applyCloudProgress(local,remote.progress) : choice==="merge" ? mergeProgress(local,remote.progress) : local; }
      catch(error){if(error instanceof SyncMergeConflictError){this.update({status:"needs-bind",pending:remote,problem:"merge-conflict"});return;}throw error;}
      const outgoing=snapshotCloud(target);
      let committed=remote;
      if (choice!=="cloud" && !sameProgress(outgoing,remote.progress)) {
        try { committed=await this.put(remote,outgoing,account.id); }
        catch (error) { if(error instanceof HttpError && error.status===409 && !isAccountMismatch(error)){this.update({status:"needs-bind",pending:parseCloud(error.data),problem:"cloud-changed"});return;}throw error; }
      }
      if (epoch!==this.epoch) return;
      this.assertProgressOwner();
      if (!this.options.canApplyProgress()) { this.update({status:"needs-bind",pending:committed,problem:"return-home-to-bind"}); return; }
      const latest=this.options.getProgress();
      // Preserve a fresh local edit that happened during the request. Cloud-only adoption
      // still has a recovery checkpoint for original guest data before replacing it.
      const resolved=sameProgress(snapshotCloud(latest),localCloud) ? applyCloudProgress(latest,committed.progress) : mergeProgress(latest,committed.progress,localCloud);
      const changed=!sameProgress(snapshotCloud(latest),snapshotCloud(resolved));
      if(changed)await this.recordBackup(latest,committed.progress,"before-cloud-apply");
      if(epoch!==this.epoch||!this.options.canApplyProgress()) {this.update({status:"needs-bind",pending:committed,problem:"return-home-to-bind"});return;}
      this.assertProgressOwner();
      const now=this.options.getProgress(); const final=sameProgress(snapshotCloud(now),snapshotCloud(latest))?resolved:mergeProgress(now,resolved,snapshotCloud(latest));
      if(this.options.claimProgress){
        if(!this.options.claimProgress(account.id,final)){this.assertProgressOwner();throw new Error("local-save-failed");}
      }else if(changed&&!this.options.applyProgress(final))throw new Error("local-save-failed");
      await this.persistBinding(committed,account);
    } catch(error){ if(epoch===this.epoch) {this.setProblem(error);if(this.view.account&&this.view.status!=="offline"&&this.view.problem!=="local-owner-changed")this.update({status:"needs-bind"});} }
    finally{this.busy=false;}
  }
  markDirty(): void {
    if (!this.binding || !this.view.account || this.busy || this.timer) return;
    if(!this.canUseProgress(this.view.account.id)){this.setProblem(new Error("local-owner-changed"));return;}
    if (typeof navigator !== "undefined" && !navigator.onLine) { if(this.view.status!=="offline")this.update({status:"offline",problem:"network-unavailable"}); return; }
    this.timer=setTimeout(()=>{this.timer=null;void this.syncNow(false);},this.options.autoDelayMs || AUTO_SYNC_DELAY_MS);
  }
  /** When the user returns to Home, retry any cloud merge deferred during study. */
  retryDeferred(): void { if(this.view.status==="deferred" && this.binding && this.options.canApplyProgress() && !this.busy) void this.syncNow(true); }
  async syncNow(pull=true): Promise<void> {
    const account=this.view.account, binding=this.binding; if(!account||!binding||this.busy)return;
    if(!this.canUseProgress(account.id)){this.setProblem(new Error("local-owner-changed"));return;}
    if(!this.options.canApplyProgress()){this.update({status:"deferred",problem:"return-home-to-sync"});return;}
    if(typeof navigator!=="undefined"&&!navigator.onLine){this.update({status:"offline",problem:"network-unavailable"});return;}
    if(this.timer){clearTimeout(this.timer);this.timer=null;}
    this.busy=true; const epoch=this.epoch;
    try {
      const initial=snapshotCloud(this.options.getProgress());
      if(!pull&&sameProgress(initial,binding.base)){this.update({status:"synced",problem:null});return;}
      this.update({status:"syncing",problem:null});
      let remote=parseCloud(await this.request("/api/v1/progress",{},account.id));
      for(let attempt=0;attempt<3;attempt++) {
        if(epoch!==this.epoch)return;
        this.assertProgressOwner(account.id);
        if(!remote.progress){this.binding=null;this.update({status:"needs-bind",pending:remote,problem:"cloud-empty"});return;}
        if(remote.version<binding.version)throw new Error("cloud-version-regressed");
        if(!this.options.canApplyProgress()){this.update({status:"deferred",problem:"return-home-to-sync"});return;}
        const local=this.options.getProgress(), localCloud=snapshotCloud(local);
        const cloudChanged=remote.version!==binding.version || !sameProgress(remote.progress,binding.base);
        const localChanged=!sameProgress(localCloud,binding.base);
        // Preserve both snapshots before computing a conflict merge, even if it cannot be resolved.
        if(cloudChanged&&localChanged)await this.recordBackup(local,remote.progress,"concurrent-conflict");
        this.assertProgressOwner(account.id);
        let desired: SyncProgress;
        try { desired=cloudChanged?(localChanged?mergeProgress(local,remote.progress,binding.base):applyCloudProgress(local,remote.progress)):local; }
        catch(error){if(error instanceof SyncMergeConflictError){this.binding=null;this.update({status:"needs-bind",pending:remote,problem:"merge-conflict"});return;}throw error;}
        const outgoing=snapshotCloud(desired);
        let committed=remote;
        if(!sameProgress(outgoing,remote.progress)){
          try {committed=await this.put(remote,outgoing,account.id);}
          catch(error){if(error instanceof HttpError&&error.status===409&&!isAccountMismatch(error)){remote=parseCloud(error.data);continue;}throw error;}
        }
        if(epoch!==this.epoch)return;
        this.assertProgressOwner(account.id);
        if(!this.options.canApplyProgress()){this.update({status:"deferred",problem:"return-home-to-sync"});return;}
        const latest=this.options.getProgress();const latestCloud=snapshotCloud(latest);
        const resolved=sameProgress(latestCloud,localCloud)?applyCloudProgress(latest,committed.progress):mergeProgress(latest,committed.progress,localCloud);
        if(!sameProgress(latestCloud,snapshotCloud(resolved))){
          await this.recordBackup(latest,committed.progress,"before-cloud-apply");
          if(epoch!==this.epoch||!this.options.canApplyProgress()){this.update({status:"deferred",problem:"return-home-to-sync"});return;}
          this.assertProgressOwner(account.id);
          const now=this.options.getProgress(); const final=sameProgress(snapshotCloud(now),latestCloud)?resolved:mergeProgress(now,resolved,latestCloud);
          if(!this.options.applyProgress(final))throw new Error("local-save-failed");
        }
        await this.persistBinding(committed,account);
        return;
      }
      throw new Error("concurrent-update");
    } catch(error){if(epoch===this.epoch)this.setProblem(error);}
    finally{
      this.busy=false;
      if(epoch===this.epoch&&this.binding&&this.view.account&&this.view.status==="synced"){
        try{this.assertProgressOwner(account.id);if(!sameProgress(snapshotCloud(this.options.getProgress()),this.binding.base))this.markDirty();}catch(error){this.setProblem(error);}
      }
    }
  }
  async logout(): Promise<void> {
    const account=this.view.account;if(this.busy||!account)return;
    if(!this.canUseProgress()){this.setProblem(new Error("local-owner-changed"));return;}
    this.busy=true;this.epoch++;if(this.timer){clearTimeout(this.timer);this.timer=null;}
    setPendingLogout(account.id);
    this.binding=null;this.backup=null;this.update({status:"guest",account:null,pending:null,problem:null,lastSyncAt:null,previousAccount:false,hasBackup:false});
    try{await this.request("/api/v1/logout",{method:"POST",body:"{}"},account.id);setPendingLogout(null);}
    catch(error){if(isAccountMismatch(error))this.setProblem(error);else this.update({status:"guest",account:null,problem:"logout-server-pending"});}finally{this.busy=false;}
  }
  async exportAccount(): Promise<unknown> {
    const account=this.view.account;if(!account)throw new Error("session-ended");
    if(!this.canUseProgress()){const error=new Error("local-owner-changed");this.setProblem(error);throw error;}
    try{return await this.request("/api/v1/account/export",{},account.id);}
    catch(error){if(isAccountMismatch(error))this.setProblem(error);throw error;}
  }
  async deleteAccount(): Promise<void> {
    if(!this.view.account||this.busy)return;
    if(!this.canUseProgress()){this.setProblem(new Error("local-owner-changed"));return;}
    const accountId=this.view.account.id;
    this.busy=true;this.epoch++;if(this.timer){clearTimeout(this.timer);this.timer=null;}
    try{
      await this.request("/api/v1/account/delete",{method:"POST",body:JSON.stringify({confirm:"DELETE_ACCOUNT"})},accountId);
      this.binding=null;this.backup=null;this.update({status:"guest",account:null,pending:null,lastSyncAt:null,previousAccount:false,problem:null,hasBackup:false});
      try { const stored=await this.storage.get<Binding>("binding"); if(this.canUseProgress()&&stored?.accountId===accountId)await this.storage.put("binding",null); } catch { /* The deleted server account cannot be restored by a stale local association. */ }
    }catch(error){this.setProblem(error);}finally{this.busy=false;}
  }
}
