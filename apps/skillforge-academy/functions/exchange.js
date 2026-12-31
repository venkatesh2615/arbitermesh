import {track,policy} from "../vendor/arbiter-kit/allocation.mjs";
import {attest,reference} from "../vendor/arbiter-kit/supplier.mjs";
// Demo inventory lives at the supplier. Quotes are opaque, expiring capabilities.
import {
  computePublicQuote,
  formatUsd,
  getLiveCalendar,
} from "../vendor/catalog-kit/pricing.mjs";

export const schema = `CREATE TABLE IF NOT EXISTS offers (
 id TEXT PRIMARY KEY, terms TEXT NOT NULL, expires INTEGER NOT NULL,
 course TEXT NOT NULL, cohort TEXT NOT NULL, seats INTEGER NOT NULL, hold TEXT
)`;

function teamAmount(q,seats,alternate){
  const amount = alternate ? Math.round(q.askCents*(seats>=5?94:104)/100) : q.askCents;
  return amount;
}

export async function exchange(
  db,
  request,
  alternate = false,
  now = Date.now(),
) {
  const { op, id, terms } = request;
  const rule=policy(alternate);
  if(op==="teamRates"){
    const date=request.date;
    if(!getLiveCalendar(new Date(now)).cohorts.some(c=>c.iso===date))throw Error("Choose an available start date");
    const prices={};
    for(let seats=rule.min;seats<=rule.max;seats++){
      const q=computePublicQuote(track,seats,rule.managed).quote;
      prices[seats]=teamAmount(q,seats,alternate);
    }
    const reserved=await db.prepare("SELECT COALESCE(SUM(seats),0) AS n FROM offers WHERE course=? AND cohort=? AND hold IS NOT NULL AND expires>?").bind(track,date,now-600000).first();
    const published=computePublicQuote(track,1,rule.managed).quote.seatsAvailable;
    const capacity=alternate?Math.min(10,published):published;
    return {...rule,prices,date,remaining:Math.max(0,Math.min(rule.max,capacity-reserved.n))};
  }
  if (op === "quote") {
    const { trackId, seats, includeSandboxAddon, cohortDate } = terms;
    if (typeof includeSandboxAddon !== "boolean" || !Number.isInteger(seats))
      throw Error("Invalid bundle");
    if(terms.program!==undefined && (terms.program!=="team-v1" || trackId!==track ||
      includeSandboxAddon!==rule.managed || seats<rule.min || seats>rule.max ||
      !/^[A-Za-z0-9+/]{43}=$/.test(terms.owner))) throw Error("Invalid bundle for team policy");
    const cal = getLiveCalendar(new Date(now));
    if (!cal.cohorts.some((c) => c.iso === cohortDate))
      throw Error("Choose an available start date");
    const result = computePublicQuote(trackId, seats, includeSandboxAddon);
    if (!result.ok) throw Error(result.reason);
    const q = result.quote;
    const vendor = alternate ? "Orbit Labs" : "SkillForge Academy";
    // Orbit includes a managed lab, with lower pricing for larger groups.
    if (alternate && !includeSandboxAddon)
      throw Error("Orbit requires a managed lab");
    const amount=teamAmount(q,seats,alternate);
    const quote = {
      vendor,
      ...(terms.program?{program:terms.program,owner:terms.owner}:{}),
      trackId,
      seats,
      includeSandboxAddon,
      cohortDate,
      license: q.license,
      title: q.title,
      amount,
      total: formatUsd(amount),
      capacity: alternate ? Math.min(10, q.seatsAvailable) : q.seatsAvailable,
    };
    if (seats > quote.capacity) throw Error("Insufficient seats");
    const availability=async iso=>{
      const reserved=await db.prepare("SELECT COALESCE(SUM(seats),0) AS n, MIN(expires) AS firstExpiry FROM offers WHERE course=? AND cohort=? AND hold IS NOT NULL AND expires>?").bind(trackId,iso,now-600000).first();
      return {remaining:quote.capacity-reserved.n,reopens:reserved.firstExpiry==null?null:reserved.firstExpiry+600000};
    };
    const current=await availability(cohortDate);
    if(current.remaining<seats){
      let nextDate=null;
      for(const {iso} of cal.cohorts){
        if(iso>cohortDate && (await availability(iso)).remaining>=seats){nextDate=iso;break;}
      }
      throw Object.assign(Error("Insufficient seats. "+current.remaining+" available for this cohort."),{availability:{...current,nextDate}});
    }
    quote.remaining=current.remaining;
    const key = crypto.randomUUID(),
      expires = now + 600000;
    await db
      .prepare("DELETE FROM offers WHERE expires < ? AND hold IS NULL")
      .bind(now - 86400000)
      .run();
    await db
      .prepare("INSERT INTO offers VALUES (?,?,?,?,?,?,NULL)")
      .bind(key, JSON.stringify(quote), expires, trackId, cohortDate, seats)
      .run();
    return { id: key, expires, ...quote };
  }
  if (!["hold", "status", "simulate","release"].includes(op) || typeof id !== "string")
    throw Error("Invalid action");
  const read = () =>
    db.prepare("SELECT * FROM offers WHERE id=?").bind(id).first();
  let record = await read();
  if (!record) throw Error("Quote not found");
  let q = JSON.parse(record.terms);
  if(q.program && ["hold","release","simulate"].includes(op) && (typeof request.secret!=="string"||await reference(request.secret)!==q.owner))throw Error("Invalid action");
  if(op==="release"){
    if(!q.program)throw Error("Invalid action");
    await db.prepare("UPDATE offers SET hold=NULL,expires=0 WHERE id=?").bind(id).run();
    return {released:true};
  }
  if (op === "simulate" && !record.hold && !q.changed) {
    const amount = q.amount + 10000;
    await db
      .prepare(
        "UPDATE offers SET terms=? WHERE id=? AND hold IS NULL AND terms=?",
      )
      .bind(
        JSON.stringify({
          ...q,
          changed: true,
          amount,
          total: formatUsd(amount),
        }),
        id,
        record.terms,
      )
      .run();
  }
  if (op === "hold" && !record.hold) {
    if (record.expires <= now)
      throw Error("Quote expired. Request fresh terms.");
    if (!terms || Object.keys(q).some((k) => terms[k] !== q[k]))
      throw Error("Terms changed. Request a fresh quote.");
    // One atomic conditional write also protects against concurrent holds on the same cohort.
    await db
      .prepare(
        `UPDATE offers SET hold=? WHERE id=? AND hold IS NULL AND expires>? AND terms=?
      AND seats + (SELECT COALESCE(SUM(seats),0) FROM offers WHERE course=? AND cohort=? AND hold IS NOT NULL AND expires>?)<=?`,
      )
      .bind(
        (alternate ? "OR-" : "SF-") + crypto.randomUUID().slice(0, 8),
        id,
        now,
        record.terms,
        q.trackId,
        q.cohortDate,
        now-600000,
        q.capacity,
      )
      .run();
  }
  record = await read();
  if (op === "hold" && !record.hold)
    throw Error("Availability or terms changed. Request a fresh quote.");
  return {
    id,
    expires: record.expires,
    ...JSON.parse(record.terms),
    hold: record.hold,
    inventoryReleased: Boolean(record.hold && now>=record.expires+600000),
  };
}

