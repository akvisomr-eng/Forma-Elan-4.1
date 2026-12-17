import { fittings, validMounts } from "./mounts.mjs";
import { iso } from "./iso.mjs";
import { library } from "./library.mjs";
import {
  snapMove,
  sampleCabinet,
  floorEstimate,
  catalog,
  fit,
  place,
  generate,
} from "./layout.mjs";
import { createView } from "./view.mjs";
const $ = (id) => document.getElementById(id),
  canvas = $("drawing"),
  ctx = canvas.getContext("2d"),
  host = $("viewport");
const notify = (t) => ($("feedback").textContent = t);
let practice = false,
  exploded = false,
  fallback;
let room,
  items = [],
  selected,
  view,
  mode = "plan",
  drag,
  scale,
  left,
  top,
  videoURL,
  timer;
const dimensions = () => ({
  w: +$("width").value,
  d: +$("length").value,
  h: +$("height").value,
});
const valid = () =>
  room &&
  (practice ||
    Object.entries(dimensions()).every(([key, v]) => room[key] === v));
const data = () => ({
  room,
  items,
  paint: $("paint").value,
  fabric: $("fabric").value,
  finish: $("finish").value,
  floor: $("floor").value,
});
window.designData = () => (valid() && !practice ? data() : null);
function previewIso() {
  $("practice").hidden = !practice;
  const list = valid() ? items : [];
  iso($("iso"), list, exploded, selected);
  $("isoInfo").textContent = list.length
    ? `${list.length} objek · ${exploded ? "Tampilan terurai, bukan posisi asli" : "Sketsa isometrik"}`
    : "Pilih model dari pustaka atau contoh kabinet.";
  if (fallback && !fallback.hidden) iso(fallback, list, false, selected);
}
$("explode").onclick = () => {
  exploded = !exploded;
  $("explode").textContent = exploded ? "Satukan tampilan" : "Urai bagian";
  $("explode").setAttribute("aria-pressed", String(exploded));
  previewIso();
};
let focusBox;
function resetFocus() {
  focusBox = null;
  $("focusParts").textContent = "Fokus rakitan";
}
$("focusParts").onclick = () => {
  if (!valid() || !items.length)
    return notify("Tambahkan objek terlebih dahulu.");
  if (focusBox) resetFocus();
  else {
    const x = Math.min(...items.map((i) => i.x - i.w / 2)),
      z = Math.min(...items.map((i) => i.z - i.d / 2));
    const w = Math.max(...items.map((i) => i.x + i.w / 2)) - x,
      d = Math.max(...items.map((i) => i.z + i.d / 2)) - z;
    focusBox = { x: x + w / 2, z: z + d / 2, w: w + 0.08, d: d + 0.08 };
    $("focusParts").textContent = "Seluruh ruang";
  }
  show("plan");
};
function draw() {
  previewIso();
  const W = host.clientWidth,
    H = host.clientHeight;
  canvas.width = W * 2;
  canvas.height = H * 2;
  ctx.scale(2, 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "600 13px system-ui";
  ctx.fillStyle = "#204d41";
  if (!valid()) {
    ctx.fillText("Masukkan ukuran → Buat desain", W / 2, H / 2);
    return;
  }
  scale = Math.min((W - 74) / room.w, (H - 64) / room.d);
  left = (W - room.w * scale) / 2;
  top = (H - room.d * scale) / 2;
  const { w, d } = room;
  if (focusBox) {
    scale = Math.min(W / focusBox.w, H / focusBox.d);
    left = W / 2 - focusBox.x * scale;
    top = H / 2 - focusBox.z * scale;
  } else {
    ctx.fillText(`${w} m`, W / 2, top - 17);
    ctx.save();
    ctx.translate(left - 19, H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`${d} m`, 0, 0);
    ctx.restore();
  }
  ctx.translate(left, top);
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(0, 0, w * scale, d * scale);
  ctx.strokeStyle = "#e1e6d9";
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 0.5) {
    ctx.beginPath();
    ctx.moveTo(x * scale, 0);
    ctx.lineTo(x * scale, d * scale);
    ctx.stroke();
  }
  for (let z = 0; z < d; z += 0.5) {
    ctx.beginPath();
    ctx.moveTo(0, z * scale);
    ctx.lineTo(w * scale, z * scale);
    ctx.stroke();
  }
  ctx.lineWidth = 6;
  ctx.strokeStyle = $("paint").value;
  ctx.strokeRect(0, 0, w * scale, d * scale);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#47594f";
  ctx.strokeRect(0, 0, w * scale, d * scale);
  for (const i of [...items].sort((a, b) => (a.lift || 0) - (b.lift || 0))) {
    const x = (i.x - i.w / 2) * scale,
      z = (i.z - i.d / 2) * scale,
      a = i.w * scale,
      b = i.d * scale;
    ctx.fillStyle = i === selected ? "#d8ee9b" : "#dde6df";
    ctx.strokeStyle = i === selected ? "#216348" : "#759283";
    ctx.lineWidth = i === selected ? 2 : 1;
    ctx.fillRect(x, z, a, b);
    ctx.strokeRect(x, z, a, b);
    ctx.fillStyle = "#17352f";
    if (b >= 14 && a >= 24)
      ctx.fillText(
        (i.lift ? "↑ " : "") + i.name,
        i.x * scale,
        i.z * scale,
        Math.max(1, a - 4),
      );
  }
}
let historyFrames = [],
  cursor = -1;
