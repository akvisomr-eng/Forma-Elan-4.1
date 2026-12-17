import {
  snapMove,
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
  room && Object.entries(dimensions()).every(([key, v]) => room[key] === v);
const data = () => ({
  room,
  items,
  paint: $("paint").value,
  fabric: $("fabric").value,
  finish: $("finish").value,
  floor: $("floor").value,
});
window.designData = () => (valid() ? data() : null);
function draw() {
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
  ctx.fillText(`${w} m`, W / 2, top - 17);
  ctx.save();
  ctx.translate(left - 19, H / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${d} m`, 0, 0);
  ctx.restore();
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
  if (mode === "model") view.build(data());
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
function show(modeId) {
  if (modeId === "model") {
    if (!valid()) {
      notify("Lengkapi ukuran dan buat desain dahulu.");
      return false;
    }
    try {
      view ??= createView(host);
      view.canvas.hidden = false;
      view.build(data());
    } catch {
      notify(
        "WebGL tidak tersedia. Aktifkan akselerasi grafis atau gunakan denah 2D.",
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
      : "Geser untuk memutar, cubit untuk memperbesar.",
  );
  draw();
  return true;
}
$("generate").onclick = () => {
  const next = dimensions();
  if (
    Object.values(next).some((n) => !Number.isFinite(n) || n < 0.5 || n > 100)
  ) {
    notify("Isi panjang, lebar dan tinggi ruang (0,5–100 m) di bagian 02.");
    return;
  }
  room = next;
  clearFrames();
  items = generate(room, $("roomType").value, $("needs").value);
  selected = items[0];
  show("plan");
  refresh();
  notify(
    "Ketuk blok untuk mengedit ukuran dan bahan. Seret untuk memindahkan.",
  );
};
$("plan").onclick = () => show("plan");
$("model").onclick = () => show("model");
for (const id of ["width", "length", "height"])
  $(id).oninput = () => {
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
  show("plan");
  const i = copy ? { ...copy } : fit(key, room);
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
  items.push(i);
  selected = i;
  refresh();
}
for (const [key, [name]] of Object.entries(catalog)) {
  const b = document.createElement("button");
  b.type = "button";
  b.draggable = true;
  b.textContent = "+ " + name;
  b.onclick = () => insert(key);
  b.ondragstart = (e) => e.dataTransfer.setData("text/plain", key);
  $("library").append(b);
}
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
  a.href = (mode === "plan" ? canvas : view.canvas).toDataURL();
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
    if (!valid() || !$("consent").checked || !$("autoSync").checked) return;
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
    view ??= createView(host);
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
