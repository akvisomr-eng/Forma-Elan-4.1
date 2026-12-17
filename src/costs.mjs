// Replay project documents. Quantity precision: thousandths. Money: whole IDR.
function check(ok, message = "Data tidak valid") {
  if (!ok) throw new RangeError(message);
}
function text(v) {
  check(typeof v === "string" && v.length <= 150 && v.trim() && v === v.trim());
}
function money(v) {
  check(Number.isSafeInteger(v) && v >= 0, "Nilai rupiah tidak valid");
  return v;
}
function qty(v) {
  check(
    typeof v === "number" &&
      v > 0 &&
      v <= 1e8 &&
      Math.round(v * 1000) / 1000 === v,
    "Jumlah positif, maksimal tiga desimal",
  );
  return BigInt(Math.round(v * 1000));
}
function round(n, d) {
  return money(Number((n + d / 2n) / d));
}
export function planAmount({ volume, factor, price }) {
  return round(qty(volume) * qty(factor) * BigInt(money(price)), 1000000n);
}
export const nextStages = {
  Terjadwal: ["Produksi"],
  Produksi: ["Pemeriksaan QC"],
  "Pemeriksaan QC": ["Perbaikan", "Lolos QC"],
  Perbaikan: ["Pemeriksaan QC"],
  "Lolos QC": ["Selesai"],
  Selesai: [],
};
function validDay(v) {
  text(v);
  check(
    /^20\d{2}-\d{2}-\d{2}$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    "Tanggal tidak valid",
  );
}
// Only enforce new purchasing caps on append: old documents remain replayable.
export function ledger(events, { validateAppend = false } = {}) {
  const issues = new Map(),
    counts = new Map();
  const crews = new Map(),
    shifts = new Map(),
    shiftKeys = new Set(),
    assets = new Map(),
    closes = [];
  let taxDue = 0,
    closed = "",
    latest = "";
  const taxAccount = "2300 Utang pajak upah";
  function period(value) {
    check(
      typeof value === "string" &&
        /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) &&
        value > closed,
      "Periode harus YYYY-MM dan belum ditutup",
    );
    if (value > latest) latest = value;
  }
  function addBill(doc, id, party, amount, debit) {
    payable = money(payable + amount);
    bills.set(doc, { doc, id, party, amount, remaining: amount });
    journal.push({ doc, id, debit, credit: "2100 Utang", amount });
  }
  const statements = new Map(),
    matched = new Map(),
    matches = new Map();
  const bank = "1110 Bank";
  const postings = new Map();
  const wip = "1500 Pekerjaan berjalan",
    hpp = "5100 Harga pokok proyek";
  const warehouses = new Map([["PUSAT", "Gudang pusat"]]),
    bins = new Map(),
    movements = [];
  function move(doc, id, location, delta) {
    check(warehouses.has(location), "Gudang tidak ditemukan");
    const key = JSON.stringify([location, id]);
    const balance = (bins.get(key)?.balance ?? 0) + delta;
    check(balance >= 0, "Stok gudang tidak cukup");
    const entry = { doc, id, location, delta, balance: money(balance) };
    for (const c of counts.values())
      if (!c.decision && c.location === location && c.id === id) c.stale = true;
    bins.set(key, entry);
    movements.push(entry);
  }
  const vendors = new Map(),
    requests = new Map(),
    orders = new Map();
  const lines = new Map(),
    docs = new Set(),
    bills = new Map(),
    journal = [];
  const jobs = new Map();
  const quotations = new Map();
  const customers = new Map(),
    contracts = new Map(),
    invoices = new Map();
  let receivable = 0,
    held = 0,
    revenue = 0;
  const ar = "1200 Piutang usaha",
    ret = "1210 Piutang retensi",
    dp = "2200 Uang muka pelanggan";
  let approved = false,
    budget = 0,
    actual = 0,
    inventory = 0,
    payable = 0;
  const drafts = new Map(),
    pricedRooms = new Set();
  const quotes = [];
  const surveys = new Map(),
    imported = new Set();
  function addPlan(e) {
    const { id, price } = e;
    text(id);
    check(!approved && !lines.has(id), "RAB terkunci atau kode komponen ganda");
    for (const key of ["work", "name", "unit", "workUnit"]) text(e[key]);
    check(
      ["Material", "Upah", "Alat", "Subkontrak", "Lainnya"].includes(
        e.category,
      ),
    );
    const need = qty(e.volume) * qty(e.factor);
    const amount = planAmount(e);
    check(amount > 0);
    budget = money(budget + amount);
    lines.set(id, {
      ...e,
      need: Number(need) / 1e6,
      amount,
      limit: amount,
      committed: 0,
      reserved: 0,
      extraQty: 0,
      stock: 0,
      value: 0,
      recognized: 0,
      actual: 0,
      used: 0,
    });
  }
  for (const [index, raw] of events.entries()) {
    const enforce = validateAppend && index === events.length - 1;
    let e = raw;
    if (raw.type === "delivery") {
      const order = orders.get(raw.po);
      check(order, "PO tidak ditemukan");
      const received = order.received + Number(qty(raw.quantity));
      check(received <= order.ordered, "Penerimaan melebihi sisa PO");
      order.received = received;
      e = {
        type: "receive",
        doc: raw.doc,
        id: order.id,
        quantity: raw.quantity,
        party: order.party,
        price: order.price,
      };
    }
    const { doc, type, id, price } = e;
    text(doc);
    check(!docs.has(doc), "Nomor bukti sudah dipakai");
    docs.add(doc);
    if (type === "bankLine" || type === "bankImport") {
      const items = type === "bankLine" ? [e] : e.items;
      check(
        Array.isArray(items) && items.length > 0 && items.length <= 100,
        "Pilih 1–100 mutasi",
      );
      for (const item of items) {
        const line = bankRecord(item);
        if (type === "bankImport") {
          check(!docs.has(line.doc), "Referensi sudah dipakai: " + line.doc);
          docs.add(line.doc);
          line.batch = doc;
        }
        statements.set(line.doc, line);
      }
      continue;
    }
    if (type === "bankMatch") {
      const line = statements.get(e.statement);
      check(line && !line.match && !line.void, "Mutasi tidak tersedia");
      const entry = journal.find(
        (j) => j.doc === e.reference && (j.debit === bank || j.credit === bank),
      );
      check(entry && !matched.has(entry.doc), "Bukti bank tidak tersedia");
      check(
        entry.amount === line.amount &&
          (entry.debit === bank ? "Masuk" : "Keluar") === line.direction,
        "Nominal dan arah wajib sama",
      );
      line.match = doc;
      matched.set(entry.doc, doc);
      matches.set(doc, { doc, statement: line.doc, reference: entry.doc });
      continue;
    }
    if (type === "bankUndo") {
      const match = matches.get(e.reference);
      text(e.reason);
      check(
        match && !match.undo,
        "Pencocokan sudah dibatalkan atau tidak ditemukan",
      );
      match.undo = doc;
      matched.delete(match.reference);
      delete statements.get(match.statement).match;
      continue;
    }
    if (type === "bankVoid") {
      const line = statements.get(e.reference);
      text(e.reason);
      check(
        line && !line.match && !line.void,
        "Batalkan pencocokan dahulu atau periksa bukti",
      );
      line.void = doc;
      continue;
    }
    if (type === "surveyDesign") {
      check(e.payload?.room && e.payload?.design?.room);
      surveys.set(doc, { ...e.payload, seq: index + 1 });
      const { design, room, brief, surveyor } = e.payload;
      text(room.roomName);
      text(surveyor);
      check(
        brief &&
          typeof brief === "object" &&
          Array.isArray(design.items) &&
          design.items.length <= 30,
        "Format desain tidak valid",
      );
      for (const field of [design.floor, design.finish])
        if (field !== undefined) text(field);
      const { w, d, h } = design.room;
      check(
        [w, d, h].every((v) => Number.isFinite(v) && v >= 0.5 && v <= 100) &&
          room.width === w &&
          room.length === d &&
          room.height === h,
        "Dimensi ruang tidak valid",
      );
      for (const color of [design.paint, design.fabric])
        check(/^#[a-f0-9]{6}$/i.test(color));
      for (const i of design.items) {
        text(i.name);
        for (const key of ["bodyMM", "doorMM", "backMM"])
          if (i[key] !== undefined)
            check(
              Number.isInteger(i[key]) && i[key] >= 1 && i[key] <= 100,
              "Ketebalan bahan tidak valid",
            );
        if (i.mounts !== undefined)
          check(
            Array.isArray(i.mounts) &&
              i.mounts.length <= 12 &&
              i.mounts.every(
                (a) =>
                  a &&
                  ["handle", "pull", "knob", "hinge"].includes(a.key) &&
                  Number.isFinite(a.u) &&
                  Math.abs(a.u) <= 0.5 &&
                  Number.isFinite(a.v) &&
                  a.v >= 0 &&
                  a.v <= 1 &&
                  [1, -1].includes(a.side),
              ),
          );
        for (const field of [i.note, i.material])
          if (field !== undefined && field !== "") text(field);
        if (i.color !== undefined)
          check(typeof i.color === "string" && /^#[a-f0-9]{6}$/i.test(i.color));
        if (i.finish !== undefined)
          check(["Matte", "Glossy", "Satin"].includes(i.finish));
        if (i.lift !== undefined)
          check(
            Number.isFinite(i.lift) && i.lift >= 0 && i.h + i.lift <= h + 1e-6,
          );
        text(i.key);
        check(
          [i.x, i.z, i.w, i.d, i.h, i.scale].every(
            (v) => Number.isFinite(v) && v > 0,
          ) &&
            i.x >= i.w / 2 - 1e-6 &&
            i.z >= i.d / 2 - 1e-6 &&
            i.x + i.w / 2 <= w + 1e-6 &&
            i.z + i.d / 2 <= d + 1e-6 &&
            i.h <= h + 1e-6,
          "Objek di luar ruang",
        );
      }
      continue;
    }
    if (type === "surveyFinal" || type === "cancelFinal") {
      const p = surveys.get(e.source);
      check(
        !approved && p && !imported.has(e.source),
        "Desain tidak tersedia, sudah masuk RAB atau RAB terkunci",
      );
      const key = p.room.roomName.trim().toLowerCase();
      if (type === "cancelFinal") {
        check(drafts.get(key)?.source === e.source, "Draf tidak aktif");
        drafts.delete(key);
      } else {
        check(
          !drafts.has(key) && !pricedRooms.has(key),
          "Ruang ini sudah memiliki draf atau anggaran. Batalkan draf lama atau periksa RAB.",
        );
        const items = surveyBoq(p, "cabinet-v2");
        for (const l of items) qty(l.volume);
        drafts.set(key, { source: e.source, p, items });
      }
      continue;
    }
    if (type === "surveyPlan") {
      const p = surveys.get(e.source);
      check(
        p && !imported.has(e.source),
        "Revisi tidak ditemukan atau sudah diimpor",
      );
      const key = p.room.roomName.trim().toLowerCase();
      if (drafts.has(key))
        check(
          drafts.get(key).source === e.source && e.recipe === "cabinet-v2",
          "Gunakan draf final di menu Anggaran",
        );
      if (validateAppend && index === events.length - 1)
        check(!pricedRooms.has(key), "Ruangan sudah masuk RAB");
      pricedRooms.add(key);
      drafts.delete(key);
      const items = surveyBoq(p, e.recipe);
      check(Array.isArray(e.rates) && e.rates.length === items.length);
      items.forEach((l, j) => {
        const rate = e.rates[j];
        check(rate && typeof rate === "object");
        let origin;
        if (rate.quote !== undefined) {
          const q = matchingQuotes(quotes, l).find((q) => q.doc === rate.quote);
          check(
            q && q.price === rate.price,
            "Penawaran tidak aktif, harga atau spesifikasi tidak sesuai",
          );
          origin = {
            quote: q.doc,
            sku: q.sku,
            vendor: q.vendor,
            party: q.party,
          };
        }
        addPlan({
          ...l,
          ...(origin ? { priceSource: origin } : {}),
          type: "plan",
          doc,
          id: `S${p.seq}-${j + 1}`,
          factor: rate.factor,
          price: rate.price,
        });
      });
      imported.add(e.source);
      continue;
    }
    if (type === "customer") {
      text(e.party);
      text(e.contact);
      customers.set(doc, { code: doc, party: e.party, contact: e.contact });
      continue;
    }
    if (type === "workOrder") {
      const c = contracts.get(e.contract);
      check(c, "SPK tidak ditemukan");
      text(e.name);
      text(e.lead);
      validDay(e.date);
      jobs.set(doc, {
        doc,
        contract: c.doc,
        party: c.party,
        name: e.name,
        lead: e.lead,
        date: e.date,
        status: "Terjadwal",
        history: [],
      });
      continue;
    }
    if (type === "workStage") {
      const job = jobs.get(e.order);
      check(
        job && nextStages[job.status].includes(e.stage),
        "Tahap workshop tidak valid",
      );
      text(e.reason);
      job.history.push({ doc, stage: e.stage, reason: e.reason });
      job.status = e.stage;
      continue;
    }
    if (type === "quotation") {
      if (
        e.date !== undefined ||
        e.validUntil !== undefined ||
        e.terms !== undefined
      ) {
        validDay(e.date);
        validDay(e.validUntil);
        check(e.date <= e.validUntil, "Masa berlaku sebelum tanggal penawaran");
        text(e.terms);
      }
      const customer = customers.get(e.customer);
      check(approved && customer, "Sahkan RAB dan pilih pelanggan");
      text(e.name);
      const result = productionPrice(lines.values(), e);
      check(result.profit >= 0, "Harga penawaran di bawah estimasi biaya");
      quotations.set(doc, {
        date: e.date,
        validUntil: e.validUntil,
        terms: e.terms,
        doc,
        customer: e.customer,
        party: customer.party,
        name: e.name,
        method: e.method,
        percent: e.percent,
        discount: e.discount,
        overhead: e.overhead,
        ...result,
      });
      continue;
    }
    if (type === "contract") {
      if (e.quotation) {
        const q = quotations.get(e.quotation);
        check(
          q &&
            !q.contract &&
            q.customer === e.customer &&
            q.amount === e.amount &&
            q.name === e.name,
          "Penawaran tidak sesuai atau sudah dikontrak",
        );
        q.contract = doc;
      }
      const customer = customers.get(e.customer);
      check(approved && customer, "Sahkan RAB dan pilih pelanggan");
      text(e.name);
      check(money(e.amount) > 0);
      contracts.set(doc, {
        doc,
        name: e.name,
        customer: e.customer,
        party: customer.party,
        amount: e.amount,
        billed: 0,
        advance: 0,
        received: 0,
      });
      continue;
    }
    if (["advance", "invoice", "receipt", "release"].includes(type)) {
      const invoice = invoices.get(e.invoice);
      const c = contracts.get(
        ["receipt", "release"].includes(type) ? invoice?.contract : e.contract,
      );
      check(c, "Referensi kontrak atau tagihan tidak ditemukan");
      const post = (debit, credit, amount) => {
        if (amount)
          journal.push({
            doc,
            id: c.doc,
            party: c.party,
            debit,
            credit,
            amount,
          });
      };
      if (type === "release") {
        check(invoice.held > 0, "Tidak ada retensi tertahan");
        text(e.reason);
        post(ar, ret, invoice.held);
        receivable = money(receivable + invoice.held);
        held -= invoice.held;
        invoice.remaining += invoice.held;
        invoice.held = 0;
        invoice.release = doc;
        continue;
      }
      const amount = money(e.amount);
      check(amount > 0, "Nominal wajib positif");
      if (type === "invoice") {
        text(e.certificate);
        check(
          ![...invoices.values()].some(
            (i) => i.contract === c.doc && i.certificate === e.certificate,
          ),
          "Bukti progres sudah ditagihkan",
        );
        check(amount <= c.amount - c.billed, "Termin melampaui sisa kontrak");
        const applied = money(e.applied),
          retention = money(e.retention);
        check(
          applied <= c.advance && retention <= amount - applied,
          "Potongan atau retensi tidak valid",
        );
        check(
          c.advance - applied <= c.amount - c.billed - amount,
          "Perhitungkan sisa uang muka dalam termin",
        );
        const remaining = amount - applied - retention;
        c.billed += amount;
        c.advance -= applied;
        revenue = money(revenue + amount);
        held = money(held + retention);
        receivable = money(receivable + remaining);
        invoices.set(doc, {
          doc,
          contract: c.doc,
          party: c.party,
          certificate: e.certificate,
          amount,
          applied,
          held: retention,
          retention,
          remaining,
          paid: 0,
        });
        post(ar, "4100 Pendapatan termin", amount);
        post(dp, ar, applied);
        post(ret, ar, retention);
        continue;
      }
      check(["Kas", "Bank"].includes(e.method), "Metode tidak valid");
      const cash = e.method === "Kas" ? "1100 Kas" : "1110 Bank";
      if (type === "advance") {
        check(
          amount <= c.amount - c.billed - c.advance,
          "Uang muka melampaui nilai tersedia",
        );
        c.advance += amount;
        post(cash, dp, amount);
      } else {
        check(
          amount <= invoice.remaining,
          "Pembayaran melebihi piutang jatuh tagih",
        );
        invoice.remaining -= amount;
        invoice.paid += amount;
        receivable -= amount;
        post(cash, ar, amount);
      }
      c.received = money(c.received + amount);
      continue;
    }
    if (type === "close") {
      period(e.period);
      text(e.reason);
      check(!closed || e.period > closed, "Periode sudah ditutup");
      check(
        ![...counts.values()].some((c) => !c.stale && !c.decision),
        "Tinjau opname tertunda terlebih dahulu",
      );
      check(
        ![...shifts.values()].some((s) => !s.posted && s.period <= e.period),
        "Proses rekap upah dahulu",
      );
      check(e.period >= latest, "Ada posting periode berikutnya");
      for (const a of assets.values()) {
        const n = (v) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5));
        check(
          a.posted >= Math.min(a.months, n(e.period) - n(a.period) + 1),
          "Penyusutan belum lengkap",
        );
      }
      closed = e.period;
      closes.push({ doc, period: closed, seq: index + 1, reason: e.reason });
      continue;
    }
    if (type === "crew") {
      text(e.name);
      check(money(e.price) > 0);
      crews.set(doc, { code: doc, name: e.name, price: e.price });
      continue;
    }
    if (type === "timesheet") {
      const crew = crews.get(e.crew);
      const line = lines.get(id);
      check(
        approved &&
          crew &&
          line?.category === "Upah" &&
          line.unit.toUpperCase() === "OH",
        "Pilih regu dan komponen upah",
      );
      period(e.period);
      const key = JSON.stringify([e.crew, id, e.period]);
      check(
        !shiftKeys.has(key),
        "Rekap regu dan komponen periode ini sudah ada",
      );
      shiftKeys.add(key);
      const gross = round(qty(e.quantity) * BigInt(crew.price), 1000n);
      check(gross > 0);
      shifts.set(doc, {
        doc,
        crew: e.crew,
        id,
        period: e.period,
        quantity: e.quantity,
        gross,
      });
      continue;
    }
    if (type === "payroll") {
      const shift = shifts.get(e.reference);
      check(shift && !shift.posted, "Rekap tidak tersedia");
      period(shift.period);
      const tax = money(e.tax);
      check(tax < shift.gross, "Potongan harus kurang dari bruto");
      const net = shift.gross - tax,
        l = lines.get(shift.id);
      shift.posted = doc;
      shift.tax = tax;
      shift.net = net;
      l.actual = money(l.actual + shift.gross);
      actual = money(actual + shift.gross);
      l.used = money(l.used + Number(qty(shift.quantity)));
      addBill(doc, l.id, shift.crew, net, wip);
      if (tax) {
        taxDue = money(taxDue + tax);
        journal.push({
          doc,
          id: l.id,
          debit: wip,
          credit: taxAccount,
          amount: tax,
        });
      }
      continue;
    }
    if (type === "remit") {
      const amount = money(e.amount);
      check(
        amount > 0 && amount <= taxDue,
        "Setoran melebihi utang pajak atau nol",
      );
      text(e.reason);
      taxDue -= amount;
      journal.push({
        doc,
        id: "Pajak",
        debit: taxAccount,
        credit: "1110 Bank",
        amount,
      });
      continue;
    }
    if (type === "asset") {
      check(
        approved && lines.get(id)?.category === "Alat",
        "Pilih komponen alat",
      );
      text(e.name);
      text(e.party);
      period(e.period);
      const amount = money(e.amount);
      check(
        Number.isInteger(e.months) &&
          e.months > 0 &&
          e.months <= 1200 &&
          amount >= e.months,
        "Masa manfaat tidak valid",
      );
      assets.set(doc, {
        doc,
        name: e.name,
        id,
        amount,
        months: e.months,
        period: e.period,
        posted: 0,
        accumulated: 0,
      });
      addBill(doc, id, e.party, amount, "1600 Aset tetap");
      continue;
    }
    if (type === "depreciate") {
      const asset = assets.get(e.reference);
      check(asset && asset.posted < asset.months, "Aset tidak tersedia");
      period(e.period);
      const month = (v) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5));
      check(
        month(e.period) === month(asset.period) + asset.posted,
        "Penyusutan harus urut sejak bulan perolehan",
      );
      const accumulated = round(
        BigInt(asset.amount) * BigInt(++asset.posted),
        BigInt(asset.months),
      );
      const amount = accumulated - asset.accumulated;
      asset.accumulated = accumulated;
      const l = lines.get(asset.id);
      l.actual = money(l.actual + amount);
      actual = money(actual + amount);
      journal.push({
        doc,
        id: l.id,
        debit: wip,
        credit: "1690 Akumulasi penyusutan",
        amount,
      });
      continue;
    }
    if (type === "warehouse") {
      text(e.name);
      check(!warehouses.has(doc), "Kode gudang sudah ada");
      warehouses.set(doc, e.name);
      continue;
    }
    if (type === "approve") {
      check(
        !drafts.size,
        "Lengkapi harga atau batalkan draf desain sebelum pengesahan",
      );
      check(!approved && lines.size, "RAB kosong atau sudah disahkan");
      approved = true;
      continue;
    }
    if (type === "payment") {
      const bill = bills.get(e.invoice);
      check(bill, "Bukti tagihan tidak ditemukan");
      const amount = money(e.amount);
      check(
        amount > 0 && amount <= bill.remaining,
        "Pembayaran harus positif dan tidak melebihi sisa tagihan",
      );
      check(["Kas", "Bank"].includes(e.method), "Pilih kas atau bank");
      bill.remaining -= amount;
      payable -= amount;
      journal.push({
        doc,
        id: bill.id,
        invoice: bill.doc,
        party: bill.party,
        debit: "2100 Utang",
        credit: e.method === "Kas" ? "1100 Kas" : "1110 Bank",
        amount,
      });
      continue;
    }
    if (type === "materialQuote" || type === "packQuote") {
      const vendor = vendors.get(e.vendor);
      check(vendor, "Daftarkan pemasok dahulu");
      for (const field of [e.sku, e.name, e.unit]) text(field);
      check(money(price) > 0, "Harga harus positif");
      let pack;
      if (type === "packQuote") {
        text(e.packUnit);
        const size = microUnits(e.packSize);
        const unitPrice = round(BigInt(price) * 1000000n, size);
        check(unitPrice > 0, "Harga per satuan RAB kurang dari satu rupiah");
        pack = {
          packSize: e.packSize,
          packUnit: e.packUnit,
          packPrice: price,
          price: unitPrice,
        };
      } else check(e.packSize === undefined, "Nama kemasan wajib diisi");
      const previous = quotes.find((q) => q.sku === e.sku);
      check(
        !previous || (previous.name === e.name && previous.unit === e.unit),
        "SKU sudah terikat ke spesifikasi atau satuan lain",
      );
      const old = quotes.find(
        (q) => q.sku === e.sku && q.vendor === e.vendor && q.active,
      );
      if (old) old.active = false;
      quotes.push({
        doc,
        sku: e.sku,
        name: e.name,
        unit: e.unit,
        vendor: e.vendor,
        party: vendor.party,
        price,
        ...pack,
        active: true,
      });
      continue;
    }
    if (type === "withdrawQuote") {
      const q = quotes.find((q) => q.doc === e.quote);
      check(q?.active, "Penawaran sudah tidak aktif");
      text(e.reason);
      q.active = false;
      continue;
    }
    if (type === "supplier") {
      text(e.party);
      text(e.contact);
      vendors.set(doc, { code: doc, party: e.party, contact: e.contact });
      continue;
    }
    if (type === "purchase") {
      const request = requests.get(e.pr),
        vendor = vendors.get(e.vendor);
      check(request && !request.po, "PR tidak tersedia");
      check(vendor, "Pemasok tidak ditemukan");
      check(money(price) > 0, "Harga PO wajib positif");
      const total = round(BigInt(request.ordered) * BigInt(price), 1000n);
      check(total > 0);
      const line = lines.get(request.id);
      line.committed = money(line.committed + total);
      check(
        !enforce || line.committed <= line.limit,
        "Total PO melampaui plafon material. Ajukan tambahan nilai.",
      );
      request.po = doc;
      orders.set(doc, {
        ...request,
        party: vendor.party,
        vendor: e.vendor,
        price,
        total,
        received: 0,
      });
      continue;
    }
    if (type === "return") {
      const origin = issues.get(e.issue);
      check(origin, "Bukti pemakaian tidak ditemukan");
      text(e.reason);
      const q = Number(qty(e.quantity));
      check(q <= origin.left, "Retur melebihi sisa pemakaian");
      const amount = round(
        BigInt(origin.value) * BigInt(q),
        BigInt(origin.left),
      );
      check(
        amount > 0 && (q === origin.left || amount < origin.value),
        "Gunakan jumlah retur lebih besar atau penuh",
      );
      const l = lines.get(origin.id);
      move(doc, l.id, e.location, q);
      origin.left -= q;
      origin.value -= amount;
      l.stock = money(l.stock + q);
      l.value = money(l.value + amount);
      inventory = money(inventory + amount);
      check(
        l.actual - amount >= l.recognized,
        "Balik HPP terkait sebelum retur",
      );
      l.actual -= amount;
      actual -= amount;
      l.used -= q;
      journal.push({
        doc,
        id: l.id,
        debit: "1300 Persediaan",
        credit: "1500 Pekerjaan berjalan",
        amount,
      });
      continue;
    }
    if (type === "reconcile") {
      const c = counts.get(e.count);
      check(c && !c.decision, "Opname tidak tersedia");
      text(e.reason);
      check(["Setujui", "Tolak"].includes(e.decision), "Keputusan tidak valid");
      c.decision = e.decision;
      c.approval = doc;
      if (e.decision === "Tolak") continue;
      check(!c.stale, "Ada mutasi baru, lakukan opname ulang");
      if (!c.delta) continue;
      const l = lines.get(c.id),
        gain = c.delta > 0;
      const amount = l.stock
        ? round(BigInt(l.value) * BigInt(Math.abs(c.delta)), BigInt(l.stock))
        : round(BigInt(l.price) * BigInt(c.delta), 1000n);
      check(
        amount > 0 && (gain || l.stock === -c.delta || amount < l.value),
        "Nilai penyesuaian tidak valid",
      );
      move(doc, c.id, c.location, c.delta);
      l.stock = money(l.stock + c.delta);
      l.value = money(l.value + (gain ? amount : -amount));
      inventory = money(inventory + (gain ? amount : -amount));
      journal.push({
        doc,
        id: c.id,
        debit: gain ? "1300 Persediaan" : "5900 Selisih kurang stok",
        credit: gain ? "4900 Selisih lebih stok" : "1300 Persediaan",
        amount,
      });
      continue;
    }
    if (type === "reverseCogs") {
      const p = postings.get(e.reference);
      text(e.reason);
      check(p && !p.reversal, "Bukti HPP tidak tersedia");
      p.reversal = doc;
      lines.get(p.id).recognized -= p.amount;
      journal.push({
        doc,
        id: p.id,
        debit: wip,
        credit: hpp,
        amount: p.amount,
      });
      continue;
    }
    text(id);
    if (type === "plan") {
      addPlan({ ...e, priceSource: undefined });
      continue;
    }
    const l = lines.get(id);
    check(approved && l, "Sahkan RAB dan pilih komponen");
    if (type === "cogs") {
      const amount = money(e.amount);
      text(e.reason);
      check(invoices.has(e.invoice), "Invoice termin tidak ditemukan");
      check(
        amount > 0 && amount <= l.actual - l.recognized,
        "Nilai HPP melebihi biaya berjalan tersedia atau nol",
      );
      l.recognized += amount;
      postings.set(doc, {
        doc,
        id,
        invoice: e.invoice,
        amount,
        reason: e.reason,
      });
      journal.push({ doc, id, debit: hpp, credit: wip, amount });
      continue;
    }
    if (type === "count") {
      check(
        l.category === "Material" && warehouses.has(e.location),
        "Gudang atau material tidak valid",
      );
      text(e.reason);
      const physical = e.quantity === 0 ? 0 : Number(qty(e.quantity));
      const book = bins.get(JSON.stringify([e.location, id]))?.balance ?? 0;
      for (const c of counts.values())
        if (!c.decision && c.location === e.location && c.id === id)
          c.stale = true;
      counts.set(doc, {
        doc,
        id,
        location: e.location,
        book,
        physical,
        delta: physical - book,
        reason: e.reason,
      });
      continue;
    }
    if (type === "extension") {
      check(l.category === "Material", "Tambahan hanya untuk material");
      text(e.reason);
      const increment = e.quantity === 0 ? 0 : Number(qty(e.quantity));
      check(
        money(e.amount) > 0 || increment > 0,
        "Isi tambahan volume atau nilai",
      );
      l.limit = money(l.limit + e.amount);
      l.extraQty = money(l.extraQty + increment);
      continue;
    }
    const q = qty(e.quantity),
      material = l.category === "Material";
    if (type === "transfer") {
      check(
        material && e.location !== e.destination,
        "Pilih material dan dua gudang berbeda",
      );
      move(doc, id, e.location, -Number(q));
      move(doc, id, e.destination, Number(q));
      continue;
    }
    if (type === "requisition") {
      check(material, "PR hanya untuk material");
      l.reserved = money(l.reserved + Number(q));
      check(
        !enforce ||
          BigInt(l.reserved - l.extraQty) * 1000n <=
            qty(l.volume) * qty(l.factor),
        "Total PR melampaui kebutuhan material. Ajukan tambahan volume.",
      );
      requests.set(doc, {
        pr: doc,
        id,
        ordered: Number(q),
        unit: l.unit,
        name: l.name,
      });
      continue;
    }
    let amount,
      debit = "1500 Pekerjaan berjalan",
      credit = "2100 Utang";
    if (type === "issue") {
      check(material && l.stock >= Number(q), "Stok tidak cukup");
      amount = round(BigInt(l.value) * q, BigInt(l.stock));
      credit = "1300 Persediaan";
      move(doc, id, raw.location ?? "PUSAT", -Number(q));
      issues.set(doc, { doc, id, left: Number(q), value: amount });
      l.stock -= Number(q);
      l.value -= amount;
      inventory -= amount;
    } else {
      check(
        type === (material ? "receive" : "service"),
        "Jenis transaksi tidak sesuai komponen",
      );
      text(e.party);
      amount = round(q * BigInt(money(price)), 1000n);
      if (raw.type === "delivery") {
        const order = orders.get(raw.po);
        const cumulative = round(BigInt(order.received) * BigInt(price), 1000n);
        amount = cumulative - (order.invoiced ?? 0);
        order.invoiced = cumulative;
      }
      bills.set(doc, { doc, id, party: e.party, amount, remaining: amount });
      // Legacy direct receipts have no PR/PO. Deliveries already count at order time.
      if (raw.type === "receive") {
        l.reserved = money(l.reserved + Number(q));
        l.committed = money(l.committed + amount);
      }
      payable = money(payable + amount);
      if (material) {
        debit = "1300 Persediaan";
        move(doc, id, raw.location ?? "PUSAT", Number(q));
        l.stock = money(l.stock + Number(q));
        l.value += amount;
        inventory = money(inventory + amount);
      }
    }
    check(amount > 0, "Nilai transaksi kurang dari satu rupiah");
    if (type !== "receive") {
      l.actual += amount;
      l.used = money(l.used + Number(q));
      actual = money(actual + amount);
    }
    journal.push({ doc, id, debit, credit, amount });
  }
  const accounts = new Map();
  for (const entry of journal) {
    for (const side of ["debit", "credit"]) {
      const name = entry[side];
      const account = accounts.get(name) ?? { name, debit: 0, credit: 0 };
      account[side] = money(account[side] + entry.amount);
      accounts.set(name, account);
    }
  }
  const balances = [...accounts.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const a of balances) {
    a.balanceDebit = Math.max(0, a.debit - a.credit);
    a.balanceCredit = Math.max(0, a.credit - a.debit);
  }
  const totals = { name: "Total" };
  for (const key of ["debit", "credit", "balanceDebit", "balanceCredit"])
    totals[key] = balances.reduce((n, a) => money(n + a[key]), 0);
  return {
    crews: [...crews.values()],
    shifts: [...shifts.values()],
    assets: [...assets.values()],
    closes,
    taxDue,
    statements: [...statements.values()],
    matches: [...matches.values()],
    bankEntries: journal
      .filter((j) => j.debit === bank || j.credit === bank)
      .map((j) => ({
        doc: j.doc,
        direction: j.debit === bank ? "Masuk" : "Keluar",
        amount: j.amount,
        match: matched.get(j.doc),
      })),
    postings: [...postings.values()],
    report: financialReport(balances),
    counts: [...counts.values()],
    issues: [...issues.values()],
    jobs: [...jobs.values()],
    quotations: [...quotations.values()],
    customers: [...customers.values()],
    contracts: [...contracts.values()],
    invoices: [...invoices.values()],
    receivable,
    held,
    revenue,
    warehouses: [...warehouses].map(([code, name]) => ({ code, name })),
    bins: [...bins.values()],
    movements,
    quotes,
    suppliers: [...vendors.values()],
    requests: [...requests.values()],
    orders: [...orders.values()],
    bills: [...bills.values()],
    balances,
    totals,
    drafts: [...drafts.values()],
    approved,
    budget,
    actual,
    inventory,
    payable,
    lines: [...lines.values()],
    journal,
  };
}

