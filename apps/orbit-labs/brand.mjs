// Build a second isolated tenant from the Academy shell, leaving the upstream runtime untouched.
import {readdir,readFile,writeFile,rename} from "node:fs/promises";
import path from "node:path";
export async function brandOrbit(dir){
 for(const f of await readdir(dir,{withFileTypes:true})){
  if(["runtime","assets","api"].includes(f.name))continue;
  let p=path.join(dir,f.name);
  if(f.isDirectory()){await brandOrbit(p);continue;}
  if(!/\.(js|mjs|html|json|css)$/.test(p)&&f.name!=="_headers")continue;
  if(["supplier.mjs","licensing.mjs","procurement.js"].includes(f.name))continue;
  let v=await readFile(p,"utf8");
  if(f.name==="exchange.js"){
   // Tenant pricing has already applied the Orbit factor.
   v=v.replace(/const amount = alternate[\s\S]*?: q.askCents;/,"const amount=q.askCents;");
  } else {
   v=v.replaceAll("SkillForge Academy","Orbit Labs").replaceAll("SkillForge","Orbit")
    .replaceAll("skillforge-academy","arbitermesh-orbit").replaceAll("skillforge_academy","orbit_labs").replaceAll("skillforge_concierge","orbit_concierge").replaceAll("list_skillforge_tracks","list_orbit_tracks");
  }
  if(["mcp.js","bridge-actions.js"].includes(f.name))v=v.replace("items:aiRates(0)","items:aiRates(1)").replace('lab:"buyer cloud",min:1,max:8','lab:"managed",min:3,max:10');
  if(f.name==="pricing.mjs"){
    v=v.replace("const askCents = Math.round((grossAskCents * (10000 - discountBps)) / 10000);","const askCents=Math.round(Math.round(grossAskCents*(10000-discountBps)/10000)*(seats>=5?94:104)/100);")
    .replace("const res = computeDeterministicQuote(trackId, seats, includeSandboxAddon);","if(!includeSandboxAddon)return {ok:false,reason:'Orbit requires a managed lab'}; const res = computeDeterministicQuote(trackId, seats, true);");
    if(!v.includes("94:104")||!v.includes("Orbit requires"))throw Error("Orbit pricing adapter needs updating");
  }
  if(f.name==="courses.mjs")v=v.replace(/seatsAvailable: (\d+)/g,(_,n)=>"seatsAvailable: "+Math.min(10,+n));
  v=v.replaceAll("1–8 seats using buyer cloud","3–10 seats using mandatory managed labs");
  if(f.name==="index.html")v=v.replace('<html lang="en">','<html lang="en" data-managed>').replace("Your infrastructure","Managed workspaces").replace("1–8 seats · Buyer cloud","3–10 seats · Lab included").replace("Bring your cloud. <em>Train together.</em>","Train together <em>in a managed lab.</em>").replace('id="addon-input"','id="addon-input" disabled').replace(/Use your own cloud for.*?inventory\./,"Managed labs for 3–10 people in the Neuro SAN team program. After volume pricing, five or more seats get 6% off. Smaller orders add 4%. Demo inventory.").replace("</head>",'<style>html:not([data-theme=dark]) body{background:#f2f9ff}.sf-topbar .sf-mark,.sf-topbar .btn-primary{background:#075676}.sf-hero{filter:hue-rotate(175deg);background:#ffefda}.sf-hero:before{background:linear-gradient(90deg,#ffefda 0%,#ffefdaf7 32%,#ffefdaaa 51%,transparent 68%),url(/assets/campus.png) center 47% / cover no-repeat}@media(min-width:980px){.sf-hero:before{transform:scaleX(-1)}}@media(max-width:979px){.sf-hero:before{background:linear-gradient(#ffefdaed,#ffefdadb),url(/assets/campus.png) center/cover}}#team-program{background:#3389e912;border-color:#3389e944}@media(min-width:980px){.sf-hero-inner{direction:rtl}.sf-hero-inner>*{direction:ltr}}.sf-brand-name{letter-spacing:.02em}</style></head>');
  if(f.name==="app.js")v=v.replace('Volume Discount (${discountPct}%)','Net team adjustment').replace('Math.max(0, grossCents - q.askCents)','grossCents - q.askCents').replace(' : "$0.00"', ' : formatUsd(-savingsCents)');
  await writeFile(p,v);
  if(f.name==="skillforge_academy.network.json")await rename(p,path.join(dir,"orbit_labs.network.json"));
 }
}
