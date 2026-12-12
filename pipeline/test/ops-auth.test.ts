import {it,expect} from "vitest";
import {testDb,reviewer} from "./incidents-helpers.ts";
import {validateAccess,authenticate} from "../src/ops/auth.ts";
it("verifies a real signature, audience and expiry; revoked memberships immediately lose access",async()=>{
 const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]) as CryptoKeyPair;
 const jwk=await crypto.subtle.exportKey("jwk",pair.publicKey);
 const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
 const part=(value:unknown)=>encode(new TextEncoder().encode(JSON.stringify(value)));
 const now=Date.now(),domain="p1-test.cloudflareaccess.com";
 async function token(overrides:Record<string,unknown>={}) {
  const content=part({alg:"RS256",kid:"p1"})+"."+part({iss:"https://"+domain,aud:["p1-app"],iat:Math.floor(now/1000)-5,exp:Math.floor(now/1000)+300,email:reviewer.email,...overrides});
  return content+"."+encode(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,new TextEncoder().encode(content))));
 }
 const fetcher=(async()=>Response.json({keys:[{...jwk,kid:"p1"}]})) as typeof fetch;
 const valid=await token();expect(await validateAccess(valid,domain,"p1-app",fetcher,now)).toBe(reviewer.email);
 await expect(validateAccess(await token({aud:["wrong"]}),domain,"p1-app",fetcher,now)).rejects.toMatchObject({status:401});
 await expect(validateAccess(await token({exp:1}),domain,"p1-app",fetcher,now)).rejects.toMatchObject({status:401});
 await expect(validateAccess(valid.slice(0,-8)+"ABCDEFGH",domain,"p1-app",fetcher,now)).rejects.toMatchObject({status:401});
 const {db,sqlite}=testDb();sqlite.prepare("INSERT INTO ops_memberships VALUES(?,'52','reviewer','Pilot',1)").run(reviewer.email);
 const request=new Request("https://test/api/ops/me",{headers:{"Cf-Access-Jwt-Assertion":valid}});
 expect((await authenticate(request,{DB:db,ACCESS_TEAM_DOMAIN:domain,ACCESS_AUD:"p1-app"})).email).toBe(reviewer.email);
 sqlite.exec("UPDATE ops_memberships SET active=0");
 await expect(authenticate(request,{DB:db,ACCESS_TEAM_DOMAIN:domain,ACCESS_AUD:"p1-app"})).rejects.toMatchObject({status:403});
});
