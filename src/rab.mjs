import {
  materialNeeds,
  nextStages,
  productionPrice,
  packageOptions,
  matchingQuotes,
  nestPanels,
  cabinetPanels,
  surveyBoq,
  planAmount,
  parseBankCsv,
  bankHeader,
  ledger,
  indicators,
  accountEntries,
} from "./costs.mjs";
const $ = (s) => document.querySelector(s),
  rp = (n) => "Rp " + n.toLocaleString("id-ID");
const live = document.documentElement.dataset.live === "true";
$("#print").onclick = () => window.print();
let rows = live ? [] : JSON.parse(localStorage.getItem("fe41-demo") || "[]"),
  tab = 21,
  token = "",
  url = "";
const error = (e) => ($("output").textContent = e.message);
const cloud = document.documentElement.dataset.cloud === "true";
const authBase = "https://rmrjeigtempmjrxlimxi.supabase.co";
const edge = authBase + "/functions/v1/forma-erp";
const publishable = "sb_publishable_dQ0lIL1f4mpP7glYP0X8SA_zhykNRfb";
const authHeaders = () => ({
  Authorization: `Bearer ${token}`,
  ...(cloud ? { apikey: publishable } : {}),
});
let projectName = "";
async function projects(input) {
  const response = await fetch(edge + "?view=projects", {
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    method: input ? "POST" : "GET",
    body: input ? JSON.stringify(input) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Gagal memuat proyek");
  const panel = $("#actions");
  panel.replaceChildren();
  $("details").hidden = true;
  $("output").textContent = "";
  $("#mode").textContent = "Akun terverifikasi";
  $("h1").textContent = "Ruang kerja";
  const exit = add(panel, "button", "Keluar");
  exit.onclick = logout;
  if (!data.projects.length) {
    add(
      panel,
      "p",
      "Belum ada proyek aktif. Buat organisasi baru hanya jika Anda pemilik. Untuk bergabung ke perusahaan yang sudah ada, hubungi pengelola.",
    );
    const f = add(panel, "form");
    f.method = "post";
    for (const [name, label] of [
      ["company", "Perusahaan"],
      ["name", "Proyek pertama"],
    ]) {
      const field = add(add(f, "label", label), "input");
      field.name = name;
      field.required = true;
      field.maxLength = 120;
    }
    const b = add(f, "button", "Buat ruang kerja");
    f.onsubmit = async (e) => {
      e.preventDefault();
      b.disabled = true;
      try {
        await projects(Object.fromEntries(new FormData(f)));
      } catch (err) {
        error(err);
        b.disabled = false;
      }
    };
    return;
  }
  const select = add(add(panel, "label", "Pilih proyek"), "select");
  for (const p of data.projects)
    add(select, "option", `${p.company} · ${p.code} · ${p.name}`).value = p.id;
  const b = add(panel, "button", "Buka proyek");
  b.onclick = async () => {
    b.disabled = true;
    select.disabled = true;
    try {
      url = edge + "?project=" + encodeURIComponent(select.value);
      projectName = select.selectedOptions[0].textContent;
      rows = await api();
      render();
    } catch (err) {
      error(err);
      b.disabled = false;
      select.disabled = false;
    }
  };
}
async function logout() {
  try {
    if (cloud && token)
      await fetch(authBase + "/auth/v1/logout?scope=local", {
        method: "POST",
        headers: authHeaders(),
        signal: AbortSignal.timeout(3000),
      });
  } finally {
    location.reload();
  }
}

async function api(event) {
  const res = await fetch(url, {
    headers: {
      ...authHeaders(),
      "Content-Type": "application/json",
    },
    method: event ? "POST" : "GET",
    body: event ? JSON.stringify({ version: rows.length, event }) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data.rows;
}
$("#login").onsubmit = async (e) => {
  e.preventDefault();
  const { email, password, project } = Object.fromEntries(
    new FormData(e.target),
  );
  e.target.reset();
  e.target.querySelector("button").disabled = true;
  try {
    const config = cloud
      ? { url: authBase, key: publishable }
      : await (await fetch("./auth-config")).json();
    const res = await fetch(config.url + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: config.key, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw Error();
    token = (await res.json()).access_token;
    if (cloud) return await projects();
    url = "./v1/costs?project=" + encodeURIComponent(project);
    rows = await api();
    $("details").hidden = true;
    $("#mode").textContent = project + " · Revisi " + rows.length;
    render();
  } catch {
    token = "";
    e.target.querySelector("button").disabled = false;
    error(
      Error(
        "Koneksi gagal. Gunakan server Supabase dan akun anggota proyek aktif.",
      ),
    );
  }
};
function add(parent, tag, value = "") {
  const el = document.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
function form(type, title, fields) {
  const f = add($("#actions"), "form");
  add(f, "b", title);
  for (const [key, label, opts] of [
    [
      "doc",
      type === "bankLine"
        ? "Ref. bank unik"
        : type === "supplier"
          ? "Kode pemasok"
          : type === "warehouse"
            ? "Kode gudang"
            : "Nomor bukti",
    ],
    ...fields,
  ]) {
    const input = add(
      add(f, "label", label),
      Array.isArray(opts) ? "select" : "input",
    );
    input.name = key;
    if (key === "date" || key === "validUntil") input.type = "date";
    if (key === "period") input.type = "month";
    input.required = true;
    if (Array.isArray(opts)) opts.forEach((v) => add(input, "option", v));
    else if (opts) {
      input.type = "number";
      input.step = opts;
      input.min =
        key === "tax"
          ? 0
          : ["applied", "retention"].includes(key) ||
              type === "count" ||
              type === "extension"
            ? 0
            : opts;
    }
  }
  const button = add(
    f,
    "button",
    type === "approve" ? "Kunci anggaran" : "Catat",
  );
  f.onsubmit = async (e) => {
    e.preventDefault();
    button.disabled = true;
    try {
      const event = { type };
      for (const field of f.elements)
        if (field.name)
          event[field.name] =
            field.type === "number" ? field.valueAsNumber : field.value.trim();
      if (type === "materialQuote" && event.packUnit === "Tanpa kemasan") {
        delete event.packUnit;
        delete event.packSize;
      } else if (type === "materialQuote") event.type = "packQuote";
      await save(event);
      render();
    } catch (err) {
      error(err);
    } finally {
      button.disabled = false;
    }
  };
  return f;
}
async function save(event) {
  if (live && !token) throw Error("Silakan masuk");
  if (token) {
    const project = url,
      session = token;
    const next = await api(event);
    if (project !== url || session !== token)
      throw Error("Proyek berubah, muat ulang untuk memeriksa status");
    rows = next;
  } else {
    const next = [
      ...rows,
      {
        payload: event,
        recorded_at: new Date().toISOString(),
        actor: "Lokal",
      },
    ];
    ledger(
      next.map((r) => r.payload),
      { validateAppend: true },
    );
    localStorage.setItem("fe41-demo", JSON.stringify(next));
    rows = next;
  }
}
function bankImport() {
  const box = add($("#actions"), "details");
  add(box, "summary", "Impor CSV mutasi bank");
  add(
    box,
    "p",
    "UTF-8 · maksimal 100 mutasi · nominal rupiah bulat tanpa pemisah. Gunakan referensi unik per proyek.",
  );
  const template = add(box, "a", "Unduh contoh CSV");
  template.download = "contoh-mutasi.csv";
  template.href =
    "data:text/csv;charset=utf-8," +
    encodeURIComponent(
      bankHeader + "\nBANK-001,2026-01-31,Keluar,200000,Upah\n",
    );
  const f = add(box, "form"),
    batch = add(add(f, "label", "Nomor impor"), "input"),
    file = add(add(f, "label", "File CSV"), "input"),
    submit = add(f, "button", "Simpan impor");
  batch.required = file.required = true;
  file.type = "file";
  file.accept = ".csv";
  submit.disabled = true;
  const preview = add(box, "div");
  let items = [];
  file.onchange = async () => {
    const source = file.files[0];
    items = [];
    submit.disabled = true;
    preview.replaceChildren();
    $("output").textContent = "";
    if (!source) return;
    try {
      if (source.size > 64000) throw Error("Berkas melebihi 64 KB");
      const csv = new TextDecoder("utf-8", { fatal: true }).decode(
        await source.arrayBuffer(),
      );
      if (source !== file.files[0]) return;
      items = parseBankCsv(csv);
      const sum = (direction) =>
        items
          .filter((i) => i.direction === direction)
          .reduce((n, x) => n + BigInt(x.amount), 0n);
      add(
        preview,
        "p",
        `${items.length} mutasi · Masuk ${rp(sum("Masuk"))} · Keluar ${rp(sum("Keluar"))}`,
      );
      const t = add(preview, "table");
      for (const i of items) {
        const tr = add(t, "tr");
        for (const v of [i.doc, i.date, i.direction, rp(i.amount), i.reason])
          add(tr, "td", v);
      }
      submit.disabled = false;
    } catch (err) {
      error(err);
    }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    try {
      const event = { type: "bankImport", doc: batch.value.trim(), items };
      if (
        new TextEncoder().encode(
          JSON.stringify({ event, version: rows.length }),
        ).length > 65536
      )
        throw Error("Pisahkan menjadi beberapa impor lebih kecil");
      await save(event);
      render();
      $("output").textContent =
        `${items.length} mutasi tersimpan · ${event.doc}`;
    } catch (err) {
      error(err);
      submit.disabled = false;
    }
  };
}
function customerCopy(q) {
  const win = window.open("", "_blank");
  if (!win) return error(Error("Izinkan pop-up untuk mencetak penawaran."));
  win.opener = null;
  const d = win.document;
  d.title = `Penawaran ${q.doc} · Forma Elan`;
  d.documentElement.lang = "id";
  add(
    d.head,
    "style",
    `@page{size:A4;margin:20mm}body{font:15px/1.55 system-ui;color:#173d35;max-width:720px;margin:40px auto;padding:20px;overflow-wrap:anywhere}header,footer,article{display:flex;justify-content:space-between;gap:20px}header{border-bottom:3px solid;padding-bottom:16px;letter-spacing:2px}h1{font:36px Georgia;margin:40px 0 8px}article{border-bottom:1px solid #aac1b9;padding:12px 0}article:last-of-type{font-weight:bold;font-size:19px;border-bottom:3px solid}footer{margin-top:52px;break-inside:avoid}footer div{width:42%;padding-bottom:80px;border-bottom:1px solid}button{padding:12px 16px;background:#205646;color:white;border:none;border-radius:8px;margin-bottom:30px}@media print{button{display:none}body{margin:0;padding:0}}`,
  );
  add(d.body, "button", "Cetak / Simpan PDF").onclick = () => win.print();
  const head = add(d.body, "header");
  add(head, "strong", "FORMA ELAN");
  add(head, "span", q.doc);
  add(d.body, "h1", "Penawaran harga");
  if (q.date)
    add(d.body, "p", `Tanggal ${q.date} · Berlaku sampai ${q.validUntil}`);
  add(d.body, "h3", "Kepada Yth. " + q.party);
  add(d.body, "p", "Lingkup pekerjaan: " + q.name);
  for (const [label, value] of [
    ["Harga bruto", q.gross],
    ["Diskon", q.discount],
    ["Total sebelum pajak", q.amount],
  ]) {
    const line = add(d.body, "article");
    add(line, "span", label);
    add(line, "strong", rp(value));
  }
  if (q.terms) {
    add(d.body, "h3", "Ketentuan pembayaran");
    add(d.body, "p", q.terms);
  }
  const foot = add(d.body, "footer");
  add(foot, "div", "Hormat kami, Forma Elan");
  add(foot, "div", "Persetujuan pelanggan");
}
function render() {
  const events = rows.map((r) => r.payload),
    state = ledger(events),
    k = indicators(state);
  const {
    crews,
    shifts,
    assets,
    taxDue,
    bankEntries,
    statements,
    matches,
    closes,
    counts,
    issues,
    customers,
    contracts,
    invoices,
    held,
    receivable,
    revenue,
    warehouses,
    bins,
    movements,
    suppliers,
    requests,
    orders,
    bills,
    report,
    postings,
    balances,
    totals,
    lines,
    journal,
    approved,
    budget,
    actual,
    inventory,
    payable,
  } = state;
  for (const s of ["#stats", "nav", "section", "#actions", "output"])
    $(s).replaceChildren();
  if (cloud) $("#mode").textContent = projectName + " · Revisi " + rows.length;
  if (!token) $("#mode").textContent = "Simulasi lokal · tersimpan di browser";
  else if (!$("#logout")) {
    const b = add($("header"), "button", "Keluar");
    b.id = "logout";
    b.onclick = logout;
    if (cloud) {
      const reload = add($("header"), "button", "Muat ulang");
      reload.onclick = async () => {
        try {
          rows = await api();
          render();
        } catch (err) {
          error(err);
        }
      };
    }
  }
  for (const [label, n] of tab === 21
    ? [
        ["Nilai kontrak", k.contracted],
        ["Sisa kontrak", k.contracted - revenue],
        ["Hasil sebelum pajak", k.result],
        ["Arus kas bersih", k.netCash],
        ["Piutang", receivable],
        ["Retensi", held],
        ["Utang usaha", payable],
        ["Sisa PO", k.openPO],
      ]
    : [
        ["RAB langsung", budget],
        ["Realisasi", actual],
        ["Sisa anggaran", budget - actual],
        ["Persediaan", inventory],
        ["Utang", payable],
        ["Piutang ditagih", receivable],
        ["Retensi", held],
        ["Pendapatan termin", revenue],
      ])
    add(add($("#stats"), "article", label), "strong", rp(n));
  const labels = [
    "RAB & AHSP",
    "Persediaan",
    "Jurnal",
    "Riwayat",
    "Utang & pembayaran",
    "Neraca saldo",
    "Pengadaan",
    "Pemasok",
    "Kontrol anggaran",
    "Gudang",
    "Kartu stok",
    "Opname",
    "Retur proyek",
    "Pelanggan",
    "Kontrak & DP",
    "Termin & piutang",
    "Harga pokok",
    "Buku besar",
    "Laba rugi",
    "Arus kas",
    "Posisi keuangan",
    "Dashboard",
    "Portofolio",
    "Regu",
    "Upah",
    "Aset",
    "Pajak upah",
    "Tutup periode",
    "Rekonsiliasi bank",
    "Survei desain",
    "Workshop",
  ];
  $("h1").textContent = labels[tab];
  const groups = {
    Direksi: [21, 22, 29],
    Anggaran: [0, 8],
    Logistik: [7, 6, 1, 9, 10, 11, 12],
    Komersial: [13, 14, 15],
    Operasi: [23, 24, 25, 30],
    Keuangan: [4, 26, 16, 2, 17, 5, 18, 19, 28, 20, 27, 3],
  };
  const active = Object.keys(groups).find((g) => groups[g].includes(tab));
  const primary = add($("nav"), "div"),
    secondary = add($("nav"), "div");
  for (const [name, ids] of Object.entries(groups)) {
    const b = add(primary, "button", name);
    if (name === active) b.className = "active";
    b.onclick = () => {
      tab = ids[0];
      render();
    };
  }
  groups[active].forEach((i) => {
    const label = labels[i];
    const b = add(secondary, "button", label);
    if (i === tab) b.className = "active";
    b.onclick = () => {
      tab = i;
      render();
    };
  });
  add(
    $("section"),
    "b",
    tab === 29
      ? "Riwayat revisi desain · buka studio di bawah tabel"
      : approved
        ? "RAB terkunci"
        : "Draf · volume × koefisien × harga satuan",
  );
  const table = add($("section"), "table");
  function row(values, tag = "td") {
    const tr = add(table, "tr");
    values.forEach((v) => add(tr, tag, v));
  }
  row(
    [
      "WBS / pekerjaan|Kode|Komponen|Jenis|Volume|Koef.|Kebutuhan|Harga|RAB|Aktual|Sisa",
      "Kode|Material|Rencana|Dipakai|Stok|Nilai stok",
      "Bukti|Kode|Debit|Kredit|Nilai per sisi",
      "Waktu|Pelaksana|Bukti|Kegiatan|Kode|Mitra|Jumlah|Harga|Tagihan|Metode|Dibayar|Referensi|Tambahan plafon|Alasan",
      "Bukti|Mitra|Kode|Tagihan|Terbayar|Sisa|Status",
      "Akun|Mutasi debit|Mutasi kredit|Saldo debit|Saldo kredit",
      "PR|Kode|Material|Diminta|PO|Pemasok|Harga|Nilai PO|Diterima|Sisa|Status",
      "Kode pemasok|Nama|Kontak",
      "Kode|Material|Volume awal|Tambahan|Dipesan / diminta|Sisa volume|RAB awal|Plafon|Komitmen|Sisa plafon",
      "Kode gudang|Lokasi|Kode material|Material|Saldo|Satuan",
      "Bukti|Gudang|Kode|Masuk|Keluar|Saldo|Satuan",
      "Bukti|Gudang|Material|Buku|Fisik|Selisih|Satuan|Catatan|Status|Bukti keputusan",
      "Bukti pemakaian|Kode|Material|Sisa dapat diretur|Satuan|Nilai sisa",
      "Kode|Pelanggan|Kontak",
      "Kontrak|Pelanggan|Pekerjaan|Nilai|Ditagihkan|Sisa kontrak|Sisa DP|Kas diterima",
      "Invoice|Kontrak|Pelanggan|Bukti progres|Bruto|Potongan DP|Retensi tertahan|Diterima langsung|Sisa tagihan|Pelepasan",
      "Kode|Pekerjaan|Komponen|Realisasi|HPP diakui|Biaya berjalan",
      "Bukti|Kode|Lawan akun|Debit|Kredit|Saldo berjalan (D/K)",
      "Keterangan|Nilai",
      "Akun|Masuk|Keluar|Mutasi bersih",
      "Kelompok|Akun|Nilai",
      "Ringkasan",
      "Kode|Proyek|Kontrak|RAB|Realisasi|Pendapatan|Hasil|Kas neto|Piutang|Utang|Risiko",
      "Regu|Nama|Tarif OH",
      "Rekap|Bulan|Regu|Kode|OH|Bruto|Pajak|Neto|Bukti posting",
      "Bukti|Aset|Kode|Perolehan|Nilai|Bulan|Akumulasi|Nilai buku",
      "Bukti|Kode|Potongan|Setoran",
      "Bulan|Bukti|Urutan|Pendapatan|Realisasi|Hasil|Kas neto|Catatan",
      "Tanggal|Ref. bank|Keterangan|Arah|Nilai|Bukti jurnal|Status|Bukti kontrol|Impor",
      "Revisi|Ruang|Petugas|Ukuran (m)|Objek|Cat|Aksi",
      "WO|SPK|Pelanggan|Paket|Penanggung jawab|Target|Status",
    ]
      .at(tab)
      .split("|"),
    "th",
  );
  const mat = [],
    other = [];
  for (const l of lines) {
    const m = l.category === "Material";
    (m ? mat : other).push(l.id);
    if (!tab)
      row([
        l.work,
        l.id,
        l.name,
        l.category,
        l.volume + " " + l.workUnit,
        l.factor,
        l.need + " " + l.unit,
        rp(l.price) +
          (l.priceSource
            ? ` · ${l.priceSource.sku} · ${l.priceSource.party} · ${l.priceSource.quote}`
            : ""),
        rp(l.amount),
        rp(l.actual),
        rp(l.amount - l.actual),
      ]);
    if (tab === 1 && m)
      row([
        l.id,
        l.name,
        l.need,
        l.used / 1000,
        l.stock / 1000 + " " + l.unit,
        rp(l.value),
      ]);
  }
  if (tab === 2)
    journal.forEach((j) => row([j.doc, j.id, j.debit, j.credit, rp(j.amount)]));
  if (tab === 3)
    rows.forEach(({ actor, recorded_at, payload: p }) =>
      row([
        new Date(recorded_at).toLocaleString("id-ID"),
        actor,
        p.doc,
        p.type,
        p.id,
        p.party,
        p.quantity,
        p.price,
        p.invoice,
        p.method,
        ["payment", "receipt", "advance"].includes(p.type) ? rp(p.amount) : "",
        p.statement ??
          p.contract ??
          p.customer ??
          p.reference ??
          p.count ??
          p.issue ??
          p.po ??
          p.pr ??
          p.vendor,
        p.type === "extension" ? rp(p.amount) : "",
        p.reason,
      ]),
    );
  if (tab === 5) {
    for (const a of [...balances, totals])
      row([
        a.name,
        rp(a.debit),
        rp(a.credit),
        rp(a.balanceDebit),
        rp(a.balanceCredit),
      ]);
    add(
      $("section"),
      "p",
      "Kumulatif proyek tanpa saldo awal. Mutasi kas dan bank bukan saldo rekening perusahaan.",
    );
    return;
  }
  if (tab === 4) {
    for (const b of bills)
      row([
        b.doc,
        b.party,
        b.id,
        rp(b.amount),
        rp(b.amount - b.remaining),
        rp(b.remaining),
        b.remaining === 0
          ? "Lunas"
          : b.remaining === b.amount
            ? "Belum dibayar"
            : "Sebagian",
      ]);
    const open = bills.filter((b) => b.remaining > 0);
    if (!open.length) {
      add($("section"), "p", "Tidak ada tagihan terbuka.");
      return;
    }
    form("payment", "Catat pembayaran yang sudah dilakukan (bukan transfer)", [
      ["invoice", "Bukti tagihan", open.map((b) => b.doc)],
      ["method", "Sumber", ["Bank", "Kas"]],
      ["amount", "Nilai (Rp)", 1],
    ]);
    const f = $("#actions form");
    const info = add(f, "strong");
    const update = () => {
      const b = open[f.elements.invoice.selectedIndex];
      f.elements.amount.max = b.remaining;
      info.textContent = b.party + " · Sisa " + rp(b.remaining);
    };
    f.elements.invoice.onchange = update;
    update();
    return;
  }
  const price = ["price", "Harga satuan (Rp)", 1],
    qty = ["quantity", "Jumlah", 0.001],
    party = ["party", "Pemasok / penerima"];
  const locations = warehouses.map((w) => w.code),
    locationField = ["location", "Gudang", locations];
  const materials = new Map(lines.map((l) => [l.id, l]));
  const method = ["method", "Metode", ["Bank", "Kas"]],
    amount = ["amount", "Nilai (Rp)", 1];
  const period = ["period", "Bulan (YYYY-MM)"];
  function preview(panel, source, p, index, recipe = "unit") {
    panel.replaceChildren();
    add(panel, "h3", `BOQ · ${p.room.roomName} · revisi ${index + 1}`);
    add(
      panel,
      "p",
      "Luas bruto tanpa pengurangan bukaan. Cat dihitung per m². Periksa ukuran dan koefisien termasuk susut. Impor menambah anggaran, bukan mengganti baris lama.",
    );
    const missing = p.design.items.filter((i) => !i.material).length;
    if (missing)
      add(
        panel,
        "p",
        `Periksa spesifikasi: ${missing} objek belum memiliki bahan utama. Pastikan sebelum mengisi harga.`,
      );
    const locked =
      approved ||
      rows.some(
        (r) => r.payload.type === "surveyPlan" && r.payload.source === source,
      );
    const f = add(panel, "form");
    if (cabinetPanels(p.design).length) {
      const toggle = add(
        panel,
        "button",
        recipe === "unit"
          ? "Urai lemari & kitchen set menjadi bahan"
          : "Kembali ke harga per unit",
      );
      panel.insertBefore(toggle, f);
      toggle.hidden = tab === 0;
      toggle.onclick = () => {
        if (
          f.querySelector("input:valid") &&
          [...f.querySelectorAll("input")].some(
            (el) => el.value !== el.defaultValue,
          ) &&
          !confirm(
            "Ganti metode dan hapus harga serta koefisien yang sudah diisi?",
          )
        )
          return;
        preview(
          panel,
          source,
          p,
          index,
          recipe === "unit" ? "cabinet-v2" : "unit",
        );
      };
      if (recipe === "cabinet-v2") {
        const details = add(panel, "details");
        panel.insertBefore(details, f);
        const parts = cabinetPanels(p.design);
        const warnings = parts.filter((r) => r[7] !== "Muat sendiri").length;
        add(
          details,
          "summary",
          `Daftar panel bruto · ${warnings} baris perlu ditinjau`,
        );
        add(
          details,
          "p",
          "Ukuran dalam mm, dibulatkan. Cek tiap panel terhadap lembar 1220 × 2440 dengan rotasi. Tidak menghitung arah serat, celah, tebal sambungan, mata gergaji atau top table. Bukan instruksi potong final.",
        );
        const headings = [
          "Objek",
          "Jenis",
          "Panel",
          "Tebal mm",
          "Jumlah",
          "A mm",
          "B mm",
          "Cek lembar",
        ];
        if (parts.some((r) => r.length > 8)) {
          headings.push("Spesifikasi");
          for (const r of parts) if (r.length === 8) r.push("");
        }
        const wrap = add(details, "div");
        wrap.style.overflowX = "auto";
        const grid = add(wrap, "table");
        const sim = add(details, "details");
        add(sim, "summary", "Simulasi susunan lembar");
        add(
          sim,
          "p",
          "Lembar 1220 × 2440 mm. Sisa bruto termasuk jalur potong. Pintu dipisahkan dari bodi. Perkiraan, bukan pola optimal atau pesanan pembelian.",
        );
        const gap = add(add(sim, "label", "Lebar potong (mm)"), "input");
        gap.type = "number";
        gap.min = 0;
        gap.max = 20;
        gap.value = 3;
        const rotation = add(add(sim, "label", "Izinkan rotasi 90°"), "input");
        rotation.type = "checkbox";
        rotation.checked = true;
        const result = add(sim, "div");
        function recalc() {
          result.replaceChildren();
          if (!gap.value || !gap.checkValidity()) {
            add(result, "p", "Isi bilangan bulat 0–20 mm");
            return;
          }
          const { sheets, pending } = nestPanels(
            parts,
            gap.valueAsNumber,
            rotation.checked,
          );
          add(
            result,
            "b",
            `${pending.length ? "Estimasi parsial" : "Estimasi"}: ${sheets.length} lembar · ${pending.reduce((n, p) => n + p.count, 0)} panel belum tertata`,
          );
          for (const p of pending)
            add(
              result,
              "p",
              `#${p.object} ${p.part}: ${p.count} × ${p.w}×${p.h} mm — tinjau ukuran atau rotasi`,
            );
          sheets.forEach((s, i) => {
            const group = add(result, "details");
            add(
              group,
              "summary",
              `${i + 1}. ${s.stock} · ${s.cuts.length} panel · sisa bruto ${(s.unused / 1e6).toFixed(3)} m²`,
            );
            const canvas = add(group, "canvas");
            canvas.width = 305;
            canvas.height = 610;
            canvas.style.cssText = "max-width:100%;height:auto;background:#eee";
            const ctx = canvas.getContext("2d");
            s.cuts.forEach((c, j) => {
              ctx.fillStyle = j % 2 ? "#345a60" : "#82542d";
              ctx.fillRect(c.x / 4, c.y / 4, c.w / 4, c.h / 4);
              ctx.fillStyle = "#fff";
              ctx.fillText(String(j + 1), c.x / 4 + 3, c.y / 4 + 12);
              add(
                group,
                "p",
                `${j + 1}. #${c.object} ${c.part} · ${c.w}×${c.h} mm · X ${c.x}, Y ${c.y}`,
              );
            });
          });
        }
        sim.oninput = recalc;
        recalc();
        for (const values of [headings, ...parts]) {
          const tr = add(grid, "tr");
          for (const value of values)
            add(tr, values === headings ? "th" : "td", value);
        }
        add(details, "button", "Unduh CSV panel").onclick = () => {
          const csv = [headings, ...parts].map((r) => r.join(";")).join("\r\n");
          const a = document.createElement("a");
          a.download = `panel-bruto-revisi-${index + 1}.csv`;
          a.href = URL.createObjectURL(
            new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
          );
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        };
      }
      if (recipe === "cabinet-v2")
        add(
          f,
          "p",
          "Estimasi bruto, bukan daftar potong. Bodi: dua sisi, atas dan bawah. Pintu maks. 60 cm, 1 handle, 2 engsel (4 jika tinggi > 1,5 m). Edging keliling pintu. Top table khusus kitchen set. Belum termasuk rak, sekat, laci, upah dan susut.",
        );
    }
    const inputs = surveyBoq(p, recipe).map((l) => {
      const box = add(f, "div");
      add(box, "b", `${l.name} · ${l.volume} ${l.unit}`);
      function number(label, min) {
        const el = add(add(box, "label", label), "input");
        el.type = "number";
        el.step = el.min = min;
        el.required = true;
        return el;
      }
      const factor = number("Koefisien", "0.001");
      factor.defaultValue = "1";
      const price = number("Rp / " + l.unit, "1");
      const matches = matchingQuotes(state.quotes, l);
      let sourceSelect;
      if (matches.length && !locked) {
        sourceSelect = add(
          add(box, "label", "Penawaran aktif · termurah dahulu"),
          "select",
        );
        for (const q of matches)
          sourceSelect.add(
            new Option(
              `${rp(q.price)} · ${q.sku} · ${q.party} · ${q.doc}`,
              q.doc,
            ),
          );
        sourceSelect.add(new Option("Harga manual", ""));
        const useQuote = () => {
          const q = matches.find((v) => v.doc === sourceSelect.value);
          price.readOnly = !!q;
          price.value = q ? q.price : "";
        };
        useQuote();
        sourceSelect.onchange = () => {
          useQuote();
          f.oninput();
        };
      } else if (!locked)
        add(
          box,
          "small",
          "Belum ada harga cocok · isi manual atau buka Logistik → Pemasok.",
        );
      return { factor, price, sourceSelect, volume: l.volume };
    });
    const total = add(f, "strong", "Isi harga satuan");
    f.oninput = () => {
      try {
        total.textContent =
          "Total " +
          rp(
            inputs.reduce(
              (n, i) =>
                n +
                planAmount({
                  volume: i.volume,
                  factor: i.factor.valueAsNumber,
                  price: i.price.valueAsNumber,
                }),
              0,
            ),
          );
      } catch {
        total.textContent = "Lengkapi harga dan koefisien yang valid";
      }
    };
    f.oninput();
    if (locked) {
      add(f, "p", "RAB terkunci atau revisi sudah diimpor.");
      f.onsubmit = (e) => e.preventDefault();
    } else {
      const submit = add(
        f,
        "button",
        tab === 0 ? "Simpan harga draf RAB" : "Tambahkan semua ke RAB",
      );
      f.onsubmit = async (e) => {
        e.preventDefault();
        submit.disabled = true;
        try {
          await save({
            type: "surveyPlan",
            recipe,
            source,
            doc: "BOQ-" + crypto.randomUUID(),
            rates: inputs.map(({ factor, price, sourceSelect }) => ({
              ...(sourceSelect?.value ? { quote: sourceSelect.value } : {}),
              factor: factor.valueAsNumber,
              price: price.valueAsNumber,
            })),
          });
          render();
          $("output").textContent = "Komponen tersimpan di Anggaran.";
        } catch (err) {
          error(err);
          submit.disabled = false;
        }
      };
    }
    if (tab === 29) panel.scrollIntoView();
  }
  if (tab === 29) {
    const frame = add($("#actions"), "iframe");
    frame.id = "studioFrame";
    frame.src = "./field-survey.html";
    frame.title = "Studio survei";
    frame.allow = "camera; xr-spatial-tracking";
    frame.style.cssText = "width:100%;height:82vh;border:0";
    const panel = add($("#actions"), "div");
    const list = () => {
      while (table.rows.length > 1) table.deleteRow(1);
      for (const [index, r] of [...rows.entries()]
        .reverse()
        .filter(([, r]) => r.payload.type === "surveyDesign")) {
        const p = r.payload.payload;
        const { w, d, h } = p.design.room;
        row([
          index + 1,
          p.room.roomName,
          p.surveyor,
          `${w} × ${d} × ${h}`,
          p.design.items.length,
          p.design.paint,
          "",
        ]);
        const b = add(
          table.rows[table.rows.length - 1].lastChild,
          "button",
          "Buka",
        );
        add(b.parentNode, "button", "Hitung BOQ").onclick = () =>
          preview(panel, r.payload.doc, p, index);
        if (!approved) {
          const finalize = add(b.parentNode, "button", "Finalkan → RAB");
          finalize.onclick = async () => {
            finalize.disabled = true;
            try {
              await save({
                type: "surveyFinal",
                doc: "FINAL-" + crypto.randomUUID(),
                source: r.payload.doc,
              });
              tab = 0;
              render();
              $("output").textContent =
                "Desain final masuk draf RAB. Lengkapi harga sebelum pengesahan.";
            } catch (err) {
              error(err);
              finalize.disabled = false;
            }
          };
        }
        b.onclick = () => {
          frame.contentWindow.postMessage(
            { kind: "studio-load", payload: p },
            location.origin,
          );
          frame.scrollIntoView();
        };
      }
    };
    list();
    const abort = new AbortController();
    const observer = new MutationObserver(() => {
      if (!frame.isConnected) {
        abort.abort();
        observer.disconnect();
      }
    });
    observer.observe($("#actions"), { childList: true });
    const projectUrl = url;
    let queue = Promise.resolve();
    window.addEventListener(
      "message",
      (event) => {
        if (
          event.origin !== location.origin ||
          event.source !== frame.contentWindow ||
          event.data?.kind !== "studio-save" ||
          !frame.isConnected
        )
          return;
        const { payload, serial } = event.data;
        queue = queue.then(async () => {
          if (!frame.isConnected || url !== projectUrl) return;
          let ok = false,
            message;
          try {
            await save({
              type: "surveyDesign",
              doc: "DS-" + crypto.randomUUID(),
              payload,
            });
            ok = true;
            message = token
              ? "Tersimpan di proyek cloud."
              : "Tersimpan di dashboard demo lokal.";
            list();
          } catch (err) {
            message = "Belum tersimpan: " + err.message;
          }
          frame.contentWindow?.postMessage(
            { kind: "studio-result", serial, ok, message },
            location.origin,
          );
        });
      },
      { signal: abort.signal },
    );
    return;
  }
  if (tab === 28) {
    const active = statements.filter((s) => !s.void),
      pending = active.filter((s) => !s.match),
      open = bankEntries.filter((j) => !j.match),
      paired = matches.filter((m) => !m.undo);
    const net = (list) =>
      list.reduce(
        (n, x) => n + (x.direction === "Masuk" ? x.amount : -x.amount),
        0,
      );
    const area = $("section");
    const summary = add(
      area,
      "p",
      `Mutasi rekening ${rp(net(active))} · Jurnal bank ${rp(net(bankEntries))} · Selisih ${rp(net(active) - net(bankEntries))}`,
    );
    table.before(summary);
    const note = add(
      area,
      "p",
      `Belum cocok: ${pending.length} mutasi dan ${open.length} jurnal. Nilai bersih tanpa saldo awal, hanya untuk proyek ini.`,
    );
    table.before(note);
    const byDoc = new Map(matches.map((m) => [m.doc, m]));
    for (const s of statements)
      row([
        s.date,
        s.doc,
        s.reason,
        s.direction,
        rp(s.amount),
        byDoc.get(s.match)?.reference ?? "—",
        s.void ? "Dibatalkan" : s.match ? "Cocok" : "Belum cocok",
        s.void ?? s.match ?? "—",
        s.batch ?? "—",
      ]);
    for (const j of open)
      row([
        "—",
        "—",
        "Jurnal tanpa pasangan",
        j.direction,
        rp(j.amount),
        j.doc,
        "Belum cocok",
        "—",
      ]);
    bankImport();
    form("bankLine", "Mutasi rekening manual", [
      ["date", "Tanggal bank"],
      ["direction", "Arah", ["Masuk", "Keluar"]],
      amount,
      ["reason", "Keterangan"],
    ]);
    if (pending.length && open.length) {
      form("bankMatch", "Cocokkan satu ke satu", [
        ["statement", "Ref. bank", pending.map((s) => s.doc)],
        ["reference", "Bukti jurnal", open.map((j) => j.doc)],
      ]);
      const f = $("#actions form:last-child"),
        ref = f.elements.reference;
      const filter = () => {
        const line = pending[f.elements.statement.selectedIndex];
        ref.replaceChildren();
        for (const j of open)
          if (j.amount === line.amount && j.direction === line.direction)
            add(ref, "option", j.doc);
        f.querySelector("button").disabled = !ref.length;
        if (!ref.length) add(ref, "option", "Tidak ada pasangan");
      };
      f.elements.statement.onchange = filter;
      filter();
    }
    if (paired.length)
      form("bankUndo", "Batalkan pencocokan", [
        ["reference", "Bukti kontrol", paired.map((m) => m.doc)],
        ["reason", "Alasan"],
      ]);
    if (pending.length)
      form("bankVoid", "Batalkan mutasi salah input", [
        ["reference", "Ref. bank", pending.map((s) => s.doc)],
        ["reason", "Alasan"],
      ]);
    return;
  }
  if (tab === 21) {
    const area = $("section");
    table.remove();
    const panel = add(area, "div");
    panel.className = "charts";
    const metrics = [
      ["Penagihan kontrak", revenue, k.contracted],
      ["Penerimaan pelanggan", k.received, k.contracted],
      ["Realisasi RAB", actual, budget],
      ["Biaya + stok + sisa PO", k.exposure, budget],
    ];
    for (const [label, value, total] of metrics) {
      const box = add(panel, "div");
      add(box, "span", label);
      add(
        box,
        "strong",
        total
          ? ((100 * value) / total).toLocaleString("id-ID", {
              maximumFractionDigits: 1,
            }) + "%"
          : "—",
      );
      const bar = add(box, "progress");
      bar.max = total || 1;
      bar.value = value;
      bar.setAttribute("aria-label", label);
      add(box, "div", rp(value) + " / " + rp(total));
    }
    add(area, "h3", "Perlu ditinjau");
    if (!lines.length)
      add(area, "p", "Mulai dengan menambahkan komponen di RAB & AHSP.");
    else if (!k.alerts.length)
      add(area, "p", "Tidak ada peringatan dari batas yang dipantau.");
    for (const msg of k.alerts) add(area, "p", msg).className = "warning";
    add(
      area,
      "p",
      `Skenario kebutuhan dana: ${rp(k.gap)} · utang + pajak + sisa PO dikurangi piutang tertagih, minimum nol. Belum memperhitungkan kas awal, retensi atau jadwal jatuh tempo.`,
    );
    const chart = add(area, "table");
    for (const [i, l] of [...lines]
      .sort((a, b) => b.actual - b.amount - (a.actual - a.amount))
      .slice(0, 5)
      .entries()) {
      if (!i) {
        const tr = add(chart, "tr");
        for (const key of ["Komponen", "RAB awal", "Realisasi", "Sisa"])
          add(tr, "th", key);
      }
      const tr = add(chart, "tr");
      for (const v of [
        l.id + " · " + l.name,
        rp(l.amount),
        rp(l.actual),
        rp(l.amount - l.actual),
      ])
        add(tr, "td", v);
    }
    return;
  }
  if (tab === 22) {
    const show = (projects) => {
      const keys = [
        "contracted",
        "budget",
        "actual",
        "revenue",
        "result",
        "netCash",
        "receivable",
        "payable",
      ];
      for (const p of projects)
        row([
          p.code,
          p.name,
          ...keys.map((key) => rp(p[key])),
          p.alerts.length,
        ]);
      row([
        "Σ",
        "Total proyek",
        ...keys.map((key) => rp(projects.reduce((n, p) => n + p[key], 0))),
        projects.reduce((n, p) => n + p.alerts.length, 0),
      ]);
    };
    if (!token) show([{ code: "Lokal", name: "Simulasi", ...k }]);
    else
      fetch(url + "&view=portfolio", {
        headers: authHeaders(),
      })
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw Error(data.error);
          show(data.projects);
        })
        .catch((e) => {
          if (table.isConnected) error(e);
        });
    add(
      $("section"),
      "p",
      "Agregat proyek dalam organisasi, tanpa eliminasi antarproyek atau biaya kantor pusat.",
    );
    return;
  }
  if (tab === 23) {
    crews.forEach((c) => row([c.code, c.name, rp(c.price)]));
    form("crew", "Daftar regu", [
      ["name", "Nama regu"],
      ["price", "Tarif per OH", 1],
    ]);
    add(
      $("section"),
      "p",
      "Gunakan kode regu, bukan data pribadi. Data terlihat oleh anggota aktif organisasi.",
    );
    return;
  }
  if (tab === 24) {
    for (const s of shifts)
      row([
        s.doc,
        s.period,
        s.crew,
        s.id,
        s.quantity,
        rp(s.gross),
        s.posted ? rp(s.tax) : "—",
        s.posted ? rp(s.net) : "—",
        s.posted ?? "Menunggu",
      ]);
    const wages = lines.filter(
      (l) => l.category === "Upah" && l.unit.toUpperCase() === "OH",
    );
    if (approved && crews.length && wages.length)
      form("timesheet", "Rekap orang-hari", [
        period,
        ["crew", "Regu", crews.map((c) => c.code)],
        ["id", "Upah (OH)", wages.map((l) => l.id)],
        ["quantity", "Jumlah OH", 0.001],
      ]);
    else
      add(
        $("section"),
        "p",
        "Daftarkan regu dan sahkan RAB berisi Upah dengan satuan OH.",
      );
    const pending = shifts.filter((s) => !s.posted);
    if (pending.length)
      form("payroll", "Posting upah", [
        ["reference", "Bukti rekap", pending.map((s) => s.doc)],
        ["tax", "Pajak terverifikasi (Rp)", 1],
      ]);
    add(
      $("section"),
      "p",
      "Potongan diisi manual, bukan kalkulasi pajak otomatis. Bayar neto melalui Utang & pembayaran. Jangan catat juga sebagai tagihan jasa.",
    );
    return;
  }
  if (tab === 25) {
    for (const a of assets)
      row([
        a.doc,
        a.name,
        a.id,
        a.period,
        rp(a.amount),
        a.posted + "/" + a.months,
        rp(a.accumulated),
        rp(a.amount - a.accumulated),
      ]);
    const tools = lines.filter((l) => l.category === "Alat");
    if (approved && tools.length)
      form("asset", "Perolehan kredit", [
        ["id", "Komponen alat", tools.map((l) => l.id)],
        ["name", "Aset"],
        party,
        period,
        amount,
        ["months", "Masa manfaat (bulan)", 1],
      ]);
    else
      add(
        $("section"),
        "p",
        "Sahkan RAB dengan komponen Alat terlebih dahulu.",
      );
    const active = assets.filter((a) => a.posted < a.months);
    if (active.length)
      form("depreciate", "Penyusutan garis lurus", [
        ["reference", "Bukti aset", active.map((a) => a.doc)],
        period,
      ]);
    return;
  }
  if (tab === 26) {
    for (const j of journal.filter(
      (j) => j.debit.startsWith("2300") || j.credit.startsWith("2300"),
    ))
      row([
        j.doc,
        j.id,
        rp(j.credit.startsWith("2300") ? j.amount : 0),
        rp(j.debit.startsWith("2300") ? j.amount : 0),
      ]);
    add($("section"), "p", "Sisa pajak upah: " + rp(taxDue));
    if (taxDue)
      form("remit", "Catat setoran bank", [
        amount,
        ["reason", "Referensi setoran"],
      ]);
    return;
  }
  if (tab === 27) {
    for (const c of closes) {
      const snapshot = ledger(events.slice(0, c.seq));
      row([
        c.period,
        c.doc,
        c.seq,
        rp(snapshot.revenue),
        rp(snapshot.actual),
        rp(snapshot.report.result),
        rp(
          snapshot.report.netCash ??
            snapshot.report.inflow - snapshot.report.outflow,
        ),
        c.reason,
      ]);
    }
    add(
      $("section"),
      "p",
      "Snapshot kumulatif sampai nomor urut bukti. Mengunci periode upah dan aset. Transaksi lain yang dicatat kemudian tidak mengubah snapshot. Bukan penutupan fiskal.",
    );
    form("close", "Kunci periode", [period, ["reason", "Catatan pemeriksaan"]]);
    return;
  }
  if (tab === 16) {
    for (const l of lines)
      row([
        l.id,
        l.work,
        l.name,
        rp(l.actual),
        rp(l.recognized),
        rp(l.actual - l.recognized),
      ]);
    const available = lines.filter((l) => l.actual > l.recognized);
    if (invoices.length && available.length)
      form("cogs", "Akui harga pokok", [
        ["id", "Kode komponen", available.map((l) => l.id)],
        ["invoice", "Invoice termin", invoices.map((i) => i.doc)],
        amount,
        ["reason", "Dasar alokasi"],
      ]);
    else
      add(
        $("section"),
        "p",
        "Pengakuan memerlukan invoice termin dan biaya berjalan yang belum dialokasikan.",
      );
    for (const p of postings)
      add(
        $("section"),
        "p",
        `${p.doc} · ${p.invoice} · ${p.id} · ${rp(p.amount)} · ${p.reason}${p.reversal ? " · Dibalik: " + p.reversal : ""}`,
      );
    const active = postings.filter((p) => !p.reversal);
    if (active.length)
      form("reverseCogs", "Balik seluruh bukti HPP", [
        ["reference", "Nomor HPP", active.map((p) => p.doc)],
        ["reason", "Alasan koreksi"],
      ]);
    return;
  }
  if (tab === 17) {
    if (!balances.length) {
      add($("section"), "p", "Belum ada jurnal.");
      return;
    }
    const label = document.createElement("label");
    label.textContent = "Pilih akun";
    table.before(label);
    const select = add(label, "select");
    balances.forEach((a) => add(select, "option", a.name));
    select.onchange = () => {
      while (table.rows.length > 1) table.deleteRow(1);
      for (const e of accountEntries(journal, select.value))
        row([
          e.doc,
          e.id,
          e.other,
          rp(e.debit),
          rp(e.credit),
          rp(Math.abs(e.balance)) + (e.balance < 0 ? " K" : " D"),
        ]);
    };
    select.onchange();
    return;
  }
  if (tab === 18) {
    for (const [key, value] of [
      ["Pendapatan termin", revenue],
      ["Harga pokok diakui", report.cost],
      ["Laba kotor", report.gross],
      ["Selisih stok bersih", report.stockVariance],
      ["Hasil proyek sebelum pajak", report.result],
      ["Biaya berjalan belum dibebankan", report.wip],
    ])
      row([key, rp(value)]);
    add(
      $("section"),
      "p",
      "Kumulatif proyek, bukan laba bersih perusahaan. Hasil sementara bergantung pada alokasi harga pokok.",
    );
    return;
  }
  if (tab === 19) {
    for (const a of report.cash)
      row([a.name, rp(a.debit), rp(a.credit), rp(a.debit - a.credit)]);
    row([
      "Total",
      rp(report.inflow),
      rp(report.outflow),
      rp(report.inflow - report.outflow),
    ]);
    add(
      $("section"),
      "p",
      "Mutasi sejak awal proyek tanpa saldo awal perusahaan.",
    );
    return;
  }
  if (tab === 20) {
    for (const a of balances) {
      if (a.name.startsWith("1")) row(["Aset", a.name, rp(a.debit - a.credit)]);
      if (a.name.startsWith("2"))
        row(["Liabilitas", a.name, rp(a.credit - a.debit)]);
    }
    row(["Hasil berjalan", "Sebelum pajak", rp(report.result)]);
    row(["Total aset proyek", "", rp(report.assets)]);
    row(["Liabilitas + hasil", "", rp(report.liabilities + report.result)]);
    add(
      $("section"),
      "p",
      "Posisi kumulatif dari transaksi proyek saja. Saldo kas negatif menunjukkan arus keluar bersih, bukan saldo bank.",
    );
    return;
  }
  if (tab === 30) {
    if (!contracts.length)
      add(
        $("#actions"),
        "p",
        "Daftarkan SPK di Komersial → Kontrak & DP dahulu.",
      );
    else
      form("workOrder", "Perintah kerja workshop", [
        ["contract", "SPK", contracts.map((c) => c.doc)],
        ["name", "Paket pekerjaan"],
        ["lead", "Penanggung jawab"],
        ["date", "Target selesai"],
      ]);
    for (const job of state.jobs) {
      row([
        job.doc,
        job.contract,
        job.party,
        job.name,
        job.lead,
        job.date,
        job.status,
      ]);
      const options = nextStages[job.status];
      if (options.length) {
        form("workStage", `Progres ${job.doc} · ${job.name}`, [
          ["order", "Perintah kerja", [job.doc]],
          ["stage", "Tahap berikutnya", options],
          ["reason", "Catatan / bukti pemeriksaan"],
        ]);
      }
      const history = add($("#actions"), "details");
      add(history, "summary", `${job.doc} · ${job.status} · riwayat`);
      for (const h of job.history)
        add(history, "p", `${h.doc} · ${h.stage} · ${h.reason}`);
    }
    return;
  }
  if (tab === 13) {
    customers.forEach((c) => row([c.code, c.party, c.contact]));
    form("customer", "Pelanggan proyek", [
      ["party", "Nama pelanggan"],
      ["contact", "Kontak"],
    ]);
    return;
  }
  if (tab === 14) {
    if (approved && customers.length) {
      const f = form(
        "quotation",
        "Penawaran · seluruh RAB disahkan (sebelum pajak)",
        [
          ["customer", "Kode pelanggan", customers.map((c) => c.code)],
          ["name", "Lingkup pekerjaan"],
          ["date", "Tanggal penawaran"],
          ["validUntil", "Berlaku sampai"],
          ["terms", "Ketentuan pembayaran"],
          ["overhead", "Biaya tambahan di luar RAB (Rp)", 1],
          ["method", "Metode", ["Markup", "Margin"]],
          ["percent", "Persentase sebelum diskon", 0.01],
          ["discount", "Diskon (Rp)", 1],
        ],
      );
      const field = (k) => f.elements.namedItem(k);
      for (const k of ["overhead", "percent", "discount"]) {
        field(k).min = "0";
        field(k).value = "0";
      }
      const result = add(f, "div");
      f.oninput = () => {
        result.replaceChildren();
        try {
          const q = productionPrice(lines, {
            overhead: field("overhead").valueAsNumber,
            method: field("method").value,
            percent: field("percent").valueAsNumber,
            discount: field("discount").valueAsNumber,
          });
          for (const [label, value] of Object.entries(q.categories))
            if (value) add(result, "div", `${label}: ${rp(value)}`);
          add(
            result,
            "p",
            `RAB awal ${rp(q.direct)} · Estimasi HPP ${rp(q.cost)} · Bruto ${rp(q.gross)}`,
          );
          add(result, "strong", `Harga jual ${rp(q.amount)}`);
          add(
            result,
            "p",
            `Laba ${rp(q.profit)} · Margin setelah diskon ${q.margin.toFixed(2)}%`,
          );
          if (q.profit < 0)
            add(result, "b", "Harga di bawah estimasi biaya. Kurangi diskon.");
        } catch (err) {
          add(result, "p", err.message);
        }
      };
      f.oninput();
      add(
        f,
        "small",
        "Tidak termasuk tambahan plafon atau pajak. Jangan ulangi biaya yang sudah ada di RAB. Penawaran tidak membuat jurnal.",
      );
    }
    for (const q of state.quotations) {
      const box = add($("#actions"), "div");
      add(box, "h3", `${q.doc} · ${q.party}`);
      add(
        box,
        "p",
        `${q.name} · HPP estimasi ${rp(q.cost)} · ${q.method} ${q.percent}% · Diskon ${rp(q.discount)}`,
      );
      add(
        box,
        "b",
        `Harga jual ${rp(q.amount)} · Margin ${q.margin.toFixed(2)}%`,
      );
      add(box, "button", "Pratinjau / PDF").onclick = () => customerCopy(q);
      add(box, "button", "Unduh penawaran").onclick = () => {
        const a = document.createElement("a");
        a.download = "Penawaran-" + q.doc + ".txt";
        a.href = URL.createObjectURL(
          new Blob(
            [
              [
                "FORMA ELAN · PENAWARAN",
                `Nomor: ${q.doc}`,
                ...(q.date
                  ? [
                      `Tanggal: ${q.date} · Berlaku sampai ${q.validUntil}`,
                      `Ketentuan: ${q.terms}`,
                    ]
                  : []),
                `Kepada: ${q.party}`,
                `Lingkup: ${q.name}`,
                `Harga bruto: ${rp(q.gross)}`,
                `Diskon: ${rp(q.discount)}`,
                `Total sebelum pajak: ${rp(q.amount)}`,
              ].join("\r\n"),
            ],
            { type: "text/plain;charset=utf-8" },
          ),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      };
      if (q.contract) add(box, "p", "SPK: " + q.contract);
      else
        add(box, "button", "Siapkan SPK").onclick = () => {
          const contract = Array.from(
            $("#actions").querySelectorAll("form"),
          ).find((el) => el.elements.namedItem("quotation"));
          for (const key of ["customer", "name", "amount", "quotation"])
            contract.elements.namedItem(key).value =
              key === "quotation" ? q.doc : q[key];
          contract.elements.namedItem("doc").focus();
        };
    }

    contracts.forEach((c) =>
      row([
        c.doc,
        c.party,
        c.name,
        rp(c.amount),
        rp(c.billed),
        rp(c.amount - c.billed),
        rp(c.advance),
        rp(c.received),
      ]),
    );
    if (approved && customers.length) {
      const spk = form("contract", "Kontrak / SPK", [
        ["customer", "Kode pelanggan", customers.map((c) => c.code)],
        ["name", "Lingkup pekerjaan"],
        amount,
      ]);
      const ref = add(
        add(spk, "label", "Ref. penawaran (kosong untuk SPK manual)"),
        "input",
      );
      ref.name = "quotation";
    } else
      add(
        $("section"),
        "p",
        "Sahkan RAB dan daftarkan pelanggan terlebih dahulu.",
      );
    const available = contracts.filter((c) => c.amount > c.billed + c.advance);
    if (available.length)
      form("advance", "Catat uang muka diterima", [
        ["contract", "Kontrak", available.map((c) => c.doc)],
        method,
        amount,
      ]);
    return;
  }
  if (tab === 15) {
    invoices.forEach((i) =>
      row([
        i.doc,
        i.contract,
        i.party,
        i.certificate,
        rp(i.amount),
        rp(i.applied),
        rp(i.held),
        rp(i.paid),
        rp(i.remaining),
        i.release ?? "—",
      ]),
    );
    const open = contracts.filter((c) => c.billed < c.amount),
      due = invoices.filter((i) => i.remaining),
      locked = invoices.filter((i) => i.held);
    add(
      $("section"),
      "p",
      "Hanya untuk progres yang sudah disahkan dan layak diakui sebagai pendapatan. Isi 0 jika tanpa DP atau retensi.",
    );
    if (!contracts.length)
      add($("section"), "p", "Tambahkan kontrak melalui Kontrak & DP.");
    if (open.length)
      form("invoice", "Tagih termin", [
        ["contract", "Kontrak", open.map((c) => c.doc)],
        ["certificate", "Nomor BA progres"],
        ["amount", "Bruto (Rp)", 1],
        ["applied", "Potongan DP (Rp)", 1],
        ["retention", "Retensi (Rp)", 1],
      ]);
    if (due.length)
      form("receipt", "Catat penerimaan", [
        ["invoice", "Invoice", due.map((i) => i.doc)],
        method,
        amount,
      ]);
    if (locked.length)
      form("release", "Lepas seluruh retensi", [
        ["invoice", "Invoice", locked.map((i) => i.doc)],
        ["reason", "Dasar pelepasan"],
      ]);
    return;
  }
  if (tab === 11) {
    for (const c of counts)
      row([
        c.doc,
        c.location,
        c.id,
        c.book / 1000,
        c.physical / 1000,
        c.delta / 1000,
        materials.get(c.id).unit,
        c.reason,
        c.decision ?? (c.stale ? "Perlu hitung ulang" : "Menunggu"),
        c.approval ?? "—",
      ]);
    if (!approved || !mat.length) {
      add($("section"), "p", "Sahkan RAB berisi material terlebih dahulu.");
      return;
    }
    form("count", "Hitung fisik", [
      ["id", "Material", mat],
      locationField,
      ["quantity", "Stok fisik", 0.001],
      ["reason", "Catatan"],
    ]);
    const pending = counts.filter((c) => !c.decision && !c.stale);
    if (pending.length)
      form("reconcile", "Tinjauan manajer", [
        ["count", "Bukti opname", pending.map((c) => c.doc)],
        ["decision", "Keputusan", ["Tolak", "Setujui"]],
        ["reason", "Alasan"],
      ]);
    add(
      $("section"),
      "p",
      "Nilai selisih memakai biaya rata-rata proyek saat persetujuan, atau harga RAB bila stok kosong.",
    );
    return;
  }
  if (tab === 12) {
    for (const i of issues)
      row([
        i.doc,
        i.id,
        materials.get(i.id).name,
        i.left / 1000,
        materials.get(i.id).unit,
        rp(i.value),
      ]);
    const open = issues.filter((i) => i.left > 0);
    if (open.length)
      form("return", "Kembali ke gudang", [
        ["issue", "Bukti pemakaian", open.map((i) => i.doc)],
        locationField,
        qty,
        ["reason", "Alasan"],
      ]);
    else
      add(
        $("section"),
        "p",
        "Tidak ada sisa pemakaian yang dapat dikembalikan.",
      );
    return;
  }
  if (tab === 9) {
    for (const w of warehouses) {
      const stock = bins.filter((b) => b.location === w.code);
      if (!stock.length) row([w.code, w.name, "—", "Belum ada mutasi", 0, "—"]);
      for (const b of stock)
        row([
          w.code,
          w.name,
          b.id,
          materials.get(b.id).name,
          b.balance / 1000,
          materials.get(b.id).unit,
        ]);
    }
    form("warehouse", "Gudang baru", [["name", "Nama lokasi"]]);
    if (approved && locations.length > 1 && mat.length)
      form("transfer", "Transfer langsung dalam proyek", [
        ["id", "Material", mat],
        locationField,
        ["destination", "Gudang tujuan", locations],
        qty,
      ]);
    return;
  }
  if (tab === 10) {
    for (const m of movements)
      row([
        m.doc,
        m.location,
        m.id,
        Math.max(m.delta, 0) / 1000,
        Math.max(-m.delta, 0) / 1000,
        m.balance / 1000,
        materials.get(m.id).unit,
      ]);
    if (!movements.length)
      add($("section"), "p", "Belum ada penerimaan atau pemakaian material.");
    return;
  }
  if (tab === 8) {
    for (const l of lines.filter((l) => l.category === "Material")) {
      const remaining = Number(
        (l.need + (l.extraQty - l.reserved) / 1000).toFixed(6),
      );
      row([
        l.id,
        l.name,
        l.need + " " + l.unit,
        l.extraQty / 1000,
        l.reserved / 1000,
        remaining,
        rp(l.amount),
        rp(l.limit),
        rp(l.committed),
        rp(l.limit - l.committed),
      ]);
      if (remaining < 0 || l.committed > l.limit)
        table.lastChild.style.color = "#a02715";
    }
    add(
      $("section"),
      "p",
      "PR mencadangkan volume, PO mencadangkan nilai. Penerimaan langsung lama ikut dihitung. Tambahan plafon tidak mengubah RAB awal atau jurnal.",
    );
    if (approved && mat.length)
      form(
        "extension",
        "Otorisasi tambahan · Manajer / Owner (isi 0 jika tetap)",
        [
          ["id", "Kode material", mat],
          ["quantity", "Tambahan volume", 0.001],
          ["amount", "Tambahan Rp", 1],
          ["reason", "Alasan persetujuan"],
        ],
      );
    return;
  }
  if (tab === 7) {
    suppliers.forEach((v) => row([v.code, v.party, v.contact]));
    form("supplier", "Daftarkan pemasok proyek", [
      ["party", "Nama pemasok"],
      ["contact", "Kontak"],
    ]);
    const master = add($("#actions"), "div");
    add(master, "h3", "Master material & harga proyek");
    add(
      master,
      "p",
      "Gunakan satu SKU untuk spesifikasi dan satuan yang sama. Penawaran baru mengganti harga aktif SKU dari pemasok tersebut. Untuk kemasan, masukkan harga per kemasan dan isi dalam satuan RAB. Contoh: lembar 1.220 × 2.440 mm = 2,9768 m². Harga dasar dibulatkan ke rupiah terdekat.",
    );
    const activeQuotes = state.quotes.filter((q) => q.active);
    if (suppliers.length) {
      const qf = form("materialQuote", "Catat harga pemasok", [
        ["vendor", "Kode pemasok", suppliers.map((v) => v.code)],
        ["sku", "SKU material"],
        ["name", "Spesifikasi persis seperti BOQ"],
        ["unit", "Satuan RAB"],
        [
          "packUnit",
          "Kemasan",
          [
            "Tanpa kemasan",
            "lembar",
            "roll",
            "batang",
            "kotak",
            "kaleng",
            "set",
            "sak",
            "pak",
            "dus",
          ],
        ],
        ["packSize", "Isi per kemasan (satuan RAB)", 0.000001],
        ["price", "Rp per kemasan / satuan lepas", 1],
      ]);
      const packUnit = qf.elements.namedItem("packUnit"),
        packSize = qf.elements.namedItem("packSize");
      packUnit.onchange = () => {
        packSize.disabled = packUnit.selectedIndex === 0;
        packSize.value = "";
      };
      packUnit.onchange();
      const pick = add(
        add(master, "label", "Ambil spesifikasi dari draf atau master"),
        "select",
      );
      pick.add(new Option("Pilih spesifikasi…", ""));
      const specs = new Map();
      for (const l of [
        ...state.drafts.flatMap((d) => d.items),
        ...state.quotes,
      ])
        specs.set(JSON.stringify([l.name, l.unit, l.sku || ""]), l);
      for (const [key, l] of specs)
        pick.add(new Option(`${l.sku || "Draf"} · ${l.name} / ${l.unit}`, key));
      pick.onchange = () => {
        const l = specs.get(pick.value);
        if (!l) return;
        for (const k of ["name", "unit", "sku"])
          qf.elements.namedItem(k).value = l[k] || "";
        qf.elements.namedItem("price").value = "";
        packUnit.value = l.packUnit || "Tanpa kemasan";
        packUnit.onchange();
        packSize.value = l.packSize || "";
      };
    }
    if (activeQuotes.length)
      form("withdrawQuote", "Nonaktifkan penawaran", [
        ["quote", "Nomor penawaran", activeQuotes.map((q) => q.doc)],
        ["reason", "Alasan"],
      ]);
    if (state.quotes.length) {
      const history = add($("#actions"), "div");
      history.style.overflowX = "auto";
      add(history, "h3", "Riwayat harga · terbaru dahulu");
      const grid = add(history, "table");
      const header = add(grid, "tr");
      for (const h of [
        "Bukti",
        "SKU",
        "Spesifikasi",
        "Satuan",
        "Pemasok",
        "Kemasan",
        "Harga dasar",
        "Status",
      ])
        add(header, "th", h);
      for (const q of [...state.quotes].reverse()) {
        const tr = add(grid, "tr");
        for (const v of [
          q.doc,
          q.sku,
          q.name,
          q.unit,
          q.party,
          q.packUnit
            ? `${rp(q.packPrice)} / ${q.packUnit} (${q.packSize} ${q.unit})`
            : "Lepas",
          rp(q.price),
          q.active ? "Aktif" : "Arsip",
        ])
          add(tr, "td", v);
      }
    }
    return;
  }
  if (tab === 6) {
    const byPO = new Map(orders.map((o) => [o.po, o]));
    for (const r of requests) {
      const o = byPO.get(r.po);
      const received = o?.received ?? 0;
      row([
        r.pr,
        r.id,
        r.name,
        r.ordered / 1000 + " " + r.unit,
        r.po ?? "—",
        o?.party ?? "—",
        o ? rp(o.price) : "—",
        o ? rp(o.total) : "—",
        received / 1000,
        (r.ordered - received) / 1000,
        !o
          ? "Menunggu PO"
          : received === r.ordered
            ? "Lengkap"
            : received
              ? "Sebagian"
              : "Dipesan",
      ]);
    }
    if (!approved || !mat.length) {
      add(
        $("section"),
        "p",
        "Tambahkan material di RAB dan sahkan anggaran terlebih dahulu.",
      );
      return;
    }
    const needs = materialNeeds(state);
    const planBox = add($("#actions"), "div");
    planBox.style.cssText = "min-width:0;max-width:100%;grid-column:1/-1";
    add(planBox, "h3", "Kebutuhan bersih material");
    add(
      planBox,
      "p",
      "Per komponen RAB, seluruh gudang proyek. Kekurangan = kebutuhan termasuk tambahan − terpakai − stok − PR tanpa PO − sisa PO. Stok antaralokasi tidak digabung meski SKU sama.",
    );
    const wrap = add(planBox, "div");
    wrap.style.overflowX = "auto";
    const grid = add(wrap, "table");
    const head = add(grid, "tr");
    for (const h of [
      "Komponen / SKU",
      "Satuan",
      "Kebutuhan",
      "Terpakai",
      "Stok per gudang",
      "PR terbuka",
      "PO tersisa",
      "Kekurangan",
      "Rekomendasi",
    ])
      add(head, "th", h);
    const amountText = (n) =>
      n.toLocaleString("id-ID", { maximumFractionDigits: 6 });
    for (const n of needs) {
      const l = n.line,
        tr = add(grid, "tr");
      for (const value of [
        `${l.id} · ${l.name}${l.priceSource ? " · " + l.priceSource.sku : ""}`,
        l.unit,
        amountText(n.total),
        amountText(l.used / 1000),
        n.locations
          .map((b) => `${b.location}: ${amountText(b.balance / 1000)}`)
          .join(" · ") || "0",
        amountText(n.pr),
        amountText(n.po),
        amountText(n.shortage),
      ])
        add(tr, "td", value);
      const action = add(tr, "td");
      if (n.unsettled) add(action, "small", "Tunggu keputusan opname");
      else if (!n.shortage) add(action, "small", "Tercakup");
      else {
        try {
          for (const opt of packageOptions(state.quotes, n)) {
            const q = opt.quote;
            const detail = add(action, "details");
            add(
              detail,
              "summary",
              `${q.party} · ${opt.packs} ${q.packUnit} · ${rp(opt.amount)}`,
            );
            add(
              detail,
              "p",
              `${q.doc} · ${amountText(opt.volume)} ${l.unit} · kelebihan ${amountText(opt.excess)} ${l.unit}`,
            );
            if (opt.extraVolume)
              add(
                detail,
                "p",
                `Tambahan batas volume: ${amountText(opt.extraVolume)} ${l.unit}`,
              );
            if (opt.extraCost)
              add(detail, "p", `Tambahan plafon: ${rp(opt.extraCost)}`);
            if (!opt.exact)
              add(
                detail,
                "p",
                "Jumlah tidak dapat dicatat persis dalam satu PR. Periksa satuan dan batas transaksi.",
              );
          }
        } catch {
          add(action, "p", "Nilai konversi di luar batas. Periksa kemasan.");
        }
        if (n.suggest) {
          const button = add(
            action,
            "button",
            `Isi PR ${amountText(n.suggest)} ${l.unit}`,
          );
          button.type = "button";
          button.onclick = () => {
            const fields = prForm.elements;
            fields.namedItem("id").value = l.id;
            fields.namedItem("quantity").value = n.suggest;
            fields.namedItem("doc").focus();
            prForm.scrollIntoView({ block: "center" });
          };
        }
        if (n.overCap)
          add(action, "p", "Sisa melebihi batas PR. Tinjau tambahan volume.");
        if (n.fraction)
          add(action, "p", "Sisa di bawah presisi PR 0,001. Tinjau volume.");
      }
    }
    add(
      planBox,
      "small",
      "Isi PR memakai kebutuhan bersih dalam satuan RAB, bukan hasil pembulatan kemasan. Estimasi kemasan berdasarkan volume, bukan pola potong. Periksa arah serat, susut, satuan dan plafon sebelum memesan.",
    );
    const prForm = form("requisition", "Permintaan pembelian (PR)", [
      ["id", "Kode material", mat],
      qty,
    ]);
    const pending = requests.filter((r) => !r.po),
      open = orders.filter((o) => o.received < o.ordered);
    if (!suppliers.length)
      add(
        $("#actions"),
        "p",
        "Daftarkan pemasok melalui tab Pemasok untuk membuat PO.",
      );
    if (pending.length && suppliers.length)
      form("purchase", "Pesanan pembelian (PO)", [
        ["pr", "Nomor PR", pending.map((r) => r.pr)],
        ["vendor", "Kode pemasok", suppliers.map((v) => v.code)],
        price,
      ]);
    if (open.length)
      form("delivery", "Penerimaan kredit", [
        ["po", "Nomor PO", open.map((o) => o.po)],
        locationField,
        qty,
      ]);
    return;
  }
  if (!approved) {
    for (const draft of state.drafts) {
      const section = add($("#actions"), "div");
      add(section, "h3", "Draf desain final · belum termasuk total");
      preview(
        add(section, "div"),
        draft.source,
        draft.p,
        draft.p.seq - 1,
        "cabinet-v2",
      );
      const cancel = add(section, "button", "Batalkan draf desain");
      cancel.onclick = async () => {
        if (!confirm("Batalkan draf ini? Revisi desain tetap tersimpan."))
          return;
        try {
          await save({
            type: "cancelFinal",
            source: draft.source,
            doc: "CANCEL-" + crypto.randomUUID(),
          });
          render();
        } catch (err) {
          error(err);
        }
      };
    }
    form("plan", "Tambah komponen", [
      ["work", "WBS / pekerjaan"],
      ["volume", "Volume pekerjaan", 0.001],
      ["workUnit", "Sat. pekerjaan"],
      ["id", "Kode unik komponen"],
      [
        "category",
        "Jenis",
        ["Material", "Upah", "Alat", "Subkontrak", "Lainnya"],
      ],
      ["name", "Nama komponen"],
      ["factor", "Koefisien", 0.001],
      ["unit", "Sat. komponen"],
      price,
    ]);
    if (lines.length && !state.drafts.length)
      form("approve", "Persetujuan permanen", []);
  } else {
    if (mat.length) {
      const link = add(
        $("#actions"),
        "button",
        "Buka pengadaan & penerimaan →",
      );
      link.onclick = () => {
        tab = 6;
        render();
      };
      form("issue", "Pakai material", [
        ["id", "Kode", mat],
        locationField,
        qty,
      ]);
    }
    if (other.length)
      form("service", "Tagihan nonmaterial", [
        ["id", "Kode", other],
        party,
        qty,
        price,
      ]);
  }
}
if (cloud) {
  $("#login [name=project]").parentElement.remove();
  $("h1").textContent = "Masuk ERP perusahaan";
  $("summary").textContent = "Email dan kata sandi";
}
if (live) {
  $("details").open = true;
  $("#mode").textContent = "Masuk untuk mengakses proyek";
} else render();
