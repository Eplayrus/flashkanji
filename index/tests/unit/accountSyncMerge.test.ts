import { describe, expect, it } from 'vitest';
import { applyCloudProgress, mergeProgress, progressForCloud, SyncMergeConflictError, type SyncProgress } from '../../src/services/accountSyncMerge';
import { calculateNextProgress, migrateCardProgress } from '../../src/services/srs';
const d = (minute: number) => new Date(Date.UTC(2026, 11, 31, 8, minute)).toISOString();
const tx = (at: string, reason: string, xp: number, coins: number, balance=0) => ({at,reason,xp,coins,balance});
const snapshot = (extra: SyncProgress = {}): SyncProgress => ({xp: 0, moonFragments: 0, totalMoonFragmentsEarned: 0, cards: {}, daily: {}, transactions: [], totalCorrect: 0,totalWrong: 0, ...extra});
const srs = (rating: 'good'|'again', minute: number, before = migrateCardProgress({})) => calculateNextProgress(before,rating,rating,new Date(d(minute)));
const card=(p:SyncProgress,id='a')=>(p.cards as Record<string,ReturnType<typeof srs>>)[id];

describe('account sync projection and safety',()=>{
  it('keeps installation settings, kana display preference and timers on the current device',()=>{
    const local=snapshot({settings:{theme:'dark'},updatedAt:d(1),appOpens:9,correctCombo:4,evaAutonomy:{nextSpeakAt:d(2)},kanaCourses:{settings:{showRomaji:false},courses:{}}});
    const cloud=progressForCloud({...local, settings:{theme:'light'},appOpens:100,correctCombo:20});
    expect(cloud).not.toHaveProperty('settings');expect(cloud).not.toHaveProperty('updatedAt');expect(cloud).not.toHaveProperty('appOpens');expect(cloud).not.toHaveProperty('evaAutonomy');expect(cloud).not.toHaveProperty('correctCombo');expect(cloud.kanaCourses).not.toHaveProperty('settings');
    const applied=applyCloudProgress(local,{...cloud,xp:50});
    expect(applied).toMatchObject({xp:50,settings:{theme:'dark'},updatedAt:d(1),appOpens:9,correctCombo:4,evaAutonomy:{nextSpeakAt:d(2)},kanaCourses:{settings:{showRomaji:false}}});
    expect(local.xp).toBe(0);
  });
  it('canonicalizes object keys and blocks prototype poisoning, even nested',()=>{
    const a=JSON.parse('{"z":1,"cards":{"__proto__":{"polluted":true},"a":{"constructor":{"bad":true},"xp":2}},"__proto__":{"injected":true}}');
    const b={cards:{a:{xp:2}},z:1};
    expect(JSON.stringify(progressForCloud(a))).toBe(JSON.stringify(progressForCloud(b)));
    expect(({} as Record<string,unknown>).polluted).toBeUndefined();
  });
  it('rejects malformed, cyclic or non-JSON input rather than overwriting local progress',()=>{
    for (const bad of [false,'{}',[],123,new Date()]) expect(()=>progressForCloud(bad)).toThrow(TypeError);
    expect(()=>applyCloudProgress({},null)).toThrow(TypeError);
    expect(()=>mergeProgress([],{})).toThrow(TypeError);
    expect(()=>progressForCloud({xp:Infinity})).toThrow(TypeError);
    for(const malformed of [{xp:-1},{cards:[]},{cards:{a:'bad'}},{cards:{a:{history:'bad'}}},{n5Course:{exerciseSrs:[]}},{kanaCourses:{courses:[]}},{shop:{owned:'bad'}}]) expect(()=>progressForCloud(malformed)).toThrow(TypeError);
    const cyclic:SyncProgress={};cyclic.self=cyclic;expect(()=>progressForCloud(cyclic)).toThrow(TypeError);
    const access={get secret(){throw new Error('must not invoke');}};expect(()=>progressForCloud(access)).toThrow('accessor');
  });
  it('accepts empty cloud as no account progress and does not erase the local snapshot',()=>{
    const local=snapshot({xp:234,unknownField:{hello:'world'},settings:{theme:'light'}});
    expect(mergeProgress(local,null)).toEqual(local);
  });
  it('explicit cloud choice replaces study data but retains device preferences',()=>{
    const result=applyCloudProgress(snapshot({xp:50,cards:{a:srs('good',1)},settings:{language:'ru'}}),snapshot({xp:100,cards:{b:srs('again',2)},settings:{language:'en'}}));
    expect(result.xp).toBe(100);expect(result.cards).not.toHaveProperty('a');expect(result.cards).toHaveProperty('b');expect(result.settings).toEqual({language:'ru'});
  });
});

