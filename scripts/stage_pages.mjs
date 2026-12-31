import {readFile,rename,cp,copyFile,mkdir,mkdtemp,writeFile,readdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {execFileSync} from "node:child_process";

const root=fileURLToPath(new URL("../",import.meta.url));
const site=process.argv[2];
const orbit=site==="arbitermesh-orbit";
if(!["skillforge-academy","arbitermesh-desk","arbitermesh-orbit"].includes(site))throw Error("Choose an existing app");
const source=path.join(root,"apps",orbit?"skillforge-academy":site);
const base=path.join(root,"dist-tmp");
await mkdir(base,{recursive:true});
const stage=await mkdtemp(path.join(base,site+"-"));
const out=path.join(stage,"public");
await mkdir(out);
for(const item of await readdir(source,{withFileTypes:true})){
 const name=item.name;
 if(item.isDirectory()){
   if([".well-known","assets","vendor","bridge","runtime"].includes(name))await cp(path.join(source,name),path.join(out,name),{recursive:true});
 }else if(name==="_headers" || (/^[\w.-]+\.(js|css|html|json)$/.test(name)&&name!=="vercel.json")){
   await copyFile(path.join(source,name),path.join(out,name));
 }
}
// Keep function sources outside the served assets. Imports resolve against the staged catalog.
for(const name of ["functions","vendor"])await cp(path.join(source,name),path.join(stage,name),{recursive:true});
if(site==="arbitermesh-desk"){
 const kit=path.join(stage,"package");
 await mkdir(path.join(kit,"bin"),{recursive:true});
 for(const file of ["README.md","package.json","bin/audit.mjs","index.mjs","supplier.mjs","allocation.mjs","licensing.mjs","arbiter-badge.mjs","nash-arbiter.mjs","provenance-receipt.mjs","sly-guard.mjs"]){
   await copyFile(path.join(root,"packages/arbiter-kit",file),path.join(kit,file));
 }
 const example=path.join(kit,"reference");
 await mkdir(path.join(example,"functions"),{recursive:true});
 await copyFile(path.join(root,"apps/skillforge-academy/functions/exchange.js"),path.join(example,"functions/exchange.js"));
 await copyFile(path.join(root,"scripts/supplier.sql"),path.join(example,"supplier.sql"));
 for(const file of ["arbiter-kit/supplier.mjs","arbiter-kit/allocation.mjs","catalog-kit/pricing.mjs","catalog-kit/courses.mjs"]){
   await mkdir(path.dirname(path.join(example,"vendor",file)),{recursive:true});
   await copyFile(path.join(root,"packages",file),path.join(example,"vendor",file));
 }
 await copyFile(path.join(root,"LICENSE"),path.join(kit,"LICENSE"));
 execFileSync(process.platform==="win32"?"tar.exe":"tar",["-czf",path.join(out,"arbiter-kit-1.0.0.tgz"),"-C",stage,"package"]);
}
const config={name:site,pages_build_output_dir:"./public",compatibility_date:"2025-12-01"};
const shared=process.env.SUPPLIER_D1_ID;
if(!process.env.LIMITS_D1_ID || !shared || (orbit&&!process.env.ORBIT_D1_ID))throw Error("Supply D1 binding IDs");
const limits={binding:"LIMITS",database_name:"arbitermesh-limits",database_id:process.env.LIMITS_D1_ID};
config.d1_databases=[limits];
const guest=path.join(stage,"functions/api/guest-llm/v1/chat");
await mkdir(guest,{recursive:true});
await copyFile(path.join(root,"scripts/guest.js"),path.join(guest,"completions.js"));
if(site!=="arbitermesh-desk"){
 await copyFile(path.join(source,"catalog.js"),path.join(stage,"catalog.js"));
 if(orbit){
   // Keep both supplier roles isolated during branding.
   config.vars={PROVIDER:"orbit"};
   config.d1_databases.push({binding:"DB",database_name:"arbitermesh-orbit",database_id:process.env.ORBIT_D1_ID});
   const {brandOrbit}=await import("../apps/orbit-labs/brand.mjs");
   await brandOrbit(stage);
 }else config.d1_databases.push({binding:"DB",database_name:"arbitermesh-supplier",database_id:shared});
 const pin=path.join(root,"apps/arbitermesh-desk",site+".public.json");
 await copyFile(pin,path.join(out,".well-known/supplier-signing-key.json"));
}
for(const name of ["agent-manifest.json","bridge/agent-manifest.json"]){
 const file=path.join(out,name), m=JSON.parse(await readFile(file,"utf8"));
 if(name==="agent-manifest.json"&&site!=="arbitermesh-desk")m.procurement={endpoint:"/procurement",protocol:"am-policy/1",role:orbit?"hosting":"model-support"};
 if(m.llm_router)Object.assign(m.llm_router,{base_url:"https://"+site+".pages.dev/api/guest-llm/v1",publisher_funded:true});
 if(site!=="arbitermesh-desk" && name==="agent-manifest.json")m.exchange={endpoint:"/exchange",program:"team-v1",managed:orbit,provider:orbit?"Orbit Labs":"SkillForge Academy",key:"/.well-known/supplier-signing-key.json"};
 await writeFile(file,JSON.stringify(m,null,2));
}
await writeFile(path.join(stage,"wrangler.json"),JSON.stringify(config,null,2));
console.log(stage);

