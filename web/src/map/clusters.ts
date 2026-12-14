import type {MapFire} from "./adapter.ts";

// Group screen symbols only. The detail picker always opens an original observation.
export type ScreenGroup = {x:number;y:number;fire:MapFire;count:number;members?:MapFire[]};
export function groupObservations(fires:MapFire[], zoom:number, width:number,height:number,project:(lon:number,lat:number)=>number[],detail=false){
  const singles:MapFire[]=[], cells=new Map<number,ScreenGroup>();
  // In detail mode, even the cell diagonal fits within the collision radius.
  const size=detail?26:zoom<6?46:38;
  for(const fire of fires){
    if(fire.incidentId || (!detail && zoom>=9)){singles.push(fire);continue}
    const [x,y]=project(fire.lon,fire.lat);
    if(!Number.isFinite(x+y)||x<0||x>width||y<0||y>height)continue;
    const key=Math.floor(x/size)+65536*Math.floor(y/size);
    const cell=cells.get(key);
    if(cell){
      cell.members?.push(fire);
      cell.count++;
      cell.x+=(x-cell.x)/cell.count;
      cell.y+=(y-cell.y)/cell.count;
    }else cells.set(key,{fire,x,y,count:1,members:detail?[fire]:undefined});
  }
  // Neighbouring cells can have nearly coincident centroids. Consolidate
  // collisions before painting. Every successful pass reduces the set.
  let nodes=Array.from(cells.values());
  for(;;){
    nodes.sort((a,b)=>a.x-b.x);
    let changed=false;
    for(let i=0;i<nodes.length;i++){
      const a=nodes[i];if(!a.count)continue;
      for(let j=i+1;j<nodes.length && nodes[j].x-a.x<39;j++){
        const b=nodes[j];
        if(!b.count || Math.hypot(b.x-a.x,b.y-a.y)>=39)continue;
        if(a.members && b.members) for(const item of b.members)a.members.push(item);
        a.count+=b.count;
        a.x+=(b.x-a.x)*b.count/a.count;
        a.y+=(b.y-a.y)*b.count/a.count;
        b.count=0;changed=true;break;
      }
    }
    if(!changed)break;
    nodes=nodes.filter(n=>n.count);
  }
  const groups=[];
  for(const cell of nodes){
    if(cell.count===1)singles.push(cell.fire);
    else groups.push(cell);
  }
  return {singles,groups};
}
