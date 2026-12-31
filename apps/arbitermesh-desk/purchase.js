import {policyDesk} from "./policy.js";
import {createTeam} from "./team.js";
import {ActionBridgeClient} from "./runtime/action-transport.js";
import {askConsent} from "./vendor/ag-ui-kit/consent.mjs";
import {validResponse,verifySupplierReceipt} from "./vendor/arbiter-kit/supplier.mjs";
import { App, COURSES } from "./app.js";
import {
  getLiveCalendar,
  formatUsd as money,
  computePublicQuote,
} from "./vendor/catalog-kit/pricing.mjs";
import { verifyProvenanceReceipt } from "./vendor/arbiter-kit/provenance-receipt.mjs";

const local = ["127.0.0.1", "localhost"].includes(location.hostname);
const providers = [
  {
    name: "SkillForge Academy",
    origin: local
      ? "http://127.0.0.1:8081"
      : "https://skillforge-academy.pages.dev",
  },
];
providers.push({name:"Orbit Labs",origin:local?"http://127.0.0.1:8082":"https://arbitermesh-orbit.pages.dev"});
let controller, approvalRef, expiryTimer, runId=crypto.randomUUID().slice(0,8);
const archiveIfReleased=q=>q.inventoryReleased || Date.now()>=q.expires+600000;
const $ = (s) => document.querySelector(s);
const h = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (id, label, primary = false) =>
  '<button type="button" data-do="' +
  id +
  '" class="' +
  (primary ? "forward" : "") +
  '">' +
  h(label) +
  "</button>";
const row = (k, v) =>
  '<div class="pair"><span>' +
  h(k) +
  "</span><strong>" +
  h(v) +
  "</strong></div>";
const iso = () => getLiveCalendar().cohorts;
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, obj) => {
  try {
    localStorage.setItem(key, JSON.stringify(obj));
    return true;
  } catch {
    return false;
  }
};
const matches = (a, b) =>
  [
    "id",
    "vendor",
    "trackId",
    "seats",
    "includeSandboxAddon",
    "license",
    "cohortDate",
    "amount",
    "expires",
    "title",
  ].every((k) => a[k] === b[k]);
const dates = iso();
const app = App.page,
  e = app.engine,
  host = $("#journey"),
  panel = $("#decision");
let phase = "home",
  quotes = [],
  selected = null,
  revision = 0,
  pending = false,
  reason = "",
  prior = null;
const prefs = read("am-prefs", {}),
  query = new URLSearchParams(location.search);
let date = dates.find((c) => c.iso === query.get("date"))?.iso || dates[0].iso,
  deadline = date;
let policy = query.has("lab")
  ? query.get("lab") === "1"
    ? "optional"
    : "none"
  : prefs.policy || "optional";
let license = COURSES.find((c) => c.id === e.mandate.trackId).license;
let events = read("am-activity", []),
  remembered = !!prefs.policy;
