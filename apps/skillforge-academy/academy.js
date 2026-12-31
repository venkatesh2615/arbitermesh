import {askConsent} from "./vendor/ag-ui-kit/consent.mjs";
import {validResponse} from "./vendor/arbiter-kit/supplier.mjs";
const review=new URLSearchParams(location.hash.slice(1));
if(review.has("review") && window.top===window){
 const id=review.get("review");
 const send=async body=>{
   const res=await fetch("/exchange",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
   const q=await res.json();
   if(!res.ok||q.id!==id||q.amount!==Number(review.get("amount"))||q.inventoryReleased||(!["localhost","127.0.0.1"].includes(location.hostname)&&!await validResponse(location.origin,q)))throw Error();
   return q;
 };
 const out=document.querySelector("#external");out.hidden=false;
 try{
   const q=await send({op:"status",id});
   if(q.expires<=Date.now()&&!q.hold)throw Error();
   const ok=q.hold||await askConsent("Review at "+q.vendor,[q.title,q.seats+" seats · "+q.cohortDate,q.license+" · "+(q.includeSandboxAddon?"With lab":"Without lab"),q.total+" total · No payment or enrollment","Return to Desk after confirming."].join("\n"),"Confirm demo hold");
   if(ok){
     const r=q.hold?q:await send({op:"hold",id,terms:q});
     if(!r.hold)throw Error();
     location.replace("#hold="+encodeURIComponent(id));
   }else out.textContent="Declined. No hold requested.";
 }catch{out.textContent="Could not verify this offer. Check supplier status in Desk before retrying.";}
}
import { App } from "./app.js";
const app = App.page;
const id = new URLSearchParams(location.hash.slice(1)).get("hold");
if (id) {
  const out = document.querySelector("#external");
  out.hidden = false;
  try {
    const r = await fetch("/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "status", id }),
    });
    const q = await r.json();
    if (!r.ok || !q.hold || q.id!==id || (location.protocol==="https:"&&!await validResponse(location.origin,q))) throw Error();
    out.textContent = [
      (q.inventoryReleased?"Archived demo hold ":"Confirmed demo hold ") + q.hold,
      q.title,
      q.seats + " seats",
      q.cohortDate,
      q.includeSandboxAddon ? "With lab" : "No lab",
      q.total,
    ].join(" · ");
    if (!app.holds.some((x) => x.holdCode === q.hold)) {
      app.holds.unshift({
        releaseAt:q.expires+600000, title:q.title, seats:q.seats, cohortDate:q.cohortDate, trackId:q.trackId, license:q.license, includeSandboxAddon:q.includeSandboxAddon,
        holdCode: q.hold,
        totalCents: q.amount,
        totalDisplay: q.total,
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem("sf-holds-v1", JSON.stringify(app.holds));
      app.render();
    }
  } catch {
    out.textContent =
      "Could not verify this hold. Check the decision record at ArbiterMesh.";
  }
  out.scrollIntoView({ block: "center" });
}
const motion = matchMedia("(prefers-reduced-motion: reduce)");
document.addEventListener("pointermove", (event) => {
  const card = event.target.closest("article");
  if (motion.matches || event.pointerType !== "mouse" || !card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty(
    "--yaw",
    ((event.clientX - r.left) / r.width - 0.5) * 7 + "deg",
  );
  card.style.setProperty(
    "--pitch",
    ((event.clientY - r.top) / r.height - 0.5) * -7 + "deg",
  );
  card.onpointerleave = () => {
    card.style.removeProperty("--yaw");
    card.style.removeProperty("--pitch");
  };
});

import {getLiveCalendar,formatUsd} from "./vendor/catalog-kit/pricing.mjs";
import {policy} from "./vendor/arbiter-kit/allocation.mjs";
{
const rule=policy(document.documentElement.hasAttribute("data-managed"));
const start=document.querySelector("#team-date"),size=document.querySelector("#team-size"),rate=document.querySelector("#team-rate");
for(const c of getLiveCalendar().cohorts)start.add(new Option(c.iso,c.iso));
for(let n=rule.min;n<=rule.max;n++)size.add(new Option(n,n));
size.value="6";
let sequence=0;
async function refresh(){
  const seq=++sequence;
  const date=start.value;
  document.querySelector("#team-desk").href="https://arbitermesh-desk.pages.dev/?team=1&date="+date;
  rate.textContent="Checking availability…";
  try{
    const res=await fetch("/exchange",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"teamRates",date}),signal:AbortSignal.timeout(9000)});
    const data=await res.json();
    if(seq!==sequence)return;
    if(!res.ok||!data.prices[size.value])throw Error();
    rate.textContent=(+size.value>data.remaining?"Insufficient seats":formatUsd(data.prices[size.value])+" total")+" · "+data.remaining+" available";
  }catch{if(seq===sequence)rate.textContent="Rates unavailable. Try another date."}
}
start.onchange=size.onchange=refresh;if(!document.documentElement.classList.contains("procure"))refresh();
}
