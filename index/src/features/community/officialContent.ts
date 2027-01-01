export const officialFields=["textRu","textEn","japanese","readings"] as const;
export type OfficialField=typeof officialFields[number];
export type OfficialContent=Record<OfficialField,string>;
export const officialLimits:Record<OfficialField,number>={textRu:280,textEn:280,japanese:140,readings:140};
export function emptyOfficial():OfficialContent{return {textRu:"",textEn:"",japanese:"",readings:""};}
export function validOfficial(content:OfficialContent):boolean{return officialFields.every(key=>typeof content[key]==="string"&&content[key].trim().length>0&&[...content[key]].length<=officialLimits[key]&&!/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029<>]/u.test(content[key])&&!/(?:https?:\/\/|www\.)/i.test(content[key].normalize("NFKC")));}
export function officialFromForm(form:FormData):OfficialContent{return Object.fromEntries(officialFields.map(key=>[key,String(form.get(key)||"")])) as OfficialContent;}
/** undefined means a genuine legacy record; null means malformed partial bilingual content. */
export function officialFromRecord(record:Record<string,unknown>):OfficialContent|undefined|null{
 if(!officialFields.some(key=>Object.prototype.hasOwnProperty.call(record,key)))return undefined;
 if(!officialFields.every(key=>typeof record[key]==="string"))return null;
 const content=Object.fromEntries(officialFields.map(key=>[key,record[key]])) as OfficialContent;
 return validOfficial(content)&&record.text===content.textRu?content:null;
}
export function localizedOfficial(content:OfficialContent,language:"ru"|"en"){return language==="ru"?content.textRu:content.textEn;}
export function officialFieldLabel(field:OfficialField,ru:boolean):string{return ({textRu:["Русский текст","Russian text"],textEn:["Английский текст","English text"],japanese:["Японский оригинал","Japanese original"],readings:["Чтения","Readings"]}[field])[ru?0:1];}
export function legacyOfficialLabel(ru:boolean):string{return ru?"Оригинальная запись: перевод недоступен.":"Original post: translation unavailable.";}
