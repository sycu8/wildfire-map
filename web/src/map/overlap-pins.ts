import type {FireHover, MapViewState} from "./adapter.ts";
import {groupObservations} from "./clusters.ts";

// Same keyboard and touch targets on the canvas preview and the WebGL map.
export class OverlapPins {
  private host = document.createElement("div");
  private buttons: HTMLButtonElement[] = [];
  private positions: (()=>void)[] = [];
  constructor(private open:FireHover) { this.host.className="overlap-pins"; }
  mount(parent:HTMLElement) { parent.append(this.host); }
  destroy() { this.clear(); this.host.remove(); }
  clear() {
    if (!this.buttons.length) return;
    this.buttons=[];
    this.positions=[];
    this.host.replaceChildren();
  }
  move() { for(const place of this.positions)place(); }
  layout(view:MapViewState,zoom:number,w:number,h:number,project:(lon:number,lat:number)=>number[]) {
    const {groups,singles}=groupObservations(view.fires,zoom,w,h,project,true);
    this.positions=[];
    while(this.buttons.length>groups.length)this.buttons.pop()!.remove();
    const gps=view.userLocation;
    const location=gps?project(gps.lon,gps.lat):null;
    groups.forEach(({members,x,y,count},index)=>{
      if(!members)return;
      let button=this.buttons[index];
      if(!button){
        button=document.createElement("button");
        button.type="button";
        button.className="overlap-pin";
        this.buttons.push(button);
        this.host.append(button);
      }
      const label=view.lang==="vi"?"Xem "+count+" điểm nhiệt gần nhau":"View "+count+" nearby hotspots";
      button.setAttribute("aria-label",label);
      button.title=label;
      button.textContent=String(count);
      // Leave the GPS dot visible when the group is at the user's location.
      button.classList.toggle("lift",!!location && Math.hypot(location[0]-x,location[1]-y)<30);
      const first=members[0], [ax,ay]=project(first.lon,first.lat);
      const place=(px:number,py:number)=>{
        button.style.transform="translate("+(px-22)+"px,"+(py-22)+"px)";
      };
      place(x,y);
      this.positions.push(()=>{
        const [px,py]=project(first.lon,first.lat);
        place(px+x-ax,py+y-ay);
      });
      button.onclick=event=>{
        event.stopPropagation();
        button.focus({preventScroll:true});
        this.open(first,{x,y},true,members);
      };
    });
    return singles;
  }
}
