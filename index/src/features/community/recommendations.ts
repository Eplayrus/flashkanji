import "./recommendations.css";
import {officialFromRecord,localizedOfficial,legacyOfficialLabel,type OfficialContent} from "./officialContent";
import {appendOfficialJapanese} from "./officialJapanese";

type Language = "ru"|"en";
type Surface = "home"|"community";
type Post = {id:string;author:{id:string;alias:string;official:boolean};text:string;createdAt:number;bilingual?:OfficialContent};
type Status = "idle"|"loading"|"ready"|"error"|"unavailable"|"identity"|"limited"|"expired";
type Options = {baseUrl:string;accountId:string|null;isCurrent:()=>boolean;onIdentityFailure:()=>void;fetchImpl?:typeof fetch};
const endpoint="/api/v1/community/recommendations";
const DISPLAY_TTL_MS=5*60_000;
const pick=(ru:boolean,a:string,b:string)=>ru?a:b;
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const id=(value:unknown):value is string=>typeof value==="string"&&value.length>0&&value.length<=255;
function parse(value:unknown):Post[]{
  const list=object(value).posts;if(!Array.isArray(list)||list.length>3)throw new Error("invalid_recommendations");
  const seen=new Set<string>();return list.map(value=>{const r=object(value),a=object(r.author);if(!id(r.id)||!id(a.id)||typeof a.alias!=="string"||!a.alias||[...a.alias].length>24||typeof a.official!=="boolean"||typeof r.text!=="string"||!r.text.trim()||[...r.text].length>280||typeof r.createdAt!=="number"||!Number.isFinite(new Date(r.createdAt).getTime())||seen.has(r.id))throw new Error("invalid_recommendations");const bilingual=a.official?officialFromRecord(r):undefined;if(bilingual===null)throw new Error("invalid_recommendations");seen.add(r.id);return {id:r.id,author:{id:a.id,alias:a.alias,official:a.official},text:r.text,createdAt:r.createdAt,...(bilingual?{bilingual}:{})};});
}
function elt<K extends keyof HTMLElementTagNameMap>(tag:K,className:string,text?:string):HTMLElementTagNameMap[K]{const element=document.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=text;return element;}

