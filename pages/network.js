// The links own the geometry. Draw the decorative layer once at 2x resolution.
const canvas = document.querySelector(".network canvas");
const ctx = canvas.getContext("2d");
// Use inline custom properties so drawing never depends on stylesheet timing.
const hubs = [...document.querySelectorAll(".network a")].map((link) => ({
  x: ((parseFloat(link.style.left) / 100) * canvas.width) / 2,
  y: ((parseFloat(link.style.top) / 100) * canvas.height) / 2,
  color: link.style.getPropertyValue("--node").trim(),
}));

let seed = 23;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function line(a, b, color, width) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function cluster(hub) {
  const { x, y, color } = hub;
  const light = ctx.createRadialGradient(x, y, 0, x, y, 138);
  light.addColorStop(0, color + "28");
  light.addColorStop(1, color + "00");
  ctx.fillStyle = light;
  ctx.fillRect(x - 138, y - 138, 276, 276);
  return Array.from({ length: 42 }, (_, i) => {
    const angle = random() * 2 * Math.PI;
    const r = 26 + random() * 91;
    const p = {
      x: x + r * Math.cos(angle),
      y: y + r * Math.sin(angle) * 0.8,
      color,
      size: 1 + 4 * random() ** 3,
    };
    if (i % 4 === 0) line(p, hub, color + "70", 0.8);
    return p;
  });
}
if (ctx) {
  ctx.scale(2, 2);
  const points = hubs.flatMap(cluster);
  for (const hub of hubs.slice(1)) line(hub, hubs[0], hub.color + "cc", 1.3);
  points.forEach((p, i) => {
    for (let j = 0; j < i; j++) {
      const q = points[j];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < 70) line(p, q, p.color + (d < 47 ? "63" : "38"), 0.8);
    }
  });
  for (const { x, y, size, color } of points) {
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = size > 3 ? 12 : 0;
    ctx.fill();
  }
}
