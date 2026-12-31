/** Offline-only reconciliation of JSON snapshots. The cloud is a replica, not an authority for real-money rewards. */
export type SyncProgress = Record<string, unknown>;
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };
const ABSENT = Symbol('absent');
type Maybe = Json | typeof ABSENT;
const UNSAFE = new Set(['__proto__', 'prototype', 'constructor']);
// These fields are determined by the current installation, not the account.
const LOCAL_FIELDS = new Set(['settings', 'updatedAt', 'appOpens', 'correctCombo', 'evaAutonomy']);
const SET_ARRAYS = new Set(['owned','unlockedJlptLevels','unlockedBackgrounds','unlockedEvaSprites','seen']);
const ORDERED_ARRAYS = new Set(['selected', 'selectedIndices', 'selectedTiles', 'tileKeys', 'wrongIndexes', 'mistakes', 'mistakeQuestionIds', 'recentIds', 'recentAnswers', 'recentLineIds']);
const STICKY_FLAGS = new Set(['completed', 'passed', 'opened', 'goalClaimed', 'nightVisit']);
const MAX_COUNTERS = new Set(['totalCorrect', 'totalWrong', 'bestCorrectCombo', 'totalMoonFragmentsEarned', 'best', 'bestScore', 'attempts', 'conversationCount', 'totalDialogueChoices', 'evaClicks', 'bestStreak', 'reviewCount', 'lapses', 'wrong', 'correct', 'learned', 'mastered', 'reviews', 'mistakes', 'minutes', 'answered']);
const CARD_MAPS = new Set(['cards', 'srsKanji', 'exerciseSrs', 'readingExercises', 'review']);

export class SyncMergeConflictError extends Error {
  constructor(message: string) { super(message); this.name = 'SyncMergeConflictError'; }
}
function isObj(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function own(o: Obj, key: string): Maybe { return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : ABSENT; }
function clean(value: unknown, seen = new WeakSet<object>(), depth = 0): Json {
  if (depth > 64) throw new TypeError('Progress nesting exceeds the safe limit');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object' || value === null || (!Array.isArray(value) && !isObj(value))) throw new TypeError('Progress is not a JSON value');
  if (seen.has(value)) throw new TypeError('Progress contains a cycle');
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map(item => item === undefined ? null : clean(item, seen, depth + 1));
    const result: Obj = {};
    for (const key of Object.keys(value).sort()) {
      if (UNSAFE.has(key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor)) throw new TypeError('Progress has an accessor');
      if (descriptor.value !== undefined) result[key] = clean(descriptor.value, seen, depth + 1);
    }
    return result;
  } finally { seen.delete(value); }
}
function record(value: unknown, label: string): Obj {
  if (!isObj(value)) throw new TypeError(`${label} must be a plain progress object`);
  return clean(value) as Obj;
}
function validateProgress(value: Obj): void {
  for (const field of ['xp','moonFragments','totalMoonFragmentsEarned','totalCorrect','totalWrong']) {
    if (Object.prototype.hasOwnProperty.call(value,field) && n(value[field]) === undefined)
      throw new TypeError(`Invalid progress counter: ${field}`);
  }
  for (const field of ['cards','daily','favorites','seenCards','seenKanji','lessonCompletions','achievements','dailyBonuses','readingExercises','dailyReaderCompleted','shop','kanaCourses','n5Course','n4Course','n3Course','n2Course','n1Course','learningPath','jlptLessonStudy','sentencePractice']) {
    if (Object.prototype.hasOwnProperty.call(value,field) && !isObj(value[field]))
      throw new TypeError(`Invalid progress map: ${field}`);
  }
  for (const field of ['transactions','streakHistory']) {
    if (Object.prototype.hasOwnProperty.call(value,field) && !Array.isArray(value[field]))
      throw new TypeError(`Invalid progress list: ${field}`);
  }
  const checkCardMap=(map:Json,label:string)=>{
    if(!isObj(map)||Object.values(map).some(entry=>!isObj(entry)))throw new TypeError(`Invalid SRS map: ${label}`);
    for(const entry of Object.values(map))if(isObj(entry)&&('history' in entry)&&!Array.isArray(entry.history))throw new TypeError(`Invalid review history: ${label}`);
  };
  if('cards' in value)checkCardMap(value.cards,'cards');
  if('readingExercises' in value)checkCardMap(value.readingExercises,'readingExercises');
  for(const name of ['n5Course','n4Course','n3Course','n2Course','n1Course']){
    const course=value[name];if(!isObj(course))continue;
    if('exerciseSrs' in course)checkCardMap(course.exerciseSrs,`${name}.exerciseSrs`);
    for(const field of ['completedLessons','viewedLessons','studiedKanji','srsKanji','completedExercises','writingPractice','finalTest'])
      if(field in course&&!isObj(course[field]))throw new TypeError(`Invalid course map: ${name}.${field}`);
  }
  if(isObj(value.kanaCourses)&&'courses' in value.kanaCourses){
    const courses=value.kanaCourses.courses;
    if(!isObj(courses))throw new TypeError('Invalid kana courses');
    for(const [name,course] of Object.entries(courses)){
      if(!isObj(course))throw new TypeError(`Invalid kana course: ${name}`);
      if('review' in course)checkCardMap(course.review,`${name}.review`);
    }
  }
  if(isObj(value.shop)){
    if('owned' in value.shop&&!Array.isArray(value.shop.owned))throw new TypeError('Invalid shop ownership');
    if('equipped' in value.shop&&!isObj(value.shop.equipped))throw new TypeError('Invalid shop equipment');
  }
}
function asObj(value: Maybe): Obj { return isObj(value) ? value : {}; }
function asArray(value: Maybe): Json[] { return Array.isArray(value) ? value : []; }
function n(value: unknown): number | undefined { return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined; }
function eq(a: Maybe, b: Maybe): boolean { return a === b || (a !== ABSENT && b !== ABSENT && JSON.stringify(a) === JSON.stringify(b)); }
function time(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return Number.NEGATIVE_INFINITY;
  const t = Date.parse(value); return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}
