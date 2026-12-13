import { PROVINCE_CATALOG } from "../admin/provinces.ts";
import { fold, type NewsArticle } from "./match.ts";
import { decodeHtml } from "./rss.ts";
import { sources } from "./bulletin.ts";

export type Lead = {province:string;day:string;place:string;note:string;url:string;title:string};
const aliases=PROVINCE_CATALOG.flatMap(p=>[p.name_vi,...p.old_provinces].map(name=>({name,code:p.code})));
function provinces(text:string){
  text=text.replace(/(?:xã|phường|huyện|thị trấn|thôn)\s+\p{Lu}[\p{L}’'-]*(?:\s+\p{Lu}[\p{L}’'-]*){0,3}/gu," ");
  return [...new Set(aliases.filter(p=>text.includes(p.name)).map(p=>p.code))];
}
export function localDay(t:string){return new Date(Date.parse(t)+25200000).toISOString().slice(0,10);}
export function plain(html:string){
  return decodeHtml(html.replace(/<[^>]+>/g," ")).replace(/\s+/g," ").trim();
}
export function paragraphs(html:string){
  const content=html.split(/<(?:div|section)\b[^>]*(?:itemprop=["']articleBody|cms-body|article-content|entry-content|fck_detail|detail-content afcbc-body)[^>]*>/i);
  const body=(content.length>1?content[1]:html.split(/<h1\b/i).at(-1)!)
    .split(/<\/article>|class=["'][^"']*(?:article__tags|article__footer|related-news|box-tinlienquan|detail-tags|related-articles|article-tags|article-author|article-media|comment-box|field-related-article)/i)[0]
    .replace(/<(script|style|aside|figure)\b[^>]*>[\s\S]*?<\/\1>/gi,"");
  return Array.from(body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi),m=>plain(m[1])).filter(s=>s.length>=30);
}

export function leadId(l:Lead){
  const name=fold(l.place.replace(/^(xã|phường|thị trấn|đặc khu)\s+/iu,"")).replace(/[^a-z0-9]+/g,"-").slice(0,130);
  return "press-"+l.day+"-"+l.province+"-"+name;
}

// Use explicit incident dates and localities. A national count alone is never a lead.
export function extractLeads(a:NewsArticle,parts:string[]):Lead[]{
  if(!Number.isFinite(Date.parse(a.publishedAt))||!a.url.startsWith("https://")||
    /cảnh báo|nguy cơ|diễn tập|dự báo|truy tố|xét xử|bắt giữ|tưởng niệm|hy sinh|nguyên nhân vụ|phòng chống|khởi tố|thiệt mạng ở nước ngoài/i.test(a.title))return [];
  if(!trusted(a.url)||/Nhật Bản|Hàn Quốc|Trung Quốc|Canada|California|Hy Lạp|Tây Ban Nha|Bồ Đào Nha|Indonesia|Australia|Thổ Nhĩ Kỳ|Mỹ:|ở Mỹ\b|tại Mỹ\b|tại Nga\b/i.test(a.title))return [];
  const pub=localDay(a.publishedAt),result=new Map<string,Lead>();
  const headline=provinces(a.title);
  const allAreas=provinces(parts.join(" "));
  const fallback=headline.length===1?headline:provinces(a.title+" "+parts.slice(0,2).join(" "));
  const local:Record<string,string>={"baohatinh.vn":"42","baoquangninh.vn":"22"};
  for(const part of parts){
    for(const s of part.split(/(?<=[.!?])\s+(?=[\p{Lu}])/u)){
      if(!/cháy rừng|cháy lớn|đám cháy|bốc cháy|bùng cháy|bùng phát|chữa cháy|lửa bùng|cháy tại|cháy ở|cháy.*ha rừng/i.test(s) ||
        !/rừng|đồi thông/i.test(s+" "+a.title)||
        /cả nước|từ đầu năm|cùng kỳ|nguy cơ|diễn tập|dự báo|đề phòng|nếu xảy ra|phòng cháy|nhiều vụ|\d+\s+vụ cháy|tổng số|trước đây|không xảy ra/i.test(s))continue;
      const dates=[...s.matchAll(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](20\d\d))?(?!\d)/g)];
      if(dates.length!==1)continue;
      const [,d,m,y]=dates[0];
      if(dates[0].index && /(?:ha|tỷ|triệu|km|m2|m²)\b/i.test(s.slice(dates[0].index+dates[0][0].length).trim().slice(0,3)))continue;
      const year=y??String(Number(pub.slice(0,4))-(+m===12&&pub.slice(5,7)==="01"?1:0));
      const day=year+"-"+m.padStart(2,"0")+"-"+d.padStart(2,"0");
      if(!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||day>pub||Date.parse(pub)-Date.parse(day)>45*86400000)continue;
      // A commune can share the name of a different province.
      const explicit=aliases.filter(p=>s.includes("tỉnh "+p.name)||s.includes("TP. "+p.name));
      const area=explicit.length?[...new Set(explicit.map(p=>p.code))]:provinces(s);
      const codes=area.length?area:[...fallback];
      if(!codes.length&&allAreas.length===0&&local[new URL(a.url).hostname])codes.push(local[new URL(a.url).hostname]);
      if(codes.length!==1)continue;
      const places=[...s.normalize("NFC").matchAll(/(?<!thị)(?:^|[\s,(])((?:xã|phường|thị trấn|đặc khu)\s+\p{Lu}[\p{L}’'-]*(?:\s+(?:\p{Lu}[\p{L}’'-]*|\d+)){0,4})/gu)].map(x=>x[1].replace(/\s+(?:Nguyễn|Trần|Phạm|Huỳnh|Đặng|Bàn)\s+\p{Lu}.+$/u,""));
      if(places.length!==1||places[0].split(" ").length>5||/^(xã|phường) (UBND|Bộ|Chủ|Đội|Công an)/.test(places[0]))continue;
      const l={province:codes[0],day,place:places[0].trim(),url:a.url,title:a.title.slice(0,300),note:"Ngày và địa danh trích từ nội dung bài. Kiểm tra lại thời điểm cháy và địa giới."};
      result.set(leadId(l),l);
    }
  }
  return [...result.values()];
}

export function parseVov(xml:string):NewsArticle[]{
  const out:NewsArticle[]=[];
  for(const [block] of xml.matchAll(/<url>[\s\S]*?<\/url>/gi)){
    const url=block.match(/<loc>([^<]+)<\/loc>/)?.[1]??"";
    const title=plain(block.match(/<news:title>(.*?)<\/news:title>/)?.[1]??"");
    const publishedAt=block.match(/<news:publication_date>(.*?)<\/news:publication_date>/)?.[1]??"";
    if(url.startsWith("https://vov.vn/")&&title&&Number.isFinite(Date.parse(publishedAt))&&/cháy|lửa|rừng/.test(title.toLowerCase()))
      out.push({title,url,publishedAt:new Date(publishedAt).toISOString(),source:"VOV",description:""});
  }
  return out;
}

export function trusted(url:string){
  try{const u=new URL(url);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&Object.hasOwn(sources,u.hostname.replace(/^www\./,""));}catch{return false;}
}

export async function enqueue(db:D1Database,lead:Lead){
  if(!trusted(lead.url))return;
  const id=leadId(lead);
  // The archive can contain several press updates with the same URL.
  const known=await db.prepare("SELECT l.id FROM press_leads l JOIN press_sources s ON l.id=s.lead_id WHERE s.url=? AND l.province_code=? AND l.place=? AND abs(julianday(l.day)-julianday(?))<=3 LIMIT 1")
    .bind(lead.url,lead.province,lead.place,lead.day).first();
  if(known)return;
  const start=Date.parse(lead.day+"T00:00:00+07:00");
  const {results}=await db.prepare("SELECT id,commune_vi,near_built_up FROM detections WHERE province=? AND acq_datetime_utc>=? AND acq_datetime_utc<? AND landcover_class IN (10,95) AND coalesce(filter_reason,'')='' ORDER BY coalesce(near_built_up,0),id LIMIT 500")
    .bind(lead.province,new Date(start).toISOString().replace(".000",""),new Date(start+86400000).toISOString().replace(".000","")).all<{id:string;commune_vi:string;near_built_up:number}>();
  const matches=results.filter(p=>p.commune_vi&&fold(p.commune_vi)===fold(lead.place));
  const point=matches.length===1?matches[0]:null;
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO press_leads(id,province_code,day,place,note,detection_id,priority) VALUES(?,?,?,?,?,?,?)")
      .bind(id,lead.province,lead.day,lead.place,lead.note,point?.id??null,point?point.near_built_up?2:3:1),
    db.prepare("INSERT OR IGNORE INTO press_sources(lead_id,url,title) VALUES(?,?,?)").bind(id,lead.url,lead.title)
  ]);
}
