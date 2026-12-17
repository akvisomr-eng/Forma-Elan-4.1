import test from "node:test";
import assert from "node:assert/strict";
import { ledger, indicators, accountEntries } from "../src/costs.mjs";
const plan = {
  doc: "A",
  type: "plan",
  id: "M",
  work: "01 Dinding",
  volume: 10,
  workUnit: "m²",
  name: "Semen",
  category: "Material",
  factor: 0.5,
  unit: "sak",
  price: 60000,
};
const base = [
  plan,
  { ...plan, id: "U", doc: "B", category: "Upah", unit: "OH", name: "Tukang" },
  { type: "approve", doc: "OK" },
];
const buy = {
  type: "receive",
  doc: "R",
  party: "Vendor",
  id: "M",
  quantity: 2,
  price: 50000,
};
const use = { type: "issue", doc: "I", id: "M", quantity: 1 };
test("budget is not expense; average valuation and balanced journal", () => {
  assert.equal(ledger(base).journal.length, 0);
  const s = ledger([
    ...base,
    buy,
    { ...buy, doc: "R2", price: 70000 },
    use,
    { ...buy, type: "service", doc: "T", id: "U" },
  ]);
  assert.equal(s.budget, 600000);
  assert.equal(s.inventory, 180000);
  assert.equal(s.actual, 160000);
  assert.equal(s.payable, s.inventory + s.actual);
  assert.equal(s.journal.length, 4);
});
test("reject duplicates, overdraft, wrong category, posting before approval and locked plans", () => {
  for (const events of [
    [...base, buy, buy],
    [...base, use],
    [...base, { ...buy, id: "U" }],
    [plan, buy],
    [...base, { ...plan, id: "Z", doc: "Z" }],
  ])
    assert.throws(() => ledger(events));
});
const pay = {
  type: "payment",
  doc: "PAY1",
  invoice: "R",
  amount: 40000,
  method: "Bank",
};
test("partial payment and settlement do not duplicate cost", () => {
  const partial = ledger([...base, buy, use, pay]);
  assert.equal(partial.payable, 60000);
  assert.equal(partial.bills[0].remaining, 60000);
  const s = ledger([
    ...base,
    buy,
    use,
    pay,
    { ...pay, doc: "PAY2", amount: 60000, method: "Kas" },
  ]);
  assert.equal(s.payable, 0);
  assert.equal(s.inventory, 50000);
  assert.equal(s.actual, 50000);
  assert.equal(s.totals.debit, 250000);
  assert.equal(s.totals.credit, s.totals.debit);
  assert.equal(s.totals.balanceDebit, 100000);
  assert.equal(s.totals.balanceCredit, 100000);
});
test("payments enforce invoice-level limits and unique proof", () => {
  for (const patch of [
    { amount: 0 },
    { amount: 1.2 },
    { amount: 60001 },
    { invoice: "OK" },
    { method: "Other" },
    { doc: "PAY1" },
  ])
    assert.throws(() =>
      ledger([...base, buy, pay, { ...pay, doc: "P2", ...patch }]),
    );
});
test("service liability is separate from material bill", () => {
  const s = ledger([
    ...base,
    buy,
    { ...buy, id: "U", type: "service", doc: "S" },
    { ...pay, invoice: "S" },
  ]);
  assert.deepEqual(
    s.bills.map((b) => b.remaining),
    [100000, 60000],
  );
  assert.equal(s.journal.at(-1).id, "U");
});
const pr = { type: "requisition", doc: "PR1", id: "M", quantity: 2 };
const po = {
  type: "purchase",
  doc: "PO1",
  pr: "PR1",
  vendor: "V1",
  price: 50001,
};
const procurement = [
  ...base,
  { type: "supplier", doc: "V1", party: "Distributor", contact: "Sales" },
  pr,
  po,
];
const incoming = { type: "delivery", doc: "D1", po: "PO1", quantity: 0.5 };
test("PO is not a liability; split receipt retains vendor, price and rounding", () => {
  assert.equal(ledger(procurement).journal.length, 0);
  const partial = ledger([
    ...procurement,
    { ...incoming, price: 1, party: "wrong" },
  ]);
  assert.equal(partial.payable, 25001);
  assert.equal(partial.bills[0].party, "Distributor");
  const done = ledger([
    ...procurement,
    incoming,
    { ...incoming, quantity: 1.5, doc: "D2" },
    use,
    { ...pay, invoice: "D2" },
  ]);
  assert.equal(done.inventory, 50001);
  assert.equal(done.actual, 50001);
  assert.equal(done.payable, 60002);
  assert.equal(done.orders[0].received, 2000);
});
test("reject duplicate ordering, overdelivery and invalid PR references", () => {
  for (const event of [
    { ...po, doc: "PO2" },
    { ...incoming, quantity: 3 },
    { ...incoming, po: "missing" },
    { ...pr, doc: "PR2", id: "U" },
  ])
    assert.throws(() => ledger([...procurement, event]));
});
const append = (...events) => ledger(events, { validateAppend: true });
const extra = {
  type: "extension",
  doc: "EX1",
  id: "M",
  amount: 40002,
  quantity: 1,
  reason: "Perubahan volume",
};
const more = { ...pr, doc: "PR2", quantity: 4 };
const order2 = { ...po, doc: "PO2", pr: "PR2", price: 60000 };
test("PR and PO caps accumulate independently, without counting deliveries twice", () => {
  assert.throws(() => append(...procurement, more), /Total PR/);
  assert.throws(
    () => append(...procurement, { ...extra, amount: 0 }, more, order2),
    /Total PO/,
  );
  const s = append(...procurement, incoming, extra, more, order2);
  assert.equal(s.lines[0].committed, 340002);
  assert.equal(s.lines[0].reserved, 6000);
  assert.equal(s.budget, 600000);
  assert.equal(s.journal.length, 1);
});
test("legacy receipts reserve capacity and over-cap history remains readable", () => {
  assert.throws(() => append(...base, buy, more), /Total PR/);
  assert.equal(ledger([...base, buy, more]).lines[0].reserved, 6000);
});
test("extension needs reason, positive change and material", () => {
  for (const patch of [
    { reason: " " },
    { id: "U" },
    { amount: -1 },
    { quantity: 0, amount: 0 },
  ])
    assert.throws(() => append(...base, { ...extra, ...patch }));
});
const depot = { type: "warehouse", doc: "G2", name: "Gudang lokasi" };
const transfer = {
  type: "transfer",
  doc: "TR1",
  location: "PUSAT",
  destination: "G2",
  quantity: 1,
  id: "M",
};
test("transfer has paired entries, no additional liability or expense", () => {
  const s = ledger([...base, buy, depot, transfer]);
  assert.deepEqual(
    s.bins.map((b) => b.balance),
    [1000, 1000],
  );
  assert.equal(s.inventory, 100000);
  assert.equal(s.journal.length, 1);
  assert.equal(s.movements.length, 3);
  const t = ledger([...base, buy, depot, transfer, { ...use, location: "G2" }]);
  assert.equal(t.actual, 50000);
  assert.equal(t.bins[1].balance, 0);
});
test("location balance protects against overdrafts even with sufficient total stock", () => {
  for (const e of [
    { ...transfer, destination: "PUSAT" },
    { ...transfer, destination: "none" },
    { ...use, location: "G2" },
  ])
    assert.throws(() => ledger([...base, buy, depot, e]));
  const s = ledger([...procurement, depot, { ...incoming, location: "G2" }]);
  assert.equal(s.bins[0].location, "G2");
});
const count = {
  type: "count",
  doc: "OP1",
  id: "M",
  location: "PUSAT",
  quantity: 1,
  reason: "Fisik",
};
const approveCount = {
  type: "reconcile",
  doc: "AD1",
  count: "OP1",
  decision: "Setujui",
  reason: "Diperiksa",
};
test("count only posts after approval, preserving payable and project costs", () => {
  const events = [...base, buy, count];
  assert.equal(ledger(events).inventory, 100000);
  const s = ledger([...events, approveCount]);
  assert.equal(s.inventory, 50000);
  assert.equal(s.actual, 0);
  assert.equal(s.payable, 100000);
  assert.equal(s.totals.debit, s.totals.credit);
  assert.throws(() => ledger([...events, use, approveCount]));
  assert.throws(() =>
    ledger([...events, approveCount, { ...approveCount, doc: "AD2" }]),
  );
});
test("zero count, surplus and rejection", () => {
  assert.equal(
    ledger([...base, buy, { ...count, quantity: 0 }, approveCount]).inventory,
    0,
  );
  assert.equal(ledger([...base, count, approveCount]).inventory, 60000);
  assert.equal(
    ledger([...base, buy, count, { ...approveCount, decision: "Tolak" }])
      .inventory,
    100000,
  );
});
test("partial project returns reverse original issue cost after price changes", () => {
  const r = {
    type: "return",
    doc: "RT",
    issue: "I",
    location: "G2",
    quantity: 0.5,
    reason: "Sisa",
  };
  const events = [
    ...base,
    depot,
    buy,
    use,
    { ...buy, doc: "R3", price: 90000 },
    r,
  ];
  const s = ledger(events);
  assert.equal(s.actual, 25000);
  assert.equal(s.inventory, 255000);
  assert.equal(s.payable, 280000);
  assert.equal(s.lines[0].used, 500);
  assert.throws(() => ledger([...events, { ...r, doc: "RT2", quantity: 1 }]));
  assert.equal(ledger([...events, { ...r, doc: "RT2" }]).actual, 0);
});
const signed = [
  ...base,
  { type: "customer", doc: "C1", party: "PT Contoh", contact: "Sales" },
  {
    type: "contract",
    doc: "SPK",
    customer: "C1",
    name: "Rumah",
    amount: 1000000,
  },
];
const dp = {
  type: "advance",
  doc: "DP",
  contract: "SPK",
  method: "Bank",
  amount: 200000,
};
const inv = {
  type: "invoice",
  doc: "INV",
  contract: "SPK",
  certificate: "BA1",
  amount: 1000000,
  applied: 200000,
  retention: 50000,
};
const receipt = {
  type: "receipt",
  doc: "RC",
  invoice: "INV",
  method: "Bank",
  amount: 750000,
};
const release = { type: "release", doc: "REL", invoice: "INV", reason: "BAST" };
test("customer deposits and retention do not duplicate earned revenue", () => {
  assert.equal(ledger([...signed, dp]).revenue, 0);
  const events = [...signed, dp, inv, receipt];
  const s = ledger(events);
  assert.equal(s.receivable, 0);
  assert.equal(s.held, 50000);
  const final = ledger([
    ...events,
    release,
    { ...receipt, doc: "RC2", amount: 50000 },
  ]);
  assert.equal(final.contracts[0].received, 1000000);
  assert.equal(final.revenue, 1000000);
  assert.equal(final.receivable + final.held, 0);
  assert.equal(final.totals.balanceDebit, 1000000);
  assert.equal(final.totals.balanceCredit, 1000000);
});
test("no overbilling, unapplied excess advance, early retention collection or duplicate release", () => {
  for (const events of [
    [{ ...inv, amount: 1000001 }],
    [{ ...inv, applied: 0 }],
    [inv, { ...receipt, amount: 750001 }],
    [inv, release, { ...release, doc: "R2" }],
    [inv, { ...receipt, invoice: "unknown" }],
  ])
    assert.throws(() => ledger([...signed, dp, ...events]));
});
test("partial progress and receipt tracked per invoice", () => {
  const part = { ...inv, amount: 400000, applied: 100000 };
  const events = [...signed, dp, part, { ...receipt, amount: 50000 }];
  assert.equal(ledger(events).receivable, 200000);
  assert.throws(() => ledger([...events, { ...part, doc: "INV2" }]), /progres/);
});
const earned = [...signed, dp, inv, receipt, buy, use, pay];
const allocation = {
  type: "cogs",
  doc: "H1",
  invoice: "INV",
  id: "M",
  amount: 40000,
  reason: "BA1",
};
const reversal = {
  type: "reverseCogs",
  doc: "REV",
  reference: "H1",
  reason: "Koreksi",
};
test("project results reconcile cash, WIP, HPP and liabilities", () => {
  const { report: r, journal } = ledger([...earned, allocation]);
  assert.equal(r.gross, 960000);
  assert.equal(r.wip, 10000);
  assert.equal(r.inflow, 950000);
  assert.equal(r.outflow, 40000);
  assert.equal(r.assets, r.liabilities + r.result);
  assert.equal(accountEntries(journal, "1110 Bank").at(-1).balance, 910000);
});
test("HPP cannot exceed line costs or reference unknown invoice", () => {
  for (const patch of [{ amount: 50001 }, { invoice: "bad" }, { id: "U" }])
    assert.throws(() => ledger([...earned, { ...allocation, ...patch }]));
});
test("reversal unlocks stock return without erasing original posting", () => {
  const events = [...earned, allocation];
  const ret = {
    type: "return",
    issue: "I",
    quantity: 1,
    doc: "RET",
    location: "PUSAT",
    reason: "Sisa",
  };
  assert.throws(() => ledger([...events, ret]));
  assert.throws(() =>
    ledger([...events, reversal, { ...reversal, doc: "REV2" }]),
  );
  const s = ledger([...events, reversal, ret]);
  assert.equal(s.report.cost, 0);
  assert.equal(s.report.wip, 0);
  assert.equal(s.postings[0].reversal, "REV");
});
const crew = { type: "crew", doc: "TEAM", name: "Regu A", price: 120000 };
const shift = {
  type: "timesheet",
  doc: "TS",
  id: "U",
  period: "2026-01",
  crew: "TEAM",
  quantity: 2.5,
};
const payroll = {
  type: "payroll",
  doc: "PAYROLL",
  reference: "TS",
  tax: 10000,
};
const close = {
  type: "close",
  doc: "CLOSE",
  period: "2026-01",
  reason: "Verified",
};
test("payroll accrues gross once; net and tax settle separately", () => {
  const events = [...base, crew, shift, payroll];
  const s = ledger(events);
  assert.equal(s.actual, 300000);
  assert.equal(s.payable, 290000);
  assert.equal(s.taxDue, 10000);
  assert.equal(s.report.wip, 300000);
  const paid = ledger([
    ...events,
    { ...pay, invoice: "PAYROLL", amount: 290000 },
    { type: "remit", doc: "TAX", amount: 10000, reason: "Slip" },
  ]);
  assert.equal(paid.report.outflow, 300000);
  assert.equal(paid.taxDue + paid.payable, 0);
  assert.equal(
    paid.report.assets,
    paid.report.liabilities + paid.report.result,
  );
  assert.throws(() => ledger([...events, { ...payroll, doc: "DUP" }]));
  assert.throws(() => ledger([...events, { ...shift, doc: "DUP" }]));
});
test("snapshot blocks incomplete payroll and later backdating", () => {
  assert.throws(() => ledger([...base, crew, shift, close]));
  const history = [...base, crew, shift, payroll, close];
  const s = ledger([...history, buy]);
  assert.equal(ledger(history.slice(0, s.closes[0].seq)).inventory, 0);
  assert.throws(() =>
    ledger([...history, { ...shift, doc: "S2", period: "2025-12" }]),
  );
});
const asset = {
  type: "asset",
  id: "E",
  doc: "E1",
  name: "Mixer",
  period: "2026-01",
  amount: 100000,
  months: 3,
  party: "Vendor",
};
const fixed = [
  { ...plan, id: "E", category: "Alat" },
  { type: "approve", doc: "OK" },
  asset,
];
const dep = {
  type: "depreciate",
  doc: "JAN",
  reference: "E1",
  period: "2026-01",
};
test("asset depreciation rounds cumulatively, prevents gaps and duplicate months", () => {
  assert.equal(ledger(fixed).actual, 0);
  assert.throws(() => ledger([...fixed, close]));
  assert.throws(() => ledger([...fixed, dep, { ...dep, doc: "DUP" }]));
  assert.throws(() => ledger([...fixed, { ...dep, period: "2026-02" }]));
  const s = ledger([
    ...fixed,
    dep,
    close,
    { ...dep, doc: "FEB", period: "2026-02" },
    { ...dep, doc: "MAR", period: "2026-03" },
  ]);
  assert.equal(s.actual, 100000);
  assert.equal(s.assets[0].accumulated, 100000);
  assert.equal(s.report.assets, s.payable);
});
test("dashboard exposure does not double count deliveries or issues", () => {
  const s = indicators(ledger([...procurement, incoming]));
  assert.equal(s.exposure, 100002);
  assert.equal(s.openPO, 75001);
  assert.equal(s.gap, 100002);
  const f = indicators(ledger(earned));
  assert.equal(f.received, 950000);
  assert.equal(f.contracted, 1000000);
  assert.equal(f.exposure, 100000);
});
const bankLine = {
  type: "bankLine",
  doc: "B1",
  date: "2026-02-28",
  reason: "Invoice R",
  amount: 40000,
  direction: "Keluar",
};
const match = {
  type: "bankMatch",
  doc: "M1",
  statement: "B1",
  reference: "PAY1",
};
const bankHistory = [...base, buy, pay, bankLine];
test("exact bank reconciliation leaves accounting unchanged and prevents duplicate use", () => {
  const history = [...bankHistory, match];
  const s = ledger(history);
  assert.deepEqual(s.journal, ledger([...base, buy, pay]).journal);
  assert.equal(s.bankEntries[0].match, "M1");
  assert.equal(s.statements[0].match, "M1");
  assert.throws(() =>
    ledger([
      ...history,
      { ...bankLine, doc: "B2" },
      { ...match, doc: "M2", statement: "B2" },
    ]),
  );
});
test("reject cash, direction and amount mismatch, impossible dates", () => {
  for (const event of [
    { ...bankLine, direction: "Masuk" },
    { ...bankLine, amount: 1 },
    { ...bankLine, date: "2026-02-30" },
  ])
    assert.throws(() => ledger([...base, buy, pay, event, match]));
  assert.throws(() =>
    ledger([...base, buy, { ...pay, method: "Kas" }, bankLine, match]),
  );
});
test("undo releases both sides, void retains history and excludes rematching", () => {
  const undo = {
    type: "bankUndo",
    doc: "U1",
    reference: "M1",
    reason: "Koreksi",
  };
  const cancel = {
    type: "bankVoid",
    doc: "V1",
    reference: "B1",
    reason: "Salah",
  };
  assert.throws(() => ledger([...bankHistory, match, cancel]));
  const history = [...bankHistory, match, undo, cancel];
  const s = ledger(history);
  assert.equal(s.matches[0].undo, "U1");
  assert.equal(s.bankEntries[0].match, undefined);
  assert.throws(() => ledger([...history, { ...match, doc: "M2" }]));
});
import { bankHeader, parseBankCsv } from "../src/costs.mjs";
const csv =
  bankHeader +
  '\r\nB1,2026-02-28,Keluar,40000,"Vendor, ""A"""\r\nB2,2026-03-01,Masuk,50000,DP\r\n';
