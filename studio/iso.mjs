import { library } from "./library.mjs";
// Orthographic, CPU-only preview. Coordinates are metres from the floor.
export function iso(canvas, items, explode = false, selected = null) {
  const c = canvas.getContext("2d"),
    W = canvas.width,
    H = canvas.height;
  c.clearRect(0, 0, W, H);
  const boxes = [];
  for (const i of items) {
    const { shape } = library[i.key] || {},
      tint = i.color || "#629586";
    function box(x, y, z, w, h, d, color = tint) {
      const r = i.rotated,
        k = explode ? 1.65 : 1;
      boxes.push({
        x: i.x * k + (r ? z : x) * i.w,
        z: i.z * k + (r ? -x : z) * i.d,
        y: ((i.lift || 0) + i.h / 2) * k + (y - 0.5) * i.h,
        w: (r ? d : w) * i.w,
        d: (r ? w : d) * i.d,
        h: h * i.h,
        color,
        active: i === selected,
      });
    }
    const wood = "#c49a70";
    if (["table", "seat"].includes(shape)) {
      const level = shape === "table" ? 0.94 : 0.5;
      box(0, level, 0, 1, 0.12, 1, i.color || wood);
      for (const x of [-0.42, 0.42])
        for (const z of [-0.42, 0.42])
          box(x, level / 2, z, 0.08, level, 0.08, "#5e564c");
      if (shape === "seat") box(0, 0.74, -0.44, 1, 0.52, 0.12);
    } else if (["bed", "sofa"].includes(shape)) {
      box(0, 0.25, 0, 1, 0.5, 1);
      box(0, 0.7, -0.43, 1, 0.6, 0.14);
      if (shape === "sofa")
        for (const x of [-0.45, 0.45]) box(x, 0.6, 0, 0.1, 0.28, 1);
      else box(0, 0.58, -0.21, 0.83, 0.16, 0.24, "#e6d6bd");
    } else if (shape === "shelf" || shape === "tray") {
      for (const x of [-0.48, 0.48]) box(x, 0.5, 0, 0.04, 1, 1, wood);
      for (const y of shape === "tray" ? [0.03] : [0.03, 0.26, 0.5, 0.74, 0.97])
        box(0, y, 0, 0.92, 0.06, 1);
    } else if (
      ["cabinet", "double", "single", "drawer", "sink"].includes(shape)
    ) {
      box(0, 0.5, -0.05, 1, 1, 0.9, wood);
      const n = shape === "single" ? 1 : shape === "double" ? 2 : 3;
      for (let j = 0; j < n; j++) {
        const a = (j + 0.5) / n;
        if (shape === "drawer") box(0, a, 0.46, 1, 0.95 / n, 0.08);
        else box(a - 0.5, 0.5, 0.46, 0.96 / n, 0.96, 0.08);
      }
    } else
      box(0, 0.5, 0, 1, 1, 1, i.color || (shape === "panel" ? wood : tint));
  }
  const project = (x, y, z) => [x * 0.86 - z * 0.5, x * 0.27 + z * 0.46 - y];
  if (!boxes.length)
    boxes.push({ x: 0, z: 0, y: 0, w: 3, d: 3, h: 0.015, color: "#cddcd5" });
  const points = [];
  for (const b of boxes) {
    b.points = Array.from({ length: 8 }, (_, n) =>
      project(
        b.x + (n & 1 ? 0.5 : -0.5) * b.w,
        b.y + (n & 2 ? 0.5 : -0.5) * b.h,
        b.z + (n & 4 ? 0.5 : -0.5) * b.d,
      ),
    );
    points.push(...b.points);
  }
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]),
    x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y,
    k = 0.88 * Math.min(W / w, H / h);
  const depth = (b) => b.x * 0.5 + b.z * 0.86 + b.y * 0.53;
  for (const b of boxes.sort((a, b) => depth(a) - depth(b))) {
    for (const [face, shade] of [
      [[1, 3, 7, 5], "#0003"],
      [[4, 5, 7, 6], "#0000"],
      [[2, 3, 7, 6], "#fff4"],
    ]) {
      c.beginPath();
      for (const n of face) {
        const [u, v] = b.points[n];
        c.lineTo(W / 2 + (u - x - w / 2) * k, H / 2 + (v - y - h / 2) * k);
      }
      c.closePath();
      c.fillStyle = b.color;
      c.fill();
      c.fillStyle = shade;
      c.fill();
      c.lineWidth = b.active ? 3 : 1;
      c.strokeStyle = b.active ? "#bf661d" : "#22453888";
      c.stroke();
    }
  }
}
