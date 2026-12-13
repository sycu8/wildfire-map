const seen=new Set<string>();
export function metric(event:string){
  if(seen.has(event)||navigator.doNotTrack==="1"||("globalPrivacyControl" in navigator&&navigator.globalPrivacyControl)||navigator.webdriver)return;
  seen.add(event);
  void fetch("/api/usage?event="+event,{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",headers:{"X-FireTrace":"1"},keepalive:true}).catch(()=>{});
}