function historyButtons() {
  $("undoObj").disabled = cursor <= 0;
  $("redoObj").disabled = cursor >= historyFrames.length - 1;
}
function clearFrames() {
  resetFocus();
  historyFrames = [];
  cursor = -1;
  historyButtons();
}
function remember() {
  const json = JSON.stringify(items);
  if (historyFrames[cursor]?.json !== json) {
    historyFrames.splice(cursor + 1);
    historyFrames.push({ json });
    if (historyFrames.length > 51) historyFrames.shift();
    cursor = historyFrames.length - 1;
  }
  historyFrames[cursor].index = items.indexOf(selected);
  historyButtons();
}
function restore(step) {
  const frame = historyFrames[cursor + step];
  if (!valid() || !frame) return;
  cursor += step;
  items = JSON.parse(frame.json);
  selected = items[frame.index];
  refresh();
  notify(
    step < 0
      ? "Perubahan objek dibatalkan."
      : "Perubahan objek diterapkan kembali.",
  );
}
$("undoObj").onclick = () => restore(-1);
$("redoObj").onclick = () => restore(1);
$("duplicate").onclick = () =>
  selected
    ? insert(selected.key, null, selected)
    : notify("Pilih objek dahulu.");
$("stack").onclick = () => {
  if (!valid() || !selected) return notify("Pilih objek dasar dahulu.");
  if (items.length >= 30) return notify("Maksimal 30 objek.");
  const lift =
    Math.ceil(((selected.lift || 0) + selected.h) * 1000 - 1e-7) / 1000;
  const i = { ...selected, lift, name: selected.name.slice(0, 44) + " atas" };
  if (lift + i.h > room.h + 1e-7 || !place(i, room, i.x, i.z, items))
    return notify(
      "Salinan tidak muat di atas objek. Periksa tinggi dan ruang bebas.",
    );
  resetFocus();
  items.push(i);
  selected = i;
  refresh();
  notify(
    "Salinan ditambahkan tepat di atas objek. Edit elevasi untuk memberi jarak.",
  );
};
function refresh() {
  draw();
  if (!valid()) return;
  remember();
  if (mode === "model" && view) view.build(data());
  const size = (i) =>
    `${i.name} · ${[i.rotated ? i.d : i.w, i.rotated ? i.w : i.d, i.h].map((n) => Math.round(n * 1000)).join(" × ")} mm · ${i.material || "Bahan belum dipilih"}`;
  $("itemInfo").textContent = selected
    ? size(selected)
    : "Pilih objek pada denah";
  $("sizes").replaceChildren();
  for (const i of items) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent =
      "Edit · " +
      size(i) +
      " · Elevasi " +
      Math.round((i.lift || 0) * 1000) +
      " mm";
    b.onclick = () => {
      selected = i;
      $("itemInfo").textContent = size(i);
      draw();
      editObject();
    };
    li.append(b);
    $("sizes").append(li);
  }
  $("takeoff").textContent =
    `Lantai ${(room.w * room.d).toFixed(2)} m² · Dinding bruto ${(2 * (room.w + room.d) * room.h).toFixed(2)} m² sebelum dikurangi bukaan.`;
  schedule();
}
$("openTools").onclick = () => {
  const drawer = $("toolDrawer");
  drawer.hidden = !drawer.hidden;
  $("openTools").setAttribute("aria-expanded", String(!drawer.hidden));
  $("openTools").textContent = drawer.hidden ? "🧰 Toolbox ▾" : "🧰 Toolbox ▴";
};
const modelEvents = {
  resize(i, next) {
    if (
      !validMounts(next) ||
      !place(
        next,
        room,
        i.x,
        i.z,
        items.filter((o) => o !== i),
      ) ||
      Math.abs(next.x - i.x) > 1e-6 ||
      Math.abs(next.z - i.z) > 1e-6
    )
      return false;
    Object.assign(i, next);
    return true;
  },
  lift(i, lift) {
    const candidate = { ...i, lift };
    if (
      !place(
        candidate,
        room,
        i.x,
        i.z,
        items.filter((o) => o !== i),
      )
    )
      return false;
    i.lift = lift;
    selected = i;
    return true;
  },
  move(i, x, z) {
    selected = i;
    return ($("snapMove").checked ? snapMove : place)(i, room, x, z, items);
  },
  finish(i, edit) {
    selected = i;
    refresh();
    if (edit) editObject();
  },
};
function show(modeId) {
  $("inspect3").hidden = true;
  $("toolbox").hidden = true;
  if (fallback) fallback.hidden = true;
  if (modeId === "model") {
    if (!valid()) {
      notify("Lengkapi ukuran dan buat desain dahulu.");
      return false;
    }
    try {
      view ??= createView(host, modelEvents);
      $("toolbox").hidden = false;
      view.canvas.hidden = false;
      view.build(data());
    } catch {
      $("toolbox").hidden = true;
      if (view) view.canvas.hidden = true;
      view = null;
      if (!fallback) {
        fallback = document.createElement("canvas");
        fallback.width = 900;
        fallback.height = 720;
        fallback.style.objectFit = "contain";
        host.append(fallback);
      }
      fallback.hidden = false;
      $("model").setAttribute("aria-pressed", "true");
      $("plan").setAttribute("aria-pressed", "false");
      canvas.hidden = true;
      mode = "model";
      draw();
      notify(
        "WebGL tidak tersedia. Sketsa 3D statis ditampilkan tanpa rotasi.",
      );
      return false;
    }
  } else if (view) view.canvas.hidden = true;
  canvas.hidden = modeId !== "plan";
  mode = modeId;
  for (const key of ["plan", "model"])
    $(key).setAttribute("aria-pressed", key === mode ? "true" : "false");
  notify(
    mode === "plan"
      ? "Ketuk blok untuk mengedit ukuran dan bahan. Seret untuk memindahkan."
      : "Pilih alat di toolbox. Ketuk objek dalam mode Pindah untuk membuka editor.",
  );
  draw();
  return true;
}
$("blank").onclick = () => {
  if (!items.length || confirm("Kosongkan desain dan riwayat Undo?")) {
    startRoom(true);
    host.scrollIntoView({ block: "center" });
  }
};
$("generate").onclick = () => startRoom(false);
function startRoom(empty) {
  const training =
    empty && ["width", "length", "height"].every((id) => !$(id).value);
  const next = training ? { w: 3, d: 3, h: 2.8 } : dimensions();
  if (
    Object.values(next).some((n) => !Number.isFinite(n) || n < 0.5 || n > 100)
  ) {
    notify("Isi panjang, lebar dan tinggi ruang (0,5–100 m) di bagian 02.");
    return;
  }
  practice = training;
  room = next;
  clearFrames();
  items = empty ? [] : generate(room, $("roomType").value, $("needs").value);
  selected = items[0];
  show("plan");
  refresh();
  notify(
    "Ketuk blok untuk mengedit ukuran dan bahan. Seret untuk memindahkan.",
  );
}
$("plan").onclick = () => show("plan");
$("model").onclick = () => show("model");
for (const id of ["width", "length", "height"])
  $(id).oninput = () => {
    if (practice) {
      practice = false;
      room = null;
    }
    show("plan");
    $("itemInfo").textContent = $("takeoff").textContent = "";
    $("sizes").replaceChildren();
    notify("Ukuran berubah. Buat ulang desain.");
  };
