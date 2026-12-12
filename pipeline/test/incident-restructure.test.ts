import {it,expect} from "vitest";
import {testDb,seed,detection,reviewer} from "./incidents-helpers.ts";
import {restructure} from "../src/incidents/restructure.ts";
it("split and merge preserve membership, old IDs and lineage without inheriting confirmation",async()=>{
 const {db,sqlite}=testDb();seed(sqlite);detection(sqlite,"a","case-a");detection(sqlite,"bb","case-a");
 sqlite.exec("UPDATE incidents SET evidence_state='confirmed',fire_kind='forest'");
 const input={action:"split",version:1,request_id:"split",reason:"Different location",title:"Split case",observation_ids:["bb"]};
 const split=await restructure(db,reviewer,"case-a",input);
 expect(await restructure(db,reviewer,"case-a",input)).toEqual(split);
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM incident_observations").get()?.n).toBe(2);
 expect(sqlite.prepare("SELECT evidence_state FROM incidents WHERE id=?").get(split.target_id)?.evidence_state).toBe("suspected");
 await restructure(db,reviewer,split.target_id,{action:"merge",version:1,target_id:"case-a",target_version:2,request_id:"merge",reason:"Same fire after review"});
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM incident_observations WHERE incident_id='case-a'").get()?.n).toBe(2);
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM incidents").get()?.n).toBe(2);
 await expect(restructure(db,reviewer,"case-a",{action:"merge",version:3,target_id:split.target_id,target_version:2,request_id:"cycle",reason:"cycle"})).rejects.toMatchObject({status:409});
});
