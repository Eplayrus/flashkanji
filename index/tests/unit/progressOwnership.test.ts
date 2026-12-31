import { describe, expect, it } from "vitest";
import { STORAGE_KEY, LEGACY_STORAGE_KEY } from "../../src/services/storage";
import { LocalProgressOwnership, PROGRESS_OWNER_KEY, CUSTOMIZATION_KEY, EVA_KEY, LOCAL_RECOVERY_PREFIX } from "../../src/services/progressOwnership";

function memoryStorage(initial: Record<string,string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  let fail: string | null = null;
  let hook: ((key:string)=>void) | null = null;
  const storage = {
    get length() { return values.size; }, key: (i:number) => [...values.keys()][i] ?? null,
    getItem: (key:string) => values.get(key) ?? null,
    setItem: (key:string,value:string) => { if(fail === key) throw Error("quota"); hook?.(key); values.set(key,value); writes.push(key); },
    removeItem: (key:string) => { values.delete(key); }
  };
  return {storage,values,writes,failOn:(key:string|null)=>{fail=key;},beforeWrite:(fn:((key:string)=>void)|null)=>{hook=fn;}};
}
const dataset = (xp:number, item:string) => ({[STORAGE_KEY]:JSON.stringify({xp}),[CUSTOMIZATION_KEY]:JSON.stringify({owned:[item]})});
const ownerId = (storage: ReturnType<typeof memoryStorage>["storage"]) => JSON.parse(storage.getItem(PROGRESS_OWNER_KEY) || "null");

