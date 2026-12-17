// supabase/functions/forma-erp/index.ts
import postgres from "npm:postgres@3.4.7";

// src/costs.mjs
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
    typeof v === "number" && v > 0 && v <= 1e8 && Math.round(v * 1e3) / 1e3 === v,
    "Jumlah positif, maksimal tiga desimal"
  );
  return BigInt(Math.round(v * 1e3));
}
function round(n, d) {
  return money(Number((n + d / 2n) / d));
}
function ledger(events, { validateAppend = false } = {}) {
  const issues = /* @__PURE__ */ new Map(), counts = /* @__PURE__ */ new Map();
  const crews = /* @__PURE__ */ new Map(), shifts = /* @__PURE__ */ new Map(), shiftKeys = /* @__PURE__ */ new Set(), assets = /* @__PURE__ */ new Map(), closes = [];
  let taxDue = 0, closed = "", latest = "";
  const taxAccount = "2300 Utang pajak upah";
  function period(value) {
    check(
      typeof value === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) && value > closed,
      "Periode harus YYYY-MM dan belum ditutup"
    );
    if (value > latest) latest = value;
  }
  function addBill(doc, id, party, amount, debit) {
    payable = money(payable + amount);
    bills.set(doc, { doc, id, party, amount, remaining: amount });
    journal.push({ doc, id, debit, credit: "2100 Utang", amount });
  }
  const statements = /* @__PURE__ */ new Map(), matched = /* @__PURE__ */ new Map(), matches = /* @__PURE__ */ new Map();
  const bank = "1110 Bank";
  const postings = /* @__PURE__ */ new Map();
  const wip = "1500 Pekerjaan berjalan", hpp = "5100 Harga pokok proyek";
  const warehouses = /* @__PURE__ */ new Map([["PUSAT", "Gudang pusat"]]), bins = /* @__PURE__ */ new Map(), movements = [];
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
  const vendors = /* @__PURE__ */ new Map(), requests = /* @__PURE__ */ new Map(), orders = /* @__PURE__ */ new Map();
  const lines = /* @__PURE__ */ new Map(), docs = /* @__PURE__ */ new Set(), bills = /* @__PURE__ */ new Map(), journal = [];
  const customers = /* @__PURE__ */ new Map(), contracts = /* @__PURE__ */ new Map(), invoices = /* @__PURE__ */ new Map();
  let receivable = 0, held = 0, revenue = 0;
  const ar = "1200 Piutang usaha", ret = "1210 Piutang retensi", dp = "2200 Uang muka pelanggan";
  let approved = false, budget = 0, actual = 0, inventory = 0, payable = 0;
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
        price: order.price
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
        "Pilih 1\u2013100 mutasi"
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
        (j) => j.doc === e.reference && (j.debit === bank || j.credit === bank)
      );
      check(entry && !matched.has(entry.doc), "Bukti bank tidak tersedia");
      check(
        entry.amount === line.amount && (entry.debit === bank ? "Masuk" : "Keluar") === line.direction,
        "Nominal dan arah wajib sama"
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
        "Pencocokan sudah dibatalkan atau tidak ditemukan"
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
        "Batalkan pencocokan dahulu atau periksa bukti"
      );
      line.void = doc;
      continue;
    }
    if (type === "customer") {
      text(e.party);
      text(e.contact);
      customers.set(doc, { code: doc, party: e.party, contact: e.contact });
      continue;
    }
    if (type === "contract") {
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
        received: 0
      });
      continue;
    }
    if (["advance", "invoice", "receipt", "release"].includes(type)) {
      const invoice = invoices.get(e.invoice);
      const c = contracts.get(
        ["receipt", "release"].includes(type) ? invoice?.contract : e.contract
      );
      check(c, "Referensi kontrak atau tagihan tidak ditemukan");
      const post = (debit2, credit2, amount3) => {
        if (amount3)
          journal.push({
            doc,
            id: c.doc,
            party: c.party,
            debit: debit2,
            credit: credit2,
            amount: amount3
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
      const amount2 = money(e.amount);
      check(amount2 > 0, "Nominal wajib positif");
      if (type === "invoice") {
        text(e.certificate);
        check(
          ![...invoices.values()].some(
            (i) => i.contract === c.doc && i.certificate === e.certificate
          ),
          "Bukti progres sudah ditagihkan"
        );
        check(amount2 <= c.amount - c.billed, "Termin melampaui sisa kontrak");
        const applied = money(e.applied), retention = money(e.retention);
        check(
          applied <= c.advance && retention <= amount2 - applied,
          "Potongan atau retensi tidak valid"
        );
        check(
          c.advance - applied <= c.amount - c.billed - amount2,
          "Perhitungkan sisa uang muka dalam termin"
        );
        const remaining = amount2 - applied - retention;
        c.billed += amount2;
        c.advance -= applied;
        revenue = money(revenue + amount2);
        held = money(held + retention);
        receivable = money(receivable + remaining);
        invoices.set(doc, {
          doc,
          contract: c.doc,
          party: c.party,
          certificate: e.certificate,
          amount: amount2,
          applied,
          held: retention,
          retention,
          remaining,
          paid: 0
        });
        post(ar, "4100 Pendapatan termin", amount2);
        post(dp, ar, applied);
        post(ret, ar, retention);
        continue;
      }
      check(["Kas", "Bank"].includes(e.method), "Metode tidak valid");
      const cash = e.method === "Kas" ? "1100 Kas" : "1110 Bank";
      if (type === "advance") {
        check(
          amount2 <= c.amount - c.billed - c.advance,
          "Uang muka melampaui nilai tersedia"
        );
        c.advance += amount2;
        post(cash, dp, amount2);
      } else {
        check(
          amount2 <= invoice.remaining,
          "Pembayaran melebihi piutang jatuh tagih"
        );
        invoice.remaining -= amount2;
        invoice.paid += amount2;
        receivable -= amount2;
        post(cash, ar, amount2);
      }
      c.received = money(c.received + amount2);
      continue;
    }
    if (type === "close") {
      period(e.period);
      text(e.reason);
      check(!closed || e.period > closed, "Periode sudah ditutup");
      check(
        ![...counts.values()].some((c) => !c.stale && !c.decision),
        "Tinjau opname tertunda terlebih dahulu"
      );
      check(
        ![...shifts.values()].some((s) => !s.posted && s.period <= e.period),
        "Proses rekap upah dahulu"
      );
      check(e.period >= latest, "Ada posting periode berikutnya");
      for (const a of assets.values()) {
        const n = (v) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5));
        check(
          a.posted >= Math.min(a.months, n(e.period) - n(a.period) + 1),
          "Penyusutan belum lengkap"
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
        approved && crew && line?.category === "Upah" && line.unit.toUpperCase() === "OH",
        "Pilih regu dan komponen upah"
      );
      period(e.period);
      const key = JSON.stringify([e.crew, id, e.period]);
      check(
        !shiftKeys.has(key),
        "Rekap regu dan komponen periode ini sudah ada"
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
        gross
      });
      continue;
    }
    if (type === "payroll") {
      const shift = shifts.get(e.reference);
      check(shift && !shift.posted, "Rekap tidak tersedia");
      period(shift.period);
      const tax = money(e.tax);
      check(tax < shift.gross, "Potongan harus kurang dari bruto");
      const net = shift.gross - tax, l2 = lines.get(shift.id);
      shift.posted = doc;
      shift.tax = tax;
      shift.net = net;
      l2.actual = money(l2.actual + shift.gross);
      actual = money(actual + shift.gross);
      l2.used = money(l2.used + Number(qty(shift.quantity)));
      addBill(doc, l2.id, shift.crew, net, wip);
      if (tax) {
        taxDue = money(taxDue + tax);
        journal.push({
          doc,
          id: l2.id,
          debit: wip,
          credit: taxAccount,
          amount: tax
        });
      }
      continue;
    }
    if (type === "remit") {
      const amount2 = money(e.amount);
      check(
        amount2 > 0 && amount2 <= taxDue,
        "Setoran melebihi utang pajak atau nol"
      );
      text(e.reason);
      taxDue -= amount2;
      journal.push({
        doc,
        id: "Pajak",
        debit: taxAccount,
        credit: "1110 Bank",
        amount: amount2
      });
      continue;
    }
    if (type === "asset") {
      check(
        approved && lines.get(id)?.category === "Alat",
        "Pilih komponen alat"
      );
      text(e.name);
      text(e.party);
      period(e.period);
      const amount2 = money(e.amount);
      check(
        Number.isInteger(e.months) && e.months > 0 && e.months <= 1200 && amount2 >= e.months,
        "Masa manfaat tidak valid"
      );
      assets.set(doc, {
        doc,
        name: e.name,
        id,
        amount: amount2,
        months: e.months,
        period: e.period,
        posted: 0,
        accumulated: 0
      });
      addBill(doc, id, e.party, amount2, "1600 Aset tetap");
      continue;
    }
    if (type === "depreciate") {
      const asset = assets.get(e.reference);
      check(asset && asset.posted < asset.months, "Aset tidak tersedia");
      period(e.period);
      const month = (v) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5));
      check(
        month(e.period) === month(asset.period) + asset.posted,
        "Penyusutan harus urut sejak bulan perolehan"
      );
      const accumulated = round(
        BigInt(asset.amount) * BigInt(++asset.posted),
        BigInt(asset.months)
      );
      const amount2 = accumulated - asset.accumulated;
      asset.accumulated = accumulated;
      const l2 = lines.get(asset.id);
      l2.actual = money(l2.actual + amount2);
      actual = money(actual + amount2);
      journal.push({
        doc,
        id: l2.id,
        debit: wip,
        credit: "1690 Akumulasi penyusutan",
        amount: amount2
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
      check(!approved && lines.size, "RAB kosong atau sudah disahkan");
      approved = true;
      continue;
    }
    if (type === "payment") {
      const bill = bills.get(e.invoice);
      check(bill, "Bukti tagihan tidak ditemukan");
      const amount2 = money(e.amount);
      check(
        amount2 > 0 && amount2 <= bill.remaining,
        "Pembayaran harus positif dan tidak melebihi sisa tagihan"
      );
      check(["Kas", "Bank"].includes(e.method), "Pilih kas atau bank");
      bill.remaining -= amount2;
      payable -= amount2;
      journal.push({
        doc,
        id: bill.id,
        invoice: bill.doc,
        party: bill.party,
        debit: "2100 Utang",
        credit: e.method === "Kas" ? "1100 Kas" : "1110 Bank",
        amount: amount2
      });
      continue;
    }
    if (type === "supplier") {
      text(e.party);
      text(e.contact);
      vendors.set(doc, { code: doc, party: e.party, contact: e.contact });
      continue;
    }
    if (type === "purchase") {
      const request = requests.get(e.pr), vendor = vendors.get(e.vendor);
      check(request && !request.po, "PR tidak tersedia");
      check(vendor, "Pemasok tidak ditemukan");
      check(money(price) > 0, "Harga PO wajib positif");
      const total = round(BigInt(request.ordered) * BigInt(price), 1000n);
      check(total > 0);
      const line = lines.get(request.id);
      line.committed = money(line.committed + total);
      check(
        !enforce || line.committed <= line.limit,
        "Total PO melampaui plafon material. Ajukan tambahan nilai."
      );
      request.po = doc;
      orders.set(doc, {
        ...request,
        party: vendor.party,
        vendor: e.vendor,
        price,
        total,
        received: 0
      });
      continue;
    }
    if (type === "return") {
      const origin2 = issues.get(e.issue);
      check(origin2, "Bukti pemakaian tidak ditemukan");
      text(e.reason);
      const q2 = Number(qty(e.quantity));
      check(q2 <= origin2.left, "Retur melebihi sisa pemakaian");
      const amount2 = round(
        BigInt(origin2.value) * BigInt(q2),
        BigInt(origin2.left)
      );
      check(
        amount2 > 0 && (q2 === origin2.left || amount2 < origin2.value),
        "Gunakan jumlah retur lebih besar atau penuh"
      );
      const l2 = lines.get(origin2.id);
      move(doc, l2.id, e.location, q2);
      origin2.left -= q2;
      origin2.value -= amount2;
      l2.stock = money(l2.stock + q2);
      l2.value = money(l2.value + amount2);
      inventory = money(inventory + amount2);
      check(
        l2.actual - amount2 >= l2.recognized,
        "Balik HPP terkait sebelum retur"
      );
      l2.actual -= amount2;
      actual -= amount2;
      l2.used -= q2;
      journal.push({
        doc,
        id: l2.id,
        debit: "1300 Persediaan",
        credit: "1500 Pekerjaan berjalan",
        amount: amount2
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
      const l2 = lines.get(c.id), gain = c.delta > 0;
      const amount2 = l2.stock ? round(BigInt(l2.value) * BigInt(Math.abs(c.delta)), BigInt(l2.stock)) : round(BigInt(l2.price) * BigInt(c.delta), 1000n);
      check(
        amount2 > 0 && (gain || l2.stock === -c.delta || amount2 < l2.value),
        "Nilai penyesuaian tidak valid"
      );
      move(doc, c.id, c.location, c.delta);
      l2.stock = money(l2.stock + c.delta);
      l2.value = money(l2.value + (gain ? amount2 : -amount2));
      inventory = money(inventory + (gain ? amount2 : -amount2));
      journal.push({
        doc,
        id: c.id,
        debit: gain ? "1300 Persediaan" : "5900 Selisih kurang stok",
        credit: gain ? "4900 Selisih lebih stok" : "1300 Persediaan",
        amount: amount2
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
        amount: p.amount
      });
      continue;
    }
    text(id);
    if (type === "plan") {
      check(
        !approved && !lines.has(id),
        "RAB terkunci atau kode komponen ganda"
      );
      for (const key of ["work", "name", "unit", "workUnit"]) text(e[key]);
      check(
        ["Material", "Upah", "Alat", "Subkontrak", "Lainnya"].includes(
          e.category
        )
      );
      const need = qty(e.volume) * qty(e.factor);
      const amount2 = round(need * BigInt(money(price)), 1000000n);
      check(amount2 > 0);
      budget = money(budget + amount2);
      lines.set(id, {
        ...e,
        need: Number(need) / 1e6,
        amount: amount2,
        limit: amount2,
        committed: 0,
        reserved: 0,
        extraQty: 0,
        stock: 0,
        value: 0,
        recognized: 0,
        actual: 0,
        used: 0
      });
      continue;
    }
    const l = lines.get(id);
    check(approved && l, "Sahkan RAB dan pilih komponen");
    if (type === "cogs") {
      const amount2 = money(e.amount);
      text(e.reason);
      check(invoices.has(e.invoice), "Invoice termin tidak ditemukan");
      check(
        amount2 > 0 && amount2 <= l.actual - l.recognized,
        "Nilai HPP melebihi biaya berjalan tersedia atau nol"
      );
      l.recognized += amount2;
      postings.set(doc, {
        doc,
        id,
        invoice: e.invoice,
        amount: amount2,
        reason: e.reason
      });
      journal.push({ doc, id, debit: hpp, credit: wip, amount: amount2 });
      continue;
    }
    if (type === "count") {
      check(
        l.category === "Material" && warehouses.has(e.location),
        "Gudang atau material tidak valid"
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
        reason: e.reason
      });
      continue;
    }
    if (type === "extension") {
      check(l.category === "Material", "Tambahan hanya untuk material");
      text(e.reason);
      const increment = e.quantity === 0 ? 0 : Number(qty(e.quantity));
      check(
        money(e.amount) > 0 || increment > 0,
        "Isi tambahan volume atau nilai"
      );
      l.limit = money(l.limit + e.amount);
      l.extraQty = money(l.extraQty + increment);
      continue;
    }
    const q = qty(e.quantity), material = l.category === "Material";
    if (type === "transfer") {
      check(
        material && e.location !== e.destination,
        "Pilih material dan dua gudang berbeda"
      );
      move(doc, id, e.location, -Number(q));
      move(doc, id, e.destination, Number(q));
      continue;
    }
    if (type === "requisition") {
      check(material, "PR hanya untuk material");
      l.reserved = money(l.reserved + Number(q));
      check(
        !enforce || BigInt(l.reserved - l.extraQty) * 1000n <= qty(l.volume) * qty(l.factor),
        "Total PR melampaui kebutuhan material. Ajukan tambahan volume."
      );
      requests.set(doc, {
        pr: doc,
        id,
        ordered: Number(q),
        unit: l.unit,
        name: l.name
      });
      continue;
    }
    let amount, debit = "1500 Pekerjaan berjalan", credit = "2100 Utang";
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
        "Jenis transaksi tidak sesuai komponen"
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
  const accounts = /* @__PURE__ */ new Map();
  for (const entry of journal) {
    for (const side of ["debit", "credit"]) {
      const name = entry[side];
      const account = accounts.get(name) ?? { name, debit: 0, credit: 0 };
      account[side] = money(account[side] + entry.amount);
      accounts.set(name, account);
    }
  }
  const balances = [...accounts.values()].sort(
    (a, b) => a.name.localeCompare(b.name)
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
    bankEntries: journal.filter((j) => j.debit === bank || j.credit === bank).map((j) => ({
      doc: j.doc,
      direction: j.debit === bank ? "Masuk" : "Keluar",
      amount: j.amount,
      match: matched.get(j.doc)
    })),
    postings: [...postings.values()],
    report: financialReport(balances),
    counts: [...counts.values()],
    issues: [...issues.values()],
    customers: [...customers.values()],
    contracts: [...contracts.values()],
    invoices: [...invoices.values()],
    receivable,
    held,
    revenue,
    warehouses: [...warehouses].map(([code, name]) => ({ code, name })),
    bins: [...bins.values()],
    movements,
    suppliers: [...vendors.values()],
    requests: [...requests.values()],
    orders: [...orders.values()],
    bills: [...bills.values()],
    balances,
    totals,
    approved,
    budget,
    actual,
    inventory,
    payable,
    lines: [...lines.values()],
    journal
  };
}
function financialReport(balances) {
  const net = (prefix) => balances.filter((a) => a.name.startsWith(prefix)).reduce((n, a) => n + (a.debit - a.credit), 0);
  const cash = balances.filter((a) => a.name.startsWith("11"));
  const cost = net("5100"), gross = -net("4100") - cost, stockVariance = -net("4900") - net("5900");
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
    outflow: cash.reduce((n, a) => n + a.credit, 0)
  };
}
function indicators(s) {
  const sum = (items, fn) => items.reduce((n, x) => money(n + fn(x)), 0);
  const contracted = sum(s.contracts, (c) => c.amount), received = sum(s.contracts, (c) => c.received);
  const openPO = sum(s.orders, (o) => o.total - (o.invoiced ?? 0));
  const exposure = money(s.actual + s.inventory + openPO);
  const alerts = [];
  for (const l of s.lines)
    if (l.actual > l.limit || l.committed > l.limit)
      alerts.push(`${l.id} \xB7 ${l.name}: melampaui plafon`);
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
    held: s.held
  };
}
function bankRecord({ doc, date, direction, amount, reason }) {
  text(doc);
  text(date);
  text(reason);
  check(
    /^20\d{2}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date,
    "Tanggal mutasi tidak valid"
  );
  check(
    ["Masuk", "Keluar"].includes(direction) && money(amount) > 0,
    "Arah atau nilai mutasi tidak valid"
  );
  return { doc, date, direction, amount, reason };
}

