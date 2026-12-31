import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { exchange, onRequest, schema } from "../functions/exchange.js";
import { getLiveCalendar } from "../catalog.js";
const now = Date.UTC(2027, 0, 1);
const terms = {
  trackId: "sf-mcp-protocol-lab",
  seats: 3,
  includeSandboxAddon: true,
  cohortDate: getLiveCalendar(new Date(now)).cohorts[0].iso,
};
function supplier(t, orbit = false) {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  t.after(() => db.close());
  const store = {
    prepare(sql) {
      const st = db.prepare(sql);
      return {
        bind: (...args) => ({
          first: () => st.get(...args),
          run: () => st.run(...args),
        }),
      };
    },
  };
  return (op, q, at = now) =>
    exchange(store, { op, id: q?.id, terms: q, secret:q?.secret, date:q?.cohortDate }, orbit, at);
}
test("stale totals, changed quotes and expired quotes fail without allocating seats", async (t) => {
  const call = supplier(t),
    q = await call("quote", terms);
  await assert.rejects(call("hold", { ...q, amount: 1 }), /Terms changed/);
  await assert.rejects(call("hold", q, q.expires), /expired/);
  const next = await call("simulate", q);
  assert.equal(next.amount, q.amount + 10000);
  await assert.rejects(call("hold", q), /Terms changed/);
  assert.equal((await call("status", q)).hold, null);
});
test("two competing offers cannot oversell, retries return the same reference", async (t) => {
  const call = supplier(t),
    base = await call("quote", terms);
  const full = { ...terms, seats: base.capacity };
  const quotes = await Promise.all([call("quote", full), call("quote", full)]);
  const results = await Promise.allSettled(quotes.map((q) => call("hold", q)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const winner = results.find((r) => r.value).value;
  await assert.rejects(call("quote",full),/Insufficient seats/);
  assert.ok((await call("status",winner,winner.expires+600000)).inventoryReleased);
  assert.ok((await call("quote",full,winner.expires+600000)).id);
  assert.equal(
    (await call("hold", winner, winner.expires + 1)).hold,
    winner.hold,
  );
});
test("supplier policies diverge and private fields stay out of public terms", async (t) => {
  const a = supplier(t),
    b = supplier(t, true),
    own = { ...terms, includeSandboxAddon: false };
  await assert.rejects(b("quote", own), /managed lab/);
  const q = await a("quote", { ...own, privateLimit: 100 });
  assert.ok(q.amount < (await a("quote", terms)).amount);
  assert.ok(!("privateLimit" in q));
  assert.ok(!("floorCents" in q));
  const group = { ...terms, seats: 5 };
  assert.ok(
    (await b("quote", group)).amount < (await a("quote", group)).amount,
  );
});
test("cross-origin preflight restricts callers", async () => {
  for (const [Origin, status] of [
    ["https://other.example", 403],
    ["http://127.0.0.1:8080", 204],
  ]) {
    const r = await onRequest({
      request: new Request("https://example.org/exchange", {
        method: "OPTIONS",
        headers: { Origin },
      }),
      env: {},
    });
    assert.equal(r.status, status);
  }
});

test("D1 migration matches the local schema",async()=>{
 const {readFile}=await import("node:fs/promises");
 const sql=await readFile(new URL("../../../scripts/supplier.sql",import.meta.url),"utf8");
 assert.equal(sql.trim().replaceAll("\r",""),schema+";");
});

test("sold-out cohorts disclose the next available start and release without moving the order",async t=>{
 const call=supplier(t);
 const first=await call("quote",terms);
 const full=await call("quote",{...terms,seats:first.capacity});
 await call("hold",full);
 const cal=getLiveCalendar(new Date(now)).cohorts;
 await assert.rejects(call("quote",terms),err=>{
   assert.deepEqual(err.availability,{remaining:0,reopens:full.expires+600000,nextDate:cal[1].iso});
   return true;
 });
 assert.equal((await call("quote",{...terms,cohortDate:cal[1].iso})).remaining,first.capacity);
});
test("database exceptions never masquerade as a definitive refusal",async()=>{
 const r=await onRequest({request:new Request("https://example.org/exchange",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"status",id:"test"})}),env:{DB:{prepare(){throw Error("D1 internal detail");}}}});
 assert.equal(r.status,503);
 assert.doesNotMatch(await r.text(),/internal detail/);
});

