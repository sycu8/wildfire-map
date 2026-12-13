import type {ReportEnv} from "./api.ts";
export async function cleanup(env:ReportEnv,now:Date){
 const db=env.DB,expiry=now.toISOString();
 const expired="SELECT token_hash FROM subscriber_sessions WHERE expires_at<=? ORDER BY expires_at,token_hash LIMIT 100";
 await db.batch([
  db.prepare("DELETE FROM submission_tokens WHERE created_at<?").bind(new Date(+now-86400000).toISOString()),
  db.prepare("DELETE FROM community_rate_limits WHERE expires_at<=?").bind(expiry),
  db.prepare("DELETE FROM notification_deliveries WHERE subscription_id IN (SELECT id FROM subscriptions WHERE token_hash IN ("+expired+"))").bind(expiry),
  db.prepare("DELETE FROM subscriptions WHERE token_hash IN ("+expired+")").bind(expiry),
  db.prepare("DELETE FROM subscriber_sessions WHERE token_hash IN ("+expired+")").bind(expiry)
 ]);
 const bucket=env.REPORT_MEDIA;if(!bucket)return;
 const state=await db.prepare("SELECT cursor FROM cleanup_state WHERE name='media'").first<{cursor:string|null}>();
 const page=await bucket.list({prefix:"reports/",limit:45,cursor:state?.cursor??undefined});
 const keys=page.objects.filter(o=>o.uploaded.getTime()<+now-48*3600000&&/^reports\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/(original|public\.jpg)$/.test(o.key)).map(o=>o.key);
 if(keys.length){
  const marks=keys.map(()=>"?").join(",");
  const kept=await db.prepare("SELECT original_key,clean_key FROM report_media WHERE original_key IN ("+marks+") OR clean_key IN ("+marks+")").bind(...keys,...keys).all<{original_key:string;clean_key:string}>();
  if(!kept.success)throw Error("Media lookup failed");
  const linked=new Set(kept.results.flatMap(r=>[r.original_key,r.clean_key]));
  const unused=keys.filter(k=>!linked.has(k));
  if(unused.length)await bucket.delete(unused);
 }
 await db.prepare("INSERT OR REPLACE INTO cleanup_state VALUES('media',?)").bind(page.truncated?page.cursor:null).run();
}