// Balances are derived exclusively from posted journal lines; never from budgets.
function financialReport(balances) {
  const net = (prefix) =>
    balances
      .filter((a) => a.name.startsWith(prefix))
      .reduce((n, a) => n + (a.debit - a.credit), 0);
  const cash = balances.filter((a) => a.name.startsWith("11"));
  const cost = net("5100"),
    gross = -net("4100") - cost,
    stockVariance = -net("4900") - net("5900");
  return {
    cost,
    gross,
    stockVariance,
    result: gross + stockVariance || 0,
    wip: net("1500"),
    assets: net("1"),
    liabilities: 0 - net("2"),
    cash,
    inflow: cash.reduce((n, a) => n + a.debit, 0),
    outflow: cash.reduce((n, a) => n + a.credit, 0),
  };
}
export function accountEntries(journal, name) {
  let balance = 0;
  return journal
    .filter((e) => e.debit === name || e.credit === name)
    .map((e) => {
      const debit = e.debit === name ? e.amount : 0,
        credit = e.credit === name ? e.amount : 0;
      balance += debit - credit;
      return {
        doc: e.doc,
        id: e.id,
        other: debit ? e.credit : e.debit,
        debit,
        credit,
        balance,
      };
    });
}

export function indicators(s) {
  const sum = (items, fn) => items.reduce((n, x) => money(n + fn(x)), 0);
  const contracted = sum(s.contracts, (c) => c.amount),
    received = sum(s.contracts, (c) => c.received);
  const openPO = sum(s.orders, (o) => o.total - (o.invoiced ?? 0));
  const exposure = money(s.actual + s.inventory + openPO);
  const alerts = [];
  for (const l of s.lines)
    if (l.actual > l.limit || l.committed > l.limit)
      alerts.push(`${l.id} · ${l.name}: melampaui plafon`);
  if (s.report.wip)
    alerts.push("Biaya berjalan belum seluruhnya dialokasikan ke HPP");
  if (contracted && exposure > contracted)
    alerts.push("Biaya dan komitmen melebihi nilai kontrak");
  const gap = Math.max(0, money(s.payable + s.taxDue + openPO) - s.receivable);
  if (gap)
    alerts.push("Kewajiban dan sisa PO melebihi piutang yang dapat ditagih");
  return {
    contracted,
    received,
    openPO,
    exposure,
    gap,
    alerts,
    budget: s.budget,
    actual: s.actual,
    revenue: s.revenue,
    result: s.report.result,
    netCash: s.report.inflow - s.report.outflow,
    payable: s.payable,
    receivable: s.receivable,
    held: s.held,
  };
}

