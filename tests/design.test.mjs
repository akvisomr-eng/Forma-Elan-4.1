import test from "node:test";
import assert from "node:assert/strict";
import { fit, generate, place, catalog } from "../studio/layout.mjs";
import { ledger } from "../src/costs.mjs";
const room = { w: 3, d: 4, h: 2.8 };
test("all presets fit inside compact and standard rooms without overlap", () => {
  for (const dimensions of [room, { w: 0.8, d: 1, h: 1.2 }])
    for (const type of [
      "Dapur",
      "Ruang kerja",
      "Kamar tidur",
      "Kamar mandi",
      "Ruang keluarga",
      "Ruang usaha",
    ]) {
      const items = generate(dimensions, type, "Sofa dan lemari");
      for (const i of items) {
        assert.ok(i.h <= dimensions.h + 1e-7);
        assert.ok(i.x + i.w / 2 <= dimensions.w + 1e-7);
        assert.ok(i.z + i.d / 2 <= dimensions.d + 1e-7);
        assert.ok(place(i, dimensions, i.x, i.z, items));
      }
    }
});
test("move clamps boundaries, rejects occupied space, and scales uniformly", () => {
  const i = fit("counter", { w: 1, h: 2, d: 2 });
  assert.equal(i.w, 1);
  assert.equal(i.scale, 1 / 3);
  assert.ok(place(i, room, -9, -9, []));
  assert.equal(i.x, 0.5);
  assert.equal(place(fit("seat", room), room, 0.5, 0.3, [i]), false);
});
test("design revisions validate dimensions without creating finance entries", () => {
  const event = {
    type: "surveyDesign",
    doc: "D1",
    payload: {
      surveyor: "Tim",
      brief: {},
      room: { roomName: "A", width: 3, length: 4, height: 2.8 },
      design: {
        room,
        items: generate(room, "Dapur", ""),
        paint: "#cccccc",
        fabric: "#ffaa00",
      },
    },
  };
  assert.equal(ledger([event]).journal.length, 0);
  event.payload.design.items[0].x = 99;
  assert.throws(() => ledger([event]));
});
import { floorEstimate } from "../studio/layout.mjs";
test("AR estimate validates flat perpendicular corners", () => {
  const a = { x: 0, y: 0, z: 0 },
    b = { x: 3, y: 0, z: 0 },
    c = { x: 3, y: 0, z: 4 };
  assert.deepEqual(floorEstimate([a, b, c]), { w: "3.00", d: "4.00" });
  assert.throws(() => floorEstimate([a, b, { ...c, y: 1 }]));
  assert.throws(() => floorEstimate([a, b, a]));
});
import { surveyBoq } from "../src/costs.mjs";
test("BOQ from survey is atomic, server derived, unique and blocked after approval", () => {
  const payload = {
    surveyor: "A",
    room: { roomName: "Salon", width: 3, length: 4, height: 2.8 },
    brief: {},
    design: { room, items: [], paint: "#123456", fabric: "#112233" },
  };
  const a = { type: "surveyDesign", doc: "D", payload },
    b = {
      type: "surveyPlan",
      source: "D",
      doc: "B",
      rates: [
        { price: 100000, factor: 1.1 },
        { price: 10000, factor: 1 },
      ],
    };
  assert.deepEqual(
    surveyBoq(payload).map((l) => l.volume),
    [12, 39.2],
  );
  const s = ledger([a, b]);
  assert.equal(s.budget, 1712000);
  assert.equal(s.journal.length, 0);
  assert.throws(() => ledger([a, b, { ...b, doc: "B2" }]));
  assert.throws(() => ledger([a, { ...b, rates: [] }]));
  assert.throws(
    () =>
      ledger([
        a,
        b,
        { type: "approve", doc: "A" },
        { ...a, doc: "D2" },
        { ...b, source: "D2", doc: "B2" },
      ]),
    /terkunci/,
  );
});
test("cabinet recipe replaces finished units, aggregates panels and replays from survey", () => {
  const payload = {
    surveyor: "A",
    room: { roomName: "Salon", width: 3, length: 4, height: 2.8 },
    brief: {},
    design: {
      room,
      items: [fit("counter", room)],
      paint: "#123456",
      fabric: "#112233",
    },
  };
  const recipe = "cabinet-v1";
  const lines = surveyBoq(payload, recipe);
  assert.deepEqual(
    lines.map((l) => l.volume),
    [12, 39.2, 5.07, 2.7, 2.7, 15, 10, 5, 1.95],
  );
  assert.equal(surveyBoq(payload).at(-1).unit, "unit");
  assert.throws(() => surveyBoq(payload, "unknown"));
  payload.design.items = [fit("counter", room, undefined, true)];
  assert.deepEqual(surveyBoq(payload, recipe), lines);
  const state = ledger([
    { type: "surveyDesign", doc: "D", payload },
    {
      type: "surveyPlan",
      doc: "B",
      source: "D",
      recipe,
      rates: lines.map(() => ({ price: 1000, factor: 1 })),
    },
  ]);
  assert.equal(state.lines.length, 9);
  assert.equal(state.budget, 93620);
});
import { cabinetPanels } from "../src/costs.mjs";
test("gross panel schedule flags oversize boards and preserves rotated dimensions", () => {
  const parts = cabinetPanels({
    items: [fit("seat", room), fit("counter", room)],
  });
  assert.equal(parts.length, 4);
  assert.deepEqual(parts[3], [
    2,
    "Kitchen set",
    "Pintu",
    18,
    5,
    600,
    900,
    "Muat sendiri",
  ]);
  assert.deepEqual(
    parts.filter((r) => r[7] === "Melebihi lembar").map((r) => r[2]),
    ["Atas dan bawah", "Belakang"],
  );
  assert.deepEqual(
    cabinetPanels({
      items: [fit("seat", room), fit("counter", room, undefined, true)],
    }),
    parts,
  );
});
import { nestPanels } from "../src/costs.mjs";
test("sheet simulation separates finishes, reserves kerf, reports oversized and conserves area", () => {
  const rows = [
    [1, "", "Sisi", 18, 2, 610, 2440],
    [1, "", "Pintu", 18, 1, 500, 500],
    [1, "", "Atas", 18, 2, 3000, 600],
  ];
  assert.equal(nestPanels(rows, 0).sheets.length, 2);
  const { sheets, pending } = nestPanels(rows);
  assert.equal(sheets.length, 3);
  assert.equal(pending[0].count, 2);
  const r = [[1, "", "Sisi", 18, 9, 1500, 300]];
  assert.equal(nestPanels(r, 3, false).pending.length, 1);
  const plan = nestPanels(r);
  assert.equal(plan.sheets.length, 3);
  for (const s of plan.sheets) {
    assert.equal(s.unused + s.cuts.length * 450000, 1220 * 2440);
    for (const [j, a] of s.cuts.entries()) {
      assert.ok(a.x + a.w <= 1220 && a.y + a.h <= 2440);
      for (const b of s.cuts.slice(j + 1))
        assert.ok(
          a.x + a.w + 3 <= b.x ||
            a.y + a.h + 3 <= b.y ||
            b.x + b.w + 3 <= a.x ||
            b.y + b.h + 3 <= a.y,
        );
    }
  }
});
test("vertical stacking allows touching faces but rejects penetration and ceiling overflow", () => {
  const base = fit("counter", room);
  place(base, room, 1.5, 1, []);
  const copy = { ...base, lift: base.h };
  assert.ok(place(copy, room, 1.5, 1, [base]));
  for (const lift of [0.899, 2])
    assert.equal(place({ ...copy, lift }, room, 1.5, 1, [base]), false);
});
import { snapMove } from "../studio/layout.mjs";
test("snap against room or furniture only within threshold and shared elevation", () => {
  const i = { w: 1, d: 1, h: 1 },
    other = { ...i, x: 2, z: 2 };
  snapMove(i, room, 0.54, 0.53, []);
  assert.deepEqual([i.x, i.z], [0.5, 0.5]);
  snapMove(i, room, 0.96, 2, [other]);
  assert.equal(i.x, 1);
  snapMove(i, room, 0.94, 2, [other]);
  assert.equal(i.x, 0.94);
  snapMove(i, room, 0.96, 2, [{ ...other, lift: 1 }]);
  assert.equal(i.x, 0.96);
});
import { library } from "../studio/library.mjs";
test("grouped library includes full-scale modular parts and only ready models in generated layouts", () => {
  const entries = Object.values(library);
  assert.ok(entries.filter((m) => m.kit).length >= 30);
  assert.ok(entries.filter((m) => !m.kit).length >= 80);
  for (const [key, m] of Object.entries(library)) {
    assert.ok(m.category && m.name);
    assert.equal(m.size.length, 3);
    assert.ok(m.size.every((n) => Number.isInteger(n) && n > 0));
    assert.ok(fit(key, room).scale > 0);
  }
  assert.ok(
    generate(room, "Dapur", "Panel dasar dan kaki kabinet").every(
      (i) => !library[i.key].kit,
    ),
  );
});
import { sampleCabinet } from "../studio/layout.mjs";
test("cabinet preset is assembled from ten editable non-overlapping parts", () => {
  const parts = sampleCabinet(room, []);
  assert.equal(parts.length, 10);
  assert.equal(sampleCabinet(room, parts), null);
  assert.equal(sampleCabinet({ ...room, w: 0.5 }, []), null);
});
import { attach, validMounts } from "../studio/mounts.mjs";
test("door hardware stays anchored, rejects overlap and counts in BOQ", () => {
  const door = fit("door", room),
    point = { x: 0, y: 0.5, z: 0.5 };
  assert.equal(attach(door, "handle", point), "");
  assert.ok(attach(door, "knob", point));
  assert.equal(validMounts({ ...door, w: 0.12 }), false);
  assert.ok(validMounts({ ...door, rotated: true, w: door.d, d: door.w }));
  const lines = surveyBoq({
    room: { roomName: "Dapur" },
    design: { room, paint: "#abcdef", fabric: "#abcabc", items: [door] },
  });
  assert.equal(lines.find((l) => l.name === "Handle horizontal").volume, 1);
});
import { cabinetPanels as panels } from "../src/costs.mjs";
test("final design creates a single unpriced RAB draft and carries thickness through pricing", () => {
  const design = {
    room,
    paint: "#abcdef",
    fabric: "#abcabc",
    items: [{ ...fit("counter", room), bodyMM: 15, doorMM: 21, backMM: 9 }],
  };
  const payload = {
    surveyor: "Tim",
    room: { roomName: "Kamar", width: 3, length: 4, height: 2.8 },
    brief: {},
    design,
  };
  const events = [
    { type: "surveyDesign", doc: "D", payload },
    { type: "surveyFinal", doc: "F", source: "D" },
  ];
  const state = ledger(events);
  assert.equal(state.drafts.length, 1);
  assert.equal(state.budget, 0);
  assert.deepEqual(
    panels(design).map((r) => r[3]),
    [15, 15, 9, 21],
  );
  const items = state.drafts[0].items;
  assert.ok(items.some((l) => l.name.includes("bodi 15 mm")));
  assert.throws(() => ledger([...events, { ...events[1], doc: "F2" }]));
  assert.throws(
    () => ledger([...events, { type: "approve", doc: "A" }]),
    /harga/,
  );
  const priced = ledger([
    ...events,
    {
      type: "surveyPlan",
      doc: "P",
      recipe: "cabinet-v2",
      source: "D",
      rates: items.map(() => ({ price: 1000, factor: 1 })),
    },
  ]);
  assert.ok(priced.budget > 0);
  assert.equal(priced.drafts.length, 0);
  assert.equal(
    ledger([...events, { type: "cancelFinal", doc: "C", source: "D" }]).drafts
      .length,
    0,
  );
  design.items = [fit("door", room, undefined, true)];
  assert.equal(panels(design)[0][3], 18);
  assert.ok(
    surveyBoq(payload, "cabinet-v2").some((l) =>
      l.name.includes("Panel 18 mm"),
    ),
  );
});
import { matchingQuotes } from "../src/costs.mjs";
test("project SKU uses exact specifications and current supplier quotes without retroactive changes", () => {
  const design = {
    room,
    paint: "#abcdef",
    fabric: "#abcabc",
    floor: "Keramik",
    items: [],
  };
  const payload = {
    surveyor: "Tim",
    room: { roomName: "Salon", width: 3, length: 4, height: 2.8 },
    brief: {},
    design,
  };
  const supplier = {
    type: "supplier",
    doc: "V",
    party: "Satu",
    contact: "Tim",
  };
  const q = {
    type: "materialQuote",
    doc: "Q",
    sku: "K-1",
    name: "Lantai Keramik",
    unit: "m²",
    price: 30000,
    vendor: "V",
  };
  const history = [
    supplier,
    { ...supplier, doc: "V2", party: "Dua" },
    q,
    { ...q, vendor: "V2", doc: "Q2", price: 27000 },
    { type: "surveyDesign", doc: "D", payload },
    { type: "surveyFinal", doc: "F", source: "D" },
  ];
  const { quotes, drafts } = ledger(history);
  assert.deepEqual(
    matchingQuotes(quotes, drafts[0].items[0]).map((q) => q.doc),
    ["Q2", "Q"],
  );
  assert.deepEqual(matchingQuotes(quotes, { ...q, unit: "lembar" }), []);
  assert.throws(
    () => ledger([...history, { ...q, doc: "Q3", name: "Lantai Oak" }]),
    /SKU/,
  );
  const plan = {
    type: "surveyPlan",
    doc: "P",
    source: "D",
    recipe: "cabinet-v2",
    rates: [
      { factor: 1, price: 27000, quote: "Q2" },
      { factor: 1, price: 5000 },
    ],
  };
  const updated = { ...q, doc: "Q3", vendor: "V2", price: 40000 };
  assert.throws(() => ledger([...history, updated, plan]), /Penawaran/);
  const result = ledger([
    ...history,
    plan,
    updated,
    { type: "withdrawQuote", doc: "W", quote: "Q", reason: "Habis" },
  ]);
  assert.deepEqual(
    matchingQuotes(result.quotes, q).map((q) => q.doc),
    ["Q3"],
  );
  assert.equal(result.lines[0].price, 27000);
  assert.equal(result.lines[0].priceSource.sku, "K-1");
  assert.equal(result.journal.length, 0);
});
