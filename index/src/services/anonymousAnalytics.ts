/** Optional first-party aggregate telemetry. No identity, URL, payload data, persistent queue or heartbeat. */
export const ANALYTICS_EVENTS=["page_home","page_learn","page_review","page_community","page_other","learning_start","lesson_open","lesson_complete","review_open","review_session_complete","card_answer","kanji_open","writing_complete","final_test_start","final_test_complete","final_test_pass","error_network","error_app"] as const;
export type AnalyticsEvent=typeof ANALYTICS_EVENTS[number];
export type AnalyticsSource="direct"|"search"|"social"|"internal"|"other";
export type AnalyticsLanguage="ru"|"en"|"other";
export type AnalyticsDevice="mobile"|"desktop";
export type AnalyticsSession={source:AnalyticsSource;language:AnalyticsLanguage;device:AnalyticsDevice};
export type AnalyticsConsent="yes"|"no"|"unset"|"error";
export const ANALYTICS_SESSION_MARKER="fk_first_party_analytics_session_v1";
const eventSet=new Set<string>(ANALYTICS_EVENTS);
const SEARCH=["google.com","google.ru","google.co.jp","google.co.uk","google.de","google.fr","google.com.au","google.com.br","google.co.in","google.co.kr","google.ca","google.es","google.it","google.pl","google.com.tr","yandex.ru","yandex.com","ya.ru","bing.com","duckduckgo.com","search.yahoo.com","baidu.com","ecosia.org","search.naver.com"];
const SOCIAL=["t.co","x.com","twitter.com","instagram.com","youtube.com","youtu.be","vk.com","vk.ru","t.me","telegram.me","facebook.com","fb.com","reddit.com","discord.com","linkedin.com","tiktok.com"];
const matchesHost=(host:string,allowed:readonly string[])=>allowed.some(domain=>host===domain||host.endsWith("."+domain));
/** Parse only locally; a hostname, URL or query is never retained in the event payload. */
export function classifyAnalyticsSource(referrer:unknown,ownOrigin:unknown):AnalyticsSource{
 if(typeof referrer!=="string"||!referrer.trim())return "direct";
 try{
  const url=new URL(referrer);
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password)return "other";
  const host=url.hostname.toLowerCase();
  if((typeof ownOrigin==="string"&&url.origin===ownOrigin)||host==="flashkanji.space"||host==="www.flashkanji.space")return "internal";
  if(matchesHost(host,SEARCH))return "search";
  if(matchesHost(host,SOCIAL))return "social";
 }catch{/* malformed input is unclassified, not collected */}
 return "other";
}
export function analyticsSession(referrer:unknown,ownOrigin:unknown,language:unknown,width:unknown):AnalyticsSession{
 return {source:classifyAnalyticsSource(referrer,ownOrigin),language:language==="ru"?"ru":language==="en"?"en":"other",device:typeof width==="number"&&width<=720?"mobile":"desktop"};
}
export function approvedAnalyticsBase(raw:unknown,allowLoopbackTest=false):string{
 if(raw==="https://api.flashkanji.space")return raw;
 if(!allowLoopbackTest||typeof raw!=="string")return "";
 try{const u=new URL(raw);return u.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(u.hostname)&&u.origin===raw&&!u.username&&!u.password?u.origin:"";}catch{return "";}
}
export function analyticsPageEvent(route:unknown):AnalyticsEvent{
 if(route==="home")return "page_home";
 if(route==="learn"||route==="jlpt-lesson"||route==="textbooks"||route==="manga")return "page_learn";
 if(route==="review")return "page_review";
 if(route==="community"||route==="profile")return "page_community";
 return "page_other";
}
type SessionStore=Pick<Storage,"getItem"|"setItem"|"removeItem">;
type Options={
 baseUrl:string;allowLoopbackTest?:boolean;
 consent:()=>AnalyticsConsent;enabled:()=>boolean;
 sessionInfo:()=>AnalyticsSession;
 sessionStorage?:()=>SessionStore;
 onStorageFailure?:()=>void;
 fetchImpl?:typeof fetch;
 isVisible?:()=>boolean;isOnline?:()=>boolean;
};
type Payload={v:1;consent:true;counts:Partial<Record<AnalyticsEvent,number>>;session?:AnalyticsSession};
const INITIAL_DELAY=8000,MIN_INTERVAL=5*60_000,TIMEOUT=12_000;
const MAX_EVENT=50,MAX_TOTAL=100,MAX_DEDUPE=256;
function safeSession(v:AnalyticsSession):AnalyticsSession|null{
 if(!v||!["direct","search","social","internal","other"].includes(v.source)||!["ru","en","other"].includes(v.language)||!["mobile","desktop"].includes(v.device))return null;
 return {source:v.source,language:v.language,device:v.device};
}
export class AnonymousAnalytics{
 private readonly base:string;
 private readonly fetcher:typeof fetch;
 private readonly counts=new Map<AnalyticsEvent,number>();
 private readonly dedupe=new Set<string>();
 private total=0;
 private session:AnalyticsSession|null=null;
 private started=false;
 private stopped=false;
 private suspended=false;
 private timer:ReturnType<typeof setTimeout>|null=null;
 private timeout:ReturnType<typeof setTimeout>|null=null;
 private request:AbortController|null=null;
 private lastAttempt:number|null=null;
 private readonly visibility=()=>{if(!this.visible()){this.cancelTimer();return;}this.schedule();};
 constructor(private readonly options:Options){
  this.base=approvedAnalyticsBase(options.baseUrl,options.allowLoopbackTest===true);
  this.fetcher=options.fetchImpl||fetch.bind(globalThis);
 }
 private store():SessionStore{return this.options.sessionStorage?this.options.sessionStorage():globalThis.sessionStorage;}
 private visible(){return this.options.isVisible?this.options.isVisible():typeof document==="undefined"||!document.hidden;}
 private online(){return this.options.isOnline?this.options.isOnline():typeof navigator==="undefined"||navigator.onLine!==false;}
 private permitted():boolean{
  if(this.stopped)return false;
  let consent:AnalyticsConsent;
  try{consent=this.options.consent();}catch{this.storageFailure();return false;}
  if(consent==="error"){this.storageFailure();return false;}
  if(consent!=="yes"){this.stop(true);return false;}
  if(!this.base||!this.options.enabled()){this.stop(false);return false;}
  return true;
 }
 private storageFailure(){this.stop(true);this.options.onStorageFailure?.();}
 /** No session marker or data is touched before a saved explicit grant and enabled server. */
 start():boolean{
  if(this.started)return !this.stopped;if(!this.permitted())return false;
  try{
   const storage=this.store(),marker=storage.getItem(ANALYTICS_SESSION_MARKER);
   if(marker!=="1"){
    const session=safeSession(this.options.sessionInfo());if(!session)return false;
    storage.setItem(ANALYTICS_SESSION_MARKER,"1");
    if(storage.getItem(ANALYTICS_SESSION_MARKER)!=="1")throw Error("session-marker-not-saved");
    this.session=session;
   }
  }catch{this.storageFailure();return false;}
  this.started=true;
  if(typeof document!=="undefined")document.addEventListener("visibilitychange",this.visibility);
  this.schedule();return true;
 }
 /** Deduplication keys, when supplied, are bounded memory-only hints; never payload fields. */
 record(value:unknown,dedupeKey?:string):boolean{
  if(!this.started||this.suspended||!this.permitted()||typeof value!=="string"||!eventSet.has(value))return false;
  const event=value as AnalyticsEvent,current=this.counts.get(event)||0;
  if(current>=MAX_EVENT||this.total>=MAX_TOTAL)return false;
  if(dedupeKey!==undefined){
   if(typeof dedupeKey!=="string"||dedupeKey.length>256||this.dedupe.size>=MAX_DEDUPE)return false;
   const key=event+"\u0000"+dedupeKey;if(this.dedupe.has(key))return false;this.dedupe.add(key);
  }
  this.counts.set(event,current+1);this.total++;
  this.schedule();return true;
 }
 private cancelTimer(){if(this.timer!==null)clearTimeout(this.timer);this.timer=null;}
 private discard(){this.counts.clear();this.total=0;this.session=null;}
 private suspend(){this.suspended=true;this.cancelTimer();this.discard();}
 private schedule(){
  if(!this.started||this.suspended||!this.permitted()||this.timer!==null||this.request||!this.visible()||(!this.total&&!this.session))return;
  const delay=this.lastAttempt===null?INITIAL_DELAY:Math.max(0,MIN_INTERVAL-(Date.now()-this.lastAttempt));
  this.timer=setTimeout(()=>{this.timer=null;void this.flush();},delay);
 }
 private async flush(){
  if(!this.started||this.suspended||!this.permitted()||this.request||(!this.total&&!this.session))return;
  if(!this.visible())return;if(!this.online()){this.suspend();return;}
  if(this.lastAttempt!==null&&Date.now()-this.lastAttempt<MIN_INTERVAL){this.schedule();return;}
  // Remove captured events before the request. Failed batches are never requeued.
  const body:Payload={v:1,consent:true,counts:Object.fromEntries(this.counts),...(this.session?{session:this.session}:{})};
  this.discard();this.lastAttempt=Date.now();
  const controller=new AbortController();this.request=controller;
  this.timeout=setTimeout(()=>{
   if(this.request!==controller)return;
   controller.abort();this.request=null;this.timeout=null;this.suspend();
  },TIMEOUT);
  try{
   const response=await this.fetcher(this.base+"/api/v1/analytics/events",{method:"POST",mode:"cors",cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify(body),signal:controller.signal});
   if(!this.permitted()||this.request!==controller)return;
   if(!response.ok)this.suspend();
  }catch{if(this.request===controller&&this.permitted())this.suspend();}
  finally{
   if(this.request===controller){if(this.timeout!==null)clearTimeout(this.timeout);this.timeout=null;this.request=null;if(!this.stopped)this.schedule();}
  }
 }
 /** Decline/revocation is synchronous: cancel timers, abort I/O, clear counters and marker. */
 stop(clearSessionMarker=true):void{
  if(!this.stopped){
   this.stopped=true;this.cancelTimer();if(this.timeout!==null)clearTimeout(this.timeout);this.timeout=null;
   this.request?.abort();this.request=null;this.discard();this.dedupe.clear();
   if(typeof document!=="undefined")document.removeEventListener("visibilitychange",this.visibility);
  }
  if(clearSessionMarker){try{this.store().removeItem(ANALYTICS_SESSION_MARKER);}catch{/* storage unavailable: no events are sent */}}
 }
}