function bankRecord({ doc, date, direction, amount, reason }) {
  text(doc);
  text(date);
  text(reason);
  check(
    /^20\d{2}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date,
    "Tanggal mutasi tidak valid",
  );
  check(
    ["Masuk", "Keluar"].includes(direction) && money(amount) > 0,
    "Arah atau nilai mutasi tidak valid",
  );
  return { doc, date, direction, amount, reason };
}
export const bankHeader = "referensi,tanggal,arah,nominal,keterangan";
// One physical line per record. Quoted separators and doubled quotes are supported.
export function parseBankCsv(source) {
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const header = lines.shift()?.trim().toLowerCase();
  const sep = header.includes(";") ? ";" : ",";
  check(
    header === bankHeader.replaceAll(",", sep),
    "Kolom wajib: " + bankHeader,
  );
  check(lines.length > 0 && lines.length <= 100, "Pilih 1–100 mutasi");
  const refs = new Set();
  return lines.map((line, index) => {
    try {
      const fields = [];
      let field = "",
        quoted = false,
        closed = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch !== '"') field += ch;
          else if (line[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            quoted = false;
            closed = true;
          }
        } else if (ch === sep) {
          fields.push(field.trim());
          field = "";
          closed = false;
        } else if (ch === '"' && !field && !closed) quoted = true;
        else {
          check(!closed && ch !== '"', "Tanda kutip tidak valid");
          field += ch;
        }
      }
      fields.push(field.trim());
      check(!quoted && fields.length === 5, "Periksa kolom dan tanda kutip");
      const [doc, date, direction, raw, reason] = fields;
      check(/^\d+$/.test(raw), "Gunakan rupiah bulat tanpa pemisah");
      check(!refs.has(doc), "Referensi ganda: " + doc);
      refs.add(doc);
      return bankRecord({ doc, date, direction, amount: Number(raw), reason });
    } catch (err) {
      throw new RangeError(`Baris ${index + 2}: ${err.message}`);
    }
  });
}

