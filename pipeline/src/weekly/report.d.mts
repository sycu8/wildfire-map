type Period={dates:string[];start:string;current:string;until:string;created:string;noons:string[]};
export function period(end:string,now:number):Period|null;
export function collect(db:D1Database,code:string,range:Period):Promise<unknown>;
export function report(name:string,geometry:unknown,data:unknown):Uint8Array<ArrayBuffer>;