export async function onRequest({ request, env }) {
  const origin = request.headers.get("Origin");
  const allowed = [
    "http://127.0.0.1:8080",
    "http://localhost:8080",
    "https://arbitermesh-desk.pages.dev",
    new URL(request.url).origin,
  ];
  const headers = {
    "Cache-Control": "no-store",
    Vary: "Origin",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (origin && !allowed.includes(origin))
    return new Response(null, { status: 403 });
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (
    request.method !== "POST" ||
    !request.headers.get("Content-Type")?.startsWith("application/json")
  )
    return new Response(null, { status: 405, headers });
  if (!env.DB)
    return Response.json(
      { error: "Supplier storage unavailable" },
      { status: 503, headers },
    );
  try {
    const input=await request.json();
    const site=new URL(request.url).origin;
    if(site.endsWith(".pages.dev")&&!env.SIGNING_JWK)return Response.json({error:"Signing unavailable"},{status:503,headers});
    if(!input||typeof input!=="object"||input.op==="quote"&&!input.terms)return Response.json({error:"Invalid request"},{status:400,headers});
    const data = await exchange(
      env.DB,
      input,
      env.PROVIDER === "orbit",
    );
    if(env.SIGNING_JWK && data.id){
      try { data.proof=await attest(site,data,JSON.parse(env.SIGNING_JWK)); }
      catch {return Response.json({error:"Signature unavailable. Check supplier status."},{status:503,headers});}
    }
    if(env.PROVIDER==="orbit" && input.op==="quote" && input.testVariant){
      // Isolated negative fixtures. The stored terms remain unchanged.
      switch(input.testVariant){
        case "price": data.amount++; break;
        case "date": data.cohortDate="2000-01-01"; break;
        case "license": data.license="Unspecified"; break;
        case "seats": data.seats++; break;
        case "lab": data.includeSandboxAddon=false; break;
        case "signature": delete data.proof; break;
      }
    }
    return Response.json(data, { headers });
  } catch (err) {
    // Only explicit business refusals are definitive. A transport/storage failure
    // can happen after a successful write and must trigger reconciliation.
    const refusal=/^(Insufficient seats|Orbit requires|Choose an available|Invalid bundle|Invalid action|Quote not found|Quote expired|Terms changed|Availability or terms changed)/.test(err.message);
    if(!refusal)return Response.json({error:"Supplier unavailable. Check status before retrying."},{status:503,headers});
    return Response.json({error:err.message,availability:err.availability},{status:409,headers});
  }
}
