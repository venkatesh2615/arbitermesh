import assert from 'node:assert/strict';
for(const site of process.argv.slice(2)){
 const base="https://"+site+".pages.dev";
 const router=(await (await fetch(base+"/agent-manifest.json")).json()).llm_router;
 assert.equal(router.publisher_funded,true);
 assert.equal(router.base_url,base+"/api/guest-llm/v1");
 const ask=async (origin,headers={})=>fetch(router.base_url+"/chat/completions",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},body:JSON.stringify({stream:true,messages:[{role:"user",content:"Call lookup_course with id ABC."}],tools:[{type:"function",function:{name:"lookup_course",description:"Look up course",parameters:{type:"object",properties:{id:{type:"string"}},required:["id"]}}}]})});
 assert.equal((await ask("https://other.example")).status,403);
 assert.equal((await ask(base,{Authorization:"Bearer test"})).status,403);
 const r=await ask(base);
 const t=await r.text();
 if(r.status!==200){console.log(site,r.status,t.slice(0,100));process.exitCode=1;continue}
 assert.ok(t.includes("[DONE]")&&t.includes("lookup_course"));
 console.log("PASS guest SSE tool call, rejects external origins and BYOK",site,r.headers.get("X-Guest-Model"));
}