// Thickness follows the local panel axis even after a 90-degree rotation.
export function panelStock(i) {
  const [w, d] = i.rotated ? [i.d, i.w] : [i.w, i.d];
  const dims = ["leftPanel", "rightPanel", "divider", "traySide"].includes(
    i.key,
  )
    ? [i.h, d, w]
    : [
          "bottom",
          "top",
          "shelf",
          "brace",
          "worktop",
          "desktop",
          "tray",
        ].includes(i.key)
      ? [w, d, i.h]
      : [
            "back",
            "plinthPanel",
            "rail",
            "wallPanel",
            "door",
            "halfDoor",
            "slide",
            "glass",
            "face",
            "trayBack",
          ].includes(i.key)
        ? [w, i.h, d]
        : null;
  if (!dims) return null;
  return { width: dims[0], height: dims[1], mm: Math.round(dims[2] * 1000) };
}
// Preserve the original unit-based calculation when replaying older documents.
export function surveyBoq({ design, room }, recipe = "unit") {
  check(
    ["unit", "cabinet-v1", "cabinet-v2"].includes(recipe),
    "Resep BOM tidak dikenal",
  );
  const { w, d, h } = design.room;
  const lines = [];
  function item(work, name, volume, unit) {
    lines.push({
      work: `${room.roomName} · ${work}`.slice(0, 150).trim(),
      name: name.slice(0, 150).trim(),
      volume: +volume.toFixed(3),
      unit,
      workUnit: unit,
      category: "Material",
    });
  }
  item("Lantai", `Lantai ${design.floor || ""}`, w * d, "m²");
  item("Dinding", `Cat ${design.paint}`, 2 * (w + d) * h, "m²");
  const counts = new Map();
  const materials = new Map();
  function material(name, volume, unit = "m²") {
    const previous = materials.get(name);
    materials.set(name, { volume: (previous?.volume ?? 0) + volume, unit });
  }
  for (const i of design.items) {
    for (const a of i.mounts || [])
      material(
        {
          handle: "Handle horizontal",
          pull: "Handle vertikal",
          knob: "Kenop",
          hinge: "Engsel",
        }[a.key],
        1,
        "buah",
      );
    const spec = `${i.color || design.fabric} ${i.finish || design.finish || ""}${i.material ? " · " + i.material : ""}`;
    const panel = panelStock(i);
    if (recipe === "cabinet-v2" && panel) {
      material(`Panel ${panel.mm} mm · ${spec}`, panel.width * panel.height);
      continue;
    }
    if (recipe !== "unit" && ["wardrobe", "counter"].includes(i.key)) {
      const [width, depth] = i.rotated ? [i.d, i.w] : [i.w, i.d];
      const height = i.h;
      const doors = Math.ceil(width / 0.6);
      material(
        `Panel bodi ${i.bodyMM ?? 18} mm` +
          (i.material ? " · " + i.material : ""),
        2 * depth * (height + width),
      );
      material(`Panel belakang ${i.backMM ?? 6} mm`, width * height);
      material(`Panel pintu ${i.doorMM ?? 18} mm · ${spec}`, width * height);
      material("Edging pintu", 2 * (width + doors * height), "m");
      material("Engsel", doors * (height > 1.5 ? 4 : 2), "buah");
      material("Handle", doors, "buah");
      if (i.key === "counter") material("Top table", width * depth);
      continue;
    }
    const size = (i.rotated ? [i.d, i.w, i.h] : [i.w, i.d, i.h])
      .map((v) => Math.round(v * 1000))
      .join("×");
    const name = `${i.name} ${size} mm · ${spec}`;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  for (const [name, { volume, unit }] of materials)
    item("Bahan kabinet", name, volume, unit);
  for (const [name, n] of counts) item("Furnitur", name, n, "unit");
  return lines;
}

// Gross faces only: preserve cabinet-v1 dimensions, not machining allowances.
export function cabinetPanels({ items }) {
  const rows = [];
  items.forEach((i, index) => {
    const stock = panelStock(i);
    if (!stock && !["counter", "wardrobe"].includes(i.key)) return;
    const [w, d] = i.rotated ? [i.d, i.w] : [i.w, i.d];
    const h = i.h,
      doors = Math.ceil(w / 0.6);
    function panel(part, thickness, count, width, height) {
      const a = Math.round(width * 1000),
        b = Math.round(height * 1000);
      const status =
        !a || !b
          ? "Cek dimensi"
          : Math.max(a, b) > 2440 || Math.min(a, b) > 1220
            ? "Melebihi lembar"
            : "Muat sendiri";
      rows.push([
        index + 1,
        stock ? "Knock-down" : i.key === "counter" ? "Kitchen set" : "Lemari",
        part,
        thickness,
        count,
        a,
        b,
        status,
        ...(i.material || i.color || i.finish
          ? [
              `Spesifikasi: ${[i.material, i.color, i.finish]
                .filter(Boolean)
                .join(" / ")
                .replace(/[;"\r\n]/g, " ")}`,
            ]
          : []),
      ]);
    }
    if (stock) {
      panel("Panel", stock.mm, 1, stock.width, stock.height);
      return;
    }
    panel("Sisi", i.bodyMM ?? 18, 2, d, h);
    panel("Atas dan bawah", i.bodyMM ?? 18, 2, w, d);
    panel("Belakang", i.backMM ?? 6, 1, w, h);
    panel("Pintu", i.doorMM ?? 18, doors, w / doors, h);
  });
  return rows;
}

// Largest first, guillotine splits. Keep door finishes separate from carcass stock.
export function nestPanels(rows, kerf = 3, rotate = true) {
  check(
    Number.isInteger(kerf) && kerf >= 0 && kerf <= 20,
    "Lebar potong 0–20 mm",
  );
  const sheets = [],
    pending = [],
    pieces = [];
  for (const [object, , part, t, count, w, h, , spec] of rows) {
    const stock = `${part === "Pintu" ? "Pintu" : "Bodi"} ${t} mm${spec ? " · " + spec : ""}`;
    const piece = { object, part, w, h, stock };
    if (
      w <= 0 ||
      h <= 0 ||
      !((w <= 1220 && h <= 2440) || (rotate && h <= 1220 && w <= 2440))
    ) {
      pending.push({ ...piece, count });
      continue;
    }
    for (let n = 0; n < count; n++) pieces.push(piece);
  }
  pieces.sort((a, b) => b.w * b.h - a.w * a.h);
  for (const piece of pieces) {
    let best;
    function consider(sheet) {
      if (sheet.stock !== piece.stock) return;
      sheet.free.forEach((r, index) => {
        for (const [w, h] of rotate
          ? [
              [piece.w, piece.h],
              [piece.h, piece.w],
            ]
          : [[piece.w, piece.h]]) {
          if (w > r.w || h > r.h) continue;
          const score = Math.min(r.w - w, r.h - h);
          if (!best || score < best.score)
            best = { sheet, index, r, w, h, score };
        }
      });
    }
    sheets.forEach(consider);
    if (!best) {
      const sheet = {
        stock: piece.stock,
        free: [{ x: 0, y: 0, w: 1220, h: 2440 }],
        cuts: [],
        unused: 1220 * 2440,
      };
      sheets.push(sheet);
      consider(sheet);
    }
    const { sheet, index, r, w, h } = best;
    sheet.cuts.push({ ...piece, x: r.x, y: r.y, w, h });
    sheet.unused -= w * h;
    sheet.free.splice(index, 1);
    if (r.w > w + kerf)
      sheet.free.push({ x: r.x + w + kerf, y: r.y, w: r.w - w - kerf, h });
    if (r.h > h + kerf)
      sheet.free.push({ x: r.x, y: r.y + h + kerf, w: r.w, h: r.h - h - kerf });
  }
  return { sheets, pending };
}

export function matchingQuotes(quotes, line) {
  return quotes
    .filter((q) => q.active && q.name === line.name && q.unit === line.unit)
    .sort((a, b) => a.price - b.price);
}

// Physical stock is allocated to RAB lines, not pooled by supplier SKU.
// PR/PO quantities are thousandths; RAB volume × coefficient is millionths.
export function materialNeeds({ lines, requests, orders, bins, counts }) {
  const pending = new Map(),
    incoming = new Map();
  for (const r of requests)
    if (!r.po) pending.set(r.id, (pending.get(r.id) || 0) + r.ordered);
  for (const o of orders)
    incoming.set(o.id, (incoming.get(o.id) || 0) + o.ordered - o.received);
  return lines
    .filter((l) => l.category === "Material")
    .map((l) => {
      const pr = pending.get(l.id) || 0,
        po = incoming.get(l.id) || 0;
      const total = qty(l.volume) * qty(l.factor) + BigInt(l.extraQty) * 1000n;
      const balance =
        total -
        (BigInt(l.used) + BigInt(l.stock) + BigInt(pr) + BigInt(po)) * 1000n;
      const deficit = balance > 0n ? balance : 0n;
      const cap = total / 1000n - BigInt(l.reserved);
      const allowed = cap > 0n ? cap : 0n;
      const need = deficit / 1000n;
      const unsettled = counts.some((c) => c.id === l.id && !c.decision);
      const suggest = unsettled
        ? 0n
        : [need, allowed, 100000000000n].reduce((a, b) => (a < b ? a : b));
      return {
        line: l,
        total: Number(total) / 1e6,
        pr: pr / 1000,
        po: po / 1000,
        shortage: Number(deficit) / 1e6,
        suggest: Number(suggest) / 1000,
        unsettled,
        overCap: need > allowed,
        fraction: deficit % 1000n !== 0n,
        locations: bins.filter((b) => b.id === l.id && b.balance > 0),
      };
    });
}

// Supplier pack contents have six decimals so 1220 × 2440 mm stays 2.9768 m².
function microUnits(n) {
  const micro = Math.round(n * 1e6);
  check(
    typeof n === "number" &&
      n > 0 &&
      Number.isSafeInteger(micro) &&
      micro / 1e6 === n,
    "Isi kemasan harus positif, maksimal enam desimal",
  );
  return BigInt(micro);
}
export function packageOptions(quotes, need) {
  if (!need.shortage || need.unsettled) return [];
  const deficit = microUnits(need.shortage);
  return matchingQuotes(quotes, need.line)
    .filter(
      (q) =>
        q.packUnit &&
        (!need.line.priceSource || q.sku === need.line.priceSource.sku),
    )
    .map((q) => {
      const size = microUnits(q.packSize),
        packs = (deficit + size - 1n) / size,
        amount = packs * BigInt(q.packPrice),
        volume = size * packs;
      const remaining =
        qty(need.line.volume) * qty(need.line.factor) +
        BigInt(need.line.extraQty - need.line.reserved) * 1000n;
      const budget = BigInt(need.line.limit) - BigInt(need.line.committed);
      return {
        quote: q,
        packs: Number(packs),
        amount: money(Number(amount)),
        volume: money(Number(volume)) / 1e6,
        excess: Number(volume - deficit) / 1e6,
        extraVolume: volume > remaining ? Number(volume - remaining) / 1e6 : 0,
        extraCost: amount > budget ? Number(amount - budget) : 0,
        exact: volume % 1000n === 0n && volume <= 100000000000000n,
      };
    })
    .sort((a, b) => a.amount - b.amount);
}

// Commercial estimate, not a posting to WIP or recognized COGS.
export function productionPrice(
  lines,
  { overhead, method, percent, discount },
) {
  const categories = {
    Material: 0,
    Upah: 0,
    Alat: 0,
    Subkontrak: 0,
    Lainnya: 0,
  };
  let direct = 0;
  for (const l of lines) {
    categories[l.category] = money(categories[l.category] + l.amount);
    direct = money(direct + l.amount);
  }
  check(direct > 0, "RAB kosong");
  const cost = money(direct + money(overhead));
  check(["Markup", "Margin"].includes(method), "Metode harga tidak valid");
  const basis = Math.round(percent * 100);
  check(
    Number.isSafeInteger(basis) &&
      basis / 100 === percent &&
      basis >= 0 &&
      (method === "Margin" ? basis < 10000 : basis <= 100000),
    "Margin 0–99,99% atau markup 0–1000%, maksimal dua desimal",
  );
  const gross =
    method === "Markup"
      ? round(BigInt(cost) * BigInt(10000 + basis), 10000n)
      : round(BigInt(cost) * 10000n, BigInt(10000 - basis));
  const amount = gross - money(discount);
  check(amount > 0, "Diskon harus lebih kecil dari harga bruto");
  const profit = amount - cost;
  return {
    categories,
    direct,
    cost,
    gross,
    amount,
    profit,
    margin: (100 * profit) / amount,
  };
}
