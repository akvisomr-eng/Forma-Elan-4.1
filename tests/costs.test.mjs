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
