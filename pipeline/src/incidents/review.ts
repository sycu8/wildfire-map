import { CaseError, type IncidentType } from "./model.ts";
type Observation = {id:string; time:string; lat:number; lon:number; confidence:string; satellite:string; landcover_class:number|null; filter_reason:string|null; incident_id:string|null};
type Story = {title:string; url:string; event_id:string; published_at:string};
type Event = {id:string; start:string; end:string; detection_count:number};

export function suggest(points:Observation[],news:Story[]):IncidentType {
  const titles=news.map(n=>n.title.toLowerCase()).join(" ");
  const signal=(pattern:RegExp)=>pattern.test(titles);
  if(signal(/cháy.{0,35}rừng|cháy vườn quốc gia/))return "forest";
  if(signal(/cháy (nhà|chung cư|xưởng|kho)/))return "building";
  if(signal(/đốt rác/))return "waste";
  if(signal(/đốt (rơm|rạ|ruộng)/))return "crop";
  if(signal(/đốt (nương|thực bì)/))return "clearing";
  if(!points.length)return "unknown";
  if(points.every(p=>p.filter_reason==="industrial"))return "industrial";
  if(points.every(p=>p.landcover_class===40))return "crop";
  const forest=points.filter(p=>[10,95].includes(p.landcover_class??0)&&(!p.filter_reason||p.filter_reason==="duplicate"));
  return forest.length>points.length/2 && new Set(forest.map(p=>p.satellite+p.time)).size>1?"forest":"unknown";
}

const storyWhere=`n.province_code=f.province AND n.match_score>=0.75 AND n.url LIKE 'https://%'
 AND julianday(n.published_at) BETWEEN julianday(f.start)-1 AND julianday(f.end)+3
 AND (lower(n.title) LIKE '%cháy%' OR n.title LIKE '%đốt %' OR n.title LIKE '%lửa thiêu%')`;
const fields="f.id,f.start,f.end,f.detection_count";
const free=`EXISTS(SELECT 1 FROM event_detections ed CROSS JOIN detections d ON d.id=ed.detection_id
 WHERE ed.event_id=f.id AND d.province=f.province AND NOT EXISTS
 (SELECT 1 FROM incident_observations o WHERE o.detection_id=d.id))`;
