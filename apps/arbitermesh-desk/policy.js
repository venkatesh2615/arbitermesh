import {catalog,evaluate,origins,review,sources,valid,verifyPacket} from "./vendor/arbiter-kit/licensing.mjs";
import {reference} from "./vendor/arbiter-kit/supplier.mjs";
import {askConsent} from "./vendor/ag-ui-kit/consent.mjs";
const $=s=>document.querySelector(s), usd=c=>new Intl.NumberFormat("en-US",{currency:"USD",style:"currency",maximumFractionDigits:0}).format(c/100);
const esc=x=>String(x).replace(/[<>&"']/g,c=>"&#"+c.charCodeAt(0)+";");
const pending="am-policy-pending-1",archive="am-policy-records-1";
const defaultPolicy=()=>({cap:100000,use:"commercial",personal:true,publicFacing:true,days:0,region:"EU"});
const button=(action,label,main=false)=>'<button type="button" data-law="'+action+'" class="'+(main?"forward":"")+'">'+label+'</button>';
const link=(url,label)=>'<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+label+' ↗</a>';
const lawLinks=link("https://gdpr-info.eu/art-28-gdpr/","GDPR 28")+" · "+link("https://gdpr-info.eu/art-44-gdpr/","GDPR 44")+" · "+link("https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50","AI Act 50");
const evidenceLinks=sources.map(s=>link(s.url,"Qwen "+s.size+" license")).join(" · ");
const load=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const when=time=>new Date(time).toLocaleTimeString();
// Cross-check the independently published MCP price sheet against pinned signed rates.
async function readPublished(i){
 const headers={"Content-Type":"application/json","MCP-Protocol-Version":"2025-06-18",Accept:"application/json, text/event-stream"};
 const signal=AbortSignal.timeout(17000);
 const send=async(method,params,id)=>{
  const r=await fetch(origins[i]+"/mcp",{method:"POST",headers,signal,referrerPolicy:"no-referrer",credentials:"omit",redirect:"error",body:JSON.stringify({jsonrpc:"2.0",id,method,params})});
  if(!r.ok)throw Error();
  if(!id)return;
  if(id===1&&r.headers.get("Mcp-Session-Id"))headers["Mcp-Session-Id"]=r.headers.get("Mcp-Session-Id");
  const text=await r.text();
  const msg=r.headers.get("Content-Type")?.includes("text/event-stream")?text.split("\n").filter(x=>x.startsWith("data:")).map(x=>JSON.parse(x.slice(5))).find(x=>x.id===id):JSON.parse(text);
  if(msg?.id!==id||msg.error||msg.result?.isError)throw Error();
  return msg.result;
 };
 const hello=await send("initialize",{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"ArbiterMesh",version:"1.0"}},1);
 if(hello.protocolVersion!=="2025-06-18")throw Error();
 await send("notifications/initialized",{});
 const response=await send("tools/call",{name:"read_ai_terms",arguments:{}},2);
 const items=JSON.parse(response.content[0].text).items;
 if(JSON.stringify(items)!==JSON.stringify(catalog(i)))throw Error();
 return items;
}
async function remote(i,request){
 const res=await fetch(origins[i]+"/procurement",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request),credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(12500)});
 if(!res.ok)throw Error("Supplier response unavailable.");
 return res.json();
}
function exportFile(packet){
 const model=packet.parts[0].data.item;
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([JSON.stringify({packet,reviewTasks:review(packet.policy,model),notice:"Historical demo reservation. Verify the signed packet locally. Tasks are advisory and not signed. Review the linked sources before use."},null,2)],{type:"application/json"}));
 a.download="AI-review-"+packet.parts[0].data.ref.slice(0,8)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function records(){
 const list=load(archive,[]);
 $("#ai-records").innerHTML=list.map((packet,n)=>{
  const [a,b]=packet.parts.map(x=>x.data);
  return '<div class="pair"><span>'+esc(a.item.name)+" · "+esc(b.item.name)+" · "+usd(a.item.cents+b.item.cents)+'/mo<br>'+new Date(a.expires-600000).toLocaleString()+' · Historical demo</span><span><button data-file="'+n+'">Export</button> <button data-check="'+n+'">Verify</button></span></div>'
 }).join("")||"No AI reservations in this browser.";
}
async function verdict(packet){
 const ok=await verifyPacket(packet);
 $("#policy-verdict").textContent=ok?"Both supplier signatures, selected terms and recorded policy match. Historical proof only.":"Unable to verify. Review the original signed file.";
}
export function policyDesk({open,close,log}){
 const panel=$("#decision"),side=$("#policy-side");
 let active=false,step="brief",p=defaultPolicy(),busy=false,drift=false,offers=[],rows=[],winner,packet,events=[],message="",timer,oldCost,sourceState="";
 records();
 $("#ai-records").onclick=async e=>{
  const {file,check}=e.target.dataset;
  const list=load(archive,[]);
  if(file!=null&&list[file])exportFile(list[file]);
  if(check!=null)await verdict(list[check]);
 };
 $("#import-policy").onchange=async e=>{
  try{const f=e.target.files[0];if(!f||f.size>80000)throw Error();
   await verdict(JSON.parse(await f.text()).packet);
  }catch{$("#policy-verdict").textContent="Select a valid exported review file."}
  e.target.value="";
 };
 function event(text){
  events.unshift(text);log(text);if(active)explain();
 }
 function explain(){
  const best=winner;
  const note=(name,cost,body)=>'<section><div><b>'+name+'</b><strong>'+cost+'</strong></div><p>'+body+'</p></section>';
  side.innerHTML='<small>DECISION TRACE / '+(drift?"REVISED TERMS":"AI SERVICES")+'</small>'+
   (best?'<h2>'+usd(best.cost)+'<span> / month</span></h2>'+
     note(best.model.name,usd(best.model.cents),best.model.license+' · support fee')+
     note(best.host.name,usd(best.host.cents),best.host.days+' days of prompt retention · '+(best.host.dpa?'Processor terms offered':'No processor terms')) :
     '<h2>Two suppliers.<br>One policy.</h2>'+
     note(link(origins[0],"SkillForge"),"01","Check model rights separately from the monthly support fee.")+
     note(link(origins[1],"Orbit Labs"),"02","Inspect processing region, retention and processor terms."))+
   (events.length?'<h3>Activity</h3><ol aria-live="polite">'+events.slice(0,6).map(x=>'<li>'+esc(x)+'</li>').join("")+'</ol>':'')+
   '<details><summary>Sources and scope</summary><p>'+evidenceLinks+'</p><p>'+lawLinks+'</p><p>Buyer policy can be stricter than law. EU hosting alone does not establish compliance. Vendor statements are demo claims. This is a screening tool, not legal advice.</p></details>';
 }
 function draw(){
  if(!active)return;
  let title,sub,body="",actions="";
  if(step==="brief"){
    const sel=(label,key,items)=>'<label>'+label+'<select name="'+key+'">'+items.map(([v,n])=>'<option value="'+v+'" '+(p[key]==v?'selected':'')+'>'+n+'</option>').join("")+'</select></label>';
    const flag=(key,label)=>'<label class="team-opt"><input name="'+key+'" type="checkbox" '+(p[key]?"checked":"")+'>'+label+'</label>';
    title="Set your <em>buying rules.</em>";
    sub="Source a model and hosting for a customer support assistant. These limits stay in the browser.";
    body='<form id="policy-form"><div class="policy-presets"><button type="button" data-law="production">EU customer service</button><button type="button" data-law="pilot">Closed research pilot</button></div><div class="inputs">'+sel("Purpose","use",[["commercial","Commercial service"],["evaluation","Non-commercial evaluation"]])+sel("Processing location","region",[["EU","EU only"],["any","Any region"]])+sel("Maximum prompt retention","days",[[0,"No storage"],[30,"30 days"]])+'<label>Private limit · USD/month<input type="number" min="1" max="1000000" required name="cap" value="'+p.cap/100+'"></label></div>'+flag("personal","Personal data · require processor terms")+flag("publicFacing","Direct interaction with customers")+'<p class="micro">Evaluation is limited to closed tests with synthetic data. Use no real customer data in this demo.</p><div class="act"><button class="forward">Preview requests →</button>'+button("exit","Back")+'</div></form>';
  }else if(step==="consent"){
    title="Check the <em>published terms.</em>";sub="Get two signed price sheets. Desk compares all six combinations locally.";
    body='<div class="proposal"><p class="micro">SkillForge and Orbit receive public MCP lookups and signed rate-sheet requests. They see your network address. No budget, use case or personal data fields are sent.</p><p class="micro">Your browser also reads two pinned public license files at huggingface.co. That host sees your network address, with no policy fields or credentials. Nothing is reserved.</p></div>';
    actions=button("allow","Allow both requests",true)+button("exit","Decline");
  }else if(step==="working"){
    title="Checking <em>the evidence…</em>";sub="See Activity for the supplier and verification steps.";
  }else if(step==="recovery"){
    title="Release pending <em>reservations.</em>";sub="A previous confirmation was interrupted. Ask both suppliers to release any outstanding demo reservations before restarting.";
    actions=button("release","Release both",true);
  }else if(step==="done"){
    title="Ready for <em>human review.</em>";sub="Two signed demo reservations. First expiry at "+when(Math.min(...packet.parts.map(x=>x.data.expires)))+". No payment, license grant or production clearance.";
    body='<h3>Before deployment</h3><ul>'+review(p,winner.model).map(x=>'<li>'+x+'</li>').join("")+'</ul><p class="micro">'+lawLinks+'</p>';
    actions=button("export","Export review file",true)+button("records","Verify in Records")+button("exit","Finish");
  }else{
    title=winner?(drift?"A different <em>hosting plan.</em>":"Lowest price <em>within policy.</em>"):"No eligible <em>combination.</em>";
    sub=winner?winner.model.name+" + "+winner.host.name+" · "+usd(winner.cost)+"/mo · "+usd(p.cap-winner.cost)+" below limit.":"Your policy still applies. No reservation was made.";
    if(rows.length){
      body='<div class="l-reason"><b>Why the '+usd(rows[0].cost)+' option '+(rows[0].reasons.length?'failed':'fits')+'</b><br>'+(rows[0].reasons.join(" · ")||"Matches the selected evaluation rules.")+'</div>'+
       '<details class="l-matrix"><summary>Compare all six combinations</summary>'+rows.map(x=>'<div class="l-entry"><strong>'+x.model.evidence.size+" + "+x.host.name+" · "+usd(x.cost)+'</strong><br>'+(x.reasons.join(" · ")||"Matches buyer rules")+'</div>').join("")+'</details>'+
       '<p class="micro">'+evidenceLinks+' · '+esc(sourceState)+'</p>';
    }
    if(winner){
      body+='<details><summary>Required human review</summary><ul>'+review(p,winner.model).map(x=>'<li>'+x+'</li>').join("")+'</ul>'+lawLinks+'</details>';
      actions=button("review","Review reservation →",true)+(!drift&&winner.host.id==="private"?button("change","Simulate 30-day retention"):"");
    }
    actions+=button("edit","Edit policy")+button("exit","Stop");
  }
  panel.innerHTML='<span class="phase">AI PROCUREMENT / '+step.toUpperCase()+'</span><h1 tabindex="-1">'+title+'</h1><p>'+sub+'</p>'+(message?'<div role="status" class="team-alert">'+esc(message)+'</div>':'')+body+'<div class="act">'+actions+'</div>';
  if($("#policy-form"))$("#policy-form").onsubmit=e=>{
   e.preventDefault();const f=new FormData(e.target);
   p={cap:Number(f.get("cap"))*100,use:f.get("use"),days:Number(f.get("days")),region:f.get("region"),personal:f.has("personal"),publicFacing:f.has("publicFacing")};
   try{evaluate([],[],p);step="consent";message=""}catch(e){message=e.message}
   draw();
  };
  explain();panel.querySelector("h1").focus({preventScroll:true});
 }
 function start(){
  if(active||!open())return false;
  active=true;side.hidden=false;events=[];message="";drift=false;winner=null;rows=[];packet=null;offers=[];p=defaultPolicy();
  step=load(pending,null)?"recovery":"brief";draw();return true;
 }
 async function screen(){
   step="working";winner=null;rows=[];offers=[];draw();
   event("Reading supplier catalogs via MCP");
   await Promise.all(origins.map((_,i)=>readPublished(i)));
   event("Both published rate sheets match the catalog");
   offers=await Promise.all(origins.map(async(_,i)=>{
    const envelope=await remote(i,{op:"list",drift:!!i&&drift});
    if(!await valid(envelope,i,"rates")||envelope.data.drift!==(!!i&&drift)||envelope.data.expires<=Date.now()||JSON.stringify(envelope.data.items)!==JSON.stringify(catalog(i,drift)))throw Error();
    return envelope;
   }));
   event("Both supplier signatures verified");
   const matches=await Promise.all(sources.map(async source=>{
    try{
     const response=await fetch(source.url,{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(15000)});
     if(!response.ok)return false;
     const hash=await crypto.subtle.digest("SHA-256",await response.arrayBuffer());
     return source.digest===Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
    }catch{return false}
   }));
   if(!matches.every(Boolean)){
     message="Could not confirm the pinned license files. Review the sources and retry. Reservation blocked.";step="blocked";return;
   }
   sourceState="Pinned files match";event("Both license files match pinned digests");
   rows=evaluate(offers[0].data.items,offers[1].data.items,p);winner=rows.find(x=>!x.reasons.length);
   event("6 combinations · "+rows.filter(x=>!x.reasons.length).length+" match");
   if(drift)message="Simulation · Private EU changed from zero to 30 days of prompt retention. "+(winner?"The replacement costs "+usd(winner.cost-oldCost)+" more per month. Review it again.":"No replacement fits your policy.");
   step=winner?"result":"blocked";
   if(winner)timer=setTimeout(()=>{if(active&&!busy&&step==="result"){step="blocked";winner=null;rows=[];message="Quote expired. Request new terms.";draw()}},Math.max(0,Math.min(...offers.map(x=>x.data.expires))-Date.now()));
 }
 async function release(){
   const hold=load(pending,null);
   if(!hold)throw Error();
   const checks=await Promise.all(hold.tokens.map((token,i)=>remote(i,{op:"release",token})));
   if(checks.length!==2||!checks.every(r=>r.released===true))throw Error();
   localStorage.removeItem(pending);step="blocked";rows=[];winner=null;message="The incomplete order was released. Start a fresh comparison.";event("Both releases acknowledged");
 }
 async function reserve(){
   if(localStorage.getItem(pending))throw Error();
   if(offers.some(x=>x.data.expires<=Date.now()))throw Error();
   const {cap,...policy}=p;
   const salt=crypto.randomUUID(),tokens=origins.map(()=>crypto.randomUUID()),items=[winner.model,winner.host];
   const binding=await reference([salt,policy,items]);
   localStorage.setItem(pending,JSON.stringify({tokens}));
   step="working";draw();
   try{
    const parts=[];
    for(const [i,item] of items.entries()){
     const proof=await remote(i,{op:"reserve",offer:offers[i],id:item.id,drift:!!i&&drift,token:tokens[i],binding});
     if(!await valid(proof,i,"reservation")||proof.data.expires<=Date.now()||proof.data.binding!==binding||JSON.stringify(proof.data.item)!==JSON.stringify(item))throw Error();
     parts.push(proof);event((i?"Hosting":"Model support")+" reservation verified");
    }
    packet={parts,salt,policy};
    if(!await verifyPacket(packet))throw Error();
    localStorage.setItem(archive,JSON.stringify([packet,...load(archive,[])].slice(0,20)));
    localStorage.removeItem(pending);records();step="done";message="";
   }catch{await release()}
 }
 async function run(id){
   if(!active||busy)return;
   busy=true;
   try{
    if(id==="exit"&&step!=="recovery"){active=false;side.hidden=true;clearTimeout(timer);close();return}
    if(id==="records"){$("#tab-audit").click();return}
    if(id==="export"&&packet){exportFile(packet);return}
    if(step==="brief"&&["production","pilot"].includes(id)){
      p=id==="production"?defaultPolicy():{use:"evaluation",personal:false,publicFacing:false,days:30,region:"any",cap:30000};message="";
    }
    if(id==="edit"){clearTimeout(timer);rows=[];winner=null;drift=false;message="";events=[];step="brief"}
    if(id==="allow"&&step==="consent")await screen();
    if(id==="change"&&step==="result"&&!drift){
      if(!await askConsent("Simulate changed terms?","Repeat both MCP, signed price sheet and public license checks with a test change to Orbit retention. No reservation will be placed.","Run simulation"))return;
      clearTimeout(timer);oldCost=winner.cost;drift=true;event("Previous selection discarded");await screen();
    }
    if(id==="release"&&step==="recovery")await navigator.locks.request(pending,release);
    if(id==="review"&&step==="result"){
      const ok=await askConsent("Reserve these demo terms?",winner.model.name+" + "+winner.host.name+" · "+usd(winner.cost)+"/month. "+(drift?"Simulated change scenario. ":"")+"Each supplier receives its selected item, a random reference and a shared decision digest. Store terms locally for human review. No payment or production clearance. Incomplete reservations will be released.","Reserve for 10 minutes");
      if(ok){clearTimeout(timer);await navigator.locks.request(pending,reserve)}
    }
   }catch{
    step=load(pending,null)?"recovery":"blocked";winner=null;rows=[];
    message=step==="recovery"?"Status uncertain. Reconcile before proceeding.":"Terms unavailable, expired or unverified. Check browser storage and connectivity, then compare again.";
   }finally{busy=false;draw()}
 }
 panel.addEventListener("click",e=>{const id=e.target.closest("[data-law]")?.dataset.law;if(id)run(id)});
 function snapshot(){return {mode:"AI procurement",step,simulation:drift,selection:winner?{model:winner.model.name,license:winner.model.license,hosting:winner.host.name,totalUSD:winner.cost/100,retentionDays:winner.host.days,review:review(p,winner.model)}:null,checks:events.slice(0,6),sources:sources.map(s=>s.url),notice:"Demo only. A match is not legal or deployment clearance."}}
 return {active:()=>active,start,snapshot,recover:()=>!!load(pending,null),
  async assist(turn){
   if(!turn?.licensing||turn.declined||busy)return {ok:false,reason:"Use the AI procurement brief. No supplier request made."};
   if(!active&&!start())return {ok:false,reason:"Finish the current task."};
   if(step==="brief")$("#policy-form").requestSubmit();
   if(step==="consent"){
     if(!await askConsent("Read AI service offers?","Read MCP catalogs and signed rate sheets from SkillForge and Orbit. Your browser reads two public license files from huggingface.co, which sees your network address. No policy fields or holds are sent.","Allow comparison")||turn.declined||step!=="consent"||!active){turn.declined=true;return {ok:false,reason:"Stop. No request approved."}}
     await run("allow");
   }
   return snapshot()
  }};
}