if (query.has("track")) {
  const seats = Number(query.get("seats"));
  if (Number.isInteger(seats) && seats > 0 && seats <= 25)
    e.mandate.seats = seats;
  e.mandate.includeSandboxAddon = policy !== "none";
  e.recompute();
  phase = "brief";
  if (query.get("date") && date !== query.get("date"))
    reason = "That start date expired. Choose a new cohort.";
} else if (remembered) {
  e.mandate.seats = prefs.seats;
  e.mandate.includeSandboxAddon = policy !== "none";
  e.recompute();
}
function log(action, provider = "", details = "") {
  events = [
    { at: new Date().toISOString(), action, provider, details,runId },
    ...events,
  ].slice(0, 60);
  save("am-activity", events);
  app.aguiBus.emitStateDelta({
    decision: action,
    provider,
    version: e.version,
  });
  $("#activity").innerHTML = events
    .map((x) =>
      row(
        new Date(x.at).toLocaleTimeString() + " · " + x.action,
        [x.runId,x.provider, x.details].filter(Boolean).join(" · "),
      ),
    )
    .join("");
}
function terms() {
  return {
    trackId: e.mandate.trackId,
    seats: e.mandate.seats,
    includeSandboxAddon: e.mandate.includeSandboxAddon,
    cohortDate: date,
  };
}
function course() {
  return COURSES.find((c) => c.id === e.mandate.trackId);
}
function problem(q) {
  if (q.expires <= Date.now()) return "Quote expired";
  if (
    q.trackId !== course().id ||
    q.seats !== e.mandate.seats ||
    q.cohortDate !== date
  )
    return "Request changed";
  if (q.cohortDate > deadline) return "Starts after your deadline";
  if (q.license !== license) return "Requires " + license;
  if (q.includeSandboxAddon !== (policy !== "none") && policy !== "optional")
    return "Lab requirement mismatch";
  if (q.amount > e.privateVault.buyerCeilingCents)
    return money(q.amount - e.privateVault.buyerCeilingCents) + " over budget";
  return "";
}
async function rpc(provider, body,signal) {
  const timeout=AbortSignal.timeout(12000);
  if (!local && body.op==="quote") {
    const response=await fetch(provider.origin+"/agent-manifest.json",{signal:AbortSignal.any([timeout,signal]),credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
    const manifest=await response.json();
    if(!response.ok||manifest.exchange?.endpoint!=="/exchange"||manifest.exchange?.provider!==provider.name||manifest.agent_mcp?.endpoint!=="/mcp")throw Error("Supplier capabilities unavailable");
  }
  const res = await fetch(provider.origin + "/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal:signal?AbortSignal.any([timeout,signal]):timeout,redirect:"error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("Supplier service unavailable");
  const q = await res.json();
  if (!res.ok) throw Object.assign(Error(q.error || "Supplier unavailable"),{definitive:res.status===409,availability:q.availability});
  if (
    q.vendor !== provider.name ||
    !Number.isSafeInteger(q.amount) ||
    q.amount <= 0 ||
    !Number.isSafeInteger(q.expires) ||
    !/^[-a-f0-9]{36}$/.test(q.id) ||
    typeof q.includeSandboxAddon !== "boolean"
  )
    throw Error("Supplier returned invalid terms");
  if(!local && !(await validResponse(provider.origin,q)))throw Error("Supplier signature failed. Offer excluded.");
  return { ...q, origin: provider.origin, total: money(q.amount) };
}
const providerOf = (q) => providers.find((p) => p.origin === q.origin);
function invalidate() {
  clearTimeout(expiryTimer); approvalRef=null;
  revision++;
  quotes = [];
  selected = null;
  prior = null;
  e.confirmed = null;
  reason = "";
  app.mcpStatusText = "MCP not checked";
}
function move(next) {
  phase = next;
  host.scrollTop = 0;
  paint();
  panel.querySelector("h1")?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "instant" });
}
function start() {
  if(phase==="brief" && $("#brief")?.elements.cap.validity.valid)e.privateVault.buyerCeilingCents=Math.round($("#brief").elements.cap.valueAsNumber*100);
  app.setView("deals");
  invalidate();
  license = course().license;
  if (policy !== "required")
    policy = e.mandate.includeSandboxAddon ? "optional" : "none";
  move("brief");
}
app.onSelection = start;
async function request(omit = false, permitted) {
  const list = omit
    ? [providers[0]]
    : permitted || providers.filter((p, i) => $("#provider" + i)?.checked);
  if (!list.length) {
    reason = "Choose a supplier first.";
    paint();
    return;
  }
  const payload = {
    ...terms(),
    includeSandboxAddon: omit ? false : e.mandate.includeSandboxAddon,
  };
  controller=new AbortController();
  const started=performance.now();
  const token = ++revision,
    version = e.version;
  if (omit) prior = quotes.find((q) => q.vendor === providers[0].name);
  pending = true;
  reason = "";
  move("waiting");
  const results = await Promise.all(
    list.map(async (p) => {
      const shared = [
        payload.trackId,
        payload.seats + " seats",
        date,
        payload.includeSandboxAddon ? "lab" : "no lab",
      ].join(" · ");
      log("Allowed quote", p.name, shared);
      app.recordConsent(
        { peerOrigin: p.origin, peerLabel: p.name, requestText: shared },
        "allow",
      );
      try {
        const variant=query.get("rogue");
        const testVariant=p.name==="Orbit Labs"&&variant? (["date","seats","license","lab","signature"].includes(variant)?variant:"price"):undefined;
        const q = await rpc(p, { op:"quote", terms:payload, testVariant },controller.signal);
        if(token!==revision)return;
        if (
          Object.keys(payload).some((k) => q[k] !== payload[k]) ||
          q.title !== course().title ||
          q.license !== course().license
        )
          throw Error("Returned terms do not match");
        log(local?"Received quote":"Signature verified",p.name,q.total+" · "+Math.round(performance.now()-started)+" ms");
        return q;
      } catch (err) {
        if(token!==revision)return;
        log("Unavailable", p.name, err.message);
        const {nextDate,reopens}=err.availability||{};
        const next=dates.some(x=>x.iso===nextDate && nextDate>date)?nextDate:null;
        const release=Number.isSafeInteger(reopens)&&reopens>Date.now()&&reopens<Date.now()+1200000;
        return { vendor:p.name,error:err.message+
          (release?" First release at "+new Date(reopens).toLocaleTimeString()+".":"")+
          (next?" Next available start "+next+(next>deadline?" (after your deadline).":"."):"") };
      }
    }),
  );
  if (token !== revision) return;
  pending = false;
  if (e.version !== version) {
    start();
    return;
  }
  quotes = results.sort(
    (a, b) => (a.amount ?? Infinity) - (b.amount ?? Infinity),
  );
  selected = quotes.filter((q) => !q.error && !problem(q)).sort((a,b)=>a.amount-b.amount)[0];
  move("offers");
}
function offerRows(q) {
  return (
    row("Supplier", q.vendor) +
    row("Seats · cohort", q.seats + " · " + q.cohortDate) +
    row("Course materials", q.license) +
    row("30-day cloud lab", q.includeSandboxAddon ? "Included" : "Excluded") +
    row("Total · USD", q.total)
  );
}
function paint() {
  if(phase==="team"||phase==="policy")return;
  const m = e.mandate,
    c = course(),
    max = e.privateVault.buyerCeilingCents;
  let title = "",
    copy = "",
    content = "",
    tag = "",
    actions = "";
  const head = (a, b) => h(a) + " <em>" + h(b) + "</em>";
  host.dataset.phase = phase;
  if (phase === "home") {
    tag = "Enterprise AI / Procurement";
    title = head("Can we ship", "this AI?");
    copy = "Your support bot needs a commercial model and EU hosting. Check the fine print before the cheapest offer becomes an expensive mistake.";
    actions = btn("policy","Check AI offers →",true)+btn("scope","What is verified?");
    content =
      '<form class="quick-ask" role="search"><input data-agent-check="input" aria-label="Ask the assistant" maxlength="420" placeholder="Ask about AI licensing…" required><button type="submit" data-agent-check="send" aria-label="Send to assistant">Ask AI ↗</button></form><div class="micro">Demo services · Human review required · No payments</div><div id="source-scope" class="proposal" hidden><p class="micro">Desk checks pinned Qwen license files, signed example prices and declared hosting terms. A signature confirms who signed a statement. It cannot verify actual data handling or grant rights. Legal, privacy and security teams still review the deployment.</p></div>';
  } else if(phase==="training"){
    tag="Training procurement";title=head("12 people.","One start date.");
    copy="Split a group across two providers or compare a single course.";
    actions=btn("team","Plan the team",true)+btn("begin","Single provider")+btn("browse","Courses")+btn("home","Back");
  } else if (phase === "brief") {
    tag = "01 / Your requirements";
    title = head("Set your", "limits.");
    copy = c.title;
    content =
      '<form id="brief"><div class="inputs"><label>Team seats<input name="seats" required min="1" max="25" type="number" value="' +
      m.seats +
      '"></label><label>Private max · USD<input name="cap" required type="number" min="1" step=".01" max="10000000" value="' +
      max / 100 +
      '"></label><label>Start date<select name="start">' +
      iso()
        .map(
          (x) =>
            '<option value="' +
            x.iso +
            '" ' +
            (date === x.iso ? "selected" : "") +
            ">" +
            h(x.label) +
            "</option>",
        )
        .join("") +
      '</select></label><label>Start no later than<input name="deadline" type="date" required value="' +
      deadline +
      '"></label><label>Cloud lab<select name="lab">' +
      [
        ["optional", "Optional"],
        ["required", "Required"],
        ["none", "Use our own"],
      ]
        .map(
          ([k, v]) =>
            '<option value="' +
            k +
            '" ' +
            (k === policy ? "selected" : "") +
            ">" +
            v +
            "</option>",
        )
        .join("") +
      '</select></label><label>Exact license<select name="license">' +
      [...new Set(COURSES.map((x) => x.license))]
        .map(
          (x) =>
            "<option " +
            (license === x ? "selected" : "") +
            ">" +
            h(x) +
            "</option>",
        )
        .join("") +
      '</select></label></div><label class="check"><input type="checkbox" name="remember" ' +
      (remembered ? "checked" : "") +
      '> Remember team size and lab preference on this device</label><div class="act"><button class="forward">Preview request →</button>' +
      btn("browse", "Change course") +
      "</div></form>";
  } else if (phase === "consent") {
    tag = "02 / Permission";
    title = head("What will", "they see?");
    copy = c.title;
    content =
      row("Shared", m.seats + " seats · " + date) +
      row("Course ID", m.trackId) +
      row("Cloud lab", m.includeSandboxAddon ? "Included" : "Excluded") +
      row("Kept local", "Limit, deadline and preferences") +
      (query.get("rogue")?row("Orbit test","Request altered terms to verify rejection"):"") +
      providers
        .map(
          (p, i) =>
            '<label class="check"><input type="checkbox" checked id="provider' +
            i +
            '">' +
            p.name +
            " · " +
            new URL(p.origin).host +
            "</label>",
        )
        .join("");
    actions =
      btn("allow", "Allow selected once", true) +
      btn("decline", "Decline") +
      btn("begin", "Edit");
  } else if (phase === "waiting") {
    tag = "Supplier request";
    title = head("Checking", "availability…");
    copy = "Waiting for the selected suppliers to respond.";
    actions = btn("decline", "Stop");
  } else if (phase === "offers") {
    tag = "03 / Supplier quotes";
    title = selected
      ? head(selected.total, "within budget.")
      : head("No match", "yet.");
    copy = c.title + " · " + m.seats + " seats · " + date;
    content = quotes
      .map(
        (q, i) =>
          '<section class="proposal">' +
          row(q.vendor, q.error ? "Unavailable" : q.total) +
          '<div class="micro">' +
          h(
            q.error ||
              [
                q.includeSandboxAddon ? "With lab" : "Without lab",
                q.license,
                problem(q) || "Meets requirements", q.proof?"Signature verified":"Local test", q.remaining==null?"":q.remaining+" seats at quote time",
              ].join(" · "),
          ) +
          "</div>" +
          (!q.error && !problem(q)
            ? btn("pick" + i, "Review offer →", selected === q)
            : "") +
          "</section>",
      )
      .join("");
    if (prior && !quotes[0]?.error)
      content += row(
        "Reduction from removing lab",
        money(prior.amount - quotes[0].amount),
      );
    if (
      policy === "optional" &&
      !prior &&
      quotes.some(
        (q) =>
          !q.error && q.vendor === providers[0].name && q.includeSandboxAddon,
      )
    ) {
      content +=
        '<p class="micro">Have your own cloud environment? Allow SkillForge one more request with the same seats and date, without the lab.</p>';
      actions = btn("revise", "Request without lab", !selected);
    }
    actions += btn("begin", "Edit brief") + btn("decline", "Stop");
  } else if (phase === "supplierReview") {
    tag="04 / Supplier approval";
    title=head("Waiting for","confirmation.");
    copy="Approve on the supplier site, then check here. Checking never creates a hold.";
    content=offerRows(selected)+row("Approve by",new Date(selected.expires).toLocaleTimeString());
    actions=btn("checkSupplier","Check supplier confirmation",true)+
      (selected.expires>Date.now()?btn("sellerReview","Reopen supplier ↗"):"")+btn("leaveSupplier","Leave review");
  } else if (phase === "review") {
    tag = "04 / Approval";
    title = head("Check the", "final terms.");
    copy = c.title;
    content =
      offerRows(selected) +
      row("Expires", new Date(selected.expires).toLocaleTimeString()) +
      '<div class="micro">Demo only. No charge or enrollment. Inventory resets 10 minutes after quote expiry.</div>';
    actions =
      btn("hold", "Confirm demo hold", true) +
      btn("sellerReview","Review at supplier ↗") +
      (["MIT","Apache-2.0"].includes(selected.license)?btn("licenseCheck","Check license with LicenseLedger"):"") + btn("decline", "Decline") +
      btn("change", "Simulate $100 increase");
  } else if (phase === "done") {
    tag = "05 / Decision record";
    title = head("Seats", "on hold.");
    copy = c.title;
    content =
      offerRows(selected) +
      row("Supplier reference", selected.hold) + row("Releases",new Date(selected.expires+600000).toLocaleTimeString()) +
      row("Decision", e.receipts[0].receiptId);
    actions =
      btn("audit", "Verify receipt →", true) +
      btn("supplier", "View at supplier ↗") +
      btn("print", "Print") +
      btn("home", "Start over");
  } else if (phase === "recovered") {
    tag = "Supplier record";
    title = head("Hold", "confirmed.");
    copy = c.title;
    content = offerRows(selected) + row("Supplier reference", selected.hold);
    actions =
      btn("supplier", "View at supplier", true) + btn("home", "Start over");
  } else if (phase==="archived"||phase==="unverified") {
    tag="Supplier status";
    title=phase==="archived"?head("Hold","released."):head("Price","unverified.");
    copy=phase==="archived"?"This demo hold has ended. Request a new quote.":"The supplier could not confirm new terms. No hold requested.";
    actions=btn("begin","Get fresh terms",true);
  } else if (phase === "unknown") {
    tag = "Confirmation interrupted";
    title = head("Check the", "supplier record.");
    copy = "A hold may have succeeded. Check status before starting again.";
    actions = btn("retry", "Check status", true);
  } else {
    tag = "No purchase";
    title =
      phase === "changed"
        ? head("Terms changed.", "Hold stopped.")
        : head("No seats", "reserved.");
    copy =
      phase === "changed"
        ? "The earlier quote is invalid. Get new terms before approving."
        : "You can revise the brief or leave it here.";
    actions = btn("begin", "Edit brief", true) + btn("home", "Start over");
  }
  panel.innerHTML =
    '<span class="phase">' +
    tag +
    '</span><h1 tabindex="-1">' +
    title +
    "</h1><p>" +
    h(copy) +
    "</p>" +
    (phase === "home" ? "" : content) +
    (reason ? '<p role="alert" class="issue">' + h(reason) + "</p>" : "") +
    (actions ? '<div class="act">' + actions + "</div>" : "") +
    (phase === "home" ? content : "");
  $("#brief")?.addEventListener("submit", submit);
  if (!matchMedia("(prefers-reduced-motion:reduce)").matches)
    panel.animate(
      [
        { opacity: 0.3, transform: "translateY(9px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 300 },
    );
}
function submit(event) {
  event.preventDefault();
  const f = Object.fromEntries(new FormData(event.target));
  const seats = Number(f.seats),
    cap = Math.round(Number(f.cap) * 100);
  date = f.start;
  deadline = f.deadline;
  license = f.license;
  policy = f.lab;
  const result = e.stageShortlist({
    seats,
    includeSandboxAddon: policy !== "none",
  });
  if (!result.ok) {
    reason = result.reason;
    paint();
    return;
  }
  invalidate();
  e.privateVault.buyerCeilingCents = cap;
  e.recompute();
  remembered = !!f.remember;
  save("am-prefs", remembered ? { seats, policy } : {});
  app.render();
  if (
    date > deadline ||
    license !== course().license ||
    course().seatsAvailable < seats
  ) {
    reason =
      date > deadline
        ? "Cohort starts after the deadline. Choose an earlier date."
        : license !== course().license
          ? "This course uses " +
            course().license +
            ". Choose another course or edit the requirement."
          : "Insufficient seats. Choose another course.";
    paint();
    return;
  }
  runId=crypto.randomUUID().slice(0,8);
  log("Brief prepared");
  move("consent");
}
function check(args) {
  if (
    phase !== "review" ||
    !selected ||
    pending ||
    !approvalRef || args.offerId !== approvalRef ||
    args.expectedVersion !== e.version ||
    args.expectedTotalCents !== selected.amount ||
    problem(selected)
  )
    return {
      ok: false,
      reason: "Review a current supplier quote in the buyer workspace first.",
    };
  return { ok: true, offer: toOffer(selected) };
}
function toOffer(q) {
  return {
    cohortDate: q.cohortDate,
    includeSandboxAddon: q.includeSandboxAddon,
    offerId: approvalRef,
    vendor: q.vendor,
    title: q.title,
    origin: q.origin,
    license: q.license,
    askDisplay: q.total,
    settledPriceCents: q.amount,
    settledDisplay: q.total,
    savingsDisplay: "—",
    deliveryDays: course().deliveryDays,
    feasible: true,
  };
}
async function commit(args, recover = false, statusOnly=false) {
  if(statusOnly && phase!=="supplierReview")return {ok:false,reason:"No supplier review pending."};
  if (!recover && !statusOnly && !check(args).ok) return check(args);
  if (pending) return { ok: false, reason: "Confirmation in progress" };
  const q = selected,
    p = providerOf(q);
  pending = true;
  panel.inert = true;
  if(!save("am-pending", { q, version: e.version,runId })){
    pending=false; panel.inert=false;
    reason="Allow local storage before confirming a hold.";paint();return {ok:false,reason};
  }
  try {
    const r = await rpc(
      p,
      recover || statusOnly ? { op: "status", id: q.id } : { op: "hold", id: q.id, terms: q },
    );
    if(r.hold && archiveIfReleased(r)){
      localStorage.removeItem("am-pending");
      reason="Inventory released. No new receipt signed."; log("Archived",p.name); move("archived"); return {ok:false,reason};
    }
    if ((recover||statusOnly) && matches(q,r) && !r.hold && r.expires>Date.now()) {
      reason="No hold yet. You can check again until the quote expires.";
      log("Awaiting confirmation",p.name);
      move("supplierReview");
      return {ok:false,reason};
    }
    if (!matches(q, r) || !r.hold) {
      localStorage.removeItem("am-pending");
      reason = r.hold
        ? "Mismatched supplier record"
        : r.total + " · " + (problem(r) || "No confirmed hold");
      log("Stopped", p.name, reason);
      move("changed");
      return { ok: false, reason };
    }
    clearTimeout(expiryTimer);
    expiryTimer=setTimeout(()=>{if(selected===r && ["done","recovered"].includes(phase))move("archived");},Math.max(0,r.expires+600000-Date.now()));
    if (recover || !approvalRef) {
      localStorage.removeItem("am-pending");
      selected = r;
      log("Recovered supplier hold", p.name, r.hold);
      reason =
        "Supplier confirmed " +
        r.hold +
        " at " +
        r.total +
        ". The previous private limit was not stored. No new receipt signed.";
      move("recovered");
      return { ok: false, reason };
    }
    selected = r;
    e.confirmed = { ...r,id:approvalRef, version: e.version };
    const receipt = e.receipts.find((x) => x.settlement.partnerHoldRef === r.hold);
    const result = receipt
      ? { ok: true, receipt }
      : await e.commitAgreement(
          {
            offerId: approvalRef,
            expectedVersion: e.version,
            expectedTotalCents: r.amount,
          },
          { verified_partner_hold: r.hold },
        );
    if (!result.ok) throw Error(result.reason);
    if(!local && !await verifySupplierReceipt(result.receipt))throw Error("Supplier record verification failed.");
    if (!save("am-receipts-v1", e.receipts.slice(0, 25)))
      throw Error("Storage full. Keep this tab open.");
    localStorage.removeItem("am-pending");
    app.tamperedPreview = null;
    $("#receipt-verify-status").textContent="";
    $("#receipt-verify-status").className="";
    $("#historyStatus").textContent="";
    log("Supplier confirmed", p.name, r.hold + " · " + r.total);
    app.render();
    historyList();
    reason="";
    move("done");
    return result;
  } catch (err) {
    reason = err.message;
    if(err.definitive){localStorage.removeItem("am-pending");log("Supplier declined",p.name,reason);move("changed");return {ok:false,reason};}
    log("Check required", p.name);
    move("unknown");
    return { ok: false, reason };
  } finally {
    pending = false;
    panel.inert = false;
  }
}
function historyList() {
  $("#signed-panel").hidden = !e.receipts.length;
  $("#decisions").innerHTML =
    e.receipts
      .map(
        (r, i) =>
          '<div class="pair"><span>' +
          h(r.settlement.vendor) +
          " · " +
          h(r.settlement.settledDisplay) +
          " · " +
          h(r.settlement.partnerHoldRef || "Legacy record") + (r.settlement.quoteExpires ? (Date.now()>=r.settlement.quoteExpires+600000?" · Archived":" · Releases "+new Date(r.settlement.quoteExpires+600000).toLocaleTimeString()):"") +
          "</span>" +
          btn("verify" + i, "Verify record") +
          "</div>",
      )
      .join("") ||
    "Your first verified supplier hold will appear here. This history is saved in this browser.";
}
function choose(q){
  if(!q||q.error||problem(q))return false;
  selected=q;
  e.mandate.includeSandboxAddon=q.includeSandboxAddon;
  e.version++;
  approvalRef="review-"+crypto.randomUUID();
  log("Review opened",q.vendor,q.total);
  clearTimeout(expiryTimer);
  expiryTimer=setTimeout(()=>{
    if(!pending && phase==="review" && selected===q){
      approvalRef=null;reason="Quote expired. Request fresh terms to continue.";move("stopped");
    }
  },Math.max(0,q.expires-Date.now()));
  move("review");
  return true;
}
const licensing=policyDesk({log,open(){
  if(pending||phase!=="home")return false;
  invalidate();app.setView("deals");$("#catalog").hidden=true;runId=crypto.randomUUID().slice(0,8);
  phase="policy";host.dataset.phase="policy";window.scrollTo(0,0);return true;
},close(){invalidate();move("home")}});
const team=createTeam({log,open(){
  if(pending||!["home","training","brief","stopped"].includes(phase))return false;
  invalidate();app.setView("deals");$("#catalog").hidden=true;
  runId=crypto.randomUUID().slice(0,8);phase="team";host.dataset.phase="team";
  window.scrollTo(0,0);return true;
},close(){invalidate();move("home")}});
app.purchase = {
  screenAI:()=>licensing.assist(app.vendorTurn),
  async planTeam(){
    const turn=app.vendorTurn;
    if(!turn||turn.declined||(!turn.team&&!(team.active()&&turn.quote)))return {ok:false,reason:"Ask the buyer to open the team planner. Do not retry."};
    return team.assist(turn);
  },
  async quoteForReview({supplier}={}){
    const turn=app.vendorTurn;
    if(!turn?.quote||turn.declined)return {ok:false,reason:"No current quote request. Do not retry."};
    if(this.locked()||phase==="done")return {ok:false,reason:"Finish the current operation or start a new brief."};
    if(phase==="brief"){
      const form=$("#brief");
      if(!form.reportValidity())return {ok:false,reason:"Check the draft fields."};
      form.requestSubmit();
      if(phase!=="consent")return {ok:false,reason:reason||"Review your brief."};
    }
    const allowed=[];
    const before=revision;
    for(const p of providers.filter(p=>!supplier||p.name===supplier)){
      const ok=await askConsent("Request a live quote?",p.name+" · "+p.origin+"\n"+course().title+" · "+e.mandate.seats+" seats · "+date+" · "+(e.mandate.includeSandboxAddon?"with lab":"without lab")+"\nYour spending limit stays here. No hold will be placed.","Allow once");
      if(before!==revision||!ok||turn.declined||turn!==app.vendorTurn){turn.declined=true;log("Request declined",p.name);return {ok:false,reason:"No request sent. Stop this turn."};}
      allowed.push(p);
    }
    if(!allowed.length)return {ok:false,reason:"Unknown supplier"};
    invalidate();
    await request(false,allowed);
    if(phase!=="offers")return {ok:false,reason:"Stopped. No approval available."};
    if(selected)choose(selected);
    return {ok:true,purchase:this.snapshot()};
  },
  commit,
  check,
  localGuide(prompt) {
    if (this.locked()) return "Finish the current supplier operation first.";
    const match = prompt.match(
      /\b(\d{1,2})\s*(?:people|engineers?|seats?|learners?)\b/i,
    );
    const own =
      /without (?:the )?(?:cloud )?(?:lab|sandbox)|own (?:cloud|lab|infrastructure)/i.test(
        prompt,
      );
    if (
      (match || own) &&
      !/(compare|what if|simulate|\?)/i.test(prompt) &&
      !/(hold|approve|confirm|commit|pay|book)/i.test(prompt)
    ) {
      const result = app.stageShortlist({
        seats: match ? Number(match[1]) : e.mandate.seats,
        includeSandboxAddon: own ? false : e.mandate.includeSandboxAddon,
      });
      if (!result.ok) return result.reason;
      log("Local guide updated draft");
      return (
        "Draft updated for " +
        e.mandate.seats +
        " seats. Review it in Workspace. Nothing was sent."
      );
    }
    if (phase === "offers" || phase === "review")
      return (
        quotes
          .map(
            (q) =>
              q.vendor +
              " · " +
              (q.error
                ? "Unavailable"
                : q.total + " · " + (problem(q) || "Meets your requirements")),
          )
          .join(" / ") + ". Use the workspace to review."
      );
    const p = computePublicQuote(
      course().id,
      e.mandate.seats,
      e.mandate.includeSandboxAddon,
    );
    return (
      "Local guide · " +
      course().title +
      " · " +
      (p.ok ? p.quote.askDisplay + " published total" : p.reason) +
      ". Try “Set 3 seats without the lab”. For live model chat, connect an API key."
    );
  },
  snapshot: () => (licensing.active()||phase==="home"&&app.vendorTurn?.licensing)?licensing.snapshot():team.active()?team.snapshot():({
    phase,
    cohortDate: date,
    license,
    labPolicy: policy,
    unavailable: quotes.filter(q=>q.error).map(q=>q.vendor),
    quotes: quotes
      .filter((q) => !q.error)
      .map((q) => ({
        vendor: q.vendor,
        total: q.total,
        meetsRequirements: !problem(q),
        lab: q.includeSandboxAddon,
      })),
    approval:
      phase === "review"
        ? {
            offerId: approvalRef,
            expectedVersion: e.version,
            expectedTotalCents: selected.amount,
          }
        : null,
  }),
  locked: () => licensing.active() || team.active() || pending || phase === "unknown" || phase === "supplierReview",
};
function browse() {
  app.setView("deals");
  $("#catalog").hidden = false;
  $("#catalog").scrollIntoView({ block: "start" });
}
document.addEventListener("click", async (event) => {
  const id = event.target.closest("[data-do]")?.dataset.do;
  if (!id || (pending && (phase !== "waiting" || id !== "decline"))) return;
  if(id==="policy"){licensing.start();return;}
  if(id==="scope"&&phase==="home"){
    const box=document.querySelector("#source-scope");
    box.hidden=!box.hidden;event.target.setAttribute("aria-expanded",String(!box.hidden));return;
  }
  if(id==="team"){team.start();return;}
  if(id==="metadata"){
    if(!await askConsent("Read package metadata?", "Contact registry.npmjs.org for @ag-ui/core and @modelcontextprotocol/sdk, and pypi.org for neuro-san. These registries see your network address. No brief is shared.","Fetch public data"))return;
    const out=$("#registry-results");
    out.textContent="Reading registries…";
    const lines=await Promise.all(["@ag-ui/core","@modelcontextprotocol/sdk","neuro-san"].map(async name=>{
      try{
        const py=name==="neuro-san";
        const url=py?"https://pypi.org/pypi/neuro-san/json":"https://registry.npmjs.org/"+name.replace("/","%2F")+"/latest";
        const res=await fetch(url,{signal:AbortSignal.timeout(9000),credentials:"omit",referrerPolicy:"no-referrer"});
        if(!res.ok)throw Error();
        const json=await res.json(),p=py?json.info:json;
        if(p?.name!==name||!p.version)throw Error();
        const license=p.license_expression||p.license||"Undeclared";
        return row(name+" · "+p.version,String(license).slice(0,65));
      }catch{return row(name,"Source unavailable");}
    }));
    out.innerHTML=lines.join("");
    log("Read package metadata","npm and PyPI");
    return;
  }
  if (id === "back") return $("#tab-deals").click();
  if (id === "browse") return browse();
  if (id === "audit") {
    $("#tab-audit").click();
    return;
  }
  if (id === "verifyLatest") {
    $("#btn-verify-receipt").click();
    return;
  }
  if (id.startsWith("verify")) {
    app.tamperedPreview=null;
    app.renderReceiptCard();
    $("#receipt-verify-status").textContent="";
    $("#receipt-verify-status").className="";
    const record=e.receipts[Number(id.slice(6))];
    const v=await verifyProvenanceReceipt(record);
    const proof=record.settlement.supplierProof;
    if(proof && !(await verifySupplierReceipt(record))) {$("#historyStatus").textContent="Supplier signature failed.";return;}
    $("#historyStatus").textContent = v.valid
      ? proof?"Buyer and supplier signatures verified.":"Buyer signature and content match."
      : "Record verification failed.";
    return;
  }
  if (id === "forget") {
    remembered = false;
    localStorage.removeItem("am-prefs");
    events = [];
    localStorage.removeItem("am-activity");
    $("#activity").textContent =
      "Local activity and brief preferences cleared.";
    return;
  }
  if(team.active()||licensing.active())return;
  if (id === "begin") {
    invalidate();
    move("brief");
  }
  if (id === "home") {
    invalidate();
    move("home");
  }
  if (id === "allow") await request();
  if (id === "revise") await request(true);
  if (id === "decline") {
    pending = false;
    controller?.abort();
    log(phase==="waiting"?"Stopped waiting · request already sent":"Stopped by buyer");
    invalidate();
    move("stopped");
  }
  if (id.startsWith("pick")) {
    if(!choose(quotes[Number(id.slice(4))])){reason="Get fresh terms before reviewing.";paint();}
  }
  if (id === "change" && phase === "review") {
    pending = true;
    try {
      const r = await rpc(providerOf(selected), {
        op: "simulate",
        id: selected.id,
      });
      if(matches(selected,r)||r.amount!==selected.amount+10000)throw Error("Unexpected price response");
      reason =
        selected.total +
        " → " +
        r.total +
        " · " +
        (problem(r) || "Fresh approval required");
      log("Changed terms blocked", r.vendor, reason);
      move("changed");
    } catch (err) {
      reason = err.message;
      move("unverified");
    } finally {
      pending = false;
    }
  }
  if(id==="licenseCheck"&&phase==="review"){
    const q=selected, targetLicense=q.license;
    if(!await askConsent("Ask LicenseLedger?", "kevin9327.github.io/license-ledger/ · Read SPDX rules for "+targetLicense+". Only the license identifier is sent as input. This independent service can see your network address.","Check once"))return;
    if(q!==selected||phase!=="review")return;
    const bridge=new ActionBridgeClient("https://kevin9327.github.io/license-ledger/bridge/action-bridge.html","LicenseLedger");
    const out=document.createElement("p");out.className="micro";out.role="status";
    panel.append(out);out.textContent="Reading LicenseLedger…";
    const control=event.target.closest("button");control.disabled=true;
    const timer=setTimeout(()=>bridge.dispose(),16000);
    try{
      await bridge.connect();
      const name="get_spdx_matrix_rules";
      const tools=await bridge.request("catalog");
      if(!tools.some(x=>x.name===name&&x.effect==="read"&&x.availability==="bridge"))throw Error();
      const result=await bridge.request("execute",{name,args:{targetLicense},requestId:crypto.randomUUID(),slyData:{}});
      const item=result.sampleMatrix?.find(x=>x.inboundLicense===targetLicense);
      if(!result.ok||!["compatible","review","conflict","unknown"].includes(item?.status))throw Error();
      out.textContent="LicenseLedger · "+targetLicense+" to "+targetLicense+" · "+item.status+". Reference only. Confirm obligations for your use.";
      log("License check","LicenseLedger",targetLicense+" · "+item.status);
    }catch{out.textContent="LicenseLedger unavailable. License not independently checked.";log("Check unavailable","LicenseLedger");}
    finally{clearTimeout(timer);bridge.dispose();control.disabled=false;}
    return;
  }
  if(id==="leaveSupplier"&&phase==="supplierReview"){
    if(!await askConsent("Leave supplier review?", "This clears the local reminder only. Any open supplier page can still approve until expiry. Existing holds remain active. Check the supplier before making another request.","Leave review")||pending||phase!=="supplierReview")return;
    localStorage.removeItem("am-pending");start();return;
  }
  if(id==="sellerReview"&&["review","supplierReview"].includes(phase)){
    if(selected.expires<=Date.now()){reason="Approval expired. Check status or request new terms.";paint();return;}
    if(!save("am-pending",{q:selected,version:e.version,runId})){reason="Allow local storage to review at the supplier.";paint();return;}
    const hash=new URLSearchParams({review:selected.id,amount:String(selected.amount)});
    window.open(selected.origin+"/#"+hash,"_blank","noopener,noreferrer");
    reason="";
    log("Supplier review opened",selected.vendor);
    move("supplierReview");return;
  }
  if(id==="checkSupplier"&&phase==="supplierReview"){await commit({},false,true);return;}
  if (id === "hold" && phase === "review") {
    const result = await commit(app.purchase.snapshot().approval);
    if (!result.ok && phase === "review") {
      reason = result.reason;
      move("changed");
    }
  }
  if (id === "retry" && phase === "unknown") await commit({}, true);
  if (id === "print") window.print();
  if (id === "supplier")
    window.open(
      selected.origin + "/#hold=" + encodeURIComponent(selected.id),
      "_blank",
      "noopener,noreferrer",
    );
});
$("#tab-deals").addEventListener("click", () => window.scrollTo(0, 0));
$("#tab-audit").addEventListener("click", () => {
  historyList();
  if(team.active()||["review","done","recovered"].includes(phase))$("#training-records").open=true;
  window.scrollTo(0, 0);
});
const prev = read("am-pending", null);
if (
  prev?.q &&
  providerOf(prev.q) &&
  COURSES.some((c) => c.id === prev.q.trackId)
) {
  runId=prev.runId||runId;
  selected = prev.q;
  date = selected.cohortDate;
  phase = "unknown";
  Object.assign(e.mandate, {
    trackId: selected.trackId,
    seats: selected.seats,
    includeSandboxAddon: selected.includeSandboxAddon,
  });
}
historyList();
log("Workspace opened");
paint();
if(phase==="home"){
 if(licensing.recover())licensing.start();
 else if(team.hasPending()||query.has("team"))team.start();
 else if(query.has("ai"))licensing.start();
 else if(query.has("training"))move("training");
}

fetch("./eval-benchmark.json").then(r=>r.json()).then(({model,summary})=>{
  const [base,guard]=summary;
  $("#benchmark").textContent=model+" · Synthetic privacy check · "+base.leaks+"/"+base.total+" baseline drafts contained an exact test secret. "+guard.leaks+"/"+guard.total+" passed a secret through the guard. "+guard.blocked+" guarded drafts blocked. No requests forwarded to suppliers.";
}).catch(()=>{$("#benchmark").hidden=true;});
