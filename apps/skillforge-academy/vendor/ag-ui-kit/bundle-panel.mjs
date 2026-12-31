import {askConsent} from "./consent.mjs";
import {
  COURSES,
  computePublicQuote,
  formatUsd,
} from "../catalog-kit/index.mjs";

// A local, bounded view of catalog data. No model HTML, private fields or write permissions.
export function bundlePanel(view, { id, seats, lab, apply, buyer, check }) {
  if (!view?.container) return;
  const wrap = view.appendAssistantCard({
    title: "Team price calculator",
    html: '<div class="bundle-ui"><label>Course<select></select></label><div class="bundle-pair"><label>Seats<input type="number" min="1" max="25" required></label><label><input type="checkbox"> Cloud lab</label></div><output aria-live="polite"></output><div class="bundle-bars"></div><small>SkillForge catalog estimate · No seats held</small><button type="button" class="btn btn-primary"></button><div role="status"></div></div>',
  });
  if (!wrap) return;
  const [select, count, addon, out, bars, button, status] = [
    "select",
    "input[type=number]",
    "input[type=checkbox]",
    "output",
    ".bundle-bars",
    "button",
    "[role=status]",
  ].map((s) => wrap.querySelector(s));
  for (const c of COURSES) select.add(new Option(c.title, c.id));
  select.value = id;
  count.value = seats;
  addon.checked = lab;
  button.textContent = buyer ? "Use in my brief" : "Review course & dates";
  function value() {
    return {
      trackId: select.value,
      seats: count.valueAsNumber,
      includeSandboxAddon: addon.checked,
    };
  }
  function update() {
    const args = value(),
      result = computePublicQuote(
        args.trackId,
        args.seats,
        args.includeSandboxAddon,
      );
    bars.replaceChildren();
    status.textContent = "";
    button.disabled = !count.validity.valid || !result.ok;
    if (button.disabled) {
      out.textContent = result.reason || "Enter a whole seat count.";
      return;
    }
    out.textContent = result.quote.askDisplay + " · " + result.quote.license;
    const base = computePublicQuote(args.trackId, args.seats, false).quote;
    const full = computePublicQuote(args.trackId, args.seats, true).quote;
    for (const [label, item] of [
      ["Course", base],
      ["With lab", full],
    ]) {
      const line = document.createElement("div"),
        bar = document.createElement("i");
      line.textContent = label + " · " + formatUsd(item.askCents);
      bar.style.width = (item.askCents / full.askCents) * 100 + "%";
      line.append(bar);
      bars.append(line);
    }
  }
  wrap.addEventListener("input", update);
  update();
  button.onclick = () => {
    if (button.disabled) return;
    const result = apply(value());
    status.textContent = result?.ok
      ? buyer
        ? "Brief updated. No supplier contacted."
        : "Review the course before confirming."
      : result?.reason || "Check the selection.";
  };
  if (check) {
    const test = document.createElement("button");
    test.type = "button";
    test.className = "btn btn-secondary";
    test.textContent = "Check price with SkillForge";
    button.after(test);
    test.onclick = async () => {
      if (button.disabled) return;
      const request = value();
      if (!await askConsent("Check price with SkillForge?", select.selectedOptions[0].textContent+" · "+request.seats+" seats · "+(request.includeSandboxAddon?"with lab":"without lab")+"\nOnly these details go to SkillForge. No seats will be held.", "Share and check")) return;
      if(JSON.stringify(request)!==JSON.stringify(value())) { status.textContent="Selection changed. Check again."; return; }
      test.disabled = true;
      status.textContent = "Checking SkillForge…";
      try {
        const result = await check(request);
        status.textContent =
          JSON.stringify(request) === JSON.stringify(value())
            ? result
            : "Selection changed. Check again.";
      } catch {
        status.textContent = "Could not verify this estimate. No seats held.";
      } finally {
        test.disabled = false;
      }
    };
  }
  view._scrollBottom?.();
}

export function trackRun(steps, ev, now = Date.now()) {
  if (!/^(agent|tool)\.(started|completed|failed)$/.test(ev.type)) return;
  const label = String(ev.tool?.name || ev.source?.agent || ev.type)
    .replace(/^website_/, "")
    .replace(/_/g, " ");
  const key =
    (ev.tool ? "tool" : "agent") +
    ":" +
    (ev.tool?.callId || ev.source?.agent || ev.id);
  const prev = steps.get(key);
  if (ev.type.endsWith(".started"))
    steps.set(key, { label, status: "running", startedAt: now });
  else
    steps.set(key, {
      label: prev?.label || label,
      status: ev.type.endsWith(".failed") ? "error" : "done",
      durationMs: prev ? now - prev.startedAt : 0,
    });
}
