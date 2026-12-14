import {ALERT_RADIUS_KM} from "../nearby.ts";
import {OverlapPins} from "./overlap-pins.ts";
import {CasePins} from "./case-pins.ts";
import { createUserMarker } from "./user-marker.ts";
import { publicHeatColor } from "../plain.ts";
import { columnIntensity } from "./columns.ts";
import { centroid } from "../parse.ts";
import type { MapFire, CameraTarget, MapAdapterOptions, MapViewState, SelectedFire, FireHover, WildfireMapAdapter } from "./adapter.ts";

type Coord = [number, number];
type OsmTile = { places: [number, number, string, string][]; roads: [string, string, string, number[][]][]; communes: [string, string, number[][]][] };
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360)) * 180 / Math.PI;
const unmerc = (y: number) => (2 * Math.atan(Math.exp(y * Math.PI / 180)) - Math.PI / 2) * 180 / Math.PI;
function decode(line: number[]): Coord[] {
  let x = 0, y = 0;
  const out: Coord[] = [];
  for (let i = 0; i + 1 < line.length; i += 2) {
    x += line[i]; y += line[i + 1]; out.push([x / 10000, y / 10000]);
  }
  return out;
}

/** Canvas 2D map: no WebGL, local OpenStreetMap roads/places and API boundaries. */
class FlatAdapter implements WildfireMapAdapter {
  private canvas = document.createElement("canvas");
  private wrapper = document.createElement("div");
  private background = new Image();
  private pixelRatio = 1;
  private zoomed = false;
  camera(): CameraTarget { return {center: this.center, zoom:this.zoom-1}; }
  onNavigate?: ()=>void;
  private navigate() { this.zoomed=true; this.onNavigate?.(); }
  private userMarker = createUserMarker();
  private credit = document.createElement("small");
  private view: MapViewState | null = null;
  private center: Coord = [108.6, 15.4];
  private zoom = 4.7;
  private handler = (_code: string) => {};
  private fireHandler = (_fire: SelectedFire) => {};
  private overlaps=new OverlapPins((...args)=>this.hoverFire(...args));
  private pins=new CasePins((...args)=>this.hoverFire(...args));
  private hoverFire: FireHover = () => {};
  private tiles = new Map<string, OsmTile | null>();
  private images = new Map<string, HTMLImageElement>();
  private hits: { count?:number; x: number; y: number; fire: SelectedFire }[] = [];
  private down: { x: number; y: number; center: Coord } | null = null;
  private observer: ResizeObserver | null = null;
  constructor(private options: MapAdapterOptions) {}
  mount(container: HTMLElement) {
    container.dataset.engine = "flat";
    container.dataset.pitch = "0";
    container.dataset.relief = "off";
    this.wrapper.className = "flat-map";
    this.background.onload=()=>this.draw();
    this.canvas.dataset.testid = "flat-map-canvas";
    this.canvas.setAttribute("aria-label", "Bản đồ 2D / 2D map");
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener("keydown",event=>{
      if(event.key==="+"||event.key==="="||event.key==="-"){event.preventDefault();this.zoomBy(event.key==="-"?-.5:.5);}
    });
    this.credit.className = "flat-credit";
    const controls = document.createElement("div");
    controls.className = "flat-zoom";
    for (const [label, delta] of [["+", 1], ["−", -1]] as const) {
      const button = document.createElement("button");
      button.type = "button"; button.className = "chip"; button.textContent = label;
      button.setAttribute("aria-label", delta > 0 ? "Zoom in / Phóng to" : "Zoom out / Thu nhỏ");
      button.onclick = () => { this.zoomBy(delta); };
      controls.append(button);
    }
    Object.assign(this.userMarker.style, { position: "absolute", transform: "translate(-50%, -50%)" });
    this.userMarker.hidden = true;
    this.wrapper.append(this.canvas, this.credit, controls, this.userMarker);
    this.pins.mount(this.wrapper);
    this.overlaps.mount(this.wrapper);
    container.prepend(this.wrapper);
    this.canvas.addEventListener("wheel", e => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? .5 : -.5); }, { passive: false });
    this.canvas.addEventListener("pointerdown", e => { this.down = { x: e.clientX, y: e.clientY, center: [...this.center] }; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener("pointermove", e => {
      if (!this.down) {
        if(e.pointerType === "touch")return;
        const rect=this.canvas.getBoundingClientRect(), x=e.clientX-rect.left,y=e.clientY-rect.top;
        const hit=this.nearest(x, y);
        this.hoverFire(hit?.count?null:hit?.fire??null,{x,y});return;
      }
      if(Math.hypot(e.clientX-this.down.x,e.clientY-this.down.y)>6)this.navigate();
      const scale = this.scale();
      this.center = [Math.max(95, Math.min(125,this.down.center[0] - (e.clientX - this.down.x) / scale)), Math.max(0,Math.min(30,unmerc(merc(this.down.center[1]) + (e.clientY - this.down.y) / scale)))];
      this.draw();
    });
    this.canvas.addEventListener("pointerleave",()=>this.hoverFire(null,{x:0,y:0}));
    this.canvas.addEventListener("pointercancel", () => { this.down = null; });
    this.canvas.addEventListener("pointerup", e => {
      const start = this.down; this.down = null;
      if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const hit = this.nearest(x, y);
      if (hit?.count) {
        this.hoverFire(null,{x,y});
        this.center=[this.center[0]+(hit.x-rect.width/2)/this.scale(),unmerc(merc(this.center[1])-(hit.y-rect.height/2)/this.scale())];
        this.zoomBy(1.65);return;
      }
      if (hit && this.options.streetDefault) this.hoverFire(hit.fire,{x,y},true);
      else if (hit) this.fireHandler(hit.fire);
      else {
        const ctx = this.canvas.getContext("2d");
        if (!ctx) return;
        for (const f of this.view?.provinces.features ?? []) {
          const path = this.path(f.geometry);
          if (ctx.isPointInPath(path, x*this.pixelRatio, y*this.pixelRatio, "evenodd")) { this.handler(f.id); break; }
        }
      }
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.wrapper);
    this.resize();
  }
  destroy() { this.background.onload=null;this.observer?.disconnect(); this.pins.destroy(); this.overlaps.destroy(); this.wrapper.remove(); }
  resize() {
    const source = this.wrapper.closest(".compact-map") ? "/region-wide.webp" : "/region-v1.webp";
    if (this.background.getAttribute("src") !== source) this.background.src = source;
    this.draw();
  }
  setViewState(state: MapViewState) { this.view = state; this.draw(); }
  flyTo(target: CameraTarget) { this.center = target.center; this.zoom = target.zoom+1; this.navigate(); this.draw(); }
  onSelectProvince(handler: (code: string) => void) { this.handler = handler; }
  onSelectFire(handler: (fire: SelectedFire) => void) { this.fireHandler = handler; }
  onHoverFire(handler: FireHover) { this.hoverFire = handler; }
  whenReady() { return Promise.resolve(); }
  playIntro() {}
  hasRelief() { return false; }
  private zoomBy(delta: number) { this.zoom = Math.max(3.5, Math.min(13, this.zoom + delta)); this.navigate(); this.draw(); }
  private scale() { return 256 * 2 ** this.zoom / 360; }
  private project(lon: number, lat: number): Coord {
    const s = this.scale();
    return [this.canvas.width / this.pixelRatio / 2 + (lon - this.center[0]) * s, this.canvas.height / this.pixelRatio / 2 - (merc(lat) - merc(this.center[1])) * s];
  }
  private path(geometry: { type: string; coordinates: unknown }): Path2D {
    const path = new Path2D();
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    for (const polygon of polygons as Coord[][][]) for (const ring of polygon) {
      ring.forEach(([lon, lat], i) => { const [x,y] = this.project(lon,lat); if (i === 0) path.moveTo(x,y); else path.lineTo(x,y); });
      path.closePath();
    }
    return path;
  }
  private tile(key: string) {
    if (this.tiles.has(key)) return;
    this.tiles.set(key, null);
    void fetch(`/osm/v1/${key}.json`).then(r => r.ok ? r.json() : null).then((data: OsmTile | null) => { if (data?.roads && data.places) { this.tiles.set(key, data); this.draw(); } }).catch(() => {});
  }
  private nearest(x: number, y: number) {
    let best: (typeof this.hits)[number] | undefined;
    let distance = 100;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const hit = this.hits[i];
      const d = (hit.x - x) ** 2 + (hit.y - y) ** 2;
      if (d < distance || (!best && hit.count && d<225)) { best = hit; distance = d; }
    }
    return best;
  }

  // Only merge symbols that would paint the same screen pixel. Draw the retained
  // observation at its unrounded coordinates and recalculate on every zoom.
  private history(ctx: CanvasRenderingContext2D, fires: MapFire[], w: number, h: number) {
    const scale = this.scale(), centerY = merc(this.center[1]);
    const pixels = new Map<number, { x: number; y: number; fire: MapFire }>();
    const foreground: MapFire[] = [];
    for (const fire of fires) {
      if (fire.pc || fire.verified || fire.incidentId || fire.suspected) { foreground.push(fire); continue; }
      const x = w / 2 + (fire.lon - this.center[0]) * scale;
      if (x < 0 || x >= w) continue;
      const y = h / 2 - (merc(fire.lat) - centerY) * scale;
      if (y < 0 || y >= h) continue;
      const key = Math.floor(y) * w + Math.floor(x);
      const previous = pixels.get(key);
      if (!previous || (previous.fire.frp ?? -1) < (fire.frp ?? -1)) pixels.set(key, { x, y, fire });
    }
    const radius = Math.max(1.1, Math.min(4, (this.zoom - 4) * .55));
    for (const hit of pixels.values()) {
      this.hits.push(hit);
      ctx.fillStyle = publicHeatColor(hit.fire.frp);
      ctx.beginPath();
      ctx.arc(hit.x, hit.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    return foreground;
  }

  private areas?: MapViewState["warnings"];
  private warningPaths:{color:string;path:Path2D}[]=[];
  private drawWarnings(ctx:CanvasRenderingContext2D){
    const a=this.view?.warnings;
    if(!a)return;
    if(this.areas!==a){
      this.areas=a;
      this.warningPaths=a.regions.features.map(f=>{
        const path=new Path2D();
        for(const ring of f.geometry.coordinates){
          ring.forEach(([lon,lat],i)=>i?path.lineTo(lon,-merc(lat)):path.moveTo(lon,-merc(lat)));
          path.closePath();
        }
        return {color:({III:"#ffdc7a",IV:"#ff841c",V:"#dc272d"})[f.properties.level],path};
      });
    }
    const [x,y]=this.project(0,0),scale=this.scale();
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
    ctx.globalAlpha=.59;ctx.strokeStyle="#844120";ctx.lineWidth=.75/scale;
    for(const {color,path} of this.warningPaths){ctx.fillStyle=color;ctx.fill(path,"evenodd");ctx.stroke(path)}
    ctx.restore();
  }
  private draw() {
    const c = this.canvas, w = this.wrapper.clientWidth, h = this.wrapper.clientHeight;
    if (!w || !h) return;
    const compact = !!this.wrapper.closest(".compact-map");
    if (!this.zoomed && compact) {
      // Keep the whole country (including the islands) between the credits and legend.
      const short = h < 380 && w > 560;
      const top = short ? 36 : 54, bottom = short ? 16 : 66;
      const pins=this.view?.casePins;
      let scale=Math.min((w-16)/16.5,Math.max(100,h-top-bottom)/18.3);
      this.center=[109.6,unmerc((merc(23.5)+merc(6.5))/2+(top-bottom)/(2*scale))];
      if(pins?.length && !this.view?.fires.length && w>=280){
        const lons=pins.map(p=>p.lon),ys=pins.map(p=>merc(p.lat));
        const west=Math.min(...lons),east=Math.max(...lons),north=Math.max(...ys),south=Math.min(...ys);
        scale=Math.min((w-110)/Math.max(8,east-west),Math.max(100,h-top-bottom-74)/Math.max(10,north-south));
        this.center=[(west+east)/2,unmerc((north+south)/2+(top+28-bottom)/(2*scale))];
      }
      this.zoom = Math.log2(scale * 360 / 256);
    } else if (!this.zoomed) {
      const timeline = this.wrapper.parentElement?.querySelector<HTMLElement>(".dock");
      const inset = Math.min(h * 0.2, timeline?.offsetHeight ?? 0);
      this.zoom = Math.max(3.5, Math.log2(Math.min(w / 19, (h - inset) / 20) * 360 / 256));
      this.center = [108.6, unmerc(merc(15.4) - inset / (2 * this.scale()))];
    }
    if (this.wrapper.parentElement) this.wrapper.parentElement.dataset.zoom = this.zoom.toFixed(2);
    this.pixelRatio=Math.min(2,window.devicePixelRatio||1);
    const pw=Math.round(w*this.pixelRatio),ph=Math.round(h*this.pixelRatio);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; c.style.width=w+"px";c.style.height=h+"px"; }
    if(this.view)this.pins.sync(this.view,this.zoom-1,p=>this.project(p.lon,p.lat));
    const ctx = c.getContext("2d"); if (!ctx) return;
    ctx.setTransform(this.pixelRatio,0,0,this.pixelRatio,0,0);
    ctx.fillStyle = "#e3edf1"; ctx.fillRect(0,0,w,h);
    const satellite = this.view?.mode === "satellite";
    const regional=!satellite&&this.background.naturalWidth>0;
    if(regional) {
      const [x,y]=this.project(108.6,15.4);
      const scale = 2 ** (this.zoom - (this.background.currentSrc.endsWith("/region-wide.webp") ? 5 : 6));
      const bw = this.background.naturalWidth * scale, bh = this.background.naturalHeight * scale;
      ctx.drawImage(this.background, x - bw / 2, y - bh / 2, bw, bh);
    }
    if (satellite) {
      const z = Math.max(0, Math.min(this.options.satelliteMaxZoom, Math.floor(this.zoom)));
      const n = 2 ** z, size = 256 * 2 ** (this.zoom-z);
      const cx = (this.center[0]+180)/360*n, cy = (180-merc(this.center[1]))/360*n;
      for (let x = Math.max(0,Math.floor(cx-w/size/2)); x <= Math.min(n-1,Math.floor(cx+w/size/2)); x++)
        for (let y = Math.max(0,Math.floor(cy-h/size/2)); y <= Math.min(n-1,Math.floor(cy+h/size/2)); y++) {
          const url = this.options.satelliteTiles.replace("{z}",String(z)).replace("{x}",String(x)).replace("{y}",String(y));
          let img = this.images.get(url);
          if (!img) {
            img = new Image(); this.images.set(url,img);
            if (this.images.size > 96) { const key = this.images.keys().next().value; if (key) this.images.delete(key); }
            img.onload = () => this.draw(); img.src = url;
          }
          if (img.complete && img.naturalWidth) ctx.drawImage(img,w/2+(x-cx)*size,h/2+(y-cy)*size,size,size);
        }
    }
    if(this.view?.layers.provinces!==false) for (const f of this.view?.provinces.features ?? []) {
      const path = this.path(f.geometry);
      ctx.fillStyle = satellite ? "rgba(85,125,90,.07)" : f.id === this.view?.selected ? "#c5dfac" : regional?"rgba(173,207,154,.20)":"#e7edda";
      ctx.fill(path,"evenodd"); ctx.strokeStyle = "#7c8e78"; ctx.lineWidth = 1; ctx.stroke(path);
    }
    this.drawWarnings(ctx);
    if (!satellite && this.zoom >= 7) {
      const s = this.scale();
      const west = Math.max(100, Math.floor(this.center[0]-w/2/s)), east = Math.min(119,Math.floor(this.center[0]+w/2/s));
      const south = Math.max(6,Math.floor(unmerc(merc(this.center[1])-h/2/s))), north = Math.min(23,Math.floor(unmerc(merc(this.center[1])+h/2/s)));
      const visible: OsmTile[] = [];
      for (let lat=south;lat<=north;lat++) for(let lon=west;lon<=east;lon++) {
        const key = `${lat}_${lon}`; this.tile(key); const tile=this.tiles.get(key); if(tile) visible.push(tile);
      }
      for (const tile of visible) {
        if (this.zoom >= 10) {
          ctx.strokeStyle = "#a2b09b"; ctx.lineWidth = .7;
          for (const commune of tile.communes ?? []) for (const line of commune[2]) {
            ctx.beginPath(); decode(line).forEach(([lon,lat],i)=>{const [x,y]=this.project(lon,lat); if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);}); ctx.stroke();
          }
        }
        ctx.strokeStyle = "#b7aa8a"; ctx.lineWidth = .8;
        for (const road of tile.roads) for (const line of road[3]) {
          ctx.beginPath(); decode(line).forEach(([lon,lat],i)=>{const [x,y]=this.project(lon,lat); if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);}); ctx.stroke();
        }
        ctx.font = "11px sans-serif"; ctx.fillStyle = "#35483c";
        for(const [lon,lat,kind,name] of tile.places) {
          if(this.zoom < 9 && kind !== "c" && kind !== "t")continue;
          if(this.zoom < 11 && kind !== "c" && kind !== "t" && kind !== "v")continue;
          const [x,y]=this.project(lon,lat); if(x>=0&&x<w&&y>=0&&y<h)ctx.fillText(name,x,y);
        }
      }
    }
    this.hits = [];
    if(this.view?.layers.hotspots!==false) for (const bin of this.view?.heat ?? []) {
      const [x,y]=this.project(bin.lon,bin.lat);
      // Bound the symbol by its quarter-degree cell so adjacent bins remain visible.
      const radius = Math.min(12, Math.max(2, this.scale() * .115), 2 + Math.log2(bin.count + 1));
      ctx.fillStyle = publicHeatColor(columnIntensity(bin));
      ctx.beginPath(); ctx.arc(x,y,radius,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.72)"; ctx.lineWidth = .65; ctx.stroke();
    }
    const fires = this.view?.layers.hotspots === false ? [] : this.view?.fires ?? [];
    let foreground = fires;
    if (this.options.streetDefault && this.view && this.zoom>=9 && !this.view.heat?.length && fires.length>1) {
      foreground=this.overlaps.layout(this.view,this.zoom,w,h,(lon,lat)=>this.project(lon,lat));
    } else this.overlaps.clear();
    if (this.options.streetDefault && this.zoom<9 && fires.length>40) {
      const {groups,singles}=groupObservations(fires,this.zoom,w,h,(lon,lat)=>this.project(lon,lat));
      foreground=singles;
      ctx.save();
      ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="bold 12px system-ui";
      for(const group of groups){
        this.hits.push(group);
        ctx.beginPath();ctx.arc(group.x,group.y,group.count>999?18:15,0,Math.PI*2);
        ctx.fillStyle="#88391c";ctx.fill();ctx.lineWidth=2;ctx.strokeStyle="#fff";ctx.stroke();
        ctx.fillStyle="#fff";ctx.fillText(String(group.count),group.x,group.y,32);
      }
      ctx.restore();
    } else if(!this.options.streetDefault && fires.length>2000) foreground=this.history(ctx,fires,w,h);
    const textCells=new Set<string>();
    for (const fire of [...foreground].sort((a,b)=>Number(!!a.incidentId)-Number(!!b.incidentId) || Number(!!a.verified)-Number(!!b.verified))) {
      const [x,y]=this.project(fire.lon,fire.lat);
      if(x<0||x>w||y<0||y>h)continue;
      ctx.fillStyle = publicHeatColor(fire.frp); ctx.strokeStyle=fire.verified ? "#263238" : "#fff";ctx.lineWidth=fire.verified?2:1;
      const size=this.zoom<6?(w<540?1.1:1.6):this.zoom<8?2.5:4;
      if(fire.pc){ctx.strokeStyle="#632591";ctx.lineWidth=size*.59;if(!fire.id)ctx.fillStyle="#f4e7ff"}
      ctx.beginPath();ctx.arc(x,y,fire.verified?5:size,0,Math.PI*2);ctx.fill();ctx.stroke();
      if(fire.pc&&this.zoom>=9){
        const cell=Math.floor(x/84)+"/"+Math.floor(y/26);
        if(!textCells.has(cell)){
          ctx.save();ctx.textAlign="left";ctx.font="bold 11px system-ui";
          ctx.strokeStyle="#fff";ctx.lineWidth=3;ctx.fillStyle="#3e175c";
          ctx.strokeText("VT "+fire.pc.satellite,x+7,y+4);ctx.fillText("VT "+fire.pc.satellite,x+7,y+4);
          ctx.restore();textCells.add(cell);
        }
      }
      if (fire.verified && !fire.suspected) {
        ctx.fillStyle = "#663493"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
        ctx.fillRect(x+1,y-12,10,10);ctx.strokeRect(x+1,y-12,10,10);
        this.hits.push({x:x+6,y:y-7,fire});
      }
      this.hits.push({x,y,fire});
      if (fire.incidentId || fire.suspected) {
        ctx.fillStyle="#fff";ctx.fillRect(x-11,y-11,22,22);
        ctx.fillStyle=fire.incidentState==="confirmed"?"#125336":"#b4232c";ctx.fillRect(x-10,y-10,20,20);
        if (fire.verified) {
          ctx.fillStyle = "#663493"; ctx.strokeStyle = "#fff";
          ctx.fillRect(x+6,y-16,10,10);ctx.strokeRect(x+6,y-16,10,10);
          this.hits.push({x:x+11,y:y-11,fire});
        }
        ctx.fillStyle="#fff";ctx.font="bold 17px sans-serif";ctx.textAlign="center";ctx.fillText(fire.incidentState==="confirmed"?"✓":fire.incidentState==="not_fire"?"×":fire.incidentState==="insufficient"?"…":"?",x,y+6);
      }
    }
    const location=this.view?.userLocation;
    this.userMarker.hidden = true;
    if(location){
      const [x,y]=this.project(location.lon,location.lat);
      this.userMarker.style.left = `${x}px`;
      this.userMarker.style.top = `${y}px`;
      this.userMarker.setAttribute("aria-label", this.view?.lang === "en" ? "My location" : "Vị trí của tôi");
      this.userMarker.hidden = x < 0 || x > w || y < 0 || y > h;
      const [edge]=this.project(location.lon+ALERT_RADIUS_KM/(111.195*Math.max(0.01,Math.cos(location.lat*Math.PI/180))),location.lat);
      const r=Math.abs(edge-x);
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle="rgba(37,99,235,.10)";ctx.fill();ctx.strokeStyle="#2563eb";ctx.lineWidth=2;ctx.stroke();
    }
    ctx.font="bold 12px sans-serif"; ctx.fillStyle="#263f39";
    ctx.strokeStyle="rgba(255,255,255,.9)";ctx.lineWidth=3;ctx.lineJoin="round";ctx.textAlign="center";
    if (this.view?.layers.labels!==false && this.zoom<7) {
      const cities:[string,number,number][]=[["Hà Nội",105.85,21.03],["Huế",107.59,16.46],["Đà Nẵng",108.2,16.06],["TP. Hồ Chí Minh",106.69,10.78],["Cần Thơ",105.78,10.04],["Nha Trang",109.2,12.24],["Vinh",105.68,18.68],["Pleiku",108,13.98],["Lào Cai",103.97,22.48]];
      const placed:number[][]=[];
      for(const [name,lon,lat] of cities){
        const [x,y]=this.project(lon,lat),width=ctx.measureText(name).width;
        if(placed.some(([a,b])=>Math.abs(a-x)<75&&Math.abs(b-y)<18)||this.hits.some(hit=>Math.abs(hit.x-x)<width/2+6&&Math.abs(hit.y-y+5)<11))continue;
        placed.push([x,y]);ctx.strokeText(name,x,y);ctx.fillText(name,x,y);
      }
    }
    for (const f of this.view?.provinces.features ?? []) {
      if (this.view?.labels.some(l => l.code === f.id)) continue;
      const [lon,lat] = centroid(f.geometry);
      const [x,y] = this.project(lon,lat);
      if (this.view?.layers.labels!==false && (this.zoom >= 7 || f.id === this.view?.selected)) ctx.fillText(this.view?.lang === "en" ? f.properties.name_en : f.properties.name_vi,x,y);
    }
    for(const label of this.view?.labels ?? []) {const [x,y]=this.project(label.lon,label.lat);ctx.fillText(label.text,x,y);}
    if(satellite)this.credit.textContent=this.options.satelliteAttribution;
    else if(!this.credit.firstElementChild)this.credit.innerHTML='<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';
  }
}
export function createFlatAdapter(options: MapAdapterOptions) { return new FlatAdapter(options); }

import {groupObservations} from "./clusters.ts";