for (const id of ["paint", "floor", "fabric", "finish"])
  $(id).onchange = refresh;
const point = (e) => {
  const r = canvas.getBoundingClientRect();
  return [
    (e.clientX - r.left - left) / scale,
    (e.clientY - r.top - top) / scale,
  ];
};
function insert(key, at, copy) {
  if (!valid() || !Object.hasOwn(catalog, key))
    return notify("Buat desain terlebih dahulu.");
  if (items.length >= 30) return notify("Maksimal 30 objek.");
  const i = copy ? { ...copy } : fit(key, room);
  if (!copy && library[key].kit) {
    const el = $("startLift");
    if (
      !el.value ||
      !el.checkValidity() ||
      i.scale < 1 ||
      el.valueAsNumber / 1000 + i.h > room.h + 1e-7
    )
      return notify(
        "Periksa ukuran bagian dan elevasi. Komponen tidak diperkecil otomatis.",
      );
    i.lift = el.valueAsNumber / 1000;
  }
  let ok = place(i, room, ...(at || [room.w / 2, room.d / 2]), items);
  if (!at)
    for (let n = 0; n <= 400 && !ok; n++)
      ok = place(
        i,
        room,
        ((n % 20) * room.w) / 19,
        (Math.floor(n / 20) * room.d) / 19,
        items,
      );
  if (!ok)
    return notify("Area terisi. Pindahkan atau hapus objek lain dahulu.");
  resetFocus();
  items.push(i);
  selected = i;
  refresh();
}
let kitMode = false;
const cards = $("library"),
  category = $("category");
