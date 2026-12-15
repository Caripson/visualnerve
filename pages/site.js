const controls = document.querySelector(".switch");
const shots = document.querySelectorAll("figure");
const names = ["Flowchart", "Simulation", "Scripting"];
shots.forEach((shot, index) => {
  const button = document.createElement("button");
  button.textContent = names[index];
  button.onclick = () => {
    shots.forEach((item, i) => {
      item.hidden = i !== index;
      controls.children[i].setAttribute("aria-pressed", String(i === index));
    });
  };
  controls.append(button);
});
controls.firstChild.click();
controls.hidden = false;

const copy = document.querySelector("#copy");
copy.hidden = !navigator.clipboard;
copy.onclick = async () => {
  const commands = document.querySelector("#setup pre");
  try {
    await navigator.clipboard.writeText(commands.textContent);
    copy.textContent = "Copied!";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(commands);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    copy.textContent = "Selected for copying";
  }
  setTimeout(() => (copy.textContent = "Copy commands"), 2200);
};

// Draw a schematic network in a fixed coordinate space with reproducible clusters.
const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
const mint = "#68f3c4",
  blue = "#6db6ff",
  orange = "#ffa363";
const hubs = [
  [302, 230, mint, "Graph model"],
  [159, 123, mint, "React Flow"],
  [437, 105, blue, "Workers"],
  [487, 286, orange, "Go bridge"],
  [218, 367, blue, "IndexedDB"],
];
function draw() {
  const scale = (canvas.clientWidth * devicePixelRatio) / 600;
  canvas.width = Math.round(600 * scale);
  canvas.height = Math.round(476 * scale);
  ctx.scale(scale, scale);
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function line([x, y], [a, b], color, width) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(a, b);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function dot([x, y, color], size) {
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = size * scale * 2;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  const points = [];
  hubs.forEach((hub, index) => {
    const [x, y, color] = hub;
    for (let i = 0; i < 42; i++) {
      const angle = random() * Math.PI * 2;
      const radius = 18 + random() * 98;
      const p = [
        x + Math.cos(angle) * radius,
        y + Math.sin(angle) * radius * 0.84,
        color,
      ];
      points.push(p);
      if (i % 3 === 0) line(p, hub, color + "70", 0.7);
    }
    if (index) line(hub, hubs[0], color, 1.4);
  });
  points.forEach((p, i) => {
    points.slice(i + 1).forEach((q) => {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < 70) line(p, q, p[2] + (d < 48 ? "63" : "39"), 0.8);
    });
    dot(p, random() ** 3 * 3.8 + 1);
  });
  hubs.forEach((hub, i) => {
    const [x, y, color, label] = hub;
    dot(hub, i ? 8 : 12);
    dot([x, y, "white"], i ? 3 : 5);
    const fontSize = canvas.clientWidth < 440 ? 20 : 14;
    ctx.font = `bold ${fontSize}px monospace`;
    ctx.textAlign = "center";
    const w = ctx.measureText(label).width + 18;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y + 15, w, fontSize + 12, 6);
    ctx.fillStyle = "#0a1416";
    ctx.fill();
    ctx.strokeStyle = color + "88";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(label, x, y + fontSize + 4);
  });
}
new ResizeObserver(draw).observe(canvas);
