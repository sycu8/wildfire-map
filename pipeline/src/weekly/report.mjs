import {document} from "./pdf.mjs";
import qr from "./qr.mjs";
const day=86400000,hour=3600000;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const vn=date=>date.split("-").reverse().join("/");
const short=date=>vn(date).slice(0,5);
const fmt=(value,n=1)=>value.toFixed(n).replace(".",",");
const sum=arr=>arr.reduce((s,n)=>s+n,0);
const navy="132F45",green="0C514B",muted="435E6B",red="A63D22",soft="EBF3F2",white="FFFFFF";
const levels=["low","moderate","high","very_high","extreme"];

export function period(end,now){
  const last=Date.parse(end+"T00:00:00Z");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(end)||!Number.isFinite(last)||iso(last)!==end||end<"2000-01-14"||end>=iso(now+7*hour))return null;
  const dates=Array.from({length:14},(_,i)=>iso(last+(i-13)*day));
  const start=i=>new Date(last+(i-13)*day-7*hour).toISOString().slice(0,19);
  const firstNoon=(Math.floor((now-5*hour)/day)+1)*day+5*hour;
  return {dates,start:start(0),current:start(7),until:start(14),created:iso(now+7*hour),noons:[0,1,2].map(i=>iso(firstNoon+i*day))};
}

export async function collect(db,code,range){
  const {dates,start,current,until,noons}=range;
  const [counts,points,cases]=await db.batch([
    db.prepare(`SELECT date(acq_datetime_utc,'+7 hours') d,count(*) n FROM detections
      WHERE province=? AND acq_datetime_utc>=? AND acq_datetime_utc<? AND coalesce(filter_reason,'')='' GROUP BY d`).bind(code,start,current),
    db.prepare(`SELECT date(acq_datetime_utc,'+7 hours') day,lat,lon,commune_vi name FROM detections
      WHERE province=? AND acq_datetime_utc>=? AND acq_datetime_utc<? AND coalesce(filter_reason,'')=''
      ORDER BY acq_datetime_utc,id LIMIT 10001`).bind(code,current,until),
    db.prepare(`SELECT count(*) n FROM incidents WHERE province_code=? AND is_public=1 AND fire_kind='forest'
      AND evidence_state='confirmed' AND observed_from>=? AND observed_from<?`).bind(code,current,until)
  ]);
  if(points.results.length>10000)throw new Error("report_too_large");
  const prior=dates.slice(0,7).map(d=>counts.results.find(r=>r.d===d)?.n??0);
  const data=summarize(range,prior,points.results,cases.results[0].n);
  const focus=data.groups.find(g=>g.name!=="Chưa xác định");
  if(focus){
    const {lat,lon}=focus;
    const forecast=await db.prepare(`WITH nearest AS (
      SELECT cell_id FROM fwi_daily WHERE kind='forecast' AND day=?
      AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
      ORDER BY (lat-?)*(lat-?)+(lon-?)*(lon-?)*?,cell_id LIMIT 1)
      SELECT day,lat,lon,fwi,class FROM fwi_daily WHERE kind='forecast'
      AND cell_id=(SELECT cell_id FROM nearest) AND day IN (?,?,?) ORDER BY day`)
      .bind(noons[0],lat-.26,lat+.26,lon-.26,lon+.26,lat,lat,lon,lon,Math.cos(lat*Math.PI/180)**2,...noons).all();
    data.forecast=forecast.results;
  }
  return data;
}

export function summarize(range,prior,points,cases){
  const groups=new Map(),current=Array(7).fill(0);
  for(const p of points){
    const i=range.dates.indexOf(p.day)-7;
    if(i<0||i>6||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))throw new Error("invalid_point");
    current[i]++;
    const name=p.name?.trim()||"Chưa xác định";
    const g=groups.get(name)??{name,lat:0,lon:0,count:0,days:new Set()};
    g.count++;g.lat+=p.lat;g.lon+=p.lon;g.days.add(p.day);groups.set(name,g);
  }
  const sorted=[...groups.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"vi"));
  for(const g of sorted){g.lat/=g.count;g.lon/=g.count}
  return {...range,prior,current,points,groups:sorted,cases,forecast:[]};
}