// backend/src/validation.mjs
var MAX_JSON_BYTES = 64 * 1024;
var UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
var isUuid = (value) => typeof value === "string" && UUID_PATTERN.test(value);
function parseJsonBody(raw, maxBytes = MAX_JSON_BYTES) {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).length > maxBytes) {
    return { ok: false, error: "payload_too_large" };
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "invalid_json_object" };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, error: "invalid_json" };
  }
}

// backend/src/cost-api.mjs
async function costs(sql, request, user, json2) {
  const project = new URL(request.url).searchParams.get("project");
  if (!isUuid(project)) return json2({ error: "Proyek tidak valid" }, 400);
  const write = request.method === "POST";
  const body = write ? parseJsonBody(await request.text()) : null;
  if (write && !body.ok) return json2({ error: body.error }, 400);
  return sql.begin(async (tx) => {
    const [m] = await tx`select p.organization_id,m.role from projects p join organization_memberships m using(organization_id)
    where p.id=${project} and m.user_id=${user} and m.status='active' for update of p,m`;
    if (!m) return json2({ error: "Akses ditolak" }, 403);
    if (!write && new URL(request.url).searchParams.get("view") === "portfolio") {
      if (!["owner", "manager", "finance"].includes(m.role))
        return json2({ error: "Akses portofolio ditolak" }, 403);
      const projects = await tx`select p.code,p.name,coalesce(jsonb_agg(e.payload order by e.seq) filter(where e.seq is not null),'[]'::jsonb) events from projects p left join project_cost_events e on e.project_id=p.id and e.organization_id=p.organization_id where p.organization_id=${m.organization_id} group by p.id order by p.code`;
      return json2({
        projects: projects.map(({ code, name, events: events2 }) => ({
          code,
          name,
          ...indicators(ledger(events2))
        }))
      });
    }
    const rows = await tx`select seq,actor,recorded_at,payload from project_cost_events where project_id=${project} order by seq`;
    const events = rows.map((r) => r.payload);
    if (write) {
      const { version, event } = body.value;
      if (version !== rows.length)
        return json2({ error: "Muat ulang data proyek" }, 409);
      if (!event || typeof event.type !== "string")
        return json2({ error: "Dokumen tidak valid" }, 400);
      const role = /* @__PURE__ */ new Map([
        ["bankLine", "finance"],
        ["bankImport", "finance"],
        ["bankMatch", "finance"],
        ["bankUndo", "manager"],
        ["bankVoid", "manager"],
        ["crew", "hr"],
        ["timesheet", "hr"],
        ["payroll", "finance"],
        ["remit", "finance"],
        ["asset", "finance"],
        ["depreciate", "finance"],
        ["close", "manager"],
        ["plan", "estimator"],
        ["approve", "manager"],
        ["extension", "manager"],
        ["supplier", "procurement"],
        ["requisition", "warehouse"],
        ["purchase", "procurement"],
        ["delivery", "warehouse"],
        ["issue", "warehouse"],
        ["warehouse", "manager"],
        ["transfer", "warehouse"],
        ["count", "warehouse"],
        ["return", "warehouse"],
        ["reconcile", "manager"],
        ["service", "finance"],
        ["payment", "finance"],
        ["customer", "sales"],
        ["contract", "manager"],
        ["invoice", "finance"],
        ["advance", "finance"],
        ["receipt", "finance"],
        ["release", "manager"],
        ["cogs", "finance"],
        ["reverseCogs", "manager"]
      ]);
      if (!role.has(event.type) || m.role !== "owner" && role.get(event.type) !== m.role)
        return json2({ error: "Peran tidak sesuai" }, 403);
      if (event.type === "reconcile" && rows.some((r) => r.payload.doc === event.count && r.actor === user))
        return json2(
          { error: "Pemeriksa harus berbeda dari petugas opname" },
          403
        );
      if (["asset", "depreciate", "timesheet"].includes(event.type) && event.period > (/* @__PURE__ */ new Date()).toISOString().slice(0, 7))
        return json2({ error: "Periode mendatang tidak dapat diposting" }, 400);
      if (event.type === "close" && event.period >= (/* @__PURE__ */ new Date()).toISOString().slice(0, 7))
        return json2({ error: "Tutup bulan yang sudah berakhir saja" }, 400);
      if (event.type === "payroll" && rows.some((r) => r.payload.doc === event.reference && r.actor === user))
        return json2(
          { error: "Petugas posting dan pembuat rekap harus berbeda" },
          403
        );
      events.push(event);
      try {
        ledger(events, { validateAppend: true });
      } catch (err) {
        return json2({ error: err.message }, 400);
      }
      const [saved] = await tx`insert into project_cost_events(organization_id,project_id,seq,document,actor,payload)
     values(${m.organization_id},${project},${version + 1},${event.doc},${user},${tx.json(event)}) returning seq,actor,recorded_at,payload`;
      rows.push(saved);
    }
    return json2({ rows, summary: ledger(events) });
  });
}