/** A route-local, opt-in loader. No persistent data or background polling. */
export class HomeRecommendations {
  private host:HTMLElement|null=null;
  private language:Language="en";
  private surface:Surface="home";
  private status:Status="idle";
  private posts:Post[]=[];
  private request:AbortController|null=null;
  private disposed=false;
  private started=false;
  private expiresAt=0;
  private expiryTimer:ReturnType<typeof setTimeout>|null=null;
  private visibility=()=>{if(!document.hidden)this.expireIfNeeded();};
  private readonly fetcher:typeof fetch;
  constructor(private readonly options:Options){this.fetcher=options.fetchImpl||fetch.bind(globalThis);}
  private current(){return !this.disposed&&this.options.isCurrent();}
  private click=(event:Event)=>{const target=event.target instanceof Element?event.target.closest<HTMLElement>("[data-recommendation-action]"):null;if(target?.dataset.recommendationAction==="refresh"&&this.current())void this.refresh();};
  attach(host:HTMLElement,language:Language,surface:Surface="home"){if(!this.current())return;this.expireIfNeeded();const changed=this.host!==host||this.language!==language||this.surface!==surface;if(this.host!==host){this.host?.removeEventListener("click",this.click);this.host?.replaceChildren();this.host=host;host.addEventListener("click",this.click);}this.language=language;this.surface=surface;if(changed||!host.firstChild)this.render();}
  dispose(){this.disposed=true;this.clearExpiry();document.removeEventListener("visibilitychange",this.visibility);this.request?.abort();this.request=null;this.posts=[];this.host?.removeEventListener("click",this.click);this.host?.replaceChildren();this.host=null;}
  private clearExpiry(){if(this.expiryTimer!==null)clearTimeout(this.expiryTimer);this.expiryTimer=null;this.expiresAt=0;}
  private expireIfNeeded(){if(this.current()&&this.expiresAt&&Date.now()>=this.expiresAt){this.clearExpiry();this.posts=[];this.status="expired";this.render();}}
  private armExpiry(){this.clearExpiry();if(!this.posts.length)return;this.expiresAt=Date.now()+DISPLAY_TTL_MS;this.expiryTimer=setTimeout(()=>this.expireIfNeeded(),DISPLAY_TTL_MS);}
  start(){if(this.started||!this.current())return;this.started=true;document.addEventListener("visibilitychange",this.visibility);return this.refresh();}
  async refresh(){if(!this.current()||this.request||this.status==="identity")return;
    this.clearExpiry();this.posts=[];
    if(typeof navigator!=="undefined"&&navigator.onLine===false){this.posts=[];this.status="error";this.render();return;}
    const request=new AbortController();this.request=request;this.status="loading";this.render();const timer=setTimeout(()=>request.abort(),15_000);
    try{
      const account=this.options.accountId;const response=await this.fetcher(this.options.baseUrl+endpoint,{method:"GET",mode:"cors",cache:"no-store",credentials:account?"include":"omit",headers:{Accept:"application/json",...(account?{"X-FK-Account-ID":account}:{})},signal:request.signal});
      if(!this.current()||this.request!==request)return;
      if(response.status===401||response.status===409){this.posts=[];if(!account){this.status="unavailable";return;}this.status="identity";this.render();this.options.onIdentityFailure();return;}
      if(response.status===404){this.posts=[];this.status="unavailable";return;}
      if(response.status===429){this.posts=[];this.status="limited";return;}
      if(!response.ok)throw new Error("recommendations_unavailable");
      const data=await response.json();if(!this.current()||this.request!==request)return;
      this.posts=parse(data);this.status="ready";this.armExpiry();
    }catch{if(this.current()&&this.request===request){this.posts=[];this.status="error";}}
    finally{clearTimeout(timer);if(this.request===request)this.request=null;if(this.current())this.render();}
  }
  private render(){const host=this.host;if(!host||!this.current())return;const ru=this.language==="ru";const focused=document.activeElement instanceof HTMLElement&&host.contains(document.activeElement)?document.activeElement.dataset.recommendationAction:null;
    host.hidden=false;host.dataset.recommendationStatus=this.status;host.setAttribute("aria-busy",String(this.status==="loading"));
    const head=elt("div","home-rec-header"),heading=elt("h2","",this.surface==="community"?pick(ru,"Открытые рекомендации","Public recommendations"):pick(ru,"Рекомендации сообщества","Community recommendations"));heading.tabIndex=-1;head.append(heading);
    const refresh=elt("button","btn ghost home-rec-refresh",pick(ru,"Обновить","Refresh"));refresh.type="button";refresh.dataset.recommendationAction="refresh";refresh.setAttribute("aria-disabled",String(this.status==="loading"||this.status==="identity"));head.append(refresh);
    const status=elt("p","home-rec-status");status.setAttribute("role","status");
    const labels:Record<Status,string>={idle:pick(ru,"Откройте свежие записи сообщества.","Explore recent community posts."),loading:pick(ru,"Загрузка рекомендаций…","Loading recommendations…"),ready:this.posts.length?pick(ru,"Одобренные публичные записи.","Approved public posts."):pick(ru,"Пока нет рекомендаций.","No recommendations yet."),error:pick(ru,"Рекомендации недоступны. Обучение работает как обычно.","Recommendations are unavailable. Learning works as usual."),unavailable:pick(ru,"Рекомендации пока недоступны.","Recommendations are not available yet."),identity:pick(ru,"Сеанс изменился. Проверьте вход в аккаунт.","Your session changed. Check your sign-in."),limited:pick(ru,"Лимит рекомендаций исчерпан. Обучение доступно как обычно.","Recommendation limit reached. Learning works as usual."),expired:pick(ru,"Записи могли измениться. Обновите список, чтобы увидеть актуальные рекомендации.","Posts may have changed. Refresh to see current recommendations.")};status.textContent=labels[this.status];
    const list=elt("div","home-rec-list");list.setAttribute("aria-label",pick(ru,"Публичные записи","Public posts"));
    for(const post of this.posts){const article=elt("article","home-rec-post");article.dataset.recommendationPost=post.id;const authorHead=elt("div","home-rec-author");authorHead.append(elt("strong","",post.author.alias));if(post.author.official){const badge=elt("span","home-rec-official",pick(ru,"Официальная Ева","Official Eva"));badge.dataset.recommendationOfficial="true";authorHead.append(badge);}const time=elt("time","",new Intl.DateTimeFormat(ru?"ru-RU":"en",{dateStyle:"medium"}).format(new Date(post.createdAt)));time.dateTime=new Date(post.createdAt).toISOString();authorHead.append(time);article.append(authorHead);const text=elt("p","home-rec-text",post.bilingual?localizedOfficial(post.bilingual,this.language):post.text);if(post.bilingual){text.lang=this.language;text.dataset.recommendationLocalizedText="true";}article.append(text);if(post.bilingual){const japanese=elt("p","home-rec-shared");japanese.lang="ja";japanese.dataset.recommendationJapanese="true";appendOfficialJapanese(japanese,post.bilingual.japanese,post.bilingual.readings);article.append(japanese);}else if(post.author.official){const fallback=elt("small","home-rec-field",legacyOfficialLabel(ru));fallback.dataset.recommendationLegacyOfficial="true";article.append(fallback);}list.append(article);}
    const link=elt("a","btn ghost home-rec-link",pick(ru,"Открыть сообщество","Open community"));link.href="#community";link.dataset.recommendationAction="open-community";
    host.replaceChildren(head,status,list,...(this.surface==="home"?[link]:[]));if(focused){const next=focused==="refresh"?refresh:this.surface==="home"?link:heading;next.focus({preventScroll:true});}
  }
}