export function report(name,geometry,data){
  const doc=document(),{text:t,rect,line}=doc;
  const {dates,prior,current,points,groups,cases,forecast,noons}=data;
  const total=points.length,previous=sum(prior),delta=total-previous;
  const active=a=>a.filter(Boolean).length;
  const focus=groups.find(g=>g.name!=="Chưa xác định");
  const span=short(dates[7])+" – "+vn(dates[13]);
  const periods=[0,7].map(i=>short(dates[i])+"–"+short(dates[i+6]));
  const pages=2+Math.ceil(Math.max(0,groups.length-9)/32);
  function base(n){
    rect(36,28,523,2,navy);rect(36,28,72,2,"C06A3C");
    t(36,52,"FireTrace",15,"bold",green);line(118,40,118,54);
    t(130,51,"THEO DÕI CHÁY RỪNG VIỆT NAM",8.5,"bold",muted);
    t(559,51,"NỘI BỘ   /   "+vn(data.created),9,"bold",red,"right");
    line(36,792,559,792);
    t(36,810,"FIRETRACE    /    "+name.toUpperCase()+"    •    "+span,8,"bold",muted,"left",227);
    t(310,810,"Tài liệu tham khảo",8.5,"regular",muted,"center");
    t(559,810,n+"   /   "+pages,9,"bold",green,"right");
  }
  function section(y,n,label){t(36,y,n,10,"bold",red);t(61,y,label,12,"bold",navy,"left",497)}
  function row(y,values,head=false,strong=false,xs=[46,333,433,548]){
    rect(36,y,523,23,head?navy:strong?soft:"F5F8F9");
    values.forEach((value,i)=>t(xs[i],y+15,value,head?8.8:9.5,head||strong?"bold":"regular",head?white:strong?green:navy,i?"right":"left",
      i?xs[i]-xs[i-1]-(i===1?154:8):148));
  }
  base(1);
  t(36,91,"Báo cáo tuần về điểm nhiệt",23,"title");t(36,119,"và nguy cơ cháy rừng",23,"title");
  t(559,93,name.toUpperCase(),12,"bold",green,"right",179);t(559,115,span,11,"regular",navy,"right");
  line(36,135,559,135);
  section(160,"01","Tổng hợp tình hình");
  t(36,182,`Trong tuần, FireTrace ghi nhận ${total} lượt quan sát điểm nhiệt tại ${name}, ${delta===0?"bằng tuần trước":(delta>0?"tăng ":"giảm ")+Math.abs(delta)+" lượt so với tuần trước"}.`,10.5,"regular",navy,"left",522);
  t(36,198,focus?`${focus.name} có ${focus.count} lượt, chiếm ${fmt(100*focus.count/total)}% số lượt của toàn địa bàn.`:
    total?"Chưa xác định được xã, phường của các lượt quan sát.":"Không có lượt quan sát trong dữ liệu đã lọc. Chưa thể kết luận địa bàn an toàn.",10.5);
  row(215,["Chỉ tiêu",...periods,"Biến động"],true);
  row(238,["Lượt quan sát điểm nhiệt",previous,total,previous?(delta>0?"+":"")+fmt(delta*100/previous)+"%":"Không có cơ sở %"],false,true);
  const diff=active(current)-active(prior);
  row(261,["Số ngày ghi nhận điểm nhiệt",active(prior),active(current),(diff>0?"+":"")+diff+" ngày"]);
  t(36,306,`Số vụ cháy rừng đã xác nhận có ngày bắt đầu trong tuần theo hồ sơ công khai: ${cases}.`,10,"bold");
  t(36,323,"Một vị trí có thể được quan sát nhiều lần. Số lượt quan sát không phản ánh trực tiếp số vụ cháy.",9.3,"regular",muted);
  section(356,"02","Diễn biến theo ngày");
  periods.forEach((p,i)=>{rect(343+111*i,348,9,9,i?green:"A7BDC5");t(358+111*i,356,p,9,"regular",muted)});
  t(36,378,"Đơn vị tính: lượt quan sát",8.5,"regular",muted);
  const top=Math.max(2,Math.ceil(Math.max(...prior,...current)/2)*2);
  for(const tick of [0,top/2,top]){
    const y=485-tick*90/top;line(60,y,559,y);t(50,y+3,tick,8,"regular",muted,"right");
  }
  current.forEach((v,i)=>{
    const x=94+71*i;
    [prior[i],v].forEach((n,j)=>{
      const left=x-18+j*20,height=90*n/top;
      if(n)rect(left,485-height,16,height,j?green:"A7BDC5");
      t(left+8,480-height,n,8,"bold",j?green:muted,"center",19);
    });
    t(x,501,["CN","T2","T3","T4","T5","T6","T7"][new Date(dates[7+i]).getUTCDay()],9,"bold",navy,"center");
    t(x,515,short(dates[i])+" và "+short(dates[7+i]),8,"regular",muted,"center",68);
  });
  line(36,532,559,532);
  section(558,"03","Dự báo chỉ số thời tiết cháy rừng (FWI) trong 72 giờ"+(focus?" tại "+focus.name:""));
  const complete=forecast.length===3&&forecast.every((r,i)=>r.day===noons[i]&&levels.includes(r.class)&&Number.isFinite(r.fwi));
  t(36,579,complete?`Ô lưới gần tâm các lượt quan sát (${fmt(forecast[0].lat,2)}° Bắc, ${fmt(forecast[0].lon,2)}° Đông). Giờ Việt Nam (UTC+7).`:
    focus?"Chưa đủ dữ liệu cho ba mốc trưa sắp tới tại khu vực này.":"Chưa có địa điểm quan sát cụ thể để chọn ô dự báo.",9.3,"regular",muted);
  row(594,["Mốc dự báo",...noons.map(d=>short(d)+" · 12 giờ")],true);
  row(617,["Chỉ số FWI",...noons.map((_,i)=>complete?fmt(forecast[i].fwi):"—")],false,true);
  row(640,["Nhóm theo mô hình",...noons.map((_,i)=>complete?(levels.indexOf(forecast[i].class)+1)+"/5":"—")]);
  const peak=complete&&forecast.reduce((a,b)=>a.fwi>=b.fwi?a:b);
  t(36,683,peak?`FWI cao nhất là ${fmt(peak.fwi)} vào trưa ${vn(peak.day)}. Kết quả chỉ đại diện cho ô lưới đã chọn.`:"Dấu gạch ngang biểu thị thiếu dữ liệu, không phải mức nguy cơ thấp.",10,"bold");
  t(36,700,"Dự báo tính từ lúc xuất báo cáo. Nhóm FWI không tương đương cấp cảnh báo cháy rừng chính thức.",9.1,"regular",muted);
  line(36,718,559,718);t(36,738,"Nguồn và phạm vi",9,"bold",green);
  t(36,754,"FireTrace tổng hợp lượt quan sát đã lọc và hồ sơ công khai theo ngày bắt đầu vụ việc.",8.6,"regular",muted);
  t(36,769,"Dữ liệu thời tiết ECMWF (CC BY 4.0). FireTrace tính FWI cho các mốc trưa.",8.6,"regular",muted);
  t(36,784,"Xem bản đồ dự báo 72 giờ",9,"bold",green);doc.link(36,773,152,15);
  qr.forEach((bits,i)=>[...bits].forEach((bit,j)=>{if(bit==="1")rect(501+j*1.8,728+i*1.8,1.83,1.83,"000000")}));
  doc.link(495,721,65,67);
  doc.page();base(2);
  t(36,90,"Phân bố điểm nhiệt tại "+name,21,"title",navy,"left",523);
  t(36,112,`Địa giới và vị trí ${total} lượt quan sát từ ${vn(dates[7])} đến ${vn(dates[13])}`,10,"regular",muted);
  drawMap(doc,geometry,points,groups);
  section(535,"04","Đối chiếu theo địa bàn");
  const table=y=>row(y,["Xã, phường","Ngày ghi nhận","Số lượt","Tỷ trọng"],true,false,[46,343,433,548]);
  table(547);
  let y=570,n=2;
  function entry(name,dates,count,strong){
    if(strong||y%4===2)rect(36,y,523,18,strong?soft:"F3F6F8");
    [name,dates,count,total?fmt(count*100/total)+"%":"—"].forEach((v,i)=>t([46,343,433,548][i],y+12.5,v,9,strong?"bold":"regular",strong?green:navy,i?"right":"left",[134,155,82,91][i]));
    y+=18;
  }
  groups.forEach((g,i)=>{
    if(i>=9&&(i-9)%32===0){
      doc.page();base(++n);section(90,"04","Đối chiếu theo địa bàn (tiếp theo)");table(111);y=134;
    }
    entry(g.name,[...g.days].sort().map(short).join(", "),g.count,i===0);
  });
  entry("Tổng cộng",active(current)+" ngày",total,true);
  t(36,766,"Tỷ trọng được làm tròn. Các điểm gần nhau có thể chồng lên nhau trên bản đồ.",8.4,"regular",muted);
  t(36,781,"Địa giới © OpenStreetMap contributors · ODbL 1.0. Tọa độ WGS 84. Thước tỷ lệ gần đúng.",8.3,"regular",muted);
  return doc.bytes();
}