function eventTime(value: Json): number {
  if (typeof value === 'string') return time(value);
  if (!isObj(value)) return Number.NEGATIVE_INFINITY;
  return Math.max(...['lastReviewedAt','lastReview','updatedAt','completedAt','passedAt','lastInteractionAt','lastStudyDate','lastVisitDate','at','date','createdAt','enrolledAt'].map(key => time(value[key])));
}
function tie(a: Json, b: Json): Json {
  const at = eventTime(a), bt = eventTime(b);
  if (at !== bt) return at > bt ? a : b;
  // Deterministic for both device orders when neither record has a reliable timestamp.
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}
function keys(...objs: Obj[]): string[] { return [...new Set(objs.flatMap(Object.keys))].filter(key => !UNSAFE.has(key)).sort(); }

/** A stable cloud projection: no theme/language/audio preferences, session combo, local boot counters or ticking mascot. */
export function progressForCloud(value: unknown): SyncProgress {
  const result = record(value, 'Progress');
  validateProgress(result);
  for (const field of LOCAL_FIELDS) delete result[field];
  // Kana showRomaji is also a presentation preference.
  if (isObj(result.kanaCourses)) delete result.kanaCourses.settings;
  return result;
}
/** An explicit 'use cloud' selection retains device-specific fields. The caller must back up the replaced snapshot. */
export function applyCloudProgress(local: unknown, cloud: unknown): SyncProgress {
  const device = record(local, 'Local progress');
  const result = progressForCloud(cloud) as Obj;
  for (const field of LOCAL_FIELDS) if (own(device, field) !== ABSENT) result[field] = device[field];
  if (isObj(device.kanaCourses) && isObj(device.kanaCourses.settings)) {
    const kana = isObj(result.kanaCourses) ? result.kanaCourses : {};
    result.kanaCourses = { ...kana, settings: device.kanaCourses.settings };
  }
  return clean(result) as Obj;
}