import {reference} from "../../../packages/arbiter-kit/supplier.mjs";
import {track,allocate, fits} from "../../../packages/arbiter-kit/allocation.mjs";
test("team rates constrain allocation, deadline, lab floor and private cap",async t=>{
 const calls=[supplier(t),supplier(t,true)];
 const rates=await Promise.all(calls.map(fn=>fn("teamRates",terms)));
 const brief={date:terms.cohortDate,count:12,minimum:6,cap:2000000};
 const plan=allocate(rates,brief);
 assert.deepEqual(plan[0].seats,[6,6]);
 assert.equal(plan[0].total,1961820);
 assert.deepEqual(allocate(rates,brief,[6])[0].seats,[5,7]);
 assert.equal(allocate(rates,{...brief,date:"2020-01-01"}).length,0);
 assert.equal(allocate(rates,{...brief,minimum:11}).length,0);
 assert.equal(allocate(rates,{...brief,cap:5})[0].eligible,false);
});
test("team orders bind rules and ownership, release blocks stale retries",async t=>{
 const fn=supplier(t),orbit=supplier(t,true),secret=crypto.randomUUID();
 const leg={...terms,trackId:track,program:"team-v1",includeSandboxAddon:false,owner:await reference(secret)};
 await assert.rejects(fn("quote",{...leg,seats:9}),/Invalid bundle/);
 await assert.rejects(orbit("quote",{...leg,seats:2,includeSandboxAddon:true}),/Invalid bundle/);
 const q=await fn("quote",leg);
 assert.ok(fits(q,await fn("teamRates",terms),3));
 await assert.rejects(fn("hold",q),/Invalid action/);
 const held=await fn("hold",{...q,secret});
 assert.ok(held.hold);
 await assert.rejects(fn("release",{...q,secret:"other"}),/Invalid action/);
 await fn("release",{...q,secret});
 await assert.rejects(fn("hold",{...q,secret}),/expired/);
 assert.equal((await fn("status",q)).hold,null);
});

test("one provider unavailable, small group can still use buyer cloud",async t=>{
 const rates=[await supplier(t)("teamRates",terms),null];
 const brief={count:4,minimum:0,cap:1000000,date:terms.cohortDate};
 assert.deepEqual(allocate(rates,brief)[0].seats,[4,0]);
 assert.equal(allocate(rates,{...brief,minimum:1}).length,0);
 assert.equal(allocate(rates,{...brief,count:9}).length,0);
});
test("managed-only route and approval prices fail closed on missing or malformed inputs",async t=>{
 const rate=await supplier(t,true)("teamRates",terms);
 const brief={count:6,minimum:6,cap:1000000,date:terms.cohortDate};
 assert.deepEqual(allocate([null,rate],brief)[0].seats,[0,6]);
 assert.equal(allocate([null,{...rate,remaining:5}],brief).length,0);
 for(const cost of [-1,NaN,Infinity,1.25,"1000",null]){
   assert.equal(allocate([null,{...rate,prices:{6:cost}}],brief).length,0);
 }
 assert.throws(()=>allocate([null,rate],{...brief,cap:NaN}));
});
test("releasing one team does not release another team's inventory",async t=>{
 const fn=supplier(t,true),secret=crypto.randomUUID(),owner=await reference(secret);
 const data={...terms,trackId:track,program:"team-v1",owner};
 const a=await fn("quote",data),b=await fn("quote",data);
 await fn("hold",{...a,secret});await fn("hold",{...b,secret});
 assert.equal((await fn("teamRates",terms)).remaining,4);
 await fn("release",{...a,secret});await fn("release",{...a,secret});
 assert.equal((await fn("teamRates",terms)).remaining,7);
 assert.ok((await fn("status",b)).hold);
});
