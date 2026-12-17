const form = document.getElementById("surveyForm"),
  files = document.getElementById("images"),
  preview = document.getElementById("photoPreview"),
  statusEl = document.getElementById("status"),
  summary = document.getElementById("summary");
document.getElementById("surveyDate").value = new Date()
  .toISOString()
  .slice(0, 10);
let objectUrls = [];
function clearPreviews() {
  objectUrls.forEach(URL.revokeObjectURL);
  objectUrls = [];
}
files.addEventListener("change", () => {
  clearPreviews();
  preview.replaceChildren();
  const selected = Array.from(files.files || []);
  if (selected.length > 8) {
    statusEl.textContent = "Pilih maksimal 8 gambar.";
    files.value = "";
    return;
  }
  for (const file of selected) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      statusEl.textContent = "Format tidak didukung: " + file.name;
      continue;
    }
    if (file.size > 12 * 1024 * 1024) {
      statusEl.textContent = "File lebih dari 12 MB: " + file.name;
      continue;
    }
    const url = URL.createObjectURL(file);
    objectUrls.push(url);
    const tile = document.createElement("div");
    tile.className = "photo";
    const img = document.createElement("img");
    img.src = url;
    img.alt = "Pratinjau " + file.name;
    tile.append(img);
    preview.append(tile);
  }
  if (!selected.length) {
    preview.innerHTML =
      '<div class="photo">Foto sudut 1</div><div class="photo">Foto sudut 2</div><div class="photo">Sketsa / detail</div>';
  }
  statusEl.textContent =
    selected.length + " file dipilih; belum diunggah ke server.";
});
function collect() {
  const data = {
    schemaVersion: "forma-elan-field-survey.v1",
    status: "local-preview-not-uploaded",
    createdAt: new Date().toISOString(),
    project: {},
    room: {},
    designPreferences: {},
    verification: {},
    media: [],
  };
  for (const el of form.elements) {
    if (
      !el.name ||
      el.type === "file" ||
      el.type === "checkbox" ||
      el.type === "submit" ||
      el.type === "reset" ||
      el.type === "button"
    )
      continue;
    const value = el.value.trim();
    if (!value) continue;
    if (
      ["project", "client", "surveyor", "surveyDate", "siteAddress"].includes(
        el.name,
      )
    )
      data.project[el.name] = value;
    else if (
      [
        "roomName",
        "roomType",
        "length",
        "width",
        "height",
        "measurementSource",
        "openings",
        "condition",
        "drawingNotes",
      ].includes(el.name)
    )
      data.room[el.name] = ["length", "width", "height"].includes(el.name)
        ? Number(value)
        : value;
    else if (["style", "budget", "needs", "materials"].includes(el.name))
      data.designPreferences[el.name] =
        el.name === "budget" ? Number(value) : value;
    else data.verification[el.name] = value;
  }
  data.verification.measurementConfirmed =
    data.room.measurementSource === "manual" ||
    data.room.measurementSource === "drawing";
  data.verification.consent = document.getElementById("consent").checked;
  data.design = window.designData?.();
  data.media = Array.from(files.files || []).map((f) => ({
    name: f.name,
    type: f.type,
    sizeBytes: f.size,
    contentIncluded: false,
    uploadStatus: "not-uploaded",
  }));
  return data;
}
function valid() {
  if (!form.reportValidity()) return false;
  for (const id of ["length", "width", "height", "budget"]) {
    const el = document.getElementById(id);
    if (
      el.value !== "" &&
      (!Number.isFinite(Number(el.value)) || Number(el.value) < 0)
    ) {
      el.focus();
      statusEl.textContent = "Periksa nilai ukuran atau anggaran.";
      return false;
    }
  }
  return true;
}
document.getElementById("previewBtn").addEventListener("click", () => {
  const data = collect();
  summary.hidden = false;
  summary.textContent = JSON.stringify(data, null, 2);
  statusEl.textContent = "Ringkasan ditampilkan. Lihat status sinkronisasi di studio desain.";
});
form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!valid()) return;
  const data = collect();
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download =
    "forma-elan-survey-" + (data.project.surveyDate || "draft") + ".json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  summary.hidden = false;
  summary.textContent = JSON.stringify(data, null, 2);
  statusEl.textContent =
    "JSON survei berhasil disiapkan untuk diunduh. Foto tidak disertakan; file gambar belum diunggah. Simpan berkas secara aman.";
});
document.getElementById("resetBtn").addEventListener("click", () => {
  clearPreviews();
  setTimeout(() => {
    preview.innerHTML =
      '<div class="photo">Foto sudut 1</div><div class="photo">Foto sudut 2</div><div class="photo">Sketsa / detail</div>';
    statusEl.textContent = "Formulir dikosongkan.";
    summary.hidden = true;
    summary.textContent = "";
  }, 0);
});
