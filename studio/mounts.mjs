import { library } from "./library.mjs";
export const fittings = ["handle", "pull", "knob", "hinge"];
export function validMounts(i) {
  const list = i.mounts || [];
  const w = i.rotated ? i.d : i.w;
  return list.every((a, n) => {
    if (!fittings.includes(a.key)) return false;
    const [x, , y] = library[a.key].size;
    return (
      Math.abs(a.u) + x / 2000 / w <= 0.500001 &&
      Math.abs(a.v - 0.5) + y / 2000 / i.h <= 0.500001 &&
      list.slice(0, n).every((b) => {
        const [bx, , by] = library[b.key].size;
        return (
          a.side !== b.side ||
          Math.abs(a.u - b.u) * w >= (x + bx) / 2000 - 1e-7 ||
          Math.abs(a.v - b.v) * i.h >= (y + by) / 2000 - 1e-7
        );
      })
    );
  });
}
export function attach(i, key, point) {
  if (
    !fittings.includes(key) ||
    library[i.key]?.shape !== "panel" ||
    fittings.includes(i.key)
  )
    return "Pilih permukaan daun pintu atau panel knock-down.";
  const list = i.mounts || [];
  if (list.length >= 12) return "Maksimal 12 aksesori per panel.";
  const [x, , y] = library[key].size;
  const margin = x / 2000 / (i.rotated ? i.d : i.w),
    bottom = y / 2000 / i.h;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const mount = {
    key,
    u: clamp(point.x, margin - 0.5, 0.5 - margin),
    v: clamp(point.y, bottom, 1 - bottom),
    side: point.z < 0 ? -1 : 1,
  };
  const mounts = [...list, mount];
  if (!validMounts({ ...i, mounts }))
    return "Aksesori terlalu besar atau bertumpuk.";
  i.mounts = mounts;
  return "";
}