// History identity ignores derived schedule/ledger balance. Those can differ when a replica is reconciled.
function reviewId(event: Json): string {
  if (isObj(event) && typeof event.at === 'string' && typeof event.rating === 'string')
    return `review:${event.at}:${event.rating}:${typeof event.decision === 'string' ? event.decision : event.rating}`;
  return `json:${JSON.stringify(event)}`;
}
function exactTxId(event: Json): string {
  if (isObj(event) && typeof event.at === 'string' && typeof event.reason === 'string')
    return `tx:${event.at}:${event.reason}:${event.xp ?? 0}:${event.coins ?? 0}`;
  return `json:${JSON.stringify(event)}`;
}
function rewardKey(event: Json): string {
  if (!isObj(event) || typeof event.reason !== 'string') return exactTxId(event);
  const reason = event.reason;
  if (/^(achievement:|customization:|learning_path:|eva_room:|eva_room_quiz:|sentence:|exercise:|jlpt_practice:|n[1-5]_(lesson|writing|grammar|reading|listening):)/.test(reason)
      || /^n[1-5]_final_(complete|pass)$/.test(reason)) return `once:${reason}`;
  // Day bonuses are once per civil day. Old logs store UTC timestamps but no explicit day ID.
  // Collapse same-day repeats conservatively; do not pretend clocks/day boundaries are perfect.
  if (/^(daily_bonus|daily_goal|streak:\d+:claim)$/.test(reason) && typeof event.at === 'string') return `day:${reason}:${event.at.slice(0, 10)}`;
  return exactTxId(event);
}
function union(a: Json[], b: Json[], identity: (x: Json) => string, prefer: (x: Json, y: Json) => Json = tie): Json[] {
  const map = new Map<string, Json>();
  for (const item of [...a, ...b]) {
    const id = identity(item), previous = map.get(id);
    map.set(id, previous === undefined ? item : prefer(previous, item));
  }
  return [...map.values()];
}
function jsonId(value: Json): string { return JSON.stringify(value); }
function byTime(a: Json, b: Json): number {
  const ta = eventTime(a), tb = eventTime(b);
  return ta === tb ? jsonId(a).localeCompare(jsonId(b)) : ta < tb ? -1 : 1;
}
function reviewHistory(l: Obj, r: Obj): Json[] {
  return union(asArray(l.history ?? ABSENT), asArray(r.history ?? ABSENT), reviewId).sort(byTime).slice(-120);
}
function newEvents(current: Json[], base: Json[], id: (v: Json) => string): Json[] {
  const known = new Set(base.map(id));
  return current.filter(event => !known.has(id(event)));
}
function ratingCorrect(event: Json): boolean | undefined {
  if (!isObj(event)) return undefined;
  const v = typeof event.decision === 'string' ? event.decision : event.rating;
  const rating = typeof v === 'string' ? v.toLowerCase() : '';
  if (['again','forgot','wrong'].includes(rating)) return false;
  if (['hard','good','easy','remember','correct'].includes(rating)) return true;
  return undefined;
}
function reviewCounter(l: Obj, r: Obj, b: Obj, field: string): number | undefined {
  const lv = n(l[field]), rv = n(r[field]), bv = n(b[field]);
  if (lv === undefined || rv === undefined) return lv ?? rv;
  if (bv === undefined || lv < bv || rv < bv) return Math.max(lv, rv);
  const bh = asArray(b.history ?? ABSENT);
  const lh = newEvents(asArray(l.history ?? ABSENT), bh, reviewId);
  const rh = newEvents(asArray(r.history ?? ABSENT), bh, reviewId);
  const count = (events: Json[]): number | undefined => {
    if (field === 'reviewCount' || field === 'reviews') return events.length;
    const flags = events.map(ratingCorrect);
    if (flags.some(flag => flag === undefined)) return undefined;
    if (field === 'correct') return flags.filter(Boolean).length;
    if (field === 'wrong') return flags.filter(flag => flag === false).length;
    if (field === 'lapses') {
      if (events.some(event => !isObj(event) || typeof event.from !== 'string')) return undefined;
      return events.filter(event => isObj(event) && ratingCorrect(event) === false && String(event.from).toLowerCase() !== 'new').length;
    }
    return undefined;
  };
  const positive = count(lh), negative = count(rh);
  if (positive === undefined || negative === undefined || positive !== lv-bv || negative !== rv-bv) return Math.max(lv,rv);
  const unique = union(lh,rh,reviewId);
  const combined = count(unique);
  if (combined === undefined) return Math.max(lv,rv);
  // The actual merged history is bounded, but both independent increments counted before truncation.
  return Math.max(lv,rv,bv + combined);
}
function isCard(l: Obj, r: Obj, path: string[]): boolean {
  return path.length >= 2 && CARD_MAPS.has(path[path.length - 2]) && [l,r].some(v => 'state' in v || 'history' in v || 'reviewCount' in v || 'dueAt' in v);
}
function cardWinner(l: Obj, r: Obj): Obj {
  const timestamp = (o: Obj) => Math.max(time(o.lastReviewedAt), time(o.lastReview), ...asArray(o.history ?? ABSENT).map(eventTime));
  const lt=timestamp(l), rt=timestamp(r);
  if (lt !== rt) return lt > rt ? l : r;
  const count = (o: Obj) => n(o.reviewCount) ?? n(o.reviews) ?? 0;
  if (count(l) !== count(r)) return count(l) > count(r) ? l : r;
  // At identical or missing review times, avoid postponing a review by arbitrarily choosing a later due date.
  const ld=time(l.dueAt ?? l.nextReview), rd=time(r.dueAt ?? r.nextReview);
  if (ld !== rd) {
    if (!Number.isFinite(ld)) return r;
    if (!Number.isFinite(rd)) return l;
    return ld < rd ? l : r;
  }
  return tie(l,r) as Obj;
}
function mergeCard(l: Obj,r: Obj,b: Obj,path: string[]): Obj {
  const history=reviewHistory(l,r), winner=cardWinner(l,r), other=winner===l?r:l;
  const result: Obj={};
  const schedule = new Set(['state','stage','dueAt','nextReview','lastReviewedAt','lastReview','lastRating','lastDecision','intervalDays','easeFactor','srsStep','successRate','selectedIndices','selectedTiles','selectedText','wrongIndexes','answers','completedAt']);
  for (const key of keys(l,r)) {
    if (key === 'history') {result.history=history;continue;}
    if (schedule.has(key)) { const value=own(winner,key);if(value!==ABSENT)result[key]=value;else if(own(other,key)!==ABSENT)result[key]=other[key];continue; }
    if (['reviewCount','reviews','correct','wrong','lapses'].includes(key) && [l[key],r[key]].some(v=>typeof v==='number')) {
      // Some reading exercises historically use a boolean 'correct' result rather than a numeric SRS counter.
      if (key==='correct' && [l[key],r[key]].some(v=>typeof v==='boolean')) {const val=own(winner,key);if(val!==ABSENT)result[key]=val;continue;}
      const merged=reviewCounter(l,r,b,key);if(merged!==undefined)result[key]=merged;continue;
    }
    const value=mergeNode(own(l,key),own(r,key),own(b,key),[...path,key],winner===l?'local':'remote');
    if (value!==ABSENT)result[key]=value;
  }
  if (!('history' in result) && history.length) result.history=history;
  const c=n(result.correct),w=n(result.wrong);
  if(c!==undefined&&w!==undefined&&c+w>0)result.successRate=Math.round(c/(c+w)*100);
  return result;
}
function mergeArray(l:Json[],r:Json[],b:Maybe,path:string[],preference:'local'|'remote'):Json[] {
  const key=path[path.length-1]||'';
  if(ORDERED_ARRAYS.has(key))return preference==='local'?l:r;
  if(key==='transactions')return union(l,r,rewardKey,chooseReward).sort((a,b)=>-byTime(a,b)).slice(0,80);
  if(key==='streakHistory')return union(l,r,v=>isObj(v)&&typeof v.date==='string'?`date:${v.date}`:jsonId(v),(a,b)=>isObj(a)&&isObj(b)&&typeof a.value==='number'&&typeof b.value==='number'?(a.value>=b.value?a:b):tie(a,b)).sort(byTime).slice(-120);
  if(key==='history'){const history=union(l,r,jsonId);return ['evaRoomQuiz','evaRelationship'].includes(path[0])?history.sort((a,b)=>-byTime(a,b)).slice(0,40):history;}
  if(key==='lineHistory')return union(l,r,jsonId).sort((a,b)=>-byTime(a,b));
  // Preserve custom entries with the same stable ID as one record, not duplicate rows. Known deletions propagate only if unchanged on the other replica.
  if(['custom','customSentences'].includes(key)&&[...l,...r].every(item=>isObj(item)&&typeof item.id==='string')) {
    const map=(v:Json[])=>Object.fromEntries(v.map(item=>[(item as Obj).id as string,item])) as Obj;
    const lm=map(l),rm=map(r),bm=map(asArray(b));const result:Json[]=[];
    for(const id of keys(lm,rm)) {
      const lv=own(lm,id),rv=own(rm,id),bv=own(bm,id);
      if(bv!==ABSENT&&((lv===ABSENT&&eq(rv,bv))||(rv===ABSENT&&eq(lv,bv))))continue;
      const value=mergeNode(lv,rv,bv,[...path,id],preference);if(value!==ABSENT)result.push(value);
    }
    return result;
  }
  if(SET_ARRAYS.has(key)) {
    const values=union(l,r,jsonId);
    if(key==='unlockedJlptLevels')return values.sort((a,b)=>jsonId(b).localeCompare(jsonId(a)));
    return values.sort((a,b)=>jsonId(a).localeCompare(jsonId(b)));
  }
  // Match a one-sided reorder without losing omitted unknown elements. Concurrent changes
  // use the timestamp-selected record first, then append remaining unique data.
  if(b!==ABSENT&&eq(l,b))return union(r,l,jsonId);
  if(b!==ABSENT&&eq(r,b))return union(l,r,jsonId);
  return preference==='local'?union(l,r,jsonId):union(r,l,jsonId);
}
function mergeNode(l:Maybe,r:Maybe,b:Maybe,path:string[],preference:'local'|'remote'='local'):Maybe {
  if(l===ABSENT||r===ABSENT){
    if(path[0]==='favorites'&&path.length===2&&b!==ABSENT&&((l===ABSENT&&eq(r,b))||(r===ABSENT&&eq(l,b))))return ABSENT;
    return l===ABSENT?r:l;
  }
  const key=path[path.length-1]||'';
  if(eq(l,r))return l;
  if(isObj(l)&&isObj(r)&&isCard(l,r,path))return mergeCard(l,r,asObj(b),path);
  if(STICKY_FLAGS.has(key)&&typeof l==='boolean'&&typeof r==='boolean')return l||r;
  if(typeof l==='number'&&typeof r==='number'&&MAX_COUNTERS.has(key))return Math.max(l,r);
  if(isObj(l)&&isObj(r)){
    const bo=asObj(b),out:Obj={};const lt=eventTime(l), rt=eventTime(r);
    const chosen=lt===rt?preference:lt>rt?'local':'remote';
    for(const k of keys(l,r)){const val=mergeNode(own(l,k),own(r,k),own(bo,k),[...path,k],chosen);if(val!==ABSENT)out[k]=val;}
    return out;
  }
  if(Array.isArray(l)&&Array.isArray(r)){if(ORDERED_ARRAYS.has(key)&&b!==ABSENT){if(eq(l,b))return r;if(eq(r,b))return l;}return mergeArray(l,r,b,path,preference);}
  if(typeof l==='string'&&typeof r==='string'&&Number.isFinite(time(l))&&Number.isFinite(time(r))) {
    if(key==='createdAt'||key==='firstVisitDate')return time(l)<time(r)?l:r;
    return time(l)>time(r)?l:r;
  }
  if(l===null&&r!==null)return r;if(r===null&&l!==null)return l;
  if(b!==ABSENT){if(eq(l,b))return r;if(eq(r,b))return l;}
  // Conflicting non-ledger state uses the most recently timestamped enclosing record; otherwise local choice.
  return preference==='local'?l:r;
}
function txAmount(event:Json,field:'xp'|'coins'):number|undefined {
  if(!isObj(event))return undefined;
  const value=event[field];return typeof value==='number'&&Number.isFinite(value)?value:undefined;
}
function chooseReward(l:Json,r:Json):Json {
  const lv=(txAmount(l,'xp')??0)+(txAmount(l,'coins')??0),rv=(txAmount(r,'xp')??0)+(txAmount(r,'coins')??0);
  if(lv!==rv)return lv<rv?l:r;return byTime(l,r)<=0?l:r;
}
function sumAmounts(events:Json[],field:'xp'|'coins',positiveOnly=false):number|undefined {
  const vals=events.map(event=>txAmount(event,field));if(vals.some(v=>v===undefined))return undefined;
  return (vals as number[]).reduce((sum,v)=>sum+(positiveOnly?Math.max(0,v):v),0);
}
function near(a:number,b:number):boolean{return Math.abs(a-b)<0.000001;}
function baseLedgerMerge(l:Obj,r:Obj,b:Obj,field:'xp'|'moonFragments'|'totalMoonFragmentsEarned'):number|undefined {
  const lv=n(l[field]),rv=n(r[field]),bv=n(b[field]);if(lv===undefined||rv===undefined||bv===undefined)return undefined;
  if(lv===bv&&rv===bv)return bv;
  const lh=asArray(l.transactions??ABSENT),rh=asArray(r.transactions??ABSENT),bh=asArray(b.transactions??ABSENT);
  const left=newEvents(lh,bh,exactTxId),right=newEvents(rh,bh,exactTxId);
  const amount=field==='xp'?'xp':'coins',pos=field==='totalMoonFragmentsEarned';
  const ls=sumAmounts(left,amount,pos),rs=sumAmounts(right,amount,pos);
  if(ls===undefined||rs===undefined||!near(ls,lv-bv)||!near(rs,rv-bv))return undefined;
  // Generic legacy lesson_completion has no lesson id in its event. Overlap is unprovable if both replicas claim it.
  if(left.some(x=>isObj(x)&&x.reason==='lesson_completion')&&right.some(x=>isObj(x)&&x.reason==='lesson_completion'))return undefined;
  const baseKeys=new Set(bh.map(rewardKey));
  const combined=union(left,right,rewardKey,chooseReward).filter(event=>!baseKeys.has(rewardKey(event)));
  const delta=sumAmounts(combined,amount,pos);return delta===undefined?undefined:bv+delta;
}
function mergeWallet(l:Obj,r:Obj,b:Obj|null,result:Obj):void {
  for(const field of ['xp','moonFragments','totalMoonFragmentsEarned'] as const){
    const lv=n(l[field]),rv=n(r[field]);if(lv===undefined||rv===undefined){if(lv!==undefined||rv!==undefined)result[field]=lv??rv as number;continue;}
    const merged=b?baseLedgerMerge(l,r,b,field):undefined;
    if(merged!==undefined){
      if(merged<0)throw new SyncMergeConflictError('Concurrent offline purchases exceed the combined Moon balance. Choose one snapshot or resolve from backup.');
      result[field]=merged;continue;
    }
    // Incomplete/legacy ledger: do not add cumulative totals, as both replicas may contain the same rewards.
    if(field==='moonFragments'){
      const bv=b?n(b[field]):undefined;
      if(bv!==undefined){if(lv===bv){result[field]=rv;continue;}if(rv===bv){result[field]=lv;continue;}if(lv<bv||rv<bv){result[field]=Math.min(lv,rv);continue;}}
      // On first binding an empty account should never erase a device balance. If both have spend evidence, favor the lower balance.
      const spend=(o:Obj)=>asArray(o.transactions??ABSENT).some(t=>(txAmount(t,'coins')??0)<0);
      if((lv>0&&rv>0&&(spend(l)||spend(r)))||(lv<=rv&&spend(l))||(rv<=lv&&spend(r))){result[field]=Math.min(lv,rv);continue;}
    }
    result[field]=Math.max(lv,rv);
  }
}
function allReviewEvents(progress:Obj):Json[] {
  const found:Json[]=[];
  const walk=(value:Json,path:string[])=>{
    if(!isObj(value))return;
    if(path.length>=2&&CARD_MAPS.has(path[path.length-2])&&isCard(value,{},path)){
      found.push(...asArray(value.history??ABSENT).filter(item=>isObj(item)&&typeof item.at==='string'&&typeof item.rating==='string'));
      return;
    }
    for(const key of Object.keys(value))walk(value[key],[...path,key]);
  };
  walk(progress,[]);
  // Some textbook stores mirror the same event into the main cards map.
  return union(found,[],reviewId);
}
function mergeProvenReviewCounters(l:Obj,r:Obj,b:Obj|null,result:Obj):void {
  if(!b)return;
  const baseline=allReviewEvents(b);
  const left=newEvents(allReviewEvents(l),baseline,reviewId),right=newEvents(allReviewEvents(r),baseline,reviewId);
  const events=union(left,right,reviewId);
  const counts=(set:Json[],correct:boolean)=>set.filter(event=>ratingCorrect(event)===correct).length;
  if([...left,...right].some(event=>ratingCorrect(event)===undefined))return;
  for(const [field,correct] of [['totalCorrect',true],['totalWrong',false]] as const){
    const lv=n(l[field]),rv=n(r[field]),bv=n(b[field]);
    if(lv!==undefined&&rv!==undefined&&bv!==undefined&&lv-bv===counts(left,correct)&&rv-bv===counts(right,correct))
      result[field]=Math.max(lv,rv,bv+counts(events,correct));
  }
  // Daily statistics use local calendar days. Apply evidence only when ISO dates agree with
  // the existing per-day increments; otherwise leave the conservative maxima intact.
  const ld=asObj(l.daily??ABSENT),rd=asObj(r.daily??ABSENT),bd=asObj(b.daily??ABSENT),out=asObj(result.daily??ABSENT);
  for(const date of keys(ld,rd)){
    const lv=asObj(own(ld,date)),rv=asObj(own(rd,date)),bv=asObj(own(bd,date)),value=asObj(own(out,date));
    const daily=(set:Json[],wrong:boolean)=>set.filter(event=>isObj(event)&&String(event.at).startsWith(date)&&(!wrong||ratingCorrect(event)===false)).length;
    for(const field of ['reviews','mistakes'] as const){
      const a=n(lv[field]),c=n(rv[field]),e=n(bv[field])??0;
      const wrong=field==='mistakes';
      if(a!==undefined&&c!==undefined&&a-e===daily(left,wrong)&&c-e===daily(right,wrong))value[field]=Math.max(a,c,e+daily(events,wrong));
    }
    if(Object.keys(value).length)out[date]=value;
  }
  if(Object.keys(out).length)result.daily=out;
}

