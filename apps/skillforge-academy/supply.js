import {catalog} from "./vendor/arbiter-kit/licensing.mjs";
import {formatUsd} from "./vendor/catalog-kit/pricing.mjs";
const managed=document.documentElement.hasAttribute("data-managed");
if(document.documentElement.classList.contains("procure")){
 const items=catalog(+managed),root=document.querySelector("#supply");
 const form=document.querySelector(".quick-ask");
 root.innerHTML='<main><section><small>'+(managed?"02 / INFERENCE HOSTING":"01 / MODEL SUPPORT")+'</small><h1>'+(managed?'Where do your <em>prompts go?</em>':'Same family. <em>Different rights.</em>')+'</h1><p>'+(managed?'Choose where inference runs, how long prompts stay and whether processor terms are available. Compare those claims with your own policy.':'Compare two AI releases before you deploy. We quote support for running the model. Only the rights holder can grant additional usage rights.')+'</p><a class="cta" href="https://arbitermesh-desk.pages.dev/?ai=1">Check both suppliers ↗</a></section><section><small>MONTHLY DEMO RATES · USD</small>'+
 items.map((x,i)=>'<button class="offer" aria-pressed="false" data-offer="'+i+'"><span><b>'+x.name+'</b><strong>'+formatUsd(x.cents)+'</strong></span><i>'+(managed?x.days+' days prompt retention · '+(x.dpa?"Processor terms offered":"No processor terms"):x.license+" · "+(x.commercial?"Commercial use subject to terms":"Separate commercial license needed"))+'</i></button>').join("")+
 '<div class="explain" aria-live="polite"></div></section></main><footer><span>Fictional services · No sale, license grant or compliance certification</span><a href="?training=1">Training catalog ↗</a><a href="/agent-manifest.json">Agent manifest</a></footer>';
 root.querySelector("section").append(form);
 form.querySelector("input").placeholder=managed?"Ask about processing terms…":"Ask about license differences…";
 function select(n){
  root.querySelectorAll(".offer").forEach((el,i)=>el.setAttribute("aria-pressed",String(i===n)));
  const x=items[n];
  const detail=managed?[
   "US processing. Review international transfer conditions where applicable. This tier offers no processing addendum.",
   "EU processing with zero prompt retention in this offer. Request a signed processing agreement and inspect access logs, backups and subprocessors.",
   "Dedicated EU environment with zero prompt retention in this offer. Isolation is a service claim to verify before use."
  ][n]+' <a href="https://gdpr-info.eu/art-28-gdpr/" target="_blank" rel="noreferrer">Review processor terms ↗</a>':
   (n?"Check distribution conditions, attribution and applicable notices.":"The public grant covers research or evaluation. Do not treat a support subscription as permission for commercial use.")+' <a target="_blank" rel="noreferrer" href="'+x.evidence.url+'">Pinned license text ↗</a>';
  root.querySelector(".explain").innerHTML='<p>'+detail+'</p>';
 }
 root.querySelectorAll(".offer").forEach((el,i)=>el.onclick=()=>select(i));select(+managed);
}