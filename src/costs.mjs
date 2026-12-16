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
// Only enforce new purchasing caps on append: old documents remain replayable.
export function ledger(events, { validateAppend = false } = {}) {
  const warehouses = new Map([["PUSAT", "Gudang pusat"]]),
    bins = new Map(),
    movements = [];
  function move(doc, id, location, delta) {
    check(warehouses.has(location), "Gudang tidak ditemukan");
    const key = JSON.stringify([location, id]);
    const balance = (bins.get(key)?.balance ?? 0) + delta;
    check(balance >= 0, "Stok gudang tidak cukup");
    const entry = { doc, id, location, delta, balance: money(balance) };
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
  let approved = false,
    budget = 0,
    actual = 0,
    inventory = 0,
    payable = 0;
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
    text(id);
    if (type === "plan") {
      check(
        !approved && !lines.has(id),
        "RAB terkunci atau kode komponen ganda",
      );
      for (const key of ["work", "name", "unit", "workUnit"]) text(e[key]);
      check(
        ["Material", "Upah", "Alat", "Subkontrak", "Lainnya"].includes(
          e.category,
        ),
      );
      const need = qty(e.volume) * qty(e.factor);
      const amount = round(need * BigInt(money(price)), 1000000n);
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
        actual: 0,
        used: 0,
      });
      continue;
    }
    const l = lines.get(id);
    check(approved && l, "Sahkan RAB dan pilih komponen");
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
    journal,
  };
}