function renderCards() {
  cards.replaceChildren();
  const q = $("findModel").value.trim().toLowerCase();
  for (const [key, m] of Object.entries(library)) {
    if (
      m.kit !== kitMode ||
      (category.value && category.value !== m.category) ||
      !`${m.name} ${m.category}`.toLowerCase().includes(q)
    )
      continue;
    const card = document.createElement("div");
    const b = document.createElement("button");
    b.type = "button";
    b.draggable = true;
    b.dataset.key = key;
    b.textContent = "+ " + m.name;
    const size = document.createElement("small");
    size.textContent = m.size.join(" × ");
    const thumb = document.createElement("canvas");
    thumb.width = 260;
    thumb.height = 150;
    thumb.setAttribute("aria-hidden", "true");
    iso(thumb, [fit(key, { w: 5, d: 5, h: 5 })]);
    b.prepend(thumb);
    b.append(size);
    b.onclick = () => {
      if (mode === "model" && view && fittings.includes(key)) {
        if ($("toolDrawer").hidden) $("openTools").click();
        $("fitting").value = key;
        document.querySelector('[data-tool="attach"]').click();
      } else insert(key);
      host.scrollIntoView({ block: "center" });
    };
    b.ondragstart = (e) => e.dataTransfer.setData("text/plain", key);
    card.append(b);
    for (const [title, url] of [
      ["Tokopedia", "https://www.tokopedia.com/search?st=product&q="],
      ["Shopee", "https://shopee.co.id/search?keyword="],
    ]) {
      const link = document.createElement("a");
      link.href = url + encodeURIComponent(m.name);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = title + " ↗";
      card.append(link);
    }
    cards.append(card);
  }
  $("countModels").textContent =
    `· ${cards.childElementCount} ${kitMode ? "bagian" : "model"}`;
  if (!cards.childElementCount)
    cards.textContent = "Tidak ada hasil. Coba jenis atau kata lain.";
  cards.scrollTop = 0;
}
function chooseKit(on) {
  kitMode = on;
  $("assembly").hidden = !on;
  $("findModel").value = "";
  $("kit").setAttribute("aria-pressed", String(on));
  $("ready").setAttribute("aria-pressed", String(!on));
  category.replaceChildren(new Option("Semua jenis", ""));
  for (const c of new Set(
    Object.values(library)
      .filter((m) => m.kit === on)
      .map((m) => m.category),
  ))
    category.add(new Option(c, c));
  renderCards();
}
$("ready").onclick = () => chooseKit(false);
$("kit").onclick = () => chooseKit(true);
category.onchange = renderCards;
$("findModel").oninput = renderCards;
chooseKit(false);
const saved = $("savedKits"),
  storeKey = "fe41-assemblies";
