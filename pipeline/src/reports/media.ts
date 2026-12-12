import {CaseError} from "../incidents/model.ts";
export const MAX_PHOTO=5*1024*1024;
export interface ImageService {
  info(stream:ReadableStream<Uint8Array>):Promise<{width?:number;height?:number;format?:string}>;
  input(stream:ReadableStream<Uint8Array>):{transform(options:{width:number;height:number;fit:"scale-down"}):{output(options:{format:"image/jpeg";quality:number}):Promise<{response():Response}>}};
}
export function imageKind(bytes:Uint8Array) {
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
  if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)return "image/png";
  if(new TextDecoder().decode(bytes.slice(0,4))==="RIFF"&&new TextDecoder().decode(bytes.slice(8,12))==="WEBP")return "image/webp";
  throw new CaseError(400,"unsupported_image");
}
/** Remove APP/COM segments even between scans. Never depend on an encoder's EXIF default. */
export function stripJpegMetadata(data:Uint8Array) {
  if(imageKind(data)!=="image/jpeg")throw new CaseError(400,"invalid_jpeg");
  const chunks:Uint8Array[]=[data.slice(0,2)];let pos=2,ended=false;
  while(pos<data.length){
    if(data[pos]!==255)throw new CaseError(400,"invalid_jpeg");
    const start=pos;while(data[pos]===255)pos++;const marker=data[pos++];
    if(marker===217){chunks.push(data.slice(start,pos));ended=true;break;}
    if(marker===0||marker===216)throw new CaseError(400,"invalid_jpeg");
    const length=(data[pos]<<8)|data[pos+1];
    if(length<2||pos+length>data.length)throw new CaseError(400,"invalid_jpeg");
    pos+=length;
    if(!(marker>=224&&marker<=239)&&marker!==254)chunks.push(data.slice(start,pos));
    if(marker===218){
      const scanStart=pos;
      while(pos<data.length){
        if(data[pos]!==255){pos++;continue;}
        let next=pos+1;while(data[next]===255)next++;
        if(data[next]===0||data[next]>=208&&data[next]<=215){pos=next+1;continue;}
        break;
      }
      chunks.push(data.slice(scanStart,pos));
    }
  }
  if(!ended)throw new CaseError(400,"invalid_jpeg");
  const result=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let offset=0;
  for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
}
export async function cleanPhoto(file:File,images:ImageService) {
  if(file.size===0||file.size>MAX_PHOTO)throw new CaseError(400,"photo_too_large");
  const original=new Uint8Array(await file.arrayBuffer());const type=imageKind(original);
  if(file.type&&file.type!==type)throw new CaseError(400,"image_type_mismatch");
  const stream=()=>new Blob([original]).stream();
  const info=await images.info(stream());
  if(!info.width||!info.height||info.width*info.height>32_000_000||info.width>16000||info.height>16000)throw new CaseError(400,"image_dimensions");
  const output=await images.input(stream()).transform({width:1600,height:1600,fit:"scale-down"}).output({format:"image/jpeg",quality:85});
  const clean=stripJpegMetadata(new Uint8Array(await output.response().arrayBuffer()));
  if(clean.length>MAX_PHOTO)throw new CaseError(400,"photo_too_large");
  return {original,clean,type,width:info.width,height:info.height};
}
