/** Community session barrier is independent of local progress ownership.
 * It stores only an opaque random generation and a pending flag, never identity. */
export const COMMUNITY_SESSION_KEY = "flashKanji.communitySession.v1";
type Access = Pick<Storage,"getItem"|"setItem">;
type Marker = {generation:string;pending:boolean};
function parse(raw:string|null):Marker|null {
  if(raw===null)return null;
  const value=JSON.parse(raw) as Partial<Marker>|null;
  if(!value||typeof value.generation!=="string"||!/^[a-zA-Z0-9-]{8,100}$/.test(value.generation)||typeof value.pending!=="boolean")throw new Error("community-session-invalid");
  return {generation:value.generation,pending:value.pending};
}
function randomId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)), x=>x.toString(16).padStart(2,"0")).join("");}
export class CommunitySessionGeneration {
  private raw:string|null=null;
  private ready=false;
  private stale=false;
  constructor(private readonly storage:Access|null,private readonly makeId=randomId){
    try{if(!storage)return;this.raw=storage.getItem(COMMUNITY_SESSION_KEY);parse(this.raw);this.ready=true;}catch{/* Fail closed. */}
  }
  current():boolean {
    if(!this.ready||this.stale||!this.storage)return false;
    try{if(this.storage.getItem(COMMUNITY_SESSION_KEY)!==this.raw){this.stale=true;return false;}return parse(this.raw)?.pending!==true;}catch{this.stale=true;return false;}
  }
  /** Explicit account operations establish a new barrier before the cookie can change. */
  begin():string|null {
    if(!this.storage)return null;
    try{const generation=this.makeId();const value=JSON.stringify({generation,pending:true});this.storage.setItem(COMMUNITY_SESSION_KEY,value);this.raw=value;this.ready=true;this.stale=false;return generation;}catch{this.stale=true;return null;}
  }
  /** A completion always changes the generation; an overlapping older completion
   * cannot make its own tab current after the newer transition. */
  finish(generation:string|null):boolean {
    if(!this.storage||!generation){this.stale=true;return false;}
    try{const actual=parse(this.storage.getItem(COMMUNITY_SESSION_KEY));const owns=actual?.generation===generation&&actual.pending;
      // A stale completion during a newer pending transition must not open
      // the barrier, even to a newly opened tab. The newer finish will rotate.
      if(!owns&&actual?.pending){this.stale=true;return false;}
      const marker=JSON.stringify({generation:this.makeId(),pending:false});this.storage.setItem(COMMUNITY_SESSION_KEY,marker);
      if(!owns){this.stale=true;return false;}this.raw=marker;this.ready=true;this.stale=false;return true;
    }catch{this.stale=true;return false;}
  }
  /** Publish an observed identity change only from an already-current tab. */
  observedChange():boolean {if(!this.current())return false;return this.finish(this.begin());}
}