/** Three-way merge anchored to last acknowledged cloud projection. First binding without base is conservative. */
export function mergeProgress(local:unknown,remote:unknown,base?:unknown):SyncProgress {
  const device=record(local,'Local progress');
  const l=progressForCloud(device) as Obj;
  if(remote===null||remote===undefined)return applyCloudProgress(device,l);
  const r=progressForCloud(remote) as Obj,b=base===null||base===undefined?null:progressForCloud(base) as Obj;
  // Merge record fields individually even when an entire snapshot is identical to base; preserve durable histories on imports.
  const result:Obj={};
  for(const key of keys(l,r)){
    const value=mergeNode(own(l,key),own(r,key),b?own(b,key):ABSENT,[key]);if(value!==ABSENT)result[key]=value;
  }
  if('transactions' in l||'transactions' in r)result.transactions=union(asArray(l.transactions??ABSENT),asArray(r.transactions??ABSENT),rewardKey,chooseReward).sort((x,y)=>-byTime(x,y)).slice(0,80);
  mergeWallet(l,r,b,result);
  mergeProvenReviewCounters(l,r,b,result);
  // Derived level is recalculated by the app from merged XP; never manufacture a level by addition.
  if(typeof l.level==='number'&&typeof r.level==='number')result.level=Math.max(l.level,r.level);
  return applyCloudProgress(device,result);
}