describe("local progress ownership", () => {
  it("keeps old guest v1/v2/mirrors and selects a complete new owner slot last", () => {
    const m=memoryStorage({[LEGACY_STORAGE_KEY]:'{"xp":2}',[STORAGE_KEY]:'{"xp":3}',[CUSTOMIZATION_KEY]:'{"owned":["guest"]}'});
    const tab=new LocalProgressOwnership(m.storage,()=>"generation-alice");
    expect(tab.read(STORAGE_KEY)).toBe('{"xp":3}');
    expect(tab.read(LEGACY_STORAGE_KEY)).toBe('{"xp":2}');
    expect(tab.replace(dataset(15,"alice"),"alice")).toBe(true);
    expect(m.writes[m.writes.length-1]).toBe(PROGRESS_OWNER_KEY);
    expect(ownerId(m.storage)).toEqual({accountId:"alice",generation:"generation-alice"});
    expect(tab.read(STORAGE_KEY)).toBe('{"xp":15}');
    expect(tab.read(LEGACY_STORAGE_KEY)).toBeNull();
    expect(m.storage.getItem(STORAGE_KEY)).toBe('{"xp":3}');
    expect(m.storage.getItem(CUSTOMIZATION_KEY)).toBe('{"owned":["guest"]}');
    expect(new LocalProgressOwnership(m.storage).canUse("alice")).toBe(true);
  });
  it("preserves both owner datasets, scopes recovery, and permanently rejects stale tabs", () => {
    const m=memoryStorage({[STORAGE_KEY]:'{"xp":3}'});
    const a=new LocalProgressOwnership(m.storage,()=>"generation-alice"), staleGuest=new LocalProgressOwnership(m.storage,()=>"recovery-guest");
    expect(a.replace(dataset(15,"alice"),"alice")).toBe(true);
    expect(staleGuest.write(STORAGE_KEY,'{"xp":999}')).toBe(false);
    const staleA=new LocalProgressOwnership(m.storage,()=>"recovery-alice");
    const b=new LocalProgressOwnership(m.storage,()=>"generation-bob");
    expect(b.replace(dataset(40,"bob"),"bob")).toBe(true);
    expect(staleA.canUse()).toBe(false);
    expect(staleA.write(STORAGE_KEY,'{"xp":123}')).toBe(false);
    expect(staleA.write(CUSTOMIZATION_KEY,'{"owned":["wrong"]}')).toBe(false);
    expect(staleA.write(EVA_KEY,'{"mood":"old"}')).toBe(false);
    expect(staleA.saveRecovery({progress:{xp:123}})).toBe(true);
    expect(staleA.hasRecovery()).toBe(true);
    expect(staleA.readRecoveries()).toHaveLength(1);
    expect(b.hasRecovery()).toBe(false);
    expect(b.readRecoveries()).toEqual([]);
    expect([...m.values.keys()].some(key=>key.startsWith(LOCAL_RECOVERY_PREFIX))).toBe(true);
    expect(m.storage.getItem(`${STORAGE_KEY}.owner.generation-alice`)).toBe('{"xp":15}');
    expect(b.read(STORAGE_KEY)).toBe('{"xp":40}');
    expect(b.read(CUSTOMIZATION_KEY)).toBe('{"owned":["bob"]}');
    // Even if the marker is restored, this stale tab must explicitly reload.
    m.storage.setItem(PROGRESS_OWNER_KEY,JSON.stringify({accountId:"alice",generation:"generation-alice"}));
    expect(staleA.canUse()).toBe(false);
    expect(new LocalProgressOwnership(m.storage).hasRecovery()).toBe(true);
  });
  it("does not rotate generation when the same account binds or writes", () => {
    const m=memoryStorage();
    const a=new LocalProgressOwnership(m.storage,()=>"generation-alice");
    expect(a.replace(dataset(15,"alice"),"alice")).toBe(true);
    const other=new LocalProgressOwnership(m.storage,()=>"never-used");
    expect(other.replace(dataset(16,"alice"),"alice")).toBe(true);
    expect(a.canUse("alice")).toBe(true);
    expect(a.canUse("bob")).toBe(false);
    expect(a.canUse("alice")).toBe(true);
    expect(ownerId(m.storage).generation).toBe("generation-alice");
  });
  it("fails closed if a new slot write or marker write fails", () => {
    const m=memoryStorage({[STORAGE_KEY]:'{"xp":3}'});
    const a=new LocalProgressOwnership(m.storage,()=>"generation-alice");
    m.failOn(`${CUSTOMIZATION_KEY}.owner.generation-alice`);
    expect(a.replace(dataset(15,"alice"),"alice")).toBe(false);
    expect(m.storage.getItem(PROGRESS_OWNER_KEY)).toBeNull();
    expect(m.storage.getItem(STORAGE_KEY)).toBe('{"xp":3}');
    const second=new LocalProgressOwnership(m.storage,()=>"generation-alice-2");
    m.failOn(PROGRESS_OWNER_KEY);
    expect(second.replace(dataset(15,"alice"),"alice")).toBe(false);
    expect(second.read(STORAGE_KEY)).toBe('{"xp":3}');
    expect(m.storage.getItem(PROGRESS_OWNER_KEY)).toBeNull();
  });
  it("never falls back to guest data if a selected owner slot is missing or damaged", () => {
    const marker=JSON.stringify({accountId:"alice",generation:"generation-alice"});
    const m=memoryStorage({[STORAGE_KEY]:'{"xp":99}',[PROGRESS_OWNER_KEY]:marker});
    const tab=new LocalProgressOwnership(m.storage);
    expect(tab.canUse()).toBe(false);
    expect(tab.read(STORAGE_KEY)).toBeNull();
    expect(tab.write(STORAGE_KEY,'{"xp":1}')).toBe(false);
    expect(m.storage.getItem(STORAGE_KEY)).toBe('{"xp":99}');
  });
  it("a marker switch between check and write cannot touch the new owner slot", () => {
    const m=memoryStorage();const a=new LocalProgressOwnership(m.storage,()=>"generation-alice");
    expect(a.replace(dataset(15,"alice"),"alice")).toBe(true);
    const b=new LocalProgressOwnership(m.storage,()=>"generation-bob");
    m.beforeWrite(key=>{
      if(key===`${STORAGE_KEY}.owner.generation-alice`) {
        m.beforeWrite(null);
        expect(b.replace(dataset(40,"bob"),"bob")).toBe(true);
      }
    });
    expect(a.write(STORAGE_KEY,'{"xp":999}')).toBe(false);
    expect(b.read(STORAGE_KEY)).toBe('{"xp":40}');
    expect(ownerId(m.storage).accountId).toBe("bob");
  });
});
