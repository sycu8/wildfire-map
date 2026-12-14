export type Level = "III" | "IV" | "V";
export type WarningArea = {
  type:"Feature";
  properties:{id:number;name:string;province:string;level:Level};
  geometry:{type:"Polygon";coordinates:number[][][]};
};
export type Warnings = {
  day:string; fetched:string;
  counts:Record<Level,number>;
  regions:{type:"FeatureCollection";features:WarningArea[]};
};
export type CrossPoint = {
  key:number; lat:number;lon:number;time:string;satellite:string;province:string;
  nearBuilt?:boolean;firmsProvince?:string;incident?:string;
  wgs84?:boolean;match?:string; alternatives?:{time:string;satellite:string;province:string}[];
};
export type PassDay = {
  day:string;fetched:string;total:number;forest:number;
  points:CrossPoint[];
};
export function vnDay(ms:number) {return new Date(ms+7*3600000).toISOString().slice(0,10)}
export function vt(code:string) {
  const k=code.trim().toUpperCase().replace(/^VT\s+|-/g,"");
  return ({A:"AQUA",T:"TERRA",N:"NPP",SUOMINPP:"NPP",NOAA20:"N20",NOAA21:"N21"} as Record<string,string>)[k]??k;
}
export function contains(rings:number[][][],lon:number,lat:number){
  let inside=false;
  for(const ring of rings){
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [x,y]=ring[i], [a,b]=ring[j];
      if((y>lat)!==(b>lat)&&lon<(a-x)*(lat-y)/(b-y)+x)inside=!inside;
    }
  }
  return inside;
}

export type Packed=Omit<Warnings,"regions">&{areas:[WarningArea["properties"],number[][]][]};
export function pack({regions,...info}:Warnings):Packed{
  return {...info,areas:regions.features.map(f=>[f.properties,f.geometry.coordinates.map(ring=>{
    let x=0,y=0;
    const out:number[]=[];
    for(const [a,b] of ring){
      const i=Math.round(a*1e5),j=Math.round(b*1e5);
      out.push(i-x,j-y);x=i;y=j;
    }
    return out;
  })])};
}
export function unpack({areas,...info}:Packed):Warnings{
  return {...info,regions:{type:"FeatureCollection",features:areas.map(([properties,rings])=>({
    type:"Feature",properties,geometry:{type:"Polygon",coordinates:rings.map(ring=>{
      let x=0,y=0;const coordinates:number[][]=[];
      for(let i=0;i<ring.length;i+=2)coordinates.push([(x+=ring[i])/1e5,(y+=ring[i+1])/1e5]);
      return coordinates;
    })}
  }))}};
}
