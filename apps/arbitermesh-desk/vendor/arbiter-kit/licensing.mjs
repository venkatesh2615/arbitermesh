import {pins,reference} from "./supplier.mjs";
export const origins=["https://skillforge-academy.pages.dev","https://arbitermesh-orbit.pages.dev"];
export const sources=[
 ["3B","aa8e72537993ba99e69dfaafa59ed015b17504d1","ef52482bb785733093dc9a2e8edd8e764c77d12d8e9d8f10a80c9b547d32d0f9"],
 ["7B","a09a35458c702b33eeacc393d103063234e8bc28","832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e"]
].map(([size,revision,digest])=>({size,revision,digest,url:"https://huggingface.co/Qwen/Qwen2.5-"+size+"-Instruct/raw/"+revision+"/LICENSE"}));
export function catalog(role,drift=false){
 return role===0?[
 {id:"q3",name:"Qwen2.5-3B-Instruct",license:"Qwen Research",evidence:sources[0],commercial:false,cents:18000},
 {id:"q7",name:"Qwen2.5-7B-Instruct",license:"Apache-2.0",evidence:sources[1],commercial:true,cents:46000}
 ]:[
 {id:"shared",name:"Shared US",region:"US",days:30,dpa:false,cents:9000},
 {id:"private",name:"Private EU",region:"EU",days:drift?30:0,dpa:true,cents:34000},
 {id:"isolated",name:"Isolated EU",region:"EU",days:0,dpa:true,cents:52000}
 ];
}
export function evaluate(models,hosts,p){
 if(!["commercial","evaluation"].includes(p.use)||!["EU","any"].includes(p.region)||![0,30].includes(p.days)||typeof p.personal!=="boolean"||typeof p.publicFacing!=="boolean"||!Number.isSafeInteger(p.cap)||p.cap<1)throw Error("Invalid policy");
 if(p.use==="evaluation"&&(p.publicFacing||p.personal))throw Error("Use synthetic data and a closed environment for evaluation.");
 return models.flatMap(model=>hosts.map(host=>{
   const reasons=[],cost=model.cents+host.cents;
   if(p.use==="commercial"&&!model.commercial)reasons.push("Separate commercial rights missing");
   if(p.region==="EU"&&host.region!=="EU")reasons.push("Outside required region");
   if(host.days>p.days)reasons.push(host.days+" days of retention");
   if(p.personal&&!host.dpa)reasons.push("No processor terms offered");
   if(cost>p.cap)reasons.push("Over private limit");
   return {model,host,cost,reasons};
 })).sort((a,b)=>a.cost-b.cost);
}
export function review(p,model){
 const list=[model.commercial?"Check Apache-2.0 terms and any redistribution notices with licensing counsel.":"Confirm a non-commercial research or evaluation purpose. Obtain separate rights before commercial use."];
 if(p.personal)list.push("Privacy owner to review roles, processing terms, subprocessors, transfers and deletion evidence under GDPR Articles 28 and 44.");
 if(p.publicFacing)list.push("Product owner to assess EU AI Act Article 50 scope, timing, exceptions and disclosure before first interaction.");
 list.push("Security owner to verify actual region, backups, logging and retention before production.");
 return list;
}
const bytes=v=>new TextEncoder().encode(JSON.stringify(v));
const alg={name:"ECDSA",hash:"SHA-256"};
export async function sign(data,jwk){
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 return {data,sig:btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(alg,key,bytes(data)))))};
}
export async function valid(envelope,role,kind,pin=pins[origins[role]]){
 try{
  const {data,sig}=envelope;
  if(data.protocol!=="am-policy/1"||data.kind!==kind||data.origin!==origins[role]||typeof data.drift!=="boolean"||!Number.isSafeInteger(data.expires))return false;
  const key=await crypto.subtle.importKey("jwk",pin,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  return crypto.subtle.verify(alg,key,Uint8Array.from(atob(sig),x=>x.charCodeAt(0)),bytes(data));
 }catch{return false}
}
export async function verifyPacket(packet,keys=origins.map(url=>pins[url])){
 try{
  const {parts,policy,salt}=packet;
  if(parts.length!==2||typeof salt!=="string")return false;
  const pair=parts.map(x=>x.data.item);
  const binding=await reference([salt,policy,pair]);
  for(const [i,proof] of parts.entries()){
   const d=proof.data;
   if(!await valid(proof,i,"reservation",keys[i])||d.binding!==binding||!d.ref||
     !catalog(i,d.drift).some(x=>JSON.stringify(x)===JSON.stringify(pair[i])))return false;
  }
  return !Object.hasOwn(policy,'cap')&&evaluate([pair[0]],[pair[1]],{...policy,cap:Number.MAX_SAFE_INTEGER})[0].reasons.length===0;
 }catch{return false}
}
