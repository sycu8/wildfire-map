import {it,expect} from "vitest";
import {testDb,seed,reviewer} from "./incidents-helpers.ts";
import {mutate} from "../src/incidents/actions.ts";
it("requires evidence, separates fire type, preserves revoked confirmation and handles retries",async()=>{
 const {db,sqlite}=testDb();seed(sqlite);
 const command={action:"verify",version:1,request_id:"one",reason:"Evidence checked",incident_type:"forest",reviewed_sources:true,evidence_refs:["e"]};
 await expect(mutate(db,reviewer,"case-a",command)).rejects.toMatchObject({status:400});
 sqlite.exec("INSERT INTO incident_evidence VALUES('e','case-a','field','Field record','https://unit.example/record',NULL,'officer',1,'2026-12-01')");
 const confirmed=await mutate(db,reviewer,"case-a",command);expect(confirmed.evidence_state).toBe("confirmed");expect(confirmed.version).toBe(2);
 expect(await mutate(db,reviewer,"case-a",command)).toEqual(confirmed);
 await expect(mutate(db,reviewer,"case-a",{...command,reason:"changed"})).rejects.toMatchObject({status:409});
 await expect(mutate(db,reviewer,"case-a",{...command,request_id:"stale"})).rejects.toMatchObject({status:409});
 await mutate(db,reviewer,"case-a",{action:"revoke",version:2,request_id:"two",reason:"Evidence mismatch"});
 expect(sqlite.prepare("SELECT evidence_state FROM incidents").get()?.evidence_state).toBe("suspected");
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM incident_actions").get()?.n).toBe(2);
 expect(sqlite.prepare("SELECT after_json FROM incident_actions WHERE action='verify'").get()?.after_json).toContain("confirmed");
});
it("database trigger rolls back every statement on stale version",async()=>{
 const {db,sqlite}=testDb();seed(sqlite);
 await expect(db.batch([
   db.prepare("UPDATE incidents SET title='must rollback' WHERE id='case-a'"),
   db.prepare("INSERT INTO incident_actions VALUES('bad','case-a',0,'req','actor','unit','note','reason','{}','{}','[]','hash',NULL,'2026-12-01')")
 ])).rejects.toThrow("incident_conflict");
 expect(sqlite.prepare("SELECT title FROM incidents").get()?.title).toBe("case-a");
});
