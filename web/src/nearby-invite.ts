import {distanceKm, ALERT_RADIUS_KM, type UserLocation, type nearbyFires} from "./nearby.ts";

import type {FirePoint} from "./parse.ts";

export function inviteId(fire:FirePoint){
  return fire.id || (fire.pc ? "pcccr:"+fire.pc.key : undefined);
}

// Use the same PCCCR-first union as the map, including matches outside FIRMS filters.
export {mergeForest as nearbyPoints} from "./pcccr.ts";

const DAY=86400000;
type Hit=ReturnType<typeof nearbyFires>[number];
export type Invite={hit:Hit; keys:string[]};
export type History={seen:{at:number;keys:string[]}[]; sent:{at:number;key:string}[]; until:number};
export const emptyHistory=():History=>({seen:[],sent:[],until:0});
const storageKey="firetrace-nearby-invites-v1";

// Local deduplication only. Do not persist the user's GPS, distance or raw point IDs.
function key(id:string) {
  let hash=2166136261;
  for(const c of id)hash=Math.imul(hash^c.charCodeAt(0),16777619);
  return (hash>>>0).toString(36);
}
export function history(now:number):History{
  try{
    const saved:History=JSON.parse(localStorage.getItem(storageKey)||"null");
    if(!saved)return emptyHistory();
    return {seen:saved.seen.filter(x=>x.at>now-DAY && Array.isArray(x.keys)),
      sent:saved.sent.filter(x=>x.at>now-DAY),until:Number(saved.until)||0};
  }catch{return emptyHistory()}
}
export function saveHistory(data:History){
  try{localStorage.setItem(storageKey,JSON.stringify(data));return true}catch{return false}
}
export function rememberReport(id:string){
  const now=Date.now(),data=history(now);
  data.sent.push({key:key(id),at:now});
  saveHistory(data);
}
export function invitations(point:UserLocation,hits:Hit[],eligible:Map<string,string|null>,now:number):Invite[]{
  if(!Number.isFinite(point.accuracy)||point.accuracy<0||point.accuracy>500)return [];
  const rank=(hit:Hit)=>Date.parse(hit.fire.time)>=now-6*3600000?0:1;
  const candidates=hits.filter(({fire,distance})=>eligible.has(inviteId(fire)??"") &&
    distance+point.accuracy/1000<=ALERT_RADIUS_KM && Date.parse(fire.time)>=now-DAY && Date.parse(fire.time)<=now)
    .sort((a,b)=>rank(a)-rank(b)||Number(!!a.fire.pc?.nearBuilt)-Number(!!b.fire.pc?.nearBuilt)||a.distance-b.distance||Date.parse(b.fire.time)-Date.parse(a.fire.time));
  const groups:Invite[]=[];
  for(const hit of candidates){
    const id=inviteId(hit.fire)!,incident=eligible.get(id);
    const group=groups.find(g=>incident && g.keys.includes(key("case:"+incident)) ||
      distanceKm(g.hit.fire,hit.fire)<=1);
    const keys=[key(id),...(incident?[key("case:"+incident)]:[])];
    if(hit.fire.pc){
      keys.push(key("pcccr:"+hit.fire.pc.key));
      if(hit.fire.pc.match)keys.push(key(hit.fire.pc.match));
    }
    if(group)group.keys=[...new Set([...group.keys,...keys])];
    else groups.push({hit,keys:[...new Set(keys)]});
  }
  return groups;
}
export function pickInvite(candidates:Invite[],data:History,now:number){
  if(data.until>now||data.seen.length>=3)return;
  const skip=new Set([...data.seen.flatMap(g=>g.keys),...data.sent.map(s=>s.key)]);
  return candidates.find(c=>!c.keys.some(k=>skip.has(k)));
}
