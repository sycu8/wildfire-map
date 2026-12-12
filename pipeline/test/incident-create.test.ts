import {it,expect} from "vitest";
import {testDb,seed,detection,reviewer} from "./incidents-helpers.ts";
import {createIncident} from "../src/incidents/create.ts";
it("creates a private stable case from selected observations and retries without duplication",async()=>{
 const {db,sqlite}=testDb();seed(sqlite,"old");detection(sqlite,"a","old");detection(sqlite,"bb","old");
 sqlite.exec("DELETE FROM incident_observations");
 const input={province_code:"52",request_id:"new-case",title:"Test case",reason:"Several satellite observations",observation_ids:["a","bb"],observed_from:"2026-12-01",observed_to:"2026-12-02"};
 const created=await createIncident(db,reviewer,input);
 expect(created.is_public).toBe(0);expect(created.evidence_state).toBe("suspected");
 expect(await createIncident(db,reviewer,input)).toEqual(created);
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM incident_observations WHERE incident_id=?").get(created.id)?.n).toBe(2);
 await expect(createIncident(db,reviewer,{...input,request_id:"wrong",province_code:"48"})).rejects.toMatchObject({status:403});
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM incident_actions WHERE action='create'").get()?.n).toBe(1);
});
