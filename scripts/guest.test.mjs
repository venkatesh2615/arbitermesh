import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {quota,onRequest} from "./guest.js";
import {attest,validResponse} from "../packages/arbiter-kit/supplier.mjs";
test("quota spans sites, rolls over and separates IPs",async t=>{
 const raw=new DatabaseSync(":memory:"); t.after(()=>raw.close());
 raw.exec(readFileSync("scripts/guest.sql","utf8"));
 const db={prepare(sql){const p=raw.prepare(sql);return {bind:(...a)=>({first:()=>p.get(...a),run:()=>p.run(...a)})}}};
 for(let i=0;i<18;i++)assert.ok(await quota(db,"a",0));
 assert.equal(await quota(db,"a",1),false);
 assert.ok(await quota(db,"b",1));
 assert.ok(await quota(db,"a",60000));
 for(let i=0;i<39;i++)assert.ok(await quota(db,"visitor"+i,60000));
 assert.equal(await quota(db,"visitor41",60000),false);
});
test("guest route declines secrets, wrong origins and unbound databases", async ()=>{
 for(const [headers,status] of [[{Origin:"https://other.example"},403],[{Authorization:"Bearer demo"},403],[{},503]]){
   const request=new Request("https://example.org/",{method:"POST",headers:{Origin:"https://example.org","content-type":"application/json",...headers},body:"{}"});
   assert.equal((await onRequest({env:{},request})).status,status);
 }
});
test("supplier proof binds terms to origin and opaque capability without exporting it",async()=>{
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const pub=await crypto.subtle.exportKey("jwk",pair.publicKey);
 const origin="https://example.org",q={id:crypto.randomUUID(),amount:10,license:"MIT",hold:"TEST"};
 q.proof=await attest(origin,q,await crypto.subtle.exportKey("jwk",pair.privateKey));
 assert.ok(!JSON.stringify(q.proof).includes(q.id));
 assert.ok(await validResponse(origin,q,pub));
 for(const change of [{id:"other"},{amount:11},{license:"Other"},{hold:null},{inventoryReleased:true}]){
   assert.equal(await validResponse(origin,{...q,...change},pub),false);
 }
 assert.equal(await validResponse("https://elsewhere.example",q,pub),false);
});

test("temporary rejection retries once within quota and never forwards the caller's provider settings", async t=>{
 const raw=new DatabaseSync(":memory:");t.after(()=>raw.close());
 raw.exec(readFileSync("scripts/guest.sql","utf8"));
 const db={prepare(sql){const p=raw.prepare(sql);return {bind:(...a)=>({first:()=>p.get(...a),run:()=>p.run(...a)})}}};
 let calls=0;
 t.mock.method(globalThis,"fetch",async(url,opts)=>{
   calls++;
   assert.equal(new URL(url).host,"generativelanguage.googleapis.com");
   assert.equal(JSON.parse(opts.body).model,"gemini-3.5-flash-lite");
   assert.equal(opts.headers.Authorization,"Bearer fixture");
   return calls===1?new Response("temporary",{status:503}):new Response("ok");
 });
 const body=JSON.stringify({messages:[{role:"user",content:"hello"}],model:"override",max_tokens:200000});
 const request=new Request("https://example.org/",{method:"POST",headers:{Origin:"https://example.org","Content-Type":"application/json","Content-Length":String(body.length),"CF-Connecting-IP":"192.0.2.1"},body});
 const r=await onRequest({request,env:{GUEST_GEMINI:"fixture",LIMITS:db}});
 assert.equal(await r.text(),"ok");assert.equal(calls,2);
 assert.equal(raw.prepare("SELECT sum(n) AS n FROM guest_limits").get().n,8);
});
