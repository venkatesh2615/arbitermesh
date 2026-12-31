import {validResponse} from "./vendor/arbiter-kit/supplier.mjs";
// Only public course terms leave the form. Keep the quote for ambiguous retries.
async function send(body) {
  const response = await fetch(new URL("/exchange", import.meta.url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Supplier unavailable");
  const origin=new URL(import.meta.url).origin;
  if(origin.startsWith("https:") && !(await validResponse(origin,result)))throw Error("Could not verify the supplier signature. Check status before retrying.");
  return result;
}
export async function issueHold(
  { trackId, seats, includeSandboxAddon = false, cohortDate },
  amount,
  onRecord,
) {
  const terms = { trackId, seats, includeSandboxAddon, cohortDate };
  const key = "sf-pending-" + JSON.stringify(terms);
  const pending = sessionStorage.getItem(key);
  const q = pending
    ? await send({ op: "status", id: pending })
    : await send({ op: "quote", terms });
  if(q.inventoryReleased){sessionStorage.removeItem(key); throw Error("Hold archived. Request fresh terms.");}
  if (q.amount !== amount || Object.keys(terms).some((k) => terms[k] !== q[k]))
    throw Error("Terms changed. Review the course again.");
  if (!q.hold && q.expires <= Date.now()) {
    sessionStorage.removeItem(key);
    throw Error("Quote expired. Review and retry.");
  }
  sessionStorage.setItem(key, q.id);
  const r = q.hold ? q : await send({ op: "hold", id: q.id, terms: q });
  if (!r.hold || r.id !== q.id || r.amount !== amount || Object.keys(terms).some(k=>terms[k]!==r[k]))
    throw Error("Could not verify hold. Retry to check status.");
  sessionStorage.removeItem(key);
  if(r.inventoryReleased)throw Error("Hold archived. Request fresh terms.");
  onRecord?.(r);
  return r.hold;
}