function templates() {
  return JSON.parse(localStorage.getItem(storeKey) || "[]");
}
function listKits() {
  saved.replaceChildren();
  templates().forEach(({ name }, n) => saved.add(new Option(name, n)));
  $("deleteKit").disabled = $("loadKit").disabled = !saved.length;
}
function localAction(fn) {
  try {
    fn();
  } catch {
    notify("Penyimpanan lokal tidak tersedia atau penuh.");
  }
}
localAction(listKits);
$("storeKit").onclick = () =>
  localAction(() => {
    if (!valid() || !items.length) return notify("Isi ruang terlebih dahulu.");
    const name = prompt(
      "Nama template rakitan (seluruh objek ruangan)",
    )?.trim();
    if (!name) return;
    const entries = templates();
    entries.unshift({ name, items });
    localStorage.setItem(storeKey, JSON.stringify(entries));
    listKits();
    notify("Rakitan tersimpan di browser ini.");
  });
$("deleteKit").onclick = () =>
  localAction(() => {
    if (!confirm("Hapus template terpilih dari browser?")) return;
    const entries = templates();
    entries.splice(saved.selectedIndex, 1);
    localStorage.setItem(storeKey, JSON.stringify(entries));
    listKits();
  });
$("loadKit").onclick = () =>
  localAction(() => {
    if (!valid()) return notify("Mulai dari nol atau buat denah dahulu.");
    const next = templates()[saved.selectedIndex].items;
    if (
      next.some(
        (i) =>
          !Object.hasOwn(catalog, i.key) ||
          i.x + i.w / 2 > room.w + 1e-6 ||
          i.z + i.d / 2 > room.d + 1e-6 ||
          i.h + (i.lift || 0) > room.h + 1e-6,
      )
    )
      return notify("Rakitan tidak muat pada posisi aslinya.");
    if (items.length && !confirm("Ganti isi denah dengan rakitan ini?")) return;
    resetFocus();
    items = next;
    selected = items[0];
    show("plan");
    refresh();
  });
