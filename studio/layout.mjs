// Geometry in metres, origin at back left. Box coordinates are centre offsets.
export const catalog = {
  sofa: ["Sofa", 2.3, 0.9, 0.88],
  bed: ["Tempat tidur", 1.8, 2.1, 1],
  table: ["Meja", 1.4, 0.72, 0.75],
  wardrobe: ["Lemari", 2, 0.6, 2.4],
  counter: ["Kitchen set", 3, 0.65, 0.9],
  rack: ["Rak TV", 2.2, 0.45, 0.55],
  seat: ["Kursi", 0.55, 0.55, 0.9],
  sink: ["Vanitas", 1.2, 0.55, 0.85],
};
export function fit(key, room, zone = [0, 0, room.w, room.d], rotated = false) {
  const [name, w, d, h] = catalog[key],
    [x, z, W, D] = zone;
  const width = rotated ? d : w,
    depth = rotated ? w : d;
  const scale = Math.min(1, W / width, D / depth, room.h / h);
  return {
    key,
    name,
    rotated,
    w: width * scale,
    d: depth * scale,
    h: h * scale,
    scale,
    x: x + W / 2,
    z: z + D / 2,
  };
}
export function place(item, room, x, z, others) {
  if (item.w > room.w + 1e-7 || item.d > room.d + 1e-7) return false;
  if ((item.lift || 0) + item.h > room.h + 1e-7) return false;
  const clamp = (v, size, limit) =>
    Math.max(size / 2, Math.min(v, limit - size / 2));
  x = clamp(x, item.w, room.w);
  z = clamp(z, item.d, room.d);
  if (
    others.some(
      (o) =>
        o !== item &&
        (o.lift || 0) + o.h > (item.lift || 0) + 1e-7 &&
        (item.lift || 0) + item.h > (o.lift || 0) + 1e-7 &&
        Math.abs(x - o.x) < (item.w + o.w) / 2 - 1e-7 &&
        Math.abs(z - o.z) < (item.d + o.d) / 2 - 1e-7,
    )
  )
    return false;
  Object.assign(item, { x, z });
  return true;
}
export function generate(room, type, brief) {
  const choices = {
    "Ruang keluarga": ["sofa", "table", "rack"],
    "Kamar tidur": ["bed", "wardrobe", "table"],
    Dapur: ["counter", "table", "seat"],
    "Kamar mandi": ["sink", "wardrobe"],
    "Ruang kerja": ["table", "seat", "wardrobe"],
    "Ruang usaha": ["counter", "rack", "seat"],
  };
  const requested = Object.keys(catalog).filter((k) =>
    brief.toLowerCase().includes(catalog[k][0].toLowerCase()),
  );
  const keys = [
    ...new Set([...requested, ...(choices[type] || ["table", "seat"])]),
  ];
  const { w, d } = room;
  const zones =
    keys.length <= 3
      ? [
          [0, 0, w * 0.68, d * 0.64],
          [w * 0.7, 0, w * 0.3, d * 0.64],
          [0, d * 0.7, w, d * 0.3],
        ]
      : keys.map((_, i) => [
          ((i % 2) * w) / 2,
          (Math.floor(i / 2) * d) / Math.ceil(keys.length / 2),
          w * 0.49,
          (d * 0.98) / Math.ceil(keys.length / 2),
        ]);
  return zones
    .map(
      (zone, i) =>
        keys[i] && fit(keys[i], room, zone, i === 1 && zone[3] > zone[2]),
    )
    .filter(Boolean);
}
export function floorEstimate([a, b, c]) {
  const distance = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  const w = distance(a, b),
    d = distance(b, c);
  const cosine =
    ((a.x - b.x) * (c.x - b.x) + (a.z - b.z) * (c.z - b.z)) / (w * d);
  if (
    ![w, d].every((n) => n >= 0.5 && n <= 100) ||
    Math.abs(cosine) > 0.17 ||
    Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) > 0.12
  )
    throw Error("Ulangi tiga titik di lantai datar dengan sudut siku-siku.");
  return { w: w.toFixed(2), d: d.toFixed(2) };
}

// Snap only to faces with overlapping spans, within 50 mm of the pointer target.
export function snapMove(i, room, x, z, items) {
  const xs = [i.w / 2, room.w - i.w / 2],
    zs = [i.d / 2, room.d - i.d / 2];
  for (const o of items) {
    if (
      o === i ||
      (o.lift || 0) + o.h <= (i.lift || 0) ||
      (i.lift || 0) + i.h <= (o.lift || 0)
    )
      continue;
    const dx = (o.w + i.w) / 2,
      dz = (o.d + i.d) / 2;
    if (Math.abs(z - o.z) < dz) xs.push(o.x - dx, o.x + dx);
    if (Math.abs(x - o.x) < dx) zs.push(o.z - dz, o.z + dz);
  }
  const nearest = (v, targets) =>
    targets.reduce(
      (best, t) =>
        Math.abs(t - v) <= 0.05 &&
        (best === null || Math.abs(t - v) < Math.abs(best - v))
          ? t
          : best,
      null,
    ) ?? v;
  const a = nearest(x, xs),
    b = nearest(z, zs);
  return place(i, room, a, b, items) || place(i, room, x, z, items);
}
