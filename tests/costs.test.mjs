import test from "node:test";
import assert from "node:assert/strict";
import { ledger } from "../src/costs.mjs";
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