export async function reviewQueue(db:D1Database,province:string) {
  // Pull historical press leads separately so they cannot fall off the latest-event page.
  const news=await db.prepare(`SELECT ${fields},n.title,n.url,n.published_at,n.event_id FROM news_matches n
    CROSS JOIN fire_events f ON f.id=n.event_id WHERE n.province_code=? AND ${storyWhere} AND ${free}
    ORDER BY n.match_score DESC,n.published_at DESC LIMIT 200`).bind(province).all<Event & Story>();
  const reported=await db.prepare(`SELECT DISTINCT ${fields} FROM reports r
    CROSS JOIN event_detections ed ON ed.detection_id=r.observation_id
    CROSS JOIN fire_events f ON f.id=ed.event_id
    WHERE r.province_code=? AND r.state IN ('approved','pending') AND f.province=r.province_code
    AND ${free} ORDER BY f.end DESC LIMIT 50`).bind(province).all<Event>();
  const recent=await db.prepare(`SELECT ${fields} FROM fire_events f WHERE f.province=? AND ${free}
    ORDER BY f.end DESC LIMIT 30`).bind(province).all<Event>();
  // Include older recurring signals even where no article is currently linked.
  // Bound the indexed province/time scan before joining two large historical tables.
  const archive=await db.prepare(`WITH candidates AS MATERIALIZED (
    SELECT d.id FROM detections d WHERE d.province=? AND d.label='likely_fire'
    AND (d.filter_reason IS NULL OR d.filter_reason='') AND d.landcover_class IN (10,95)
    AND d.acq_datetime_utc<strftime('%Y-%m-%d','now','-1 year')
    AND NOT EXISTS(SELECT 1 FROM incident_observations o WHERE o.detection_id=d.id)
    ORDER BY d.acq_datetime_utc DESC LIMIT 100
  ) SELECT DISTINCT ${fields} FROM candidates c
    CROSS JOIN event_detections ed ON ed.detection_id=c.id CROSS JOIN fire_events f ON f.id=ed.event_id
    WHERE f.province=? ORDER BY f.detection_count DESC,f.end DESC LIMIT 10`).bind(province,province).all<Event>();
  const items=new Map<string,Event & {stories:Story[]}>();
  for(const {id,start,end,detection_count} of [...news.results,...reported.results,...recent.results,...archive.results]){
    if(!items.has(id))items.set(id,{id,start,end,detection_count,stories:news.results.filter(n=>n.event_id===id)});
  }
  if(!items.size)return [];
  type Signals={id:string;forest:number;urban:number;passes:number;reports:number;linked:number;lat:number;lon:number;time:string};
  const signals=await db.prepare(`WITH matched AS (
    SELECT e.event_id,d.*,row_number() OVER(PARTITION BY e.event_id ORDER BY d.acq_datetime_utc DESC,d.id) newest
    FROM event_detections e CROSS JOIN detections d ON d.id=e.detection_id
    WHERE e.event_id IN (SELECT value FROM json_each(?)) AND d.province=?
      AND NOT EXISTS(SELECT 1 FROM incident_observations o WHERE o.detection_id=d.id)
  ) SELECT d.event_id id,
    max(CASE WHEN d.landcover_class IN(10,95) AND coalesce(d.filter_reason,'')='' THEN 1 ELSE 0 END) forest,
    max(coalesce(d.near_built_up,0)) urban,count(DISTINCT d.satellite||'/'||d.acq_datetime_utc) passes,
    sum((SELECT count(*) FROM reports r WHERE r.observation_id=d.id AND r.province_code=d.province AND r.state IN ('approved','pending'))) reports,
    max(EXISTS(SELECT 1 FROM pcccr_observations p WHERE p.detection_id=d.id)) linked,
    max(CASE WHEN newest=1 THEN d.lat END) lat,max(CASE WHEN newest=1 THEN d.lon END) lon,
    max(d.acq_datetime_utc) time FROM matched d GROUP BY d.event_id`).bind(JSON.stringify([...items.keys()]),province).all<Signals>();
  return signals.results.map(s=>{
    const item=items.get(s.id)!;
    const recent=Date.parse(s.time)>=Date.now()-86400000;
    const rank=(recent?12:0)+(s.reports?10:0)+(item.stories.length?5:0)+3*s.forest+Math.min(3,s.passes)+2*s.linked-3*s.urban;
    return {...item,signals:s,rank,recent};
  }).sort((a,b)=>b.rank-a.rank||b.end.localeCompare(a.end));
}
const columns=`d.id,d.acq_datetime_utc AS time,d.lat,d.lon,d.confidence,d.satellite,d.landcover_class,d.filter_reason,o.incident_id`;
export async function reviewSelection(db:D1Database,province:string,observation:string|null,event:string|null) {
  let single:Observation|null=null;
  if(observation){
    single=await db.prepare(`SELECT ${columns} FROM detections d LEFT JOIN incident_observations o ON o.detection_id=d.id WHERE d.id=? AND d.province=?`).bind(observation,province).first<Observation>();
    if(!single)throw new CaseError(404,"not_found");
    if(single.incident_id)return {incident_id:single.incident_id};
    event=await db.prepare("SELECT f.id FROM event_detections ed CROSS JOIN fire_events f ON f.id=ed.event_id WHERE ed.detection_id=? AND f.province=? ORDER BY f.end DESC LIMIT 1").bind(observation,province).first<string>("id");
  }
  const items=event?(await db.prepare(`SELECT ${columns} FROM event_detections ed CROSS JOIN detections d ON d.id=ed.detection_id
    LEFT JOIN incident_observations o ON o.detection_id=d.id WHERE ed.event_id=? AND d.province=? AND o.incident_id IS NULL
    ORDER BY d.acq_datetime_utc DESC LIMIT 501`).bind(event,province).all<Observation>()).results:single?[single]:[];
  if(!items.length)throw new CaseError(404,"not_found");
  if(items.length>500)throw new CaseError(400,"too_many_observations");
  const stories=event?(await db.prepare(`SELECT n.title,n.url,n.event_id,n.published_at FROM news_matches n JOIN fire_events f ON f.id=n.event_id
    WHERE f.province=? AND f.id=? AND ${storyWhere} LIMIT 20`).bind(province,event).all<Story>()).results:[];
  return {items,stories,suggested_type:suggest(items,stories)};
}

export async function suggestSelection(db:D1Database,province:string,ids:string[]){
  const points:Observation[]=[],stories:Story[]=[];
  for(let i=0;i<ids.length;i+=80){
    const part=ids.slice(i,i+80),list=part.map(()=>"?").join(",");
    const result=await db.prepare(`SELECT ${columns} FROM detections d LEFT JOIN incident_observations o ON o.detection_id=d.id WHERE d.province=? AND d.id IN (${list})`).bind(province,...part).all<Observation>();
    if(result.results.length!==part.length)throw new CaseError(400,"invalid_observations");
    if(result.results.some(p=>p.incident_id))throw new CaseError(409,"already_linked");
    points.push(...result.results);
    const matches=await db.prepare(`SELECT DISTINCT n.title,n.url,n.event_id,n.published_at FROM event_detections ed
      CROSS JOIN fire_events f ON f.id=ed.event_id CROSS JOIN news_matches n ON n.event_id=f.id WHERE ed.detection_id IN (${list}) AND f.province=? AND ${storyWhere}`).bind(...part,province).all<Story>();
    stories.push(...matches.results);
  }
  return {points,suggested_type:suggest(points,stories),stories:[...new Map(stories.map(n=>[n.url,n])).values()].slice(0,20)};
}
