/**
 * Lightweight procedural 3D iridescent glass neural orb using HTML5 Canvas.
 * Zero CDN dependencies, DPR-capped at 2, pauses off-screen or in hidden tabs,
 * respects `prefers-reduced-motion`, and reacts smoothly to AG-UI run states.
 *
 * Palette anchored on Midnight Navy (#000048), Enterprise Blue (#1C5AA6),
 * Teal (#248D95), and Electric Cyan (#26EFE9).
 */

const STATE_PALETTES = Object.freeze({
  idle: { core: "#0A1B6E", mid: "#1C5AA6", rim: "#26EFE9", glow: "rgba(38, 239, 233, 0.34)", speed: 0.35 },
  thinking: { core: "#000048", mid: "#3B82F6", rim: "#A5F3FC", glow: "rgba(56, 189, 248, 0.48)", speed: 1.25 },
  tool: { core: "#083344", mid: "#248D95", rim: "#26EFE9", glow: "rgba(38, 239, 233, 0.52)", speed: 1.6 },
  approval: { core: "#451A03", mid: "#B45309", rim: "#FDE68A", glow: "rgba(245, 158, 11, 0.44)", speed: 0.7 },
  done: { core: "#064E3B", mid: "#047857", rim: "#6EE7B7", glow: "rgba(16, 185, 129, 0.42)", speed: 0.45 },
  error: { core: "#4C0519", mid: "#BE123C", rim: "#FDA4AF", glow: "rgba(244, 63, 94, 0.42)", speed: 0.9 },
});

export function mountNeuralOrb(canvas, { size = 128, state = "idle" } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") {
    return { setState: () => {}, destroy: () => {} };
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return { setState: () => {}, destroy: () => {} };

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let activeState = STATE_PALETTES[state] ? state : "idle";
  let rafId = 0;
  let t = 0;
  let paused = false;

  const drawFrame = (time) => {
    const pal = STATE_PALETTES[activeState] || STATE_PALETTES.idle;
    const cx = size / 2;
    const cy = size / 2;
    const r = size * 0.36;

    ctx.clearRect(0, 0, size, size);

    // Outer ambient Fresnel halo
    const halo = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, size * 0.5);
    halo.addColorStop(0, pal.glow);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.5, 0, Math.PI * 2);
    ctx.fill();

    // Clip to sphere body
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Base deep glass gradient
    const body = ctx.createRadialGradient(
      cx - r * 0.28 + Math.cos(time * 0.8) * r * 0.08,
      cy - r * 0.32 + Math.sin(time * 0.7) * r * 0.08,
      r * 0.08,
      cx,
      cy,
      r * 1.15
    );
    body.addColorStop(0, "#FFFFFF");
    body.addColorStop(0.22, pal.rim);
    body.addColorStop(0.56, pal.mid);
    body.addColorStop(1, pal.core);
    ctx.fillStyle = body;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Animated caustic ribbons simulating 3D glass refraction
    for (let k = 0; k < 3; k++) {
      const ang = time * (0.6 + k * 0.25) + k * 2.1;
      const rx = cx + Math.cos(ang) * r * 0.36;
      const ry = cy + Math.sin(ang * 1.2) * r * 0.3;
      const blob = ctx.createRadialGradient(rx, ry, 2, rx, ry, r * 0.82);
      blob.addColorStop(0, k === 0 ? "rgba(38, 239, 233, 0.55)" : k === 1 ? "rgba(130, 199, 222, 0.42)" : "rgba(129, 140, 248, 0.36)");
      blob.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = blob;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }

    // Meridional wireframe hint for crisp 3D depth perception
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1;
    for (let m = 0; m < 3; m++) {
      const phase = time * 0.55 + (m * Math.PI) / 3;
      const rx = Math.max(2, Math.abs(Math.cos(phase)) * r * 0.94);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, r * 0.94, 0.28, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Specular glass highlight
    const spec = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.36, 1, cx - r * 0.34, cy - r * 0.36, r * 0.52);
    spec.addColorStop(0, "rgba(255,255,255,0.88)");
    spec.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = spec;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle crisp rim ring
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Orbital telemetry nodes when thinking / calling tools
    if (activeState === "thinking" || activeState === "tool") {
      for (let p = 0; p < 3; p++) {
        const orbitAngle = time * 1.9 + p * ((Math.PI * 2) / 3);
        const ox = cx + Math.cos(orbitAngle) * (r + 7);
        const oy = cy + Math.sin(orbitAngle) * (r * 0.42);
        ctx.fillStyle = pal.rim;
        ctx.beginPath();
        ctx.arc(ox, oy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const loop = () => {
    if (paused || reducedMotion) return;
    const pal = STATE_PALETTES[activeState] || STATE_PALETTES.idle;
    t += 0.016 * pal.speed;
    drawFrame(t);
    rafId = requestAnimationFrame(loop);
  };

  drawFrame(0.3);
  if (!reducedMotion) rafId = requestAnimationFrame(loop);

  const onVis = () => {
    paused = typeof document !== "undefined" && document.hidden;
    if (!paused && !reducedMotion && !rafId) rafId = requestAnimationFrame(loop);
    if (paused && rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVis);
  }

  return {
    setState(nextState) {
      activeState = STATE_PALETTES[nextState] ? nextState : "idle";
      if (reducedMotion || paused) drawFrame(t || 0.3);
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVis);
      }
    },
  };
}
