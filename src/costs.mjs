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
export function ledger(events) {
  const lines = new Map(),
    docs = new Set(),
    journal = [];
  let approved = false,
    budget = 0,
    actual = 0,
    inventory = 0,
    payable = 0;
  for (const e of events) {
    const { doc, type, id, price } = e;
    text(doc);
    check(!docs.has(doc), "Nomor bukti sudah dipakai");
    docs.add(doc);
    if (type === "approve") {
      check(!approved && lines.size, "RAB kosong atau sudah disahkan");
      approved = true;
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
        stock: 0,
        value: 0,
        actual: 0,
        used: 0,
      });
      continue;
    }
    const l = lines.get(id);
    check(approved && l, "Sahkan RAB dan pilih komponen");
    const q = qty(e.quantity),
      material = l.category === "Material";
    let amount,
      debit = "1500 Pekerjaan berjalan",
      credit = "2100 Utang";
    if (type === "issue") {
      check(material && l.stock >= Number(q), "Stok tidak cukup");
      amount = round(BigInt(l.value) * q, BigInt(l.stock));
      credit = "1300 Persediaan";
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
      payable = money(payable + amount);
      if (material) {
        debit = "1300 Persediaan";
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
  return {
    approved,
    budget,
    actual,
    inventory,
    payable,
    lines: [...lines.values()],
    journal,
  };
}
