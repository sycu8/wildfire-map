import { fetchFire } from "./api.ts";
import type { FireNews } from "./parse.ts";
import type { FireHover, MapFire } from "./map/adapter.ts";

/** Only matched, verified detections get article links; never infer links from vicinity. */
export function mountFireNewsPopup(map:HTMLElement, lang:()=>"vi"|"en"): {show:FireHover; hide:()=>void; reconcile:(fires:MapFire[])=>void} {
  const box=document.createElement("section");
  box.className="map-news-popup";box.dataset.testid="map-news-popup";box.hidden=true;
  box.setAttribute("aria-label","Fire news / Tin cháy rừng");
  const heading=document.createElement("strong");
  const close=document.createElement("button");close.type="button";close.className="chip";close.textContent="×";close.setAttribute("aria-label","Đóng / Close");
  const head=document.createElement("div");head.className="map-news-head";head.append(heading,close);
  const list=document.createElement("ul");box.append(head,list);map.append(box);
  let current="", token=0, pinned=false, timer=0;
  const cache=new Map<string,FireNews[]>();
  function hide(){window.clearTimeout(timer);current="";pinned=false;token++;box.hidden=true;list.replaceChildren();}
  close.onclick=hide;
  box.addEventListener("pointerenter",()=>window.clearTimeout(timer));
  box.addEventListener("pointerleave",()=>{if(!pinned)timer=window.setTimeout(hide,400);});
  box.addEventListener("keydown",e=>{if(e.key==="Escape")hide();});
  function render(news:FireNews[],point:{x:number;y:number}) {
    if(!news.length){hide();return;}
    heading.textContent=lang()==="vi"?"Điểm cháy xác nhận":"Confirmed fire point";
    list.replaceChildren(...news.map(item=>{
      const li=document.createElement("li"), link=document.createElement("a");
      link.href=item.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent=item.summary;
      li.append(link);
      if(item.sourceName||item.publishedAt){
        const meta=document.createElement("small");
        const date=item.publishedAt?new Date(item.publishedAt):null;
        meta.textContent=[item.sourceName,date&&Number.isFinite(date.getTime())?new Intl.DateTimeFormat(lang()==="vi"?"vi-VN":"en-GB",{dateStyle:"medium",timeZone:"Asia/Ho_Chi_Minh"}).format(date):null].filter(Boolean).join(" · ");
        li.append(meta);
      }
      return li;
    }));
    box.hidden=false;
    const maxX=Math.max(8,map.clientWidth-box.offsetWidth-8);
    const x=Math.max(8,Math.min(point.x+10,maxX));
    const maxY=Math.max(8,map.clientHeight-box.offsetHeight-8);
    const y=map.clientWidth<650?8:Math.max(8,Math.min(point.y+10,maxY));
    box.style.left=x+"px";box.style.top=y+"px";
  }
  const show:FireHover=(fire,point,lock=false)=>{
    if(pinned&&!lock)return;
    if(!fire?.verified||!fire.id){if(!pinned){window.clearTimeout(timer); timer=window.setTimeout(hide,400);}return;}
    window.clearTimeout(timer);
    if(current===fire.id){if(lock)pinned=true;return;}
    current=fire.id;pinned=lock;box.hidden=true;
    const request=++token,id=fire.id;
    const cached=cache.get(id);
    if(cached){render(cached,point);return;}
    void fetchFire(id).then(detail=>{
      const news=detail?.news??[];
      if(detail) { if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(id,news); }
      if(request===token&&current===id)render(news,point);
    }).catch(()=>{if(request===token)hide();});
  };
  return {show,hide,reconcile:fires=>{if(current&&!fires.some(fire=>fire.id===current&&fire.verified))hide();}};
}
