import type {MapAdapterOptions,MapViewState,WildfireMapAdapter} from "./adapter.ts";
import {createFlatAdapter} from "./flat-adapter.ts";
import {webgl2Available} from "./engine.ts";

// Use a georeferenced base for the national view. Load vector streets, terrain
// and deck.gl only when navigating or asking for a detailed layer.
export function overview(options: MapAdapterOptions):WildfireMapAdapter {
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
   map=module.createMapAdapter(options);
   if(view)map.setViewState(view);
   map.mount(host);
   map.onSelectProvince(select);map.onSelectFire?.(fire);map.onHoverFire?.(hover);
   if(view)map.setViewState(view);
   await map.whenReady();
   if(disposed){map.destroy();return;}
   if(view)map.setViewState(view);
   if(moved)map.flyTo(initial.camera());
   active=map;
   initial.destroy();
  }catch(error){map?.destroy();capable=false;host.dataset.engine="flat";console.warn("Detailed map unavailable",error);}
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
