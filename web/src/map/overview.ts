import type {MapAdapterOptions,MapViewState,WildfireMapAdapter} from "./adapter.ts";
import {createFlatAdapter} from "./flat-adapter.ts";

// Use a georeferenced base for the national view. Load vector streets, terrain
// and deck.gl only when navigating or asking for a detailed layer.
export function overview(options: MapAdapterOptions, webgl2Available:()=>boolean):WildfireMapAdapter {
 const initial=createFlatAdapter(options);
 let host:HTMLElement, view:MapViewState|undefined, active:WildfireMapAdapter=initial;
 let loading=false,disposed=false,capable=typeof WebGL2RenderingContext!=="undefined";
 let select:Parameters<WildfireMapAdapter["onSelectProvince"]>[0]=()=>{};
 let fire:Parameters<NonNullable<WildfireMapAdapter["onSelectFire"]>>[0]=()=>{};
 let hover:Parameters<NonNullable<WildfireMapAdapter["onHoverFire"]>>[0]=()=>{};
 async function detail(){
  if(!capable||loading||active!==initial||disposed)return;
  loading=true;
  if(!webgl2Available()){capable=false;return;}
  let map:WildfireMapAdapter|undefined;
  try{
   const module=await import("./maplibre-deck-adapter.ts");
   if(disposed)return;
   // Start the detail tiles at the current viewport. The preview owns GPS
   // until the renderer is ready, so only one location marker exists.
   const camera=moved?initial.camera():undefined;
   map=module.createMapAdapter({...options,initialCamera:camera});
   if(view)map.setViewState({...view,userLocation:null});
   map.mount(host);
   map.onSelectProvince(select);map.onSelectFire?.(fire);map.onHoverFire?.(hover);
   // Keep the working canvas mounted if a lazy module, style or GPU startup fails.
   let timeout:number|undefined;
   try {
     await Promise.race([map.whenReady(),new Promise<never>((_,reject)=>{
       timeout=window.setTimeout(()=>reject(Error("Detailed map startup timed out")),20000);
     })]);
   } finally { window.clearTimeout(timeout); }
   if(disposed){map.destroy();return;}
   const latest=initial.camera();
   if(moved&&(!camera||camera.zoom!==latest.zoom||camera.center[0]!==latest.center[0]||camera.center[1]!==latest.center[1]))map.flyTo(latest);
   if(view)map.setViewState(view);
   active=map;
   initial.destroy();
  }catch(error){
    map?.destroy();
    capable=false;
    if(!disposed){host.dataset.engine="flat";initial.resize();}
    console.warn("Detailed map unavailable",error);
  }
 }
 let moved=false;
 initial.onNavigate=()=>{moved=true;void detail()};
 return {
  mount(container){host=container;initial.mount(host)},
  resize(){active.resize()},
  destroy(){disposed=true;active.destroy()},
  setViewState(next){
   view=next;active.setViewState(next);
   if(!next.flat || next.mode==="satellite" || next.forecast?.length || next.risk?.length || next.layers.protectedAreas || next.layers.spread)void detail();
  },
  onSelectProvince(fn){select=fn;active.onSelectProvince(fn)},
  onSelectFire(fn){fire=fn;active.onSelectFire?.(fn)},
  onHoverFire(fn){hover=fn;active.onHoverFire?.(fn)},
  flyTo(target){active.flyTo(target)},
  whenReady(){return active.whenReady()},
  hasRelief(){return capable&&!!options.terrainTiles},
  playIntro(){active.playIntro()}
 }
}
