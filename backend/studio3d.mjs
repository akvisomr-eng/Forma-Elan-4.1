import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const p = await b.newPage();
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(new URL("field-survey.html", process.env.FORMA_API_URL).href);
  for (const [id, value] of Object.entries({
    width: "4",
    length: "4",
    height: "3",
  }))
    await p.fill("#" + id, value);
  await p.click("#blank");
  await p.click('[data-key="ottoman"]');
  await p.click("#model");
  assert.ok(await p.isHidden("#toolDrawer"));
  await p.click("#openTools");
  await p.click('[data-view="top"]');
  const canvas = p.locator("#viewport canvas:visible");
  await canvas.scrollIntoViewIfNeeded();
  const r = await canvas.boundingBox(),
    x = r.x + r.width / 2,
    y = r.y + r.height / 2;
  await p.mouse.move(x, y);
  await p.locator("#inspect3").waitFor();
  assert.match(await p.innerText("#inspect3"), /Ottoman/);
  await p.mouse.down();
  await p.mouse.move(x + 50, y, { steps: 5 });
  await p.mouse.up();
  const pos = () => p.evaluate(() => window.designData().items[0].x);
  assert.ok((await pos()) > 2);
  await p.click("#undoObj");
  assert.equal(await pos(), 2);
  await p.click('[data-tool="lift"]');
  await canvas.scrollIntoViewIfNeeded();
  const rect = await canvas.boundingBox();
  await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await p.mouse.down();
  await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 - 20);
  await p.mouse.up();
  assert.ok(await p.evaluate(() => window.designData().items[0].lift > 0));
  await p.click("#undoObj");
  await p.click('[data-tool="paint"]');
  await canvas.click();
  assert.equal(
    await p.evaluate(() => window.designData().items[0].color),
    "#bd804a",
  );
  await p.click('[data-tool="measure"]');
  await canvas.click({ position: { x: r.width / 2, y: r.height / 2 } });
  await canvas.click({ position: { x: r.width / 2 + 12, y: r.height / 2 } });
  assert.match(await p.innerText("#toolStatus"), /Jarak [1-9]/);
  await p.click('[data-tool="move"]');
  await canvas.click();
  await p.locator("#editor").waitFor();
  await p.click("#cancelEdit");
  await p.click("#remove");
  await p.click("#kit");
  await p.click('[data-key="door"]');
  await p.click('[data-view="front"]');
  await p.click('[data-tool="gauge"]');
  await canvas.click();
  await p.fill("#bodyMM", "15");
  await p.click("#applyEdit");
  assert.equal(await p.evaluate(() => window.designData().items[0].d), 0.015);
  await p.click('[data-tool="attach"]');
  await canvas.click();
  const item = () => p.evaluate(() => window.designData().items[0]);
  assert.equal((await item()).mounts[0].key, "handle");
  await p.click('[data-tool="stretch"]');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  await p.mouse.move(cx, cy);
  await p.mouse.down();
  await p.mouse.move(cx + 40, cy);
  await p.mouse.up();
  assert.ok((await item()).w > 0.596);
  assert.equal((await item()).h, 0.716);
  await p.click('[data-tool="detach"]');
  await canvas.click();
  assert.equal((await item()).mounts.length, 0);
  await p.click("#openTools");
  assert.ok(await p.isHidden("#toolDrawer"));
  assert.deepEqual(errors, []);
  console.log("3D hover, drag, undo, ruler and editor passed");
} finally {
  await b.close();
}
