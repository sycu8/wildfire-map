import type {CasePin,FireHover,MapViewState} from "./adapter.ts";

// A button per reviewed case, independent of satellite clustering. Keep a leader
// to the original projection whenever neighbouring targets would overlap.
export class CasePins {
  private nodes=new Map<string,HTMLButtonElement>();
  private host=document.createElement("div");
  constructor(private open:FireHover){this.host.className="case-pins"}
  mount(parent:HTMLElement){parent.append(this.host)}
  destroy(){this.host.remove();this.nodes.clear()}
  sync(view:MapViewState,zoom:number,project:(p:CasePin)=>number[]){
    const pins=view.layers.hotspots?view.casePins??[]:[];
    if(!pins.length&&!this.nodes.size)return;
    const w=this.host.clientWidth,h=this.host.clientHeight;
    const placed:{x:number;y:number}[]=[],keep=new Set<string>();
    this.host.classList.toggle("close-view",zoom>=8);
    for(const pin of pins){
      const [px,py]=project(pin);
      if(!Number.isFinite(px+py)||px<0||py<0||px>w||py>h)continue;
      const edge=18;
      let x=px,y=py;
      for(let i=0;i<145;i++){
        const angle=i*Math.PI/6, radius=Math.ceil(i/12)*9;
        x=Math.max(edge,Math.min(w-edge,px+radius*Math.cos(angle)));
        y=Math.max(edge,Math.min(h-edge,py+radius*Math.sin(angle)));
        if(y<62 && x<Math.min(w,345) || y<132 && x<(w<600?68:126) || y<180&&x>w-70)continue;
        if(!placed.some(p=>Math.hypot(p.x-x,p.y-y)<35))break;
      }
      placed.push({x,y});keep.add(pin.incidentId);
      let b=this.nodes.get(pin.incidentId);
      if(!b){
        b=document.createElement("button");b.type="button";b.className="case-pin";
        b.dataset.caseId=pin.incidentId;
        b.append(document.createElement("i"),document.createElement("span"));
        this.host.append(b);this.nodes.set(pin.incidentId,b);
      }
      b.dataset.layer=pin.layer;
      const label=pin.layer==="source"?(view.lang==="vi"?"Đã duyệt theo nguồn":"Source reviewed"):(view.lang==="vi"?"Xác minh thực địa":"Field verified");
      b.setAttribute("aria-label",label+" · "+pin.title);
      b.style.transform="translate("+(x-17)+"px,"+(y-17)+"px)";
      const line=b.firstElementChild as HTMLElement;
      const distance=Math.hypot(px-x,py-y);
      line.hidden=distance<14;
      line.style.width=distance+"px";
      line.style.transform="rotate("+Math.atan2(py-y,px-x)+"rad)";
      b.onclick=e=>{e.stopPropagation();this.open(pin,{x,y},true)};
    }
    for(const [id,b] of this.nodes)if(!keep.has(id)){b.remove();this.nodes.delete(id)}
  }
}
