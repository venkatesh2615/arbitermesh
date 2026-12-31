#!/usr/bin/env node
import {pins} from "../supplier.mjs";
import assert from "node:assert/strict";
const [command,url]=process.argv.slice(2);
if(command==="verify-ai"&&url){
 const {readFile}=await import("node:fs/promises");
 const {verifyPacket}=await import("../licensing.mjs");
 const {packet}=JSON.parse(await readFile(url,"utf8"));
 assert.ok(await verifyPacket(packet),"AI reservation proofs or policy binding failed");
 console.log("Supplier statements and recorded policy match. Historical proof only. No legal clearance.");
 process.exit(0);
}
if(command!=="audit"||!url)throw Error("Usage: arbiter-kit audit https://site.example/");
const site=new URL(url);
assert.equal(site.protocol,"https:");
async function read(path){
 const target=new URL(path,site);
 assert.equal(target.origin,site.origin);
 const res=await fetch(target,{redirect:"error",signal:AbortSignal.timeout(15000)});
 assert.equal(res.status,200);
 return res.json();
}
const manifest=await read("agent-manifest.json");
assert.ok(manifest.networks?.length && manifest.actions?.bridge);
for(const network of manifest.networks){
 const spec=await read(network.hocon);
 assert.ok(network.front_man&&JSON.stringify(spec).includes(network.front_man));
 console.log("Network and front agent found",network.name,network.front_man);
}
if(pins[site.origin]){
 assert.equal(manifest.exchange.endpoint,"/exchange");
 assert.deepEqual(await read(manifest.exchange.key),pins[site.origin]);
 console.log("Published supplier key matches local pin");
}
console.log("Static checks passed. Use the official checker for runtime conformance.");