canvas.ondragover = (e) => e.preventDefault();
canvas.ondrop = (e) => {
  e.preventDefault();
  insert(e.dataTransfer.getData("text/plain"), point(e));
};
canvas.onpointerdown = (e) => {
  if (!valid()) return;
  const [x, z] = point(e);
  selected = [...items]
    .reverse()
    .sort((a, b) => (b.lift || 0) - (a.lift || 0))
    .find((i) => Math.abs(i.x - x) <= i.w / 2 && Math.abs(i.z - z) <= i.d / 2);
  if (selected) {
    canvas.setPointerCapture(e.pointerId);
    drag = [selected.x - x, selected.z - z, e.clientX, e.clientY];
    $("itemInfo").textContent = selected.name;
  }
  draw();
};
canvas.onpointermove = (e) => {
  if (!drag || !selected) return;
  const [x, z] = point(e);
  if (!drag.moved && Math.hypot(e.clientX - drag[2], e.clientY - drag[3]) < 6)
    return;
  drag.moved = true;
  ($("snapMove").checked ? snapMove : place)(
    selected,
    room,
    x + drag[0],
    z + drag[1],
    items,
  );
  draw();
};
const editor = $("editor");
function editObject() {
  if (!selected || !valid()) return notify("Pilih blok pada denah dahulu.");
  const i = selected;
  $("objectTitle").textContent = "Detail objek · " + catalog[i.key]?.[0];
  $("objectError").textContent = "";
  const mm = (v) => Math.round(v * 1000);
  const values = {
    objName: i.name,
    offsetX: Math.max(0, mm(i.x - i.w / 2)),
    offsetZ: Math.max(0, mm(i.z - i.d / 2)),
    ow: mm(i.rotated ? i.d : i.w),
    od: mm(i.rotated ? i.w : i.d),
    oh: mm(i.h),
    lift: mm(i.lift || 0),
    mat: i.material || "",
    tint: i.color || $("fabric").value,
    sheen: i.finish || $("finish").value,
    memo: i.note || "",
  };
  for (const [id, value] of Object.entries(values)) $(id).value = value;
  const cabinet = ["counter", "wardrobe"].includes(i.key);
  const model = library[i.key];
  const isPanel =
    model?.shape === "panel" &&
    ["Panel & struktur", "Pintu & laci"].includes(model.category);
  const axis = isPanel
    ? ["ow", "od", "oh"][model.size.indexOf(Math.min(...model.size))]
    : null;
  $("gaugeBox").hidden = $("gaugeBox").disabled = !(cabinet || axis);
  $("doorLabel").hidden = $("backLabel").hidden = !cabinet;
  $("gaugeLabel").textContent = cabinet ? "Bodi" : "Panel";
  $("bodyMM").value = axis ? values[axis] : (i.bodyMM ?? 18);
  $("doorMM").value = i.doorMM ?? 18;
  $("backMM").value = i.backMM ?? 6;
  $("gaugeHint").textContent = cabinet
    ? "Dimensi luar tetap. Tebal diterapkan ke spesifikasi RAB dan daftar panel."
    : "Tebal mengubah dimensi fisik panel. Periksa celah dan sambungan.";
  for (const key of ["ow", "od", "oh"]) $(key).oninput = null;
  $("bodyMM").oninput = null;
  if (axis) {
    $(axis).oninput = () => ($("bodyMM").value = $(axis).value);
    $("bodyMM").oninput = () => ($(axis).value = $("bodyMM").value);
  }
  editor.showModal();
  $("objectForm").onsubmit = (e) => {
    e.preventDefault();
    const metres = (id, v) =>
      +$(id).value === values[id] ? v : +$(id).value / 1000;
    const next = {
      ...i,
      name: $("objName").value.trim(),
      w: metres(i.rotated ? "od" : "ow", i.w),
      d: metres(i.rotated ? "ow" : "od", i.d),
      h: metres("oh", i.h),
      lift: +$("lift").value / 1000,
      material: $("mat").value,
      note: $("memo").value.trim(),
    };
    if ($("tint").value !== values.tint) next.color = $("tint").value;
    if ($("sheen").value !== values.sheen) next.finish = $("sheen").value;
    const fail = (t) => ($("objectError").textContent = t);
    if (cabinet) {
      for (const id of ["bodyMM", "doorMM", "backMM"])
        next[id] = $(id).valueAsNumber;
      if (
        2 * next.bodyMM >=
          1000 * Math.min(next.h, next.rotated ? next.d : next.w) ||
        next.doorMM + next.backMM >= 1000 * (next.rotated ? next.w : next.d)
      )
        return fail("Bahan terlalu tebal untuk dimensi kabinet.");
    }
    if (!next.name) return fail("Isi nama objek.");
    if (next.h + next.lift > room.h + 1e-7)
      return fail("Tinggi dan elevasi melebihi plafon.");
    const leftGap = metres("offsetX", i.x - i.w / 2),
      backGap = metres("offsetZ", i.z - i.d / 2);
    if (leftGap + next.w > room.w + 1e-7 || backGap + next.d > room.d + 1e-7)
      return fail("Posisi melewati dinding. Kurangi jarak X atau Z.");
    if (
      !place(
        next,
        room,
        leftGap + next.w / 2,
        backGap + next.d / 2,
        items.filter((o) => o !== i),
      )
    )
      return fail(
        "Ukuran melebihi ruang atau bertabrakan. Kecilkan ukuran atau geser objek dahulu.",
      );
    if (!validMounts(next))
      return fail("Ukuran tidak muat untuk aksesori yang terpasang.");
    Object.assign(i, next);
    editor.close();
    refresh();
    notify("Perubahan diterapkan. Ketuk blok untuk mengedit kembali.");
  };
}
$("editSelected").onclick = editObject;
$("dismiss").onclick = $("cancelEdit").onclick = () => editor.close();
canvas.onpointerup = (e) => {
  if (drag && !drag.moved && selected) editObject();
};
canvas.onlostpointercapture = () => {
  drag = null;
  refresh();
};
$("remove").onclick = () => {
  if (!selected || !valid()) return;
  items = items.filter((i) => i !== selected);
  selected = items[0];
  refresh();
};
$("turn").onclick = () => {
  if (!selected || !valid()) return;
  const i = {
    ...selected,
    w: selected.d,
    d: selected.w,
    rotated: !selected.rotated,
  };
  if (
    !place(
      i,
      room,
      i.x,
      i.z,
      items.filter((o) => o !== selected),
    )
  )
    return notify("Posisi putar bertabrakan.");
  Object.assign(selected, i);
  refresh();
};
$("snapshot").onclick = () => {
  if (!valid()) return notify("Buat desain terlebih dahulu");
  const a = document.createElement("a");
  a.download = "forma-" + mode + ".png";
  a.href = (mode === "plan" ? canvas : view?.canvas || fallback).toDataURL();
  a.click();
};
for (const id of ["ar", "vr"])
  $(id).onclick = async () => {
    if (!show("model")) return;
    try {
      notify("AR: arahkan ke lantai, ketuk cincin untuk menempatkan model.");
      await view.immersive(id, data(), notify);
    } catch (e) {
      notify(e.message);
    }
  };