function drawMap(doc,geometry,points,groups){
  const {text:t,rect,line,polygon}=doc;
  const polygons=geometry.type==="Polygon"?[geometry.coordinates]:geometry.coordinates;
  const all=polygons.flat(2).concat(points.map(p=>[p.lon,p.lat]));
  const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  const l=Math.min(...xs),r=Math.max(...xs),s=Math.min(...ys),n=Math.max(...ys);
  const mid=(s+n)/2,cos=Math.cos(mid*Math.PI/180);
  const scale=Math.min(409/((r-l)*cos),318/(n-s));
  const project=([lon,lat])=>[298+(lon-(l+r)/2)*scale*cos,315-(lat-mid)*scale];
  rect(36,130,523,381,"F5F8F9");
  const step=scale>390?.25:scale>145?.5:1;
  for(let v=Math.ceil(l/step)*step;v<=r;v+=step){
    const [x]=project([v,mid]);line(x,149,x,478,"DCE6EB",.4);t(x,144,String(v).replace(".",",")+"°Đ",7.5,"regular",muted,"center");
  }
  for(let v=Math.ceil(s/step)*step;v<=n;v+=step){
    const y=project([l,v])[1];line(69,y,544,y,"DCE6EB",.4);t(41,y+3,String(v).replace(".",",")+"°B",7.5,"regular",muted);
  }
  for(const poly of polygons)polygon(poly.map(ring=>ring.map(project)),"D4E8DF","38786E",.7);
  t(532,166,"B",8,"bold",navy,"center");
  polygon([[[532,171],[526,192],[532,188],[538,192]]],navy,navy);
  const dots=points.map(p=>project([p.lon,p.lat]));
  const placed=[];
  for(const g of groups.slice(0,12)){
    if(g.name==="Chưa xác định")continue;
    const [x,y]=project([g.lon,g.lat]);
    const label=g.name.replace(/^(Xã|Phường|Thị trấn) /,"");
    const width=Math.min(100,label.length*5.8+10);
    for(const [dx,dy] of [[15,-22],[-15,-22],[15,13],[-15,13],[12,-40],[-12,-40],[14,30],[-14,30]]){
      const a=x+dx-(dx<0?width:0),b=y+dy;
      if(a<70||a+width>549||b<150||b>461||a+width>515&&b<195)continue;
      if(placed.some(([u,v,w])=>a<u+w+3&&a+width>u-3&&Math.abs(b-v)<17))continue;
      if(dots.some(([u,v])=>u>=a-4&&u<=a+width+4&&v>=b-4&&v<=b+18))continue;
      line(x,y,x+dx,b+7,muted,.55);rect(a,b,width,14,white);
      t(a+width/2,b+10,label,9,"bold",navy,"center",width-4);
      placed.push([a,b,width]);break;
    }
  }
  const dot=(x,y)=>polygon([Array.from({length:12},(_,i)=>[x+2.6*Math.cos(i*Math.PI/6),y+2.6*Math.sin(i*Math.PI/6)])],"C54524",white,.5);
  for(const [x,y] of dots)dot(x,y);
  dot(53,494);t(62,497,"1 lượt quan sát",8.4,"regular",navy);rect(147,489,11,9,"D4E8DF");t(163,497,"Địa giới",8.4,"regular",navy);
  const km=[100,50,25,10,5,2,1].find(k=>k*scale/111.32<95)??1;
  const bar=km*scale/111.32;
  rect(540-bar,487,bar/2,4,navy);rect(540-bar/2,487,bar/2,4,"8DAAAE");
  t(540-bar,502,"0",7.6,"regular",navy,"center");t(540,502,km+" km",7.6,"regular",navy,"right");
  t(226,497,"© OpenStreetMap contributors · ODbL 1.0",7.6,"regular",muted);
}