const batch = { type: "bankImport", doc: "IMPORT1", items: parseBankCsv(csv) };
test("bank CSV supports BOM, escaped quotes and semicolon delimiter", () => {
  assert.equal(parseBankCsv("\uFEFF" + csv)[0].reason, 'Vendor, "A"');
  assert.equal(parseBankCsv(csv.replaceAll(",", ";"))[1].amount, 50000);
});
test("reject invalid bank files with row number", () => {
  for (const value of [
    "B1",
    "B2,2026-03-01,Masuk,5.00,DP",
    'B2,2026-03-01,Masuk,5,"DP',
    "B1,2026-03-01,Masuk,5,DP",
  ])
    assert.throws(() => parseBankCsv(csv.split("B2")[0] + value), /Baris 3/);
});
test("import references are unique across documents, matchable, and never create new journal entries", () => {
  const s = ledger([...base, buy, pay, batch, match]);
  assert.equal(s.statements.length, 2);
  assert.equal(s.statements[0].match, "M1");
  assert.equal(s.journal.length, 2);
  assert.throws(() => ledger([...bankHistory, batch]));
  assert.throws(() => ledger([batch, { ...bankLine, doc: "B2" }]));
  assert.throws(() =>
    ledger([
      { ...batch, items: [bankLine, { ...bankLine, doc: "B2", amount: -1 }] },
    ]),
  );
});
import { materialNeeds } from "../src/costs.mjs";
test("net procurement avoids double counting pending requests, partial deliveries and usage", () => {
  const net = (events) => materialNeeds(ledger(events))[0];
  assert.equal(net(base).suggest, 5);
  assert.equal(net([...base, pr]).suggest, 3);
  const partial = net([...procurement, incoming]);
  assert.deepEqual(
    [partial.pr, partial.po, partial.shortage, partial.suggest],
    [0, 1.5, 3, 3],
  );
  assert.equal(net([...base, buy, use]).suggest, 3);
  assert.equal(net([...base, buy, count]).suggest, 0);
  const loss = net([...base, buy, count, approveCount]);
  assert.deepEqual([loss.shortage, loss.suggest, loss.overCap], [4, 3, true]);
  const gain = net([...base, buy, { ...count, quantity: 4 }, approveCount]);
  assert.equal(gain.suggest, 1);
  const fraction = net([{ ...plan, volume: 1.001, factor: 0.5 }, base[2]]);
  assert.equal(fraction.suggest, 0.5);
  assert.ok(fraction.fraction);
});
import { packageOptions } from "../src/costs.mjs";
test("supplier packaging rounds net deficit up exactly and separates approval gaps", () => {
  const line = {
    ...plan,
    volume: 15.75,
    factor: 1,
    unit: "m²",
    name: "Panel",
    price: 100000,
  };
  const q = {
    type: "packQuote",
    doc: "Q",
    vendor: "V1",
    sku: "P",
    name: line.name,
    unit: line.unit,
    packUnit: "lembar",
    packSize: 2.9768,
    price: 297680,
  };
  const events = [line, base[2], procurement[3], q];
  const state = ledger(events);
  assert.equal(state.quotes[0].price, 100000);
  const [o] = packageOptions(state.quotes, materialNeeds(state)[0]);
  assert.deepEqual(
    [
      o.packs,
      o.amount,
      o.volume,
      o.excess,
      o.extraVolume,
      o.extraCost,
      o.exact,
    ],
    [6, 1786080, 17.8608, 2.1108, 2.1108, 211080, false],
  );
  const partial = ledger([...events, { ...buy, quantity: 4 }]);
  assert.equal(
    packageOptions(partial.quotes, materialNeeds(partial)[0])[0].packs,
    4,
  );
  const exact = ledger([{ ...line, volume: 14.884 }, ...events.slice(1)]);
  assert.equal(
    packageOptions(exact.quotes, materialNeeds(exact)[0])[0].packs,
    5,
  );
  for (const packSize of [0, -1, 2.1234567])
    assert.throws(() => ledger([...events.slice(0, -1), { ...q, packSize }]));
});
import { productionPrice } from "../src/costs.mjs";
test("estimate separates markup from target margin; discounts and contracts preserve quote", () => {
  const q = {
    type: "quotation",
    doc: "Q",
    customer: "C",
    name: "Interior",
    overhead: 400000,
    method: "Markup",
    percent: 20,
    discount: 50000,
  };
  const events = [
    ...base,
    { type: "customer", doc: "C", party: "Toko", contact: "Admin" },
    q,
  ];
  const s = ledger(events);
  assert.equal(s.quotations[0].amount, 1150000);
  assert.equal(s.quotations[0].cost, 1000000);
  assert.equal(s.quotations[0].profit, 150000);
  assert.equal(s.journal.length, 0);
  assert.equal(
    productionPrice(s.lines, { ...q, method: "Margin" }).amount,
    1200000,
  );
  for (const patch of [
    { method: "Margin", percent: 100 },
    { percent: -1 },
    { discount: 250000 },
    { overhead: -2 },
  ])
    assert.throws(() => ledger([...events.slice(0, -1), { ...q, ...patch }]));
  const spk = {
    type: "contract",
    doc: "S",
    customer: "C",
    name: q.name,
    amount: 1150000,
    quotation: "Q",
  };
  assert.equal(ledger([...events, spk]).quotations[0].contract, "S");
  assert.throws(() => ledger([...events, { ...spk, amount: 123 }]));
  assert.throws(() => ledger([...events, spk, { ...spk, doc: "S2" }]));
});
test("workshop requires SPK and QC including repeat inspection after repairs", () => {
  const wo = {
    type: "workOrder",
    doc: "WO",
    contract: "SPK",
    name: "Pintu",
    lead: "A",
    date: "2027-01-01",
  };
  assert.throws(() => ledger([...base, wo]));
  assert.throws(() => ledger([...signed, { ...wo, date: "2027-02-30" }]));
  const history = [...signed, wo];
  const stage = (s) => ({
    type: "workStage",
    order: "WO",
    doc: "S" + history.length,
    stage: s,
    reason: "Catatan",
  });
  for (const s of [
    "Produksi",
    "Pemeriksaan QC",
    "Perbaikan",
    "Pemeriksaan QC",
    "Lolos QC",
  ]) {
    assert.throws(() => ledger([...history, stage("Selesai")]));
    history.push(stage(s));
  }
  history.push(stage("Selesai"));
  const result = ledger(history);
  assert.equal(result.jobs[0].history.length, 6);
  assert.equal(result.journal.length, 0);
  assert.throws(() => ledger([...history, stage("Produksi")]));
});