const film = $("film");
function clearFilm() {
  film.pause();
  film.removeAttribute("src");
  film.load();
  film.hidden = true;
  if (videoURL) URL.revokeObjectURL(videoURL);
  videoURL = null;
}
$("clip").onchange = () => {
  clearFilm();
  const f = $("clip").files[0];
  if (f?.type.startsWith("video/")) {
    film.src = videoURL = URL.createObjectURL(f);
    film.hidden = false;
  }
};
$("sample").onclick = () => {
  const media = film.hidden
    ? document.querySelector("#photoPreview img")
    : film;
  const w = media?.videoWidth || media?.naturalWidth,
    h = media?.videoHeight || media?.naturalHeight;
  if (!w)
    return ($("sampleInfo").textContent =
      "Pilih foto atau jeda video terlebih dahulu.");
  const c = document.createElement("canvas").getContext("2d");
  c.drawImage(media, w * 0.45, h * 0.45, w * 0.1, h * 0.1, 0, 0, 1, 1);
  const hex =
    "#" +
    [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  $("paint").value = hex;
  $("sampleInfo").textContent =
    "Warna referensi cat " + hex + " · dipengaruhi pencahayaan.";
  refresh();
};
$("surveyForm").addEventListener("reset", () => {
  clearFilm();
  clearTimeout(timer);
  clearFrames();
  practice = false;
  room = selected = null;
  items = [];
  show("plan");
  for (const id of ["itemInfo", "takeoff", "sizes", "sampleInfo", "syncState"])
    $(id).replaceChildren();
});
new ResizeObserver(draw).observe(host);
show("plan");
const session = crypto.randomUUID();
let last = "",
  serial = 0;
function schedule() {
  clearTimeout(timer);
  if ($("syncLabel").hidden || parent === window || !$("autoSync").checked)
    return;
  if (
    practice ||
    !$("consent").checked ||
    !valid() ||
    !$("roomName").value.trim() ||
    !$("surveyor").value.trim()
  ) {
    $("syncState").textContent =
      "Isi petugas, nama ruang, ukuran, buat desain dan centang izin di bagian 05.";
    return;
  }
  $("syncState").textContent = "Menunggu perubahan selesai…";
  timer = setTimeout(() => {
    if (practice || !valid() || !$("consent").checked || !$("autoSync").checked)
      return;
    const survey = window.collect();
    const payload = {
      design: data(),
      room: survey.room,
      brief: survey.designPreferences,
      surveyor: survey.project.surveyor,
      date: survey.project.surveyDate,
    };
    const signature = JSON.stringify(payload);
    if (signature === last) {
      $("syncState").textContent = "Tidak ada perubahan baru.";
      return;
    }
    last = signature;
    parent.postMessage(
      { kind: "studio-save", session, serial: ++serial, payload },
      location.origin,
    );
    $("syncState").textContent = "Mengirim ke dashboard…";
  }, 1500);
}
if (parent !== window && window.frameElement?.id === "studioFrame") {
  $("syncLink").hidden = true;
  document.querySelector("header a").hidden = true;
  $("syncLabel").hidden = false;
  document.querySelector(".notice").textContent =
    "Mode dashboard. Aktifkan sinkronisasi untuk mengirim ukuran, catatan ruang, petugas, preferensi dan desain. Media tetap lokal.";
  $("surveyForm").addEventListener("input", schedule);
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    const m = e.data;
    if (m?.kind === "studio-result" && m.serial === serial) {
      $("syncState").textContent = m.message;
      if (!m.ok) last = "";
    }
    if (m?.kind === "studio-load") {
      editor.close();
      const p = m.payload;
      clearTimeout(timer);
      $("autoSync").checked = false;
      $("consent").checked = false;
      for (const key of [
        "roomName",
        "roomType",
        "length",
        "width",
        "height",
        "condition",
        "openings",
        "drawingNotes",
        "measurementSource",
      ])
        $(key).value = p.room[key] ?? "";
      for (const key of ["style", "budget", "needs", "materials"])
        $(key).value = p.brief[key] ?? "";
      $("surveyor").value = p.surveyor;
      $("surveyDate").value = p.date;
      for (const key of ["paint", "fabric", "finish", "floor"])
        $(key).value = p.design[key];
      practice = false;
      room = dimensions();
      clearFrames();
      items = p.design.items;
      selected = items[0];
      show("plan");
      refresh();
      notify("Revisi dimuat. Periksa kembali sebelum sinkronisasi.");
    }
  });
}

