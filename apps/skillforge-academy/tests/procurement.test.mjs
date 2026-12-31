import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {catalog,valid,verifyPacket,evaluate} from "../../../packages/arbiter-kit/licensing.mjs";
import {reference} from "../../../packages/arbiter-kit/supplier.mjs";
import {processOrder} from "../functions/procurement.js";
const policy={use:"commercial",days:0,region:"EU",publicFacing:true,personal:true};
const compare=(p={},change=false)=>evaluate(catalog(0),catalog(1,change),{...policy,cap:100000,...p}).filter(x=>!x.reasons.length);
test("commercial policy eliminates the research license and non-EU region",()=>{
 const results=compare();assert.equal(results.length,2);
 assert.deepEqual(results.map(x=>x.cost),[80000,98000]);
 assert.equal(results[0].model.id,"q7");
 assert.equal(compare({region:"any",days:30})[0].host.id,"private");
});
test("retention change, budget refusal and synthetic evaluation route",()=>{
 assert.equal(compare({},true)[0].cost,98000);
 assert.equal(compare({cap:95000},true).length,0);
 assert.equal(compare({cap:79999}).length,0);
 assert.throws(()=>compare({use:"evaluation"}));
 assert.equal(compare({use:"evaluation",personal:false,publicFacing:false,days:30,region:"any"})[0].cost,27000);
});
async function provider(t,i){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 const keys=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const pin=await crypto.subtle.exportKey("jwk",keys.publicKey),jwk=await crypto.subtle.exportKey("jwk",keys.privateKey);
 const store={prepare(sql){const q=db.prepare(sql);return {run:()=>q.run(),bind:(...args)=>({run:()=>q.run(...args),first:()=>q.get(...args)})}}};
 const call=(body,now=100)=>processOrder(store,i,body,jwk,now,pin);
 const offer=await call({op:"list"});assert.ok(await valid(offer,i,"rates",pin));
 return {pin,call,offer};
}
test("reservation proof binds both signed legs, consented policy and order",async t=>{
 const providers=await Promise.all([provider(t,0),provider(t,1)]);
 const parts=[],salt=crypto.randomUUID(),items=[catalog(0)[1],catalog(1)[1]];
 const binding=await reference([salt,policy,items]);
 for(const [i,{call,offer}] of providers.entries()){
   const body={op:"reserve",id:items[i].id,offer,binding,token:crypto.randomUUID()};
   const r=await call(body);parts.push(r);
   assert.deepEqual(await call(body),r);
   assert.deepEqual(await call({...body,op:"status"}),r);
   assert.equal(await call({...body,binding:await reference("other")}),null);
   assert.equal(await call({...body,token:crypto.randomUUID()},offer.data.expires),null);
 }
 const packet={parts,policy,salt},keys=providers.map(x=>x.pin);
 assert.equal(await verifyPacket(packet,keys),true);
 assert.equal(await verifyPacket({...packet,policy:{...policy,personal:false}},keys),false);
 parts[1].data.item.days=30;
 assert.equal(await verifyPacket(packet,keys),false);
});
test("release tombstone blocks late retries and stale or altered terms",async t=>{
 const {call,offer}=await provider(t,1),token=crypto.randomUUID();
 const body={op:"reserve",token,offer,binding:await reference("example"),id:"private"};
 await call({op:"release",token});
 assert.equal(await call(body),null);
 assert.equal(await call({...body,token:crypto.randomUUID(),drift:true}),null);
 offer.data.items[1].cents=1;
 assert.equal(await call({...body,token:crypto.randomUUID()}),null);
});