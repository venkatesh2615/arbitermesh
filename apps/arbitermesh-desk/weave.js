// Project a 3D trefoil bundle. Shape and illumination reflect the transaction stage.
const canvas = document.querySelector("#weave"),
  ctx = canvas.getContext("2d"),
  button = document.querySelector("#motion"),
  scene = document.querySelector("#journey");
const media = matchMedia("(prefers-reduced-motion: reduce)");
let paused = media.matches,
  t = 0,
  last = 0,
  ax = 0,
  ay = 0,
  dx = 0,
  dy = 0,
  frame,
  visible = true;
const { sin, cos, PI } = Math,
  tau = PI * 2;
function glow(x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function bead(x, y, r) {
  glow(x, y, 3 * r, "#ffd5919c");
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.57, 1, x, y, r);
  [
    "#fff",
    "#fff9c4",
    "#dc9748",
    "#562914",
    "#ad622a",
    "#ffdd82",
    "#fff",
  ].forEach((c, i) =>
    g.addColorStop([0, 0.13, 0.27, 0.64, 0.84, 0.97, 1][i], c),
  );
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  ctx.fill();
}
function draw() {
  const size = Math.min(
    1080,
    Math.ceil(canvas.clientWidth * Math.min(2, devicePixelRatio)),
  );
  if (!size) return;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  ctx.setTransform(size / 660, 0, 0, size / 660, size / 2, size / 2);
  ctx.clearRect(-330, -330, 660, 660);
  const phase = scene.dataset.phase,
    warning = phase === "changed" || phase === "stopped";
  const palette = warning
    ? ["#fe6e59", "#ffcb73", "#ff9366"]
    : phase === "done"
      ? ["#8cffd0", "#7ddcff", "#e9ffee"]
      : ["#62ecff", "#828aff", "#ffa7ee", "#ffe1a0"];
  const a = 0.12 * sin(t * 0.52) + ax,
    b = 0.15 * cos(t * 0.65) + ay,
    sz = sin(a),
    cz = cos(a),
    sx = sin(b),
    cx = cos(b);
  const project = (x, y, z) => {
    let X = x * cz - z * sz,
      Z = z * cz + x * sz,
      Y = y * cx - Z * sx,
      D = y * sx + Z * cx,
      f = 950 / (950 - D);
    return [X * f, Y * f, D];
  };
  const spin = 0.09 * sin(0.63 * t);
  glow(0, 0, 318, warning ? "#8f39224f" : "#2161bf5a");
  for (let i = 0; i < 3; i++) {
    let w = spin + (i * tau) / 3,
      p = project(137 * sin(w), -137 * cos(w), 9 * sin(t + i));
    bead(p[0], p[1], 25 + 2 * sin(t + i));
  }
  // Woven optical strands, with highlights travelling along the curve.
  ctx.globalCompositeOperation = "lighter";
  const count = size < 650 ? 44 : 72,
    steps = size < 650 ? 116 : 162;
  for (let i = 0; i < count; i++) {
    let phi = i * 2.39996,
      thick = Math.sqrt(i / count) * 40;
    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      let u = (tau * k) / steps,
        v = 2 * u + spin,
        theta = phi + u * 5 + t * 0.35;
      let r = 144 + 89 * cos(3 * u) + thick * cos(theta),
        z = 58 * sin(3 * u) + thick * sin(theta);
      let p = project(r * sin(v), -r * cos(v), z);
      ctx.lineTo(p[0], p[1]);
    }
    ctx.strokeStyle = palette[i % palette.length];
    ctx.globalAlpha = i % 11 === 0 ? 0.74 : 0.23;
    ctx.lineWidth = i % 11 === 0 ? 1.5 : 0.82;
    ctx.stroke();
  }
  ctx.globalAlpha = 0.8;
  for (let i = 0; i < 24; i++) {
    let u = i * 2.4 + t * (phase === "waiting" ? 0.92 : 0.17),
      v = 2 * u + spin,
      r = 144 + 89 * cos(3 * u) + 29 * cos(i * 16 + u * 5),
      p = project(r * sin(v), -r * cos(v), 58 * sin(3 * u));
    glow(p[0], p[1], i % 4 ? 7 : 26, palette[i % palette.length]);
    ctx.fillStyle = "#fff";
    ctx.fillRect(p[0], p[1], 2, 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
function animate(now) {
  if (paused || !visible || document.hidden || document.querySelector("dialog[open]") || !document.body.classList.contains("ai-collapsed")) return;
  if (now - last > 32) {
    t += Math.min(55, now - last) / 1000;
    last = now;
    ax += (dx - ax) * 0.085;
    ay += (dy - ay) * 0.085;
    draw();
  }
  frame = requestAnimationFrame(animate);
}
function refresh() {
  cancelAnimationFrame(frame);
  button.textContent = paused ? "▷ Play motion" : "Ⅱ Pause motion";
  if(visible && !document.hidden)draw();
  if (!paused && visible) frame = requestAnimationFrame(animate);
}
scene.addEventListener("pointermove", (e) => {
  if (e.pointerType === "mouse") {
    dx = (e.clientX / innerWidth - 0.5) * 0.65;
    dy = (e.clientY / innerHeight - 0.5) * 0.48;
  }
});
button.onclick = () => {
  paused = !paused;
  refresh();
};
media.onchange = () => {
  paused = media.matches;
  refresh();
};
new ResizeObserver(refresh).observe(canvas);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  refresh();
}).observe(canvas);
new MutationObserver(refresh).observe(scene, {
  attributes: true,
  attributeFilter: ["data-phase"],
});
refresh();

document.addEventListener("visibilitychange",refresh);
new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:["class"]});
new MutationObserver(refresh).observe(document.body,{subtree:true,attributes:true,attributeFilter:["open"]});
