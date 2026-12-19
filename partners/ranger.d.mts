export function ranger(req:Request,env:unknown,catalog:readonly {code:string,name_vi:string}[]):Promise<Response>;
export function tick(env:unknown,catalog:readonly {code:string,name_vi:string}[],now:Date):Promise<void>;
