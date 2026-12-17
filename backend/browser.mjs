import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
});
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => {
    console.log(e);
    errors.push(e.message);
  });
  await p.goto(process.env.FORMA_API_URL || "http://127.0.0.1:8080");
  const click = (label) =>
    p.getByRole("button", { name: label, exact: true }).click();
  const submit = async (title, fields) => {
    const f = p.locator("#actions form").filter({ hasText: title });
    for (const [key, value] of Object.entries(fields)) {
      const input = f.locator(`[name=${key}]`);
      if ((await input.evaluate((x) => x.tagName)) === "SELECT")
        await input.selectOption(value);
      else await input.fill(value);
    }
    await f.locator("button").click();
    assert.equal(await p.locator("output").innerText(), "");
  };
  await click("Anggaran");
  await submit("Tambah komponen", {
    doc: "PL",
    id: "U",
    work: "Dinding",
    volume: "2",
    workUnit: "m2",
    category: "Upah",
    name: "Pekerja",
    unit: "OH",
    price: "100000",
    factor: "1",
  });
  await submit("Persetujuan", { doc: "OK" });
  await click("Komersial");
  await submit("Pelanggan proyek", {
    doc: "CUST",
    party: "Studio",
    contact: "Admin",
  });
  await click("Kontrak & DP");
  await submit("Penawaran · seluruh", {
    doc: "QT",
    date: "2026-12-01",
    validUntil: "2026-12-31",
    terms: "DP 30%",
    name: "Interior",
    method: "Margin",
    percent: "20",
    discount: "10000",
  });
  const popup = p.waitForEvent("popup");
  await click("Pratinjau / PDF");
  const copy = await popup;
  await copy.getByText("DP 30%").waitFor();
  assert.doesNotMatch(
    await copy.locator("body").innerText(),
    /HPP|Margin|200.000/,
  );
  assert.ok((await copy.pdf({ format: "A4" })).length > 1000);
  await copy.close();
  await click("Siapkan SPK");
  const spk = p.locator("form").filter({ hasText: "Kontrak / SPK" });
  assert.equal(await spk.locator("[name=amount]").inputValue(), "240000");
  assert.equal(await spk.locator("[name=quotation]").inputValue(), "QT");
  await submit("Kontrak / SPK", { doc: "SPK1" });
  await click("Operasi");
  await click("Workshop");
  await submit("Perintah kerja workshop", {
    doc: "WO1",
    name: "Kabinet",
    lead: "Tim A",
    date: "2027-01-10",
  });
  await submit("Progres WO1", { doc: "START", reason: "Mulai" });
  await click("Operasi");
  await submit("Daftar regu", { doc: "G", name: "Bata", price: "100000" });
  await click("Upah");
  await submit("Rekap orang", { doc: "TS", period: "2026-01", quantity: "2" });
  await submit("Posting upah", { doc: "PAY", tax: "0" });
  await p.reload();
  await click("Direksi");
  assert.match(await p.locator("#stats").innerText(), /200.000/);
  await click("Keuangan");
  await submit("Catat pembayaran", { doc: "BK", amount: "200000" });
  await click("Rekonsiliasi bank");
  await submit("Mutasi rekening manual", {
    doc: "ST1",
    date: "2026-01-31",
    direction: "Keluar",
    amount: "200000",
    reason: "Upah",
  });
  await submit("Cocokkan satu ke satu", { doc: "MATCH" });
  assert.match(await p.locator("section").innerText(), /0 mutasi dan 0 jurnal/);
  await p.getByText("Impor CSV mutasi bank").click();
  await p.getByLabel("Nomor impor").fill("IMP1");
  await p.locator("input[type=file]").setInputFiles({
    name: "mutasi.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "referensi,tanggal,arah,nominal,keterangan\nST2,2026-02-01,Masuk,150000,Setoran",
    ),
  });
  await click("Simpan impor");
  assert.match(await p.locator("section").innerText(), /ST2/);
  assert.match(await p.locator("output").innerText(), /1 mutasi tersimpan/);
  for (const size of [1280, 390]) {
    await p.setViewportSize({ width: size, height: 850 });
    let count = 0;
    for (const g of await p
      .locator("nav div:first-child button")
      .allTextContents()) {
      await click(g);
      for (const label of await p
        .locator("nav div:last-child button")
        .allTextContents()) {
        await click(label);
        count++;
        assert.equal(await p.locator("h1").innerText(), label);
      }
    }
    assert.equal(count, 31);
    console.log(size, count);
  }
  assert.deepEqual(errors, []);
  if (p.url().includes("/Forma-Elan-4.1/")) {
    const practice = await browser.newPage({
      viewport: { width: 390, height: 850 },
    });
    await practice.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.startsWith("webgl")
          ? null
          : original.call(this, type, ...args);
      };
    });
    await practice.goto(new URL("field-survey.html", p.url()).href);
    await practice.click("#blank");
    await practice.click("#kit");
    await practice.click("#exampleKit");
    assert.equal(await practice.evaluate(() => window.designData()), null);
    assert.equal(await practice.locator("#library canvas").count(), 32);
    const snapshot = (selector) =>
      practice.locator(selector).evaluate((c) => c.toDataURL());
    const iso = await snapshot("#iso");
    await practice.click("#explode");
    assert.notEqual(await snapshot("#iso"), iso);
    await practice.click("#model");
    await practice.locator("#viewport canvas:visible").waitFor();
    assert.match(await practice.locator("#feedback").innerText(), /statis/);
    await practice.click("#plan");
    assert.ok(await practice.locator("#drawing").isVisible());
    await practice.close();
    await click("Direksi");
    await click("Survei desain");
    const studio = p.frameLocator("#studioFrame");
    for (const [key, value] of Object.entries({
      roomName: "Salon",
      surveyor: "Tim",
      length: "4",
      width: "3",
      height: "2.8",
      needs: "Lemari",
    }))
      await studio.locator("#" + key).fill(value);
    await studio.locator("#blank").click();
    await studio.locator("#kit").click();
    await studio.locator("#findModel").fill("panel dasar");
    await studio.locator('[data-key="bottom"]').click();
    assert.match(
      await studio.locator("#itemInfo").innerText(),
      /564 × 580 × 18/,
    );
    await studio.locator("#startLift").fill("720");
    await studio.locator("#findModel").fill("panel atas");
    await studio.locator('[data-key="top"]').click();
    assert.equal(await studio.locator("#sizes li").count(), 2);
    await studio.locator("#ready").click();
    await studio.locator("#generate").click();
    assert.match(await studio.locator("#takeoff").textContent(), /12.00/);
    const pos = await studio.locator("#drawing").evaluate((el) => {
      const {
        room,
        items: [i],
      } = el.ownerDocument.defaultView.designData();
      const k = Math.min(
        (el.clientWidth - 74) / room.w,
        (el.clientHeight - 64) / room.d,
      );
      return {
        x: el.clientWidth / 2 + (i.x - room.w / 2) * k,
        y: el.clientHeight / 2 + (i.z - room.d / 2) * k,
      };
    });
    await studio.locator("#drawing").click({ position: pos });
    await studio.locator("#oh").fill("3000");
    await studio.locator("#applyEdit").click();
    await studio.getByText(/melebihi plafon/).waitFor();
    await studio.locator("#oh").fill("1800");
    const offset = studio.locator("#offsetX");
    const old = await offset.inputValue();
    await offset.fill("4000");
    await studio.locator("#applyEdit").click();
    await studio.getByText(/Posisi melewati dinding/).waitFor();
    await offset.fill(old);
    await studio.locator("#mat").selectOption("MDF");
    await studio.locator("#applyEdit").click();
    assert.match(
      await studio.locator("#itemInfo").innerText(),
      /1800 mm · MDF/,
    );
    await studio.locator("#undoObj").click();
    assert.doesNotMatch(await studio.locator("#itemInfo").innerText(), /MDF/);
    await studio.locator("#redoObj").click();
    assert.match(
      await studio.locator("#itemInfo").innerText(),
      /1800 mm · MDF/,
    );
    await studio.locator("#model").click();
    if ((await studio.locator("#viewport canvas").count()) === 2)
      assert.equal(await studio.locator("#drawing").isHidden(), true);
    await studio.locator("#plan").click();
    await studio.locator("#consent").check();
    await studio.locator("#autoSync").check();
    await p
      .locator("section td")
      .filter({ hasText: "Salon" })
      .first()
      .waitFor();
    await p
      .locator("section button")
      .filter({ hasText: "Buka" })
      .first()
      .click();
    await studio.getByText("Revisi dimuat.", { exact: false }).waitFor();
    await click("Hitung BOQ");
    await p
      .getByText(/Lantai .*12 m²/)
      .first()
      .waitFor();
    await click("Urai lemari & kitchen set menjadi bahan");
    await p
      .getByText(/Panel bodi 18 mm/)
      .first()
      .waitFor();
    await p
      .getByText(/Daftar panel bruto/)
      .first()
      .click();
    await p.getByText("Simulasi susunan lembar").first().click();
    await p
      .getByText(/panel belum tertata/)
      .first()
      .waitFor();
    const download = p.waitForEvent("download");
    await click("Unduh CSV panel");
    assert.match((await download).suggestedFilename(), /^panel-bruto-revisi-/);
    const estimate = await browser.newPage();
    estimate.setDefaultTimeout(6500);
    await estimate.goto(p.url());
    await estimate.evaluate(
      (raw) =>
        localStorage.setItem(
          "fe41-demo",
          JSON.stringify(
            JSON.parse(raw).filter((r) => r.payload.type === "surveyDesign"),
          ),
        ),
      await p.evaluate(() => localStorage.getItem("fe41-demo")),
    );
    await estimate.reload();
    for (const name of ["Direksi", "Survei desain", "Finalkan → RAB"])
      await estimate.getByRole("button", { name, exact: true }).click();
    const draft = estimate
      .locator("form")
      .filter({ hasText: "Simpan harga draf RAB" });
    await draft.waitFor();
    await estimate
      .getByRole("button", { name: "Logistik", exact: true })
      .click();
    const vendorForm = estimate
      .locator("form")
      .filter({ hasText: "Daftarkan pemasok proyek" });
    for (const [k, v] of Object.entries({
      doc: "V",
      party: "Supplier",
      contact: "Tim",
    }))
      await vendorForm.locator(`[name=${k}]`).fill(v);
    await vendorForm.locator("button").click();
    await estimate
      .getByLabel("Ambil spesifikasi dari draf atau master")
      .selectOption({ index: 1 });
    const quoteForm = estimate
      .locator("form")
      .filter({ hasText: "Catat harga pemasok" });
    await quoteForm.locator("[name=packUnit]").selectOption("dus");
    for (const [k, v] of Object.entries({
      doc: "Q",
      sku: "K-1",
      price: "175000",
      packSize: "5",
    }))
      await quoteForm.locator(`[name=${k}]`).fill(v);
    await quoteForm.locator("button").click();
    await estimate
      .getByRole("button", { name: "Anggaran", exact: true })
      .click();
    assert.equal(await draft.locator("input[readonly]").inputValue(), "35000");
    for (const price of await draft
      .locator('input[step="1"]:not([readonly])')
      .all())
      await price.fill("50000");
    await draft.getByRole("button", { name: "Simpan harga draf RAB" }).click();
    await estimate.getByText("Komponen tersimpan di Anggaran.").waitFor();
    const approval = estimate
      .locator("form")
      .filter({ hasText: "Persetujuan permanen" });
    await approval.locator("input[name=doc]").fill("OK1");
    await approval.locator("button").click();
    for (const name of ["Logistik", "Pengadaan", "Isi PR 12 m²"])
      await estimate.getByRole("button", { name, exact: true }).click();
    await estimate.getByText(/Supplier · 3 dus/).waitFor();
    const request = estimate
      .locator("form")
      .filter({ hasText: "Permintaan pembelian" });
    assert.equal(await request.locator("[name=quantity]").inputValue(), "12");
    await request.locator("[name=doc]").fill("PR-1");
    await request.locator("button").click();
    await estimate.getByText("Tercakup", { exact: true }).first().waitFor();
    await estimate.close();
    const demo = await p.evaluate(() => localStorage.getItem("fe41-demo"));
    let created = false;
    const saved = [];
    await p.route("https://*.supabase.co/**", async (route) => {
      const r = route.request();
      const u = new URL(r.url());
      if (u.pathname === "/auth/v1/token")
        return route.fulfill({ json: { access_token: "example-session" } });
      assert.equal(r.headers().authorization, "Bearer example-session");
      if (u.searchParams.get("view") === "projects") {
        if (r.method() === "POST") created = true;
        return route.fulfill({
          json: {
            projects: created
              ? [
                  {
                    id: "example",
                    company: "Company",
                    code: "FE",
                    name: "Site",
                  },
                ]
              : [],
          },
        });
      }
      if (r.method() === "POST")
        saved.push({ payload: r.postDataJSON().event });
      return route.fulfill({ json: { rows: saved } });
    });
    await p.goto(new URL("erp.html", p.url()).href);
    await submitLogin();
    async function submitLogin() {
      await p.fill("[name=email]", "demo@example.invalid");
      await p.fill("[name=password]", "test-only");
      await click("Masuk");
    }
    await p.fill("[name=company]", "Company");
    await p.fill("[name=name]", "Site");
    await click("Buat ruang kerja");
    await click("Buka proyek");
    await click("Operasi");
    await submit("Daftar regu", { doc: "TEAM", name: "Regu", price: "1000" });
    await click("Muat ulang");
    assert.equal(saved.length, 1);
    assert.equal(
      await p.evaluate(() => localStorage.getItem("fe41-demo")),
      demo,
    );
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