describe('account sync first binding and three-way merge',()=>{
  it('unions independent study records, kana, reading, lessons, achievements, shop ownership, and unknown fields without summing a duplicated balance',()=>{
    const local=snapshot({xp:70,moonFragments:14,cards:{a:srs('good',1)},n5Course:{completedLessons:{one:d(1)},exerciseSrs:{exA:srs('good',1)}},kanaCourses:{courses:{hiragana:{review:{ka:srs('good',1)}}}},dailyReaderCompleted:{storyA:d(1)},achievements:{one:d(1)},shop:{owned:['hat']},future:{x:{old:3}},transactions:[tx(d(1),'achievement:one',10,1)]});
    const remote=snapshot({xp:80,moonFragments:20,cards:{b:srs('again',2)},n5Course:{completedLessons:{two:d(2)},exerciseSrs:{exB:srs('again',2)}},kanaCourses:{courses:{katakana:{review:{ka:srs('again',2)}}}},dailyReaderCompleted:{storyB:d(2)},achievements:{two:d(2)},shop:{owned:['coat']},future:{x:{new:4}},transactions:[tx(d(2),'achievement:one',10,1),tx(d(3),'achievement:two',10,1)]});
    const merged=mergeProgress(local,remote);
    expect(merged.xp).toBe(80);expect(merged.moonFragments).toBe(20);
    expect(Object.keys(merged.cards as object)).toEqual(['a','b']);
    expect(merged.n5Course).toMatchObject({completedLessons:{one:d(1),two:d(2)},exerciseSrs:{exA:{reviewCount:1},exB:{reviewCount:1}}});
    expect(merged.kanaCourses).toMatchObject({courses:{hiragana:{review:{ka:{reviewCount:1}}},katakana:{review:{ka:{reviewCount:1}}}}});
    expect(merged.dailyReaderCompleted).toEqual({storyA:d(1),storyB:d(2)});expect(merged.achievements).toEqual({one:d(1),two:d(2)});
    expect(new Set((merged.shop as {owned:string[]}).owned)).toEqual(new Set(['hat','coat']));
    expect(merged.future).toEqual({x:{old:3,new:4}});expect(merged.transactions).toHaveLength(2);
    expect(Object.keys(local.cards as object)).toEqual(['a']);
  });
  it('retains explicit local favorite deletion when the remote has not changed it and does not erase omitted durable cards',()=>{
    const before=snapshot({cards:{a:srs('good',1)},favorites:{one:d(1),two:d(1)},future:{old:true}});
    const local=snapshot({cards:{},favorites:{two:d(1)},future:{extra:true}});
    const remote=snapshot({cards:before.cards,favorites:{one:d(1),two:d(2),three:d(3)},future:before.future});
    const merged=mergeProgress(local,remote,before);
    expect(merged.favorites).toEqual({two:d(2),three:d(3)});expect(merged.cards).toHaveProperty('a');expect(merged.future).toEqual({old:true,extra:true});
  });
  it('three-way non-overlap changes survive, ordered answer selections are not unioned',()=>{
    const base=snapshot({sentencePractice:{selected:[1,2],checked:false,customDraft:{jp:'original',ru:'original'}}});
    const local=snapshot({sentencePractice:{selected:[3],checked:false,customDraft:{jp:'new jp',ru:'original'}}});
    const remote=snapshot({sentencePractice:{selected:[1,2],checked:true,customDraft:{jp:'original',ru:'new ru'}}});
    expect(mergeProgress(local,remote,base).sentencePractice).toMatchObject({selected:[3],checked:true,customDraft:{jp:'new jp',ru:'new ru'}});
  });
  it('merges same-card independent reviews with history, latest schedule, accurate proven counts and global counters',()=>{
    const baseCard=srs('good',1);
    const base=snapshot({cards:{a:baseCard},totalCorrect:1,totalWrong:0,daily:{'2026-12-31':{reviews:1,mistakes:0}}});
    const ld=srs('good',2,baseCard),rd=srs('again',3,baseCard);
    const local=snapshot({cards:{a:ld},totalCorrect:2,totalWrong:0,daily:{'2026-12-31':{reviews:2,mistakes:0}}});
    const remote=snapshot({cards:{a:rd},totalCorrect:1,totalWrong:1,daily:{'2026-12-31':{reviews:2,mistakes:1}}});
    const merged=mergeProgress(local,remote,base), a=card(merged);
    expect(a.reviewCount).toBe(3);expect(a.history).toHaveLength(3);expect(a.correct).toBe(2);expect(a.wrong).toBe(1);expect(a.lapses).toBe(rd.lapses);
    expect(a.dueAt).toBe(rd.dueAt);expect(a.state).toBe('Learning');expect(a.successRate).toBe(67);
    expect(merged.totalCorrect).toBe(2);expect(merged.totalWrong).toBe(1);expect(merged.daily).toEqual({'2026-12-31':{reviews:3,mistakes:1}});
    expect(mergeProgress(merged,merged,merged)).toEqual(merged);
  });
  it('determines independent correct-answer deltas even when both branches reach the same numeric total',()=>{
    const base=snapshot({cards:{a:migrateCardProgress({}),b:migrateCardProgress({})}});
    const local=snapshot({cards:{a:srs('good',1),b:migrateCardProgress({})},totalCorrect:1});
    const remote=snapshot({cards:{a:migrateCardProgress({}),b:srs('good',2)},totalCorrect:1});
    expect(mergeProgress(local,remote,base).totalCorrect).toBe(2);
  });
  it('deduplicates replayed history and conservatively keeps counters with incomplete legacy histories',()=>{
    const baseCard=srs('good',1), reviewed=srs('good',2,baseCard);
    const base=snapshot({cards:{a:baseCard}}),local=snapshot({cards:{a:reviewed}}),remote=snapshot({cards:{a:{...reviewed,extra:'other'}}});
    const replay=card(mergeProgress(local,remote,base));expect(replay.reviewCount).toBe(2);expect(replay.history).toHaveLength(2);
    const legacy={...reviewed,reviewCount:50,correct:50,history:[]};
    const result=card(mergeProgress(snapshot({cards:{a:legacy}}),remote,base));expect(result.reviewCount).toBe(50);expect(result.history).toHaveLength(2);
  });
  it('does not double count rewards without complete evidence; deduplicates unique achievements across timestamp differences',()=>{
    const base=snapshot({xp:100,moonFragments:10,totalMoonFragmentsEarned:10});
    const local=snapshot({xp:125,moonFragments:15,totalMoonFragmentsEarned:15,transactions:[tx(d(1),'achievement:first_kanji',25,5,15)],achievements:{first_kanji:d(1)}});
    const remote=snapshot({xp:125,moonFragments:15,totalMoonFragmentsEarned:15,transactions:[tx(d(2),'achievement:first_kanji',25,5,15)],achievements:{first_kanji:d(2)}});
    const merged=mergeProgress(local,remote,base);expect(merged.xp).toBe(125);expect(merged.moonFragments).toBe(15);expect(merged.totalMoonFragmentsEarned).toBe(15);expect(merged.transactions).toHaveLength(1);
    const ambiguous=mergeProgress(snapshot({xp:200,moonFragments:30}),snapshot({xp:230,moonFragments:40}),base);expect(ambiguous.xp).toBe(230);expect(ambiguous.moonFragments).toBe(40);
  });
  it('adds only ledger-proven independent rewards and subtracts independent spending once',()=>{
    const base=snapshot({xp:100,moonFragments:10,totalMoonFragmentsEarned:10});
    const local=snapshot({xp:125,moonFragments:15,totalMoonFragmentsEarned:15,transactions:[tx(d(1),'achievement:a',25,5,15)]});
    const remote=snapshot({xp:120,moonFragments:6,totalMoonFragmentsEarned:13,transactions:[tx(d(3),'customization:hat:b',0,-7,6),tx(d(2),'achievement:b',20,3,13)],shop:{owned:['b']}});
    const merged=mergeProgress(local,remote,base);expect(merged.xp).toBe(145);expect(merged.moonFragments).toBe(11);expect(merged.totalMoonFragmentsEarned).toBe(18);expect(merged.transactions).toHaveLength(3);
    expect(mergeProgress(merged,remote,remote).xp).toBe(145);
  });
  it('rejects impossible concurrent purchases instead of granting overdrawn items silently',()=>{
    const base=snapshot({moonFragments:10});
    const local=snapshot({moonFragments:3,transactions:[tx(d(1),'customization:hat:a',0,-7,3)],shop:{owned:['a']}});
    const remote=snapshot({moonFragments:3,transactions:[tx(d(2),'customization:hat:b',0,-7,3)],shop:{owned:['b']}});
    expect(()=>mergeProgress(local,remote,base)).toThrow(SyncMergeConflictError);
  });
  it('preserves one custom sentence per ID and supports intentional removal based on a common ancestor',()=>{
    const base=snapshot({sentencePractice:{customSentences:[{id:'one',jp:'a',ru:'b'},{id:'delete',jp:'c'}]}});
    const local=snapshot({sentencePractice:{customSentences:[{id:'one',jp:'new a',ru:'b'}]}});
    const remote=snapshot({sentencePractice:{customSentences:[{id:'one',jp:'a',ru:'new b'},{id:'delete',jp:'c'},{id:'remote',jp:'d'}]}});
    const merged=mergeProgress(local,remote,base);
    expect((merged.sentencePractice as {customSentences:unknown[]}).customSentences).toEqual([{id:'one',jp:'new a',ru:'new b'},{id:'remote',jp:'d'}]);
  });
});