$("measure").onclick = async () => {
  show("plan");
  const info = $("measureInfo");
  try {
    view ??= createView(host, modelEvents);
    view.canvas.hidden = true;
    await view.immersive("ar", null, notify, (points) => {
      try {
        if (points.length !== 3) throw Error("Pengukuran dibatalkan.");
        const { w, d } = floorEstimate(points);
        $("width").value = w;
        $("length").value = d;
        $("measurementSource").value = "estimate";
        $("width").dispatchEvent(new Event("input", { bubbles: true }));
        info.textContent = `Estimasi AR ${w} × ${d} m. Verifikasi manual sebelum membuat RAB.`;
      } catch (err) {
        info.textContent = err.message;
      }
    });
  } catch (err) {
    info.textContent = err.message;
  }
};
$("exampleKit").onclick = () => {
  if (!valid())
    return notify("Isi ukuran ruang dan pilih Mulai dari nol dahulu.");
  if (items.length > 20)
    return notify("Perlu ruang untuk 10 bagian (maksimal 30 objek).");
  const parts = sampleCabinet(room, items);
  if (!parts)
    return notify(
      "Kabinet tidak muat di tengah ruang. Kosongkan area tengah dahulu.",
    );
  resetFocus();
  items.push(...parts);
  selected = parts[0];
  show("plan");
  refresh();
  host.scrollIntoView({ block: "center" });
  $("focusParts").click();
  notify("Kabinet ditambahkan. Pilih lapisan untuk mengubah tiap bagian.");
};
