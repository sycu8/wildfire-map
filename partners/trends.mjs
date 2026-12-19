const day=86400000;
export async function trends(db,catalog,now){
  // Fourteen completed Vietnamese calendar days, oldest first.
  const end=Math.floor((+now+7*3600000)/day)*day-7*3600000;
  const stamp=t=>new Date(t).toISOString().slice(0,19);
  const start=end-14*day;
  const rows=catalog.map(({code,name_vi})=>({code,name:name_vi,days:Array(14).fill(0),fires:0}));
  const index=new Map(rows.map(r=>[r.code,r]));
  const {results}=await db.prepare(`SELECT province,date(acq_datetime_utc,'+7 hours') d,count(*) n FROM detections
    WHERE acq_datetime_utc>=? AND acq_datetime_utc<? AND coalesce(filter_reason,'')=''
    GROUP BY province,d`).bind(stamp(start),stamp(end)).all();
  for(const {province,d,n} of results){
    const row=index.get(province),i=Math.floor((Date.parse(d)-start)/day);
    if(row&&i>=0&&i<14)row.days[i]=n;
  }
  const fires=await db.prepare(`SELECT province_code,count(*) n FROM incidents
    WHERE is_public=1 AND evidence_state='confirmed' AND fire_kind='forest' AND observed_from>=? AND observed_from<?
    GROUP BY province_code`).bind(stamp(end-7*day),stamp(end)).all();
  for(const r of fires.results)if(index.has(r.province_code))index.get(r.province_code).fires=r.n;
  for(const r of rows){
    const sum=a=>a.reduce((p,n)=>p+n,0);
    r.previous=sum(r.days.slice(0,7));r.current=sum(r.days.slice(7));r.delta=r.current-r.previous;
  }
  return {through:stamp(end).slice(0,10),rows:rows.sort((a,b)=>b.delta-a.delta||b.current-a.current)};
}
export async function refresh(env,catalog,now){
  const data=await trends(env.DB,catalog,now);
  const input=data.rows.filter(r=>r.current>0&&r.delta>0).map(r=>[r.code,r.days]);
  data.focus=[];
  if(input.length&&env.AI){
    try{
      const out=await env.AI.run("@cf/qwen/qwen3.8-27b",{
        messages:[{role:"user",content:"Từ mã tỉnh và 14 số lượt ghi nhận điểm nhiệt theo ngày, chọn tối đa 3 tỉnh tăng kéo dài trong tuần sau so với tuần trước, ưu tiên nhiều ngày liên tiếp thay vì một đỉnh đơn lẻ. Chỉ trả mảng JSON mã tỉnh dạng chuỗi, có thể rỗng. "+JSON.stringify(input)}],
        max_tokens:100,temperature:0,chat_template_kwargs:{enable_thinking:false}
      });
      const ids=JSON.parse(out.choices?.[0]?.message?.content??out.response);
      if(Array.isArray(ids))data.focus=[...new Set(ids)].filter(id=>input.some(([code,days])=>code===id&&days.slice(7).filter(Boolean).length>=3)).slice(0,3);
    }catch{console.warn("province_focus_unavailable")}
  }
  await env.DB.prepare("INSERT OR REPLACE INTO ranger_state VALUES('trends',?)").bind(JSON.stringify(data)).run();
}
export async function intelligence(db,catalog){
  const record=await db.prepare("SELECT v FROM ranger_state WHERE k='trends'").first();
  const {rows,through,focus=[]}=record?JSON.parse(record.v):await trends(db,catalog,new Date());
  return `<a href="/">← Bản đồ</a> · <a href="/?forecast=72h">Nguy cơ 72 giờ</a><h1>FireTrace Intelligence</h1>
  <p>Xu hướng điểm nhiệt theo tỉnh · Đến hết ${through.split('-').reverse().join('/')} (giờ Việt Nam)</p>
  <p>So sánh hai tuần liên tiếp. Mỗi lượt quan sát có thể trùng địa điểm. Số 0 nghĩa là chưa ghi nhận trong dữ liệu hiện có. Cột cuối chỉ tính hồ sơ cháy rừng công khai đã xác nhận có thời điểm bắt đầu trong 7 ngày gần nhất.</p>
  ${focus.length?'<section><b>AI chọn để theo dõi</b><p>'+focus.map(id=>{const r=rows.find(x=>x.code===id);return r.name+' · tăng '+r.delta+' lượt, ghi nhận trong '+r.days.slice(7).filter(Boolean).length+'/7 ngày'}).join('<br>')+'</p>Gợi ý từ chuỗi quan sát, chưa phải dự báo cháy.</section>':''}
  <table><thead><tr><th>Tỉnh, thành</th><th>7 ngày trước</th><th>7 ngày qua</th><th>Thay đổi</th><th>Vụ xác nhận</th></tr></thead><tbody>
  ${rows.map(r=>`<tr><td>${r.name}</td><td>${r.previous}</td><td>${r.current}</td><td><b>${r.delta>0?'+':''}${r.delta}</b></td><td>${r.fires}</td></tr>`).join('')}</tbody></table>`;
}