// supabase/functions/forma-erp/index.ts
var origin = "https://akvisomr-eng.github.io";
var headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization,apikey,content-type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Cache-Control": "no-store"
};
var json = (body, status = 200) => Response.json(body, { headers, status });
var db = postgres(Deno.env.get("SUPABASE_DB_URL"), {
  prepare: false,
  max: 1,
  idle_timeout: 10,
  connect_timeout: 8
});
Deno.serve(async (req) => {
  if (req.headers.get("origin") !== origin)
    return json({ error: "Origin ditolak" }, 403);
  if (req.method === "OPTIONS")
    return new Response(null, { headers, status: 204 });
  if (!["GET", "POST"].includes(req.method))
    return json({ error: "Metode ditolak" }, 405);
  try {
    const authorization = req.headers.get("authorization") || "";
    if (!/^Bearer \S+$/.test(authorization))
      return json({ error: "Silakan masuk" }, 401);
    const auth = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
      headers: { authorization, apikey: Deno.env.get("SUPABASE_ANON_KEY") },
      redirect: "error"
    });
    if (!auth.ok) return json({ error: "Sesi berakhir" }, 401);
    const u = await auth.json();
    if (!u.id || !u.email_confirmed_at || u.is_anonymous || u.role !== "authenticated")
      return json({ error: "Verifikasi email diperlukan" }, 403);
    const url = new URL(req.url);
    if (url.searchParams.get("view") === "projects") {
      return await db.begin(async (tx) => {
        if (req.method === "POST") {
          const data = await req.json();
          const valid = (s) => typeof s === "string" && s.trim().length > 0 && s.length <= 120;
          if (!valid(data.company) || !valid(data.name))
            return json({ error: "Lengkapi nama perusahaan dan proyek" }, 400);
          await tx`select pg_advisory_xact_lock(hashtextextended(${u.id},0))`;
          const [profile2] = await tx`insert into public.user_profiles(auth_provider,auth_subject,email) values('supabase',${u.id},${u.email}) on conflict(auth_subject) do update set email=excluded.email where user_profiles.auth_provider='supabase' and user_profiles.is_active returning id`;
          if (!profile2) return json({ error: "Profil tidak aktif" }, 403);
          if ((await tx`select 1 from public.organization_memberships where user_id=${profile2.id}`).length)
            return json({ error: "Akun sudah memiliki organisasi" }, 409);
          const [org] = await tx`insert into public.organizations(name) values(${data.company.trim()}) returning id`;
          await tx`insert into public.organization_memberships values(${org.id},${profile2.id},'owner','active')`;
          await tx`insert into public.projects(organization_id,code,name,status,project_manager_id) values(${org.id},'FE-001',${data.name.trim()},'planning',${profile2.id})`;
        }
        const projects = await tx`select p.id,p.code,p.name,o.name company from public.projects p join public.organizations o on o.id=p.organization_id join public.organization_memberships m on m.organization_id=o.id join public.user_profiles u on u.id=m.user_id where u.auth_provider='supabase' and u.auth_subject=${u.id} and u.is_active and m.status='active' order by o.name,p.name`;
        return json({ projects });
      });
    }
    const [profile] = await db`select id from public.user_profiles where auth_subject=${u.id} and auth_provider='supabase' and is_active`;
    if (!profile) return json({ error: "Profil tidak tersedia" }, 403);
    return await costs(db, req, profile.id, json);
  } catch {
    return json({ error: "Permintaan tidak dapat diproses" }, 500);
  }
});
