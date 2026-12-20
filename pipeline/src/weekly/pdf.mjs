// Small vector document writer. Text is always encoded as glyph IDs, never PDF syntax.
import regular from "./Regular.mjs";
import bold from "./Bold.mjs";
import title from "./Heading.mjs";
const fonts={regular,bold,title};
const hex=n=>n.toString(16).padStart(4,"0");
const num=n=>+n.toFixed(3);
const rgb=color=>color.match(/../g).map(x=>num(parseInt(x,16)/255)).join(" ");
const stream=(bytes,attrs="")=>`<< /Length ${bytes.length} ${attrs} >>\nstream\n${bytes}\nendstream`;

export function document(){
  const objects=["","<< /Type /Catalog /Pages 2 0 R >>",""];
  const add=s=>objects.push(s)-1;
  const refs=Object.entries(fonts).map(([key,font])=>{
    const file=add(stream(atob(font.bytes),"/Filter /FlateDecode /Length1 "+font.length));
    const descriptor=add(`<< /Type /FontDescriptor /FontName /${font.name} /Flags 32 /FontBBox [-600 -400 1600 1400] /Ascent 1000 /Descent -300 /CapHeight 725 /StemV 90 /ItalicAngle 0 /FontFile2 ${file} 0 R >>`);
    const widths=[],map=new Map();
    for(const [ch,[id,width]] of Object.entries(font.chars)){
      widths[id]=width;map.set(id,hex(ch.charCodeAt(0)));
    }
    const descendant=add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /CIDToGIDMap /Identity /W [0 [${Array.from(widths,x=>x??0).join(" ")}]] >>`);
    const pairs=Array.from(map,([id,u])=>"<"+hex(id)+"> <"+u+">");
    let cmap="/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /FTUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n";
    while(pairs.length){
      const block=pairs.splice(0,90);
      cmap+=block.length+" beginbfchar\n"+block.join("\n")+"\nendbfchar\n";
    }
    const unicode=add(stream(cmap+"endcmap\nCMapName currentdict /CMap defineresource pop\nend end"));
    const ref=add(`<< /Type /Font /Subtype /Type0 /BaseFont /${font.name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${unicode} 0 R >>`);
    return "/"+key+" "+ref+" 0 R";
  }).join(" ");
  const pages=[];
  let ops=[],links=[];
  function page(){
    if(!ops.length)return;
    const content=add(stream(ops.join("\n")));
    pages.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << ${refs} >> >> /Contents ${content} 0 R /Annots [${links.join(" ")}] >>`));
    ops=[];links=[];
  }
  return {
    page,
    text(x,y,value,size=10,font="regular",color="132F45",align="left",max=523){
      const glyphs=fonts[font].chars;
      const run=Array.from(String(value).normalize("NFC"),ch=>glyphs[ch]??glyphs["?"]);
      const em=run.reduce((n,g)=>n+g[1],0)/1000;
      size=Math.min(size,max/(em||1));
      x-=size*em*(align==="right"?1:align==="center"?0.5:0);
      ops.push(`BT /${font} ${num(size)} Tf ${rgb(color)} rg ${num(x)} ${num(842-y)} Td <${run.map(g=>hex(g[0])).join("")}> Tj ET`);
    },
    rect(x,y,w,h,color){ops.push(`${rgb(color)} rg ${num(x)} ${num(842-y-h)} ${num(w)} ${num(h)} re f`)},
    line(x,y,a,b,color="C6D5D9",width=.6){ops.push(`${rgb(color)} RG ${width} w ${num(x)} ${num(842-y)} m ${num(a)} ${num(842-b)} l S`)},
    polygon(rings,fill,stroke,width=.6){
      ops.push(rgb(fill)+" rg "+rgb(stroke)+" RG "+width+" w");
      for(const ring of rings){
        ring.forEach(([x,y],i)=>ops.push(num(x)+" "+num(842-y)+(i?" l":" m")));
        ops.push("h");
      }
      ops.push("B*");
    },
    link(x,y,w,h){
      links.push(add(`<< /Type /Annot /Subtype /Link /Rect [${x} ${842-y-h} ${x+w} ${842-y}] /Border [0 0 0] /A << /S /URI /URI (https://chayrung.vn/?forecast=72h) >> >>`)+" 0 R");
    },
    bytes(){
      page();
      objects[2]=`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(p=>p+" 0 R").join(" ")}] >>`;
      let pdf="%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
      const xref=["0000000000 65535 f "];
      for(let i=1;i<objects.length;i++){
        xref.push(String(pdf.length).padStart(10,"0")+" 00000 n ");
        pdf+=i+" 0 obj\n"+objects[i]+"\nendobj\n";
      }
      const offset=pdf.length;
      pdf+="xref\n0 "+objects.length+"\n"+xref.join("\n")+"\ntrailer\n<< /Root 1 0 R /Size "+objects.length+" >>\nstartxref\n"+offset+"\n%%EOF\n";
      const out=new Uint8Array(pdf.length);
      for(let i=0;i<out.length;i++)out[i]=pdf.charCodeAt(i);
      return out;
    }
  };
}
