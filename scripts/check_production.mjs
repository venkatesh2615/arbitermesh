import {createProvenanceReceipt,generateSigningIdentity} from "../packages/arbiter-kit/provenance-receipt.mjs";
import {verifySupplierReceipt} from "../packages/arbiter-kit/supplier.mjs";
import {validResponse} from "../packages/arbiter-kit/supplier.mjs";
const orbit=process.argv.includes("--orbit");
import assert from 'node:assert/strict';
import {getLiveCalendar} from '../packages/catalog-kit/pricing.mjs';
const buyer="https://arbitermesh-desk.pages.dev",seller=orbit?"https://arbitermesh-orbit.pages.dev":"https://skillforge-academy.pages.dev";
const opts = {headers:{Origin:buyer,'Content-Type':'application/json'}};
async function send(url,args={},expected=200){
 const r=await fetch(url,{signal:AbortSignal.timeout(30000),...args});
 assert.equal(r.status,expected,url+' HTTP '+r.status);
 return r;
}
for(const base of [seller,buyer]){
 const home=await (await send(base+'/')).text();
 assert.ok(home.includes(base===seller?'academy.css':'future.css'),base);
 const manifest=await send(base+'/agent-manifest.json');
 assert.equal(manifest.headers.get('access-control-allow-origin'),'*');
 const network=(await manifest.json()).networks[0].hocon;
 await (await send(new URL(network,base))).json();
 for(const p of ['site.js','vendor/ag-ui-kit/bundle-panel.mjs','runtime/ui.js','vendor/catalog-kit/pricing.mjs']){
 const r=await send(base+'/'+p);assert.match(r.headers.get('content-type'),/javascript/);await r.body.cancel();
 }
 console.log('PASS home, manifest, network and JS',base);
}
const api=seller+'/exchange',endpoint=seller+'/mcp';
const preflight=await send(api,{method:'OPTIONS',headers:{Origin:buyer,'Access-Control-Request-Method':'POST'}},204);
assert.equal(preflight.headers.get('access-control-allow-origin'),buyer);
await send(api,{method:'OPTIONS',headers:{Origin:'https://other.example'}},403);
const terms={trackId:'sf-multiagent-pro',seats:3,includeSandboxAddon:true,cohortDate:getLiveCalendar().cohorts[0].iso};
async function call(op,obj,expected=200){
 const res=await send(api,{...opts,method:'POST',body:JSON.stringify({op,...obj})},expected);
 assert.equal(res.headers.get('access-control-allow-origin'),buyer);
 const q=await res.json();
 if(expected===200)assert.ok(await validResponse(seller,q),"Pinned supplier signature");
 return q;
}
let n=1,session;
async function rpc(method,params={},stream=false){
 const r=await send(endpoint,{method:'POST',headers:{...opts.headers,'MCP-Protocol-Version':'2025-06-18',Accept:stream?'application/json, text/event-stream':'application/json',...(session?{'Mcp-Session-Id':session}:{})},body:JSON.stringify({jsonrpc:'2.0',id:method.startsWith('notifications')?undefined:n++,method,params})},method.startsWith('notifications')?202:200);
 if(!session)session=r.headers.get('Mcp-Session-Id');
 if(r.status===202)return;
 const body=await r.text();
 const result=stream?body.split('\n').filter(s=>s.startsWith('data:')).map(s=>JSON.parse(s.slice(5))).find(x=>x.result):JSON.parse(body);
 assert.ok(result.result&&!result.result.isError,method);
 return result.result;
}
await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'ArbiterMesh-qa',version:'1'}});
await rpc('notifications/initialized');
const tools=(await rpc('tools/list')).tools;
assert.equal(tools.length,5);
for(const {name} of tools){
 const {cohortDate,...bundle}=terms;
 const res=await rpc('tools/call',{name,arguments:name==='compute_bundle_quote'?bundle:name==='verify_attribution_policy'?{trackId:terms.trackId}:{}},true);
 const data=JSON.parse(res.content[0].text);
 assert.ok(!res.content[0].text.includes('floorCents'));
 if(name==='read_ai_terms')assert.equal(data.items[0].id,orbit?'shared':'q3');
 if(name==='compute_bundle_quote')assert.equal(data.quote.askCents,orbit?577980:555750);
 console.log('PASS MCP SSE',name);
}
const q=await call('quote',{terms});
assert.equal(q.amount,orbit?577980:555750);
const own={...terms,includeSandboxAddon:orbit};
const a=await call('quote',{terms:own});
assert.equal(a.amount,orbit?577980:513000);
assert.equal((await call('simulate',{id:a.id})).amount,a.amount+10000);
await call('hold',{id:a.id,terms:a},409);
assert.equal((await call('status',{id:a.id})).hold,null);
console.log('PASS CORS, supplier prices, changed terms blocked');
if(orbit)for(const testVariant of ["price","date","license","seats","lab","signature"]){
 const r=await send(api,{...opts,method:"POST",body:JSON.stringify({op:"quote",terms,testVariant})});
 assert.equal(await validResponse(seller,await r.json()),false);
 console.log("PASS rejected",testVariant);
}
if(process.argv.includes('--demo-hold')){
 const second=await call('quote',{terms:{...own,seats:1,cohortDate:getLiveCalendar().cohorts.at(-1).iso}});
 const {id}=second;
 const [x,y]=await Promise.all([1,2].map(()=>call('hold',{id,terms:second})));
 assert.ok(x.hold&&x.hold===y.hold);
 assert.equal((await call('status',{id})).hold,x.hold);
 const {trackId,seats,includeSandboxAddon,cohortDate,license,title,vendor}=x;
 const receipt=await createProvenanceReceipt({
   mandateSummary:{trackId,seats,includeSandboxAddon,cohortDate,license},
   settlement:{vendor,title,cohortDate,license,quoteExpires:x.expires,settledPriceCents:x.amount,partnerHoldRef:x.hold,supplierProof:x.proof},
   sources:[{origin:seller}],consentLog:[],signingIdentity:await generateSigningIdentity()
 });
 assert.ok(await verifySupplierReceipt(receipt));
 assert.ok(!JSON.stringify(receipt).includes(id));
 const verify=async()=> (await send(buyer+"/api/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(receipt)})).json();
 assert.equal((await verify()).valid,true);
 receipt.settlement.settledPriceCents++;
 assert.equal(await verifySupplierReceipt(receipt),false);
 assert.equal((await verify()).valid,false);
 console.log("PASS edge verifier and one-cent change");
 console.log('PASS D1 duplicate confirmation and status',x.hold);
}

