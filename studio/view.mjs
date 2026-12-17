import { installTools } from "./tools.mjs";
import { library } from "./library.mjs";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
const floors = {
  "Oak terang": "#dbc19e",
  Walnut: "#956544",
  Beton: "#abaeae",
  Keramik: "#eee8da",
};
export function createView(host, events) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.xr.enabled = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(45, 1, 0.01, 500),
    controls = new OrbitControls(camera, renderer.domElement);
  const root = new T.Group();
  scene.add(root, new T.HemisphereLight(0xffffff, 0xded7cb, 1.8));
  const updateTools = installTools({
    renderer,
    camera,
    scene,
    root,
    controls,
    events,
  });
  const sun = new T.DirectionalLight(0xfff7ed, 2.1);
  sun.position.set(4, 7, 3);
  scene.add(sun);
  const geometry = new T.BoxGeometry();
  let hit,
    framePose,
    ar = false;
  const ring = new T.Mesh(
    new T.RingGeometry(0.12, 0.15, 36).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x64edaf }),
  );
  ring.visible = false;
  scene.add(ring);
  function resize() {
    if (renderer.xr.isPresenting) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
  }
  new ResizeObserver(resize).observe(host);
  resize();
  renderer.setAnimationLoop((_, frame) => {
    if (renderer.domElement.hidden) return;
    if (frame && hit) {
      framePose = frame
        .getHitTestResults(hit)[0]
        ?.getPose(renderer.xr.getReferenceSpace());
      ring.visible = Boolean(framePose);
      if (framePose) ring.position.copy(framePose.transform.position);
    }
    renderer.render(scene, camera);
  });
  function build({ room, items, paint, fabric, finish, floor }, mode = "3d") {
    root.traverse((o) => o.material?.dispose());
    root.clear();
    root.position.set(0, 0, 0);
    root.visible = mode !== "ar";
    const { w, d, h } = room,
      wood = "#a57b54",
      white = "#fcf5e6";
    function box(parent, x, y, z, a, b, c, color) {
      const m = new T.Mesh(
        geometry,
        new T.MeshStandardMaterial({
          color,
          roughness: { Matte: 0.95, Satin: 0.5, Glossy: 0.12 }[finish],
        }),
      );
      m.scale.set(a, b, c);
      m.position.set(x, y, z);
      parent.add(m);
    }
    if (mode !== "ar") {
      box(root, 0, -0.04, 0, w, 0.08, d, floors[floor]);
      box(root, 0, h / 2, -d / 2 - 0.03, w, h, 0.06, paint);
      box(root, -w / 2 - 0.03, h / 2, 0, 0.06, h, d, paint);
      for (let x = -w / 2 + 0.32; x < w / 2; x += 0.32)
        box(root, x, 0.001, 0, 0.005, 0.002, d, "#998e7d");
    }
    const baseColor = fabric,
      baseFinish = finish;
    for (const i of items) {
      fabric = i.color || baseColor;
      finish = i.finish || baseFinish;
      const group = new T.Group();
      group.userData.item = i;
      root.add(group);
      group.position.set(i.x - w / 2, i.lift || 0, i.z - d / 2);
      if (i.rotated) group.rotation.y = Math.PI / 2;
      group.scale.set(i.rotated ? i.d : i.w, i.h, i.rotated ? i.w : i.d);
      const part = (...args) => box(group, ...args);
      for (const a of i.mounts || []) {
        const [w, d, h] = library[a.key].size;
        const depth = d / 1000 / group.scale.z;
        part(
          a.u,
          a.v,
          a.side * (0.5 + depth / 2),
          w / 1000 / group.scale.x,
          h / 1000 / group.scale.y,
          depth,
          "#34383c",
        );
        group.children.at(-1).userData.mount = a;
      }
      const shape = library[i.key]?.shape;
      if (shape === "panel" || shape === "pouf")
        part(0, 0.5, 0, 1, 1, 1, i.color || (shape === "pouf" ? fabric : wood));
      else if (shape === "shelf" || shape === "tray") {
        for (const x of [-0.48, 0.48]) part(x, 0.5, 0, 0.04, 1, 1, wood);
        for (const y of shape === "tray"
          ? [0.04]
          : [0.02, 0.26, 0.5, 0.74, 0.98])
          part(0, y, 0, 0.92, 0.04, 1, fabric);
        if (shape === "tray")
          for (const z of [-0.47, 0.47]) part(0, 0.5, z, 0.92, 1, 0.06, fabric);
      } else if (["single", "double", "drawer"].includes(shape)) {
        part(0, 0.5, -0.04, 1, 1, 0.92, wood);
        const n = shape === "double" ? 2 : shape === "drawer" ? 3 : 1;
        for (let j = 0; j < n; j++) {
          const vertical = shape === "drawer",
            v = (j + 0.5) / n - 0.5;
          part(
            vertical ? 0 : v,
            vertical ? v + 0.5 : 0.5,
            0.45,
            vertical ? 0.97 : 0.97 / n,
            vertical ? 0.94 / n : 0.96,
            0.06,
            fabric,
          );
          part(
            vertical ? 0 : v,
            vertical ? v + 0.5 : 0.5,
            0.49,
            0.12,
            0.025,
            0.02,
            "#403b37",
          );
        }
      } else if (["table", "seat"].includes(shape)) {
        const top = shape === "seat" ? 0.51 : 0.94;
        part(0, top, 0, 1, 0.12, 1, i.color || wood);
        for (const x of [-0.42, 0.42])
          for (const z of [-0.4, 0.4])
            part(x, top / 2, z, 0.07, top, 0.08, "#413f36");
        if (shape === "seat") part(0, 0.75, -0.45, 1, 0.5, 0.1, fabric);
      } else if (shape === "bed" || shape === "sofa") {
        part(0, 0.2, 0, 1, 0.4, 1, wood);
        part(0, 0.68, -0.44, 1, 0.64, 0.12, fabric);
        for (const x of [-0.235, 0.235]) {
          part(
            x,
            0.51,
            0.05,
            0.46,
            0.23,
            0.86,
            shape === "bed" ? white : fabric,
          );
          part(x, 0.72, -0.25, 0.39, 0.18, 0.22, white);
        }
        if (shape === "sofa")
          for (const x of [-0.46, 0.46]) part(x, 0.4, 0, 0.08, 0.8, 1, fabric);
      } else {
        part(0, 0.47, 0, 1, 0.94, 0.96, wood);
        part(0, 0.97, 0, 1, 0.06, 1, white);
        for (const x of [-0.33, 0, 0.33]) {
          part(x, 0.5, 0.49, 0.318, 0.86, 0.02, fabric);
          part(x, 0.69, 0.51, 0.1, 0.035, 0.02, "#493b32");
        }
        if (shape === "sink") part(0, 0.999, 0, 0.65, 0.002, 0.65, "#868f91");
      }
    }
    resize();
    updateTools(room, mode !== "3d");
  }
  async function immersive(mode, data, notify, measure) {
    const points = [],
      markers = [];
    const kind = `immersive-${mode}`;
    if (!navigator.xr || !(await navigator.xr.isSessionSupported(kind)))
      throw Error(
        "WebXR " +
          mode.toUpperCase() +
          " tidak tersedia di perangkat ini. Gunakan model 3D.",
      );
    ar = mode === "ar";
    const session = await navigator.xr.requestSession(kind, {
      requiredFeatures: ar ? ["hit-test", "local-floor"] : ["local-floor"],
    });
    controls.enabled = false;
    if (measure) {
      root.visible = false;
      renderer.domElement.hidden = false;
    } else build(data, mode);
    session.addEventListener(
      "end",
      () => {
        hit?.cancel();
        hit = null;
        ring.visible = false;
        framePose = null;
        controls.enabled = true;
        for (const m of markers) {
          scene.remove(m);
          m.material.dispose();
        }
        if (measure) {
          renderer.domElement.hidden = true;
          measure(points);
        } else {
          build(data);
          notify("Kembali ke model 3D");
        }
      },
      { once: true },
    );
    try {
      await renderer.xr.setSession(session);
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
      if (ar) {
        hit = await session.requestHitTestSource({
          space: await session.requestReferenceSpace("viewer"),
        });
        session.addEventListener("select", () => {
          if (framePose && measure) {
            const p = framePose.transform.position;
            points.push({ x: p.x, y: p.y, z: p.z });
            const marker = ring.clone();
            marker.material = ring.material.clone();
            marker.material.color.set("#ffa900");
            markers.push(marker);
            scene.add(marker);
            if (points.length === 3) session.end();
            return;
          }
          if (framePose) {
            root.position.copy(framePose.transform.position);
            root.visible = true;
          }
        });
      }
    } catch (err) {
      await session.end();
      throw err;
    }
  }
  return { build, immersive, canvas: renderer.domElement };
}
