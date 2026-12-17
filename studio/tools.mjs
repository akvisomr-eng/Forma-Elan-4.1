import { library } from "./library.mjs";
import { attach, fittings } from "./mounts.mjs";
import * as T from "three";
export function installTools({
  renderer,
  camera,
  scene,
  root,
  controls,
  events,
}) {
  const canvas = renderer.domElement,
    $ = (id) => document.getElementById(id),
    bar = $("toolbox");
  const ray = new T.Raycaster(),
    plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const box = new T.Box3Helper(new T.Box3(), 0xe28120),
    axes = new T.AxesHelper(1);
  const line = new T.Line(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ color: 0xe44312, depthTest: false }),
  );
  line.renderOrder = 10;
  box.visible = line.visible = false;
  scene.add(line, box, axes);
  let mode = "move",
    room,
    drag,
    start;
  const mm = (v) => Math.round(v * 1000);
  const status = (t) => ($("toolStatus").textContent = t);
  const hints = {
    gauge: "Klik panel, lemari atau kitchen set untuk mengatur ketebalan.",
    attach: "Klik sisi muka panel untuk memasang aksesori terpilih.",
    detach: "Klik aksesori yang terpasang untuk melepasnya.",
    scale: "Seret ke kanan untuk memperbesar, kiri untuk memperkecil.",
    stretch: "Pilih dimensi lalu seret ke kanan atau kiri untuk mengubahnya.",
    lift: "Seret ke atas atau bawah untuk mengubah elevasi. Gunakan tampak depan.",
    paint: "Pilih warna dan finishing kuas, lalu ketuk objek.",
    move: "Seret objek di lantai · ketuk untuk mengedit · seret ruang kosong untuk orbit",
    orbit: "Seret untuk orbit · gulir atau cubit untuk zoom",
    pan: "Seret untuk menggeser kamera",
    measure: "Pilih dua titik pada permukaan model atau lantai.",
  };
  function tool(name) {
    mode = name;
    start = null;
    line.visible = false;
    status(hints[name]);
    controls.mouseButtons.LEFT = name === "pan" ? T.MOUSE.PAN : T.MOUSE.ROTATE;
    controls.touches.ONE = name === "pan" ? T.TOUCH.PAN : T.TOUCH.ROTATE;
    canvas.style.cursor =
      name === "measure" ? "crosshair" : name === "move" ? "move" : "grab";
    for (const b of bar.querySelectorAll("[data-tool]"))
      b.setAttribute("aria-pressed", String(b.dataset.tool === name));
  }
  for (const b of bar.querySelectorAll("[data-tool]"))
    b.onclick = () => tool(b.dataset.tool);
  for (const b of bar.querySelectorAll("[data-action]"))
    b.onclick = () => $(b.dataset.action).click();
  function orient(name) {
    const bounds = new T.Box3();
    if (name === "fit" || name === "front")
      for (const o of root.children)
        if (o.userData.item) bounds.expandByObject(o);
    if (bounds.isEmpty()) bounds.setFromObject(root);
    const sphere = bounds.getBoundingSphere(new T.Sphere());
    controls.target.copy(sphere.center);
    const distance =
      (sphere.radius * 1.12) /
      Math.sin(
        Math.atan(
          Math.tan((camera.fov * Math.PI) / 360) * Math.min(camera.aspect, 1),
        ),
      );
    const direction =
      name === "top"
        ? [0, 1, 0.0001]
        : name === "front"
          ? [0, 0.0001, 1]
          : [0.85, 0.78, 1];
    camera.position
      .copy(controls.target)
      .addScaledVector(new T.Vector3(...direction).normalize(), distance);
    controls.update();
  }
  for (const b of bar.querySelectorAll("[data-view]"))
    b.onclick = () => orient(b.dataset.view);
  $("axes3").onclick = () => {
    axes.visible = !axes.visible;
    $("axes3").setAttribute("aria-pressed", String(axes.visible));
  };
  function inspect(group) {
    const i = group?.userData.item;
    box.visible = !!i;
    $("inspect3").hidden = !i;
    if (!i) return;
    box.box.setFromObject(group);
    $("inspect3").textContent =
      `Detail objek · ${i.name}\n${[i.rotated ? i.d : i.w, i.rotated ? i.w : i.d, i.h].map(mm).join(" × ")} mm · elevasi ${mm(i.lift || 0)} mm\n${i.material || "Bahan belum dipilih"} · ${i.finish || $("finish").value} · ${i.color || $("fabric").value}\nX ${mm(i.x - i.w / 2)} · Z ${mm(i.z - i.d / 2)} mm`;
  }
  function cast(e) {
    const r = canvas.getBoundingClientRect();
    camera.updateMatrixWorld();
    root.updateMatrixWorld(true);
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - r.left)) / r.width - 1,
        y: 1 - (2 * (e.clientY - r.top)) / r.height,
      },
      camera,
    );
  }
  function pick() {
    return ray
      .intersectObjects(root.children, true)
      .find((h) => h.object.parent.userData.item)?.object.parent;
  }
  function mount(key, remove = false) {
    const hit = ray
      .intersectObjects(root.children, true)
      .find((h) => h.object.parent.userData.item);
    if (!hit) return status("Arahkan ke panel.");
    const group = hit.object.parent,
      i = group.userData.item;
    if (remove) {
      const a = hit.object.userData.mount;
      if (!a) return status("Klik langsung pada aksesori.");
      i.mounts = i.mounts.filter((o) => o !== a);
    } else {
      const reason = attach(i, key, group.worldToLocal(hit.point.clone()));
      if (reason) return status(reason);
    }
    events.finish(i, false);
    status(
      (remove ? "Aksesori dilepas dari " : "Aksesori terpasang pada ") + i.name,
    );
  }
  canvas.addEventListener("dragover", (e) => e.preventDefault());
  canvas.addEventListener("drop", (e) => {
    e.preventDefault();
    const key = e.dataTransfer.getData("text/plain");
    if (!fittings.includes(key))
      return status("Seret handle, kenop atau engsel ke panel.");
    cast(e);
    mount(key);
  });
  $("fitting").onchange = () => tool("attach");
  $("stretchAxis").onchange = () => tool("stretch");
  function consume(e) {
    e.stopImmediatePropagation();
    e.preventDefault();
  }
  function ruler(p) {
    line.geometry.dispose();
    line.geometry = new T.BufferGeometry().setFromPoints([start, p]);
    line.visible = true;
    status(
      `Jarak ${mm(start.distanceTo(p))} mm · ΔX ${mm(p.x - start.x)} · ΔY ${mm(p.y - start.y)} · ΔZ ${mm(p.z - start.z)} mm`,
    );
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (renderer.xr.isPresenting || e.button !== 0) return;
      if (drag) {
        consume(e);
        return;
      }
      cast(e);
      if (mode === "gauge") {
        consume(e);
        const i = pick()?.userData.item;
        if (i) {
          events.finish(i, true);
          if (!$("gaugeBox").hidden) $("bodyMM").focus();
        }
        return;
      }
      if (mode === "measure") {
        consume(e);
        const p = ray.intersectObjects(root.children, true)[0]?.point;
        if (!p) return;
        if (!start) {
          start = p;
          line.visible = false;
          status("Titik pertama dipilih. Pilih titik akhir.");
        } else {
          ruler(p);
          start = null;
        }
        return;
      }
      if (mode === "attach" || mode === "detach") {
        consume(e);
        mount($("fitting").value, mode === "detach");
        return;
      }
      if (!["move", "lift", "paint", "stretch", "scale"].includes(mode)) return;
      const group = pick();
      inspect(group);
      if (!group) return;
      consume(e);
      const i = group.userData.item;
      if (mode === "paint") {
        i.color = $("brushColor").value;
        i.finish = $("brushFinish").value;
        events.finish(i, false);
        status("Warna dan finishing diterapkan pada " + i.name);
        return;
      }
      const hit = ray.intersectObject(group, true)[0].point;
      plane.constant = -hit.y;
      const p = ray.ray.intersectPlane(plane, new T.Vector3());
      if (!p) return;
      drag = {
        group,
        i,
        p,
        original: { ...i },
        lift: i.lift,
        unit:
          (2 *
            camera.position.distanceTo(hit) *
            Math.tan((camera.fov * Math.PI) / 360)) /
          canvas.clientHeight,
        x: i.x,
        z: i.z,
        id: e.pointerId,
        u: e.clientX,
        v: e.clientY,
      };
      canvas.setPointerCapture(e.pointerId);
    },
    true,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (renderer.xr.isPresenting) return;
      cast(e);
      if (!drag) {
        if (mode === "measure" && start) {
          const p = ray.intersectObjects(root.children, true)[0]?.point;
          if (p) ruler(p);
        } else if (!e.buttons) inspect(pick());
        return;
      }
      if (e.pointerId !== drag.id) return;
      consume(e);
      if (!drag.moved && Math.hypot(e.clientX - drag.u, e.clientY - drag.v) < 5)
        return;
      drag.moved = true;
      const p = ray.ray.intersectPlane(plane, new T.Vector3());
      if (!p) return;
      const { i, group } = drag;
      if (mode === "scale" || mode === "stretch") {
        const base = drag.original,
          next = { ...base };
        let axis = $("stretchAxis").value;
        if (i.rotated && axis !== "h") axis = axis === "w" ? "d" : "w";
        const factor = Math.pow(2, (e.clientX - drag.u) / 160);
        for (const k of ["w", "d", "h"])
          if (mode === "scale" || axis === k)
            next[k] = Math.max(1, mm(base[k] * factor)) / 1000;
        if (!events.resize(i, next))
          return status("Batas ruang, benturan, atau aksesori tidak muat.");
        group.scale.set(i.rotated ? i.d : i.w, i.h, i.rotated ? i.w : i.d);
        for (const child of group.children) {
          const a = child.userData.mount;
          if (!a) continue;
          const [w, d, h] = library[a.key].size;
          child.scale.set(
            w / 1000 / group.scale.x,
            h / 1000 / group.scale.y,
            d / 1000 / group.scale.z,
          );
          child.position.z = a.side * (0.5 + child.scale.z / 2);
        }
        group.updateMatrixWorld(true);
        inspect(group);
        status(
          `Ukuran · ${mm(group.scale.x)} × ${mm(group.scale.z)} × ${mm(i.h)} mm`,
        );
        return;
      }
      if (mode === "lift") {
        const y = Math.max(
          0,
          mm((drag.lift || 0) + (drag.v - e.clientY) * drag.unit) / 1000,
        );
        if (events.lift(i, y)) {
          group.position.y = y;
          group.updateMatrixWorld(true);
          inspect(group);
          status(`Elevasi ${mm(y)} mm`);
        } else status("Elevasi terhalang objek atau plafon.");
        return;
      }
      if (events.move(i, drag.x + p.x - drag.p.x, drag.z + p.z - drag.p.z)) {
        group.position.set(i.x - room.w / 2, i.lift || 0, i.z - room.d / 2);
        group.updateMatrixWorld(true);
        inspect(group);
        status(`Geser · X ${mm(i.x - i.w / 2)} mm · Z ${mm(i.z - i.d / 2)} mm`);
      } else status("Posisi terhalang objek lain.");
    },
    true,
  );
  function end(e) {
    if (!drag || drag.id !== e.pointerId) return;
    consume(e);
    const d = drag;
    drag = null;
    if (e.type !== "pointerup") {
      Object.assign(d.i, d.original);
      d.i.x = d.x;
      d.i.z = d.z;
      d.i.lift = d.lift;
    }
    events.finish(d.i, !d.moved && e.type === "pointerup");
  }
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(t, end, true);
  canvas.addEventListener("pointerleave", () => {
    if (!drag) inspect(null);
  });
  tool(mode);
  return (next, xr) => {
    inspect(null);
    line.visible = false;
    start = null;
    axes.visible = !xr && $("axes3").getAttribute("aria-pressed") === "true";
    axes.position.set(-next.w / 2, 0.01, -next.d / 2);
    if (!xr && room !== next) orient("home");
    room = xr ? null : next;
  };
}
