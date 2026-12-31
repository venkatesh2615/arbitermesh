import {current} from "./provider.js";
import {track,allocate,fits,policy} from "./vendor/arbiter-kit/allocation.mjs";
import {validResponse,reference,verifyPinnedPartner} from "./vendor/arbiter-kit/supplier.mjs";
import {getLiveCalendar,formatUsd as usd} from "./vendor/catalog-kit/pricing.mjs";
import {askConsent} from "./vendor/ag-ui-kit/consent.mjs";
const $=s=>document.querySelector(s);
const peers=["https://skillforge-academy.pages.dev","https://arbitermesh-orbit.pages.dev"];
const names=["SkillForge Academy","Orbit Labs"];
const partner=current();
const keys=[];
if(partner){
 peers[partner.role]=partner.origin;
 names[partner.role]=partner.name;
 keys[partner.role]=partner.pin;
}
const calendar=getLiveCalendar().cohorts;
const selectedDate=calendar.find(d=>d.iso===new URLSearchParams(location.search).get("date"))||calendar[0];
const pendingKey="am-team-pending-v1",archive="am-team-archive-v1";
const source="https://raw.githubusercontent.com/microsoft/generative-ai-for-beginners/main/17-ai-agents/README.md";
const lesson="https://github.com/microsoft/generative-ai-for-beginners/tree/main/17-ai-agents";
const clean=x=>String(x).replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
function load(key,otherwise){try{return JSON.parse(localStorage.getItem(key))??otherwise}catch{return otherwise}}
function button(id,label,main=false){return '<button type="button" data-team="'+id+'" class="'+(main?'forward':'')+'">'+label+'</button>'}
async function send(i,body){
 const resp=await fetch(peers[i]+"/exchange",{method:"POST",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(11000)});
 if(!resp.ok)throw Error(names[i]+" could not confirm the request.");
 return resp.json();
}
export function createTeam({open,close,log}){
 let active=false,busy=false,step="brief",info="",error="",rates=[],proposals=[],legs=[],blocked=[],history=[],timer,ready=false;
 let brief={count:12,minimum:6,date:selectedDate.iso,cap:2000000,prep:false};
 const panel=$("#decision"),side=$("#team-side");
 const note=label=>{history.unshift(label);log(label);if(active)diagram()};
 const readLog=()=>load(archive,[]).slice(0,15);
 function records(){
   $("#team-log").innerHTML=readLog().map((r,n)=>'<div class="pair"><span>'+clean(r.date)+' · '+clean(r.count)+' seats · '+usd(r.total)+' · '+(r.until>Date.now()?'Demo hold':'Released')+'</span><button type="button" data-proof="'+n+'">Verify split</button></div>').join("")||"No team decisions saved on this device.";
 }
 $("#team-log").onclick=async ev=>{
  const index=ev.target.dataset.proof;if(index==null)return;
  const r=readLog()[index];let valid=false;
  try{
   let seats=0,total=0,until=Infinity;const seen=new Set();
   for(const {i,proof} of r.parts){
    const d=proof.data;
    if(![0,1].includes(i)||seen.has(i)||!await verifyPinnedPartner(peers[i],proof,keys[i])||d[3]!==names[i]||d[4]!==track||d[7]!==r.date||d[8]!==!!i||d[9]!=="Apache-2.0"||!d[12]||d[13]||d[17]!=="team-v1")throw Error();
    seen.add(i);seats+=d[6];total+=d[10];until=Math.min(until,d[11]+600000);
   }
   valid=seats===r.count&&total===r.total&&until===r.until&&seen.size>0;
  }catch{}
  $("#team-verdict").textContent=valid?"Supplier signatures and totals match. Historical proof only.":"The saved split could not be verified.";
 };
 records();
 function diagram(){
   let seats=proposals[0]?.seats;
   const labels=["Buyer cloud","Managed lab"];
   side.innerHTML='<span class="phase">ALLOCATION / '+brief.count+' PEOPLE</span><h2>'+(!seats?"Capacity by provider":seats.join(" + ")+" seats")+'</h2>'+
    peers.map((url,i)=>{
      const rule=policy(!!i),n=seats?.[i]??0;
      return '<section><div><a target="_blank" rel="noreferrer" href="'+url+'/#team-program">'+names[i]+' ↗</a><strong>'+(seats?(!n?"—":usd(rates[i].prices[n])):rule.min+"–"+rule.max+" seats")+'</strong></div>'+
       '<p>'+labels[i]+' · '+(rates[i]?clean(rates[i].remaining)+" available at check":"up to "+rule.max+" seats")+'</p><div class="seat-track" aria-hidden="true">'+Array.from({length:rule.max},(_,k)=>'<i class="'+(k<n?'filled':'')+'"></i>').join("")+'</div></section>';
    }).join("")+'<h3>Activity</h3><ol aria-live="polite">'+(history.slice(0,7).map(x=>'<li>'+clean(x)+'</li>').join("")||'<li>Private limits stay in this tab.</li><li>Only approved requests leave Desk.</li>')+'</ol>';
 }
 function paint(){
   if(!active)return;
   diagram();
   let heading="",copy="",body="",actions="";
   if(step==="brief"){
    heading="Set the <em>training brief.</em>";
    copy="Neuro SAN bootcamp · Apache-2.0. Everyone starts together. Each person needs either your own cloud or a managed lab.";
    body='<form id="team-form"><div class="inputs"><label>People<input name="count" type="number" min="1" max="18" required value="'+brief.count+'"></label><label>Minimum managed labs<input name="minimum" type="number" min="0" max="18" required value="'+brief.minimum+'"></label><label>Fixed start<select name="date">'+calendar.map(c=>'<option '+(c.iso===brief.date?'selected':'')+' value="'+c.iso+'">'+c.iso+'</option>').join("")+'</select></label><label>Private limit · USD<input name="cap" type="number" min="1" max="1000000" step=".01" required value="'+brief.cap/100+'"></label></div><label class="team-opt"><input type="checkbox" name="prep" '+(brief.prep?"checked":"")+'> Require the Microsoft AI agents pre-reading to be available</label><div class="act"><button class="forward">Preview requests →</button>'+button("exit","Back")+'</div></form>';
   }else if(step==="consent"){
    heading="Who sees <em>what?</em>";
    copy="Ask both providers for availability and rates. Request signed quotes for the lowest eligible split. Allow one automatic recheck if a quote changes, expires or fails.";
    body='<div class="proposal">'+names.join(" + ")+'<br>'+peers.map(clean).join("<br>")+'<br><span class="micro">Bootcamp, start date, each provider’s seat count, lab type and an anonymous order reference. No budget or learner names.</span></div>'+
      (brief.prep?'<p class="micro">Also request Microsoft’s public lesson from raw.githubusercontent.com. GitHub sees your network address and no brief fields.</p>':'')+
      '<p class="micro">Demo inventory only. No holds until you approve the exact split.</p>';
    actions=button("allow","Allow and compare",true)+button("edit","Edit brief")+button("exit","Decline");
   }else if(step==="waiting"){
    heading="Checking <em>the plan…</em>";copy="Follow the supplier checks in Activity. No action needed.";
   }else if(step==="review"){
    const best=proposals[0];
    heading=usd(best.total)+"<em>for "+brief.count+" people.</em>";
    copy=brief.date+" · "+best.seats[1]+" managed labs · "+usd(brief.cap-best.total)+" below your private limit.";
    body='<div class="proposal">'+best.seats[0]+' on your cloud + '+best.seats[1]+' in managed labs<br><span class="micro">Lowest eligible total across '+proposals.filter(p=>p.eligible).length+' eligible allocations. '+legs.length+' signed quote'+(legs.length===1?'':'s')+' · Approve by '+new Date(expiration()).toLocaleTimeString()+'</span></div>'+
      '<details><summary>Compare feasible splits</summary>'+proposals.map(x=>'<div class="pair">'+x.seats.join(" + ")+' seats <strong>'+usd(x.total)+(x.eligible?"":" · over limit")+'</strong></div>').join("")+'</details><p class="micro">Approve temporary holds at the listed providers. If one fails, Desk will request release of the others. No payment or enrollment.</p>';
    actions=button("approve","Approve "+usd(best.total)+" hold",true)+(blocked.length?"":button("change","Simulate +$100"))+button("edit","Edit brief")+button("exit","Decline");
   }else if(step==="recovery"){
     heading="Check <em>the holds.</em>";copy="The operation was interrupted. Reconcile both supplier records before starting again. Incomplete holds will be released.";
     actions=button("resolve","Reconcile status",true)+button("cancel","Release these holds");
   }else if(step==="done"){
     heading=brief.count+" seats <em>on hold.</em>";copy=usd(proposals[0].total)+" · "+brief.date+" · The first demo hold releases at "+new Date(expiration()+600000).toLocaleTimeString()+".";
     body=legs.map(({i,q})=>'<div class="pair">'+names[i]+' · '+q.seats+' seats<strong>'+clean(q.hold)+'</strong></div>').join("");
     actions=button("records","Verify in Records",true)+button("exit","Finish");
   }else{
     heading="No approved <em>split.</em>";copy="The original constraints still apply. No new purchase was authorized.";
     actions=button("edit","Review brief",true)+button("exit","Finish");
   }
   panel.innerHTML='<span class="phase">TEAM PROCUREMENT / '+step.toUpperCase()+'</span><h1 tabindex="-1">'+heading+'</h1><p>'+copy+'</p>'+
     (info?'<div class="team-alert" role="status">'+clean(info)+'</div>':'')+
     (error?'<div class="issue" role="alert">'+clean(error)+'</div>':'')+
     body+(ready?'<a class="lesson" target="_blank" rel="noreferrer" href="'+lesson+'">Microsoft · Building AI agents ↗</a>':'')+
     '<div class="act">'+actions+'</div>';
   if($("#team-form"))$("#team-form").onsubmit=ev=>{
     ev.preventDefault();
     const f=new FormData(ev.currentTarget);
     brief={count:+f.get("count"),minimum:+f.get("minimum"),date:f.get("date"),cap:Math.round(+f.get("cap")*100),prep:f.has("prep")};
     if(brief.minimum>brief.count){error="Managed labs cannot exceed the number of people.";paint();return}
     error="";step="consent";paint();
   };
   panel.querySelector("h1").focus({preventScroll:true});
 }
 const expiration=()=>Math.min(...legs.map(l=>l.q.expires));
 async function requestPlan(){
   clearTimeout(timer);legs=[];proposals=[];rates=[];step="waiting";paint();
   if(brief.prep&&!ready){
     note("Checking public pre-reading");
     const res=await fetch(source,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(10000)});
     if(!res.ok||!/^# Building AI agents\s*$/m.test(await res.text()))throw Error("Required pre-reading unavailable. No allocation proposed.");
     ready=true;note("Microsoft lesson is accessible");
   }
   rates=await Promise.all(peers.map(async(_,i)=>{
     try{
       const data=await send(i,{op:"teamRates",date:brief.date});
       if(data.managed!==!!i||data.date!==brief.date||!Number.isInteger(data.remaining)||data.remaining<0||data.remaining>policy(!!i).max)throw Error();
       note(names[i]+" · "+data.remaining+" available");return data;
     }catch{note(names[i]+" · unavailable");return null}
   }));
   proposals=allocate(rates,brief,blocked);
   const best=proposals[0];
   if(!best?.eligible){
     step="stop";error=best?"Cheapest remaining split is "+usd(best.total-brief.cap)+" over your limit.":"Available seats cannot meet all requirements on "+brief.date+".";
     proposals=[];return;
   }
   note("Compared "+proposals.length+" feasible allocations");
   for(const [i,size] of best.seats.entries()){
     if(!size)continue;
     const secret=crypto.randomUUID(),owner=await reference(secret);
     const terms={program:"team-v1",trackId:track,seats:size,includeSandboxAddon:!!i,cohortDate:brief.date,owner};
     const q=await send(i,{op:"quote",terms});
     if(!await validResponse(peers[i],q,keys[i])||q.owner!==owner||q.vendor!==names[i]||q.hold||!fits(q,rates[i],size))throw Error("Signed terms differ from the plan.");
     legs.push({i,q,secret});note(names[i]+" · signed "+usd(q.amount));
   }
   step="review";
   timer=setTimeout(()=>{if(active&&!busy&&step==="review")run("expired")},Math.max(0,expiration()-Date.now()));
 }

 async function replacePlan(reason){
   if(blocked.length||!proposals[0]){step="stop";error=reason+" Review the brief to restart.";return}
   blocked.push(proposals[0].seats[0]);info=reason+" Previous approval discarded. Checking a different split.";
   note("Prior allocation excluded");
   await requestPlan();
   if(step==="review")info=reason+" A new split needs your approval.";
 }
 async function checkLeg(leg,op){
   const {i,q,secret}=leg;
   if(q.proof?.data?.[1]!==peers[i])throw Error("Provider changed");
   const result=await send(i,{op,id:q.id,...(op==="status"?{}:{secret}),...(op==="hold"?{terms:q}:{})});
   if(!await validResponse(peers[i],result,keys[i])||result.id!==q.id||result.owner!==q.owner||result.vendor!==names[i]||result.program!=="team-v1")throw Error("Could not verify supplier status.");
   return result;
 }
 function same(q,r){
   return ["id","expires","amount","license","trackId","title","seats","includeSandboxAddon","cohortDate","owner","program"].every(k=>q[k]===r[k])&&!r.changed&&!r.inventoryReleased;
 }
 async function release(){
   const results=await Promise.allSettled(legs.map(async({i,q,secret})=>{
     if(q.proof?.data?.[1]!==peers[i])throw Error("Provider changed");
     const r=await send(i,{op:"release",id:q.id,secret});if(r.released!==true)throw Error();
   }));
   if(results.some(r=>r.status==="rejected"))throw Error("Release could not be confirmed. Recheck status.");
   localStorage.removeItem(pendingKey);note("Release confirmed by suppliers");
 }
 function complete(held){
   const record={date:brief.date,count:brief.count,total:proposals[0].total,until:expiration()+600000,
    parts:held.map(({i,q})=>({i,proof:q.proof}))};
   const prior=readLog().filter(x=>x.parts[0].proof.data[12]!==record.parts[0].proof.data[12]);
   localStorage.setItem(archive,JSON.stringify([record,...prior].slice(0,15)));
   localStorage.removeItem(pendingKey);legs=held;records();info="";step="done";note("All holds verified");
 }
 async function confirm(){
   if(JSON.stringify(partner)!==JSON.stringify(current()))throw Error("Reload the new provider configuration.");
   if(localStorage.getItem(pendingKey))throw Error("A previous hold is unresolved. Reload to reconcile it.");
   if(expiration()<=Date.now())return replacePlan("Quote expired.");
   step="waiting";paint();note("Checking signed terms again");
   for(const leg of legs){
     const r=await checkLeg(leg,"status");
     if(!same(leg.q,r)||r.hold||r.expires<=Date.now())return replacePlan("Supplier terms changed.");
   }
   localStorage.setItem(pendingKey,JSON.stringify(legs));
   try{
     const held=[];
     for(const leg of legs){
       const r=await checkLeg(leg,"hold");
       if(!same(leg.q,r)||!r.hold)throw Error("Hold declined");
       held.push({...leg,q:r});note(names[leg.i]+" · hold verified");
     }
     complete(held);
   }catch{
     await release();
     await replacePlan("Incomplete order released.");
   }
 }
 async function recover(cancel){
   const saved=load(pendingKey,null);
   if(!saved){step="stop";error="This operation was resolved in another tab.";return}
   legs=saved;
   if(!cancel){
     const held=await Promise.all(legs.map(async l=>({...l,q:await checkLeg(l,"status")})));
     if(held.every((l,n)=>l.q.hold&&same(legs[n].q,l.q)&&l.q.expires+600000>Date.now())){
       brief.count=held.reduce((n,l)=>n+l.q.seats,0);brief.date=held[0].q.cohortDate;
       proposals=[{total:held.reduce((n,l)=>n+l.q.amount,0)}];
       complete(held);return;
     }
   }
   await release();step="stop";info="Team holds released. Enter your private requirements again.";
 }
 async function run(id){
   if(!active||busy)return;
   busy=true;error="";
   try{
     if(id==="exit"&&step!=="recovery"){
       clearTimeout(timer);active=false;side.hidden=true;close();return;
     }
     if(id==="records"){$("#tab-audit").click();return}
     if(id==="edit"&&step!=="recovery"){
       clearTimeout(timer);step="brief";info="";rates=[];legs=[];blocked=[];proposals=[];ready=false;history=[];
     }else if(id==="allow"&&step==="consent"){
       note("Buyer authorized pricing and one recheck");
       try{await requestPlan()}catch(e){if(proposals[0])await replacePlan("A quote failed validation.");else throw e}
     }else if(step==="review"){
       clearTimeout(timer);
       if(id==="approve")await navigator.locks.request("am-team-order",confirm);
       if(id==="expired")await replacePlan("Quote expired.");
       if(id==="change"&&!blocked.length){
         step="waiting";paint();
         const changed=await checkLeg(legs[0],"simulate");
         if(!changed.changed||changed.amount!==legs[0].q.amount+10000)throw Error("Unable to verify price change.");
         note("Simulated $100 increase · prior terms rejected");
         await replacePlan(names[legs[0].i]+" raised the quote by $100 (simulation).");
       }
     }else if(step==="recovery"&&["resolve","cancel"].includes(id)){
       await navigator.locks.request("am-team-order",()=>recover(id==="cancel"));
     }
   }catch(e){
     step=load(pendingKey,null)?"recovery":"stop";
     error=e.message?.includes("pre-reading")?e.message:step==="recovery"?"Supplier status is uncertain. Retry before starting another order.":"Could not confirm this plan. Check your connection and browser storage, then retry.";
   }finally{busy=false;paint()}
 }
 panel.addEventListener("click",ev=>{
   const id=ev.target.closest("[data-team]")?.dataset.team;if(id)run(id);
 });
 function start(){
   if(active||!open())return false;
   active=true;side.hidden=false;info="";error="";proposals=[];legs=[];rates=[];history=[];blocked=[];ready=false;
   step=load(pendingKey,null)?"recovery":"brief";paint();return true;
 }
 function snapshot(){
   return {mode:"team",step,count:brief.count,minimumManaged:brief.minimum,date:brief.date,
     allocation:["review","done"].includes(step)?legs.map(({i,q})=>({supplier:names[i],seats:q.seats,total:usd(q.amount)})):[],status:step==="done"?"verified demo holds":"no complete hold confirmed"};
 }
 return {start,snapshot,active:()=>active,hasPending:()=>!!load(pendingKey,null),
   async assist(turn){
     if(!active&&!start())return {ok:false,reason:"Finish the pending request."};
     if(step==="brief"&&!busy)$("#team-form").requestSubmit();
     if(step==="consent"&&!busy){
       const approved=await askConsent("Compare the team split?","Ask "+peers.join(" and ")+" for rates and signed quotes, including one automatic replacement if needed. Send date, track, lab and provider seat counts. No budget or names."+(brief.prep?" Check the public lesson at raw.githubusercontent.com.":""),"Allow and compare");
       if(!approved||turn.declined||!active||step!=="consent"){
         turn.declined=true;
         if(active&&step==="consent")await run("edit");
         return {ok:false,reason:"Stop. No further requests."};
       }
       await run("allow");
     }
     return snapshot();
   }};
}
