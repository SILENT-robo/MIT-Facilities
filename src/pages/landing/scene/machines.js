import * as THREE from 'three';
import { M, box, cyl, gearPath } from './materials.js';

/*
  Machines modelled from primitives. Each builder returns
  { group, update(time, dt), still() }:
  - update animates the machine while it is on screen,
  - still poses it mid-job for reduced motion and the first frame.
*/

const pei = new THREE.MeshStandardMaterial({ color: 0xc69a5b, roughness: 0.55, metalness: 0.2 });

/* ------------------------------------------------------------ FDM printer */
export function makePrinter({ material = M.print, speed = 1, offset = 0 } = {}) {
  const g = new THREE.Group();
  g.add(box(1.0, 0.16, 1.0, M.shell, { r: 0.04, y: 0.08 }));
  g.add(box(0.24, 0.08, 0.012, M.screen, { r: 0.005, x: 0.28, y: 0.085, z: 0.5 }));
  g.add(box(0.06, 0.02, 0.02, M.orange, { r: 0.008, x: -0.34, y: 0.085, z: 0.5 }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.05, 1.0, 0.05, M.frame, { r: 0.01, x: sx * 0.46, y: 0.66, z: sz * 0.46 }));
  for (const s of [-1, 1]) {
    g.add(box(0.97, 0.05, 0.05, M.frame, { r: 0.01, y: 1.17, z: s * 0.46 }));
    g.add(box(0.05, 0.05, 0.97, M.frame, { r: 0.01, x: s * 0.46, y: 1.17 }));
  }
  g.add(box(0.88, 0.96, 0.02, M.shellDark, { r: 0.01, y: 0.66, z: -0.46 }));
  // Spool on the back
  const spool = new THREE.Group();
  spool.add(cyl(0.17, 0.17, 0.015, M.frame, { y: 0.04 }), cyl(0.17, 0.17, 0.015, M.frame, { y: -0.04 }), cyl(0.15, 0.15, 0.07, material));
  spool.rotation.x = Math.PI / 2;
  spool.position.set(0, 0.86, -0.53);
  g.add(spool);

  const bedY = 0.3;
  g.add(box(0.74, 0.03, 0.74, M.frame, { r: 0.01, y: bedY }));
  g.add(box(0.7, 0.008, 0.7, pei, { r: 0.003, y: bedY + 0.019 }));
  const bedTop = bedY + 0.023;

  // Gantry: an X beam on two Z-moving shoes, carried up as layers stack
  const gantry = new THREE.Group();
  gantry.add(box(0.9, 0.035, 0.04, M.frame, { r: 0.01 }));
  gantry.add(cyl(0.008, 0.008, 0.88, M.steel, { y: -0.03 }).rotateZ(Math.PI / 2));
  const head = new THREE.Group();
  head.add(box(0.12, 0.13, 0.1, M.shell, { r: 0.02, y: -0.02, z: 0.04 }));
  const fan = cyl(0.035, 0.035, 0.012, M.orange, { y: -0.02, z: 0.095 });
  fan.rotation.x = Math.PI / 2;
  head.add(fan);
  head.add(cyl(0.004, 0.016, 0.03, M.steel, { y: -0.1, z: 0.04 }));
  const hot = cyl(0.003, 0.003, 0.004, M.glow, { y: -0.117, z: 0.04 });
  head.add(hot);
  gantry.add(head);
  g.add(gantry);

  // Twisted hexagonal vase, revealed one layer at a time
  const N = 70, layerH = 0.0055;
  const geo = new THREE.CylinderGeometry(1, 1, layerH, 6, 1);
  const part = new THREE.InstancedMesh(geo, material, N);
  part.castShadow = true;
  part.receiveShadow = true;
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const radius = (i) => { const t = i / N; return 0.095 + 0.045 * Math.sin(t * Math.PI * 1.15) - 0.02 * t; };
  for (let i = 0; i < N; i++) {
    const r = radius(i);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.022);
    sc.set(r, 1, r);
    p.set(0, bedTop + layerH * (i + 0.5), 0);
    part.setMatrixAt(i, mtx.compose(p, q, sc));
  }
  part.count = 0;
  g.add(part);

  const PRINT = 12 / speed, HOLD = 2.2, CYCLE = PRINT + HOLD;
  function pose(progress, time) {
    const layers = Math.min(N, Math.floor(progress * N));
    part.count = layers;
    const r = radius(Math.min(layers, N - 1));
    const a = time * 5.5 * speed;
    const done = progress >= 1;
    const hx = done ? 0.28 : Math.cos(a) * r;
    const hz = done ? 0.28 : Math.sin(a) * r;
    gantry.position.set(0, bedTop + layers * layerH + 0.125 + (done ? 0.12 : 0), hz - 0.04);
    head.position.x = hx;
    hot.visible = !done;
  }
  return {
    group: g,
    update(time) {
      const t = (time + offset) % CYCLE;
      pose(Math.min(1, t / PRINT), time);
    },
    still() { pose(0.72, 1.3); },
  };
}

/* ------------------------------------------------------------ Metal LPBF printer */
export function makeMetalPrinter() {
  const g = new THREE.Group();
  g.add(box(1.05, 1.45, 0.95, M.shell, { r: 0.05, y: 0.725 }));
  g.add(box(0.9, 0.06, 0.02, M.orange, { r: 0.01, y: 1.32, z: 0.48 }));
  // Chamber window and what is behind it
  g.add(box(0.62, 0.5, 0.02, M.frame, { r: 0.04, x: -0.1, y: 0.78, z: 0.475 }));
  const bed = box(0.4, 0.02, 0.02, M.alu, { r: 0.005, x: -0.1, y: 0.6, z: 0.49 });
  g.add(bed);
  const spot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 12), M.glow);
  spot.position.set(-0.1, 0.62, 0.492);
  g.add(spot);
  const light = new THREE.PointLight(0xff7a2a, 0.6, 0.6);
  light.position.set(-0.1, 0.68, 0.55);
  g.add(light);
  g.add(box(0.62, 0.5, 0.012, M.glassDark, { r: 0.04, x: -0.1, y: 0.78, z: 0.49 }));
  // Control column
  g.add(box(0.16, 0.24, 0.02, M.screen, { r: 0.01, x: 0.38, y: 0.9, z: 0.48 }));
  g.add(box(0.16, 0.05, 0.02, M.frame, { r: 0.01, x: 0.38, y: 0.68, z: 0.48 }));
  g.add(box(0.9, 0.12, 0.02, M.shellDark, { r: 0.01, y: 0.2, z: 0.48 }));
  return {
    group: g,
    update(time) {
      const a = time * 3.1;
      spot.position.x = -0.1 + Math.sin(a) * 0.17;
      spot.position.y = 0.62;
      spot.scale.setScalar(0.8 + Math.random() * 0.5);
      light.intensity = 0.4 + Math.random() * 0.5;
    },
    still() { spot.position.x = 0; },
  };
}

/* ------------------------------------------------------------ Laser cutter */
export function makeLaser() {
  const g = new THREE.Group();
  const W = 1.6, D = 1.0, H = 0.62;
  g.add(box(W, H, D, M.shell, { r: 0.05, y: H / 2 }));
  g.add(box(W - 0.04, 0.08, 0.02, M.shellDark, { r: 0.01, y: 0.14, z: D / 2 }));
  g.add(box(W - 0.04, 0.03, 0.02, M.orange, { r: 0.01, y: H - 0.07, z: D / 2 }));
  for (let i = 0; i < 9; i++) g.add(box(0.012, 0.16, 0.02, M.frame, { r: 0.004, x: W / 2 - 0.12 - i * 0.03, y: 0.34, z: D / 2 }));
  // Work bed frame
  const top = H + 0.005;
  g.add(box(1.22, 0.01, 0.82, M.frame, { r: 0.004, x: -0.13, y: top }));
  g.add(box(1.12, 0.012, 0.72, M.ply, { r: 0.004, x: -0.13, y: top + 0.01 }));
  // Control panel on the right
  g.add(box(0.2, 0.015, 0.5, M.frame, { r: 0.006, x: 0.65, y: top + 0.002, z: 0.1 }));
  g.add(box(0.15, 0.01, 0.12, M.screen, { r: 0.004, x: 0.65, y: top + 0.012, z: 0.22 }));
  g.add(cyl(0.025, 0.025, 0.02, M.orange, { x: 0.65, y: top + 0.015, z: -0.02 }));
  // Lid, open on a rear hinge
  const lid = new THREE.Group();
  lid.position.set(0, H, -D / 2);
  lid.add(box(W, 0.05, 0.12, M.shell, { r: 0.025, y: 0.025, z: 0.06 }));
  lid.add(box(W, 0.05, 0.12, M.shell, { r: 0.025, y: 0.025, z: D - 0.06 }));
  lid.add(box(0.12, 0.05, D, M.shell, { r: 0.025, x: -W / 2 + 0.06, y: 0.025, z: D / 2 }));
  lid.add(box(0.12, 0.05, D, M.shell, { r: 0.025, x: W / 2 - 0.06, y: 0.025, z: D / 2 }));
  lid.add(box(W - 0.22, 0.012, D - 0.22, M.glassDark, { r: 0.004, y: 0.03, z: D / 2 }));
  lid.add(box(0.5, 0.025, 0.03, M.frame, { r: 0.01, y: 0.05, z: D - 0.02 }));
  lid.rotation.x = -0.95;
  g.add(lid);

  // Gantry
  const railY = top + 0.06;
  for (const s of [-1, 1]) g.add(box(0.03, 0.03, 0.82, M.frame, { r: 0.008, x: -0.13 + s * 0.6, y: railY }));
  const gantry = new THREE.Group();
  gantry.add(box(1.24, 0.035, 0.05, M.frame, { r: 0.01, x: -0.13 }));
  const head = new THREE.Group();
  head.add(box(0.07, 0.09, 0.08, M.orange, { r: 0.015, y: -0.02, z: 0.045 }));
  head.add(cyl(0.008, 0.012, 0.03, M.steel, { y: -0.075, z: 0.045 }));
  const beam = cyl(0.0025, 0.0025, 0.035, M.beam, { y: -0.105, z: 0.045 });
  beam.castShadow = false;
  head.add(beam);
  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), M.glow);
  spark.position.set(0, -0.12, 0.045);
  head.add(spark);
  gantry.add(head);
  gantry.position.y = railY + 0.01;
  g.add(gantry);

  // Cut path: a gear, then the trace grows as the head moves
  const path = gearPath(-0.13 + 0.05, 0.0, 0.2, 12, 0.13, 600).map((v) => v.setY(top + 0.0175));
  const geo = new THREE.BufferGeometry().setFromPoints(path);
  const line = new THREE.Line(geo, M.cut);
  g.add(line);
  // Parts already cut on the sheet
  for (const [cx, cz, r] of [[-0.52, -0.2, 0.08], [-0.52, 0.12, 0.08], [0.25, -0.22, 0.06]]) {
    const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(gearPath(cx, cz, r, 0, 0, 80).map((v) => v.setY(top + 0.0175))), M.cut);
    g.add(ring);
  }

  const CYCLE = 9;
  function pose(p) {
    const n = Math.max(2, Math.floor(p * path.length));
    geo.setDrawRange(0, n);
    const pt = path[Math.min(n, path.length - 1)];
    gantry.position.z = pt.z - 0.045;
    head.position.x = pt.x;
  }
  return {
    group: g,
    update(time) {
      const t = (time % CYCLE) / CYCLE;
      const p = Math.min(1, t / 0.85);
      pose(p);
      const on = p < 1;
      beam.visible = on;
      spark.visible = on;
      spark.scale.setScalar(on ? 0.7 + Math.random() * 0.8 : 1);
    },
    still() { pose(0.62); },
  };
}

/* ------------------------------------------------------------ CNC vertical machining centre */
export function makeCnc() {
  const g = new THREE.Group();
  g.add(box(1.4, 0.42, 1.0, M.shell, { r: 0.05, y: 0.21 }));
  g.add(box(1.3, 0.08, 0.02, M.shellDark, { r: 0.01, y: 0.12, z: 0.5 }));
  // Column and spindle head
  g.add(box(0.46, 1.25, 0.4, M.shell, { r: 0.04, y: 0.42 + 0.62, z: -0.28 }));
  g.add(box(0.06, 1.1, 0.02, M.frame, { r: 0.01, x: -0.12, y: 1.02, z: -0.075 }));
  g.add(box(0.06, 1.1, 0.02, M.frame, { r: 0.01, x: 0.12, y: 1.02, z: -0.075 }));
  const headG = new THREE.Group();
  headG.add(box(0.34, 0.36, 0.34, M.orange, { r: 0.04, z: 0.06 }));
  headG.add(box(0.2, 0.06, 0.02, M.frame, { r: 0.01, y: 0.1, z: 0.235 }));
  headG.add(cyl(0.07, 0.07, 0.1, M.frame, { y: -0.22, z: 0.1 }));
  const tool = new THREE.Group();
  tool.add(cyl(0.035, 0.035, 0.06, M.steel, { y: 0 }));
  const bit = cyl(0.012, 0.012, 0.1, M.steel, { y: -0.08 });
  tool.add(bit);
  // Flutes so the spin reads
  const flute = box(0.026, 0.07, 0.004, M.frame, { r: 0, y: -0.09 });
  tool.add(flute);
  tool.position.set(0, -0.3, 0.1);
  headG.add(tool);
  g.add(headG);
  // Table with T-slots and a workpiece
  const table = new THREE.Group();
  table.add(box(1.0, 0.06, 0.5, M.frame, { r: 0.012 }));
  for (const z of [-0.15, 0, 0.15]) table.add(box(0.98, 0.012, 0.025, M.steel, { r: 0, y: 0.032, z }));
  const vice = box(0.34, 0.08, 0.2, M.steel, { r: 0.01, y: 0.07 });
  table.add(vice);
  const stock = box(0.26, 0.1, 0.16, M.alu, { r: 0.006, y: 0.16 });
  table.add(stock);
  // Pocket already roughed in the stock
  table.add(box(0.14, 0.004, 0.08, M.frame, { r: 0.002, y: 0.211 }));
  table.position.set(0, 0.45, 0.12);
  g.add(table);
  // Side guard with window
  g.add(box(0.03, 0.62, 0.7, M.shellDark, { r: 0.015, x: -0.68, y: 0.73, z: 0.12 }));
  g.add(box(0.012, 0.4, 0.45, M.glass, { r: 0.01, x: -0.665, y: 0.75, z: 0.12 }));

  const CYCLE = 6;
  function pose(t, spin) {
    const k = (t % CYCLE) / CYCLE;
    table.position.x = Math.sin(k * Math.PI * 2) * 0.06;
    table.position.z = 0.12 + Math.sin(k * Math.PI * 4) * 0.035;
    headG.position.set(0, 1.0 - Math.abs(Math.sin(k * Math.PI)) * 0.02, -0.05);
    tool.rotation.y = spin;
  }
  return {
    group: g,
    update(time) { pose(time, time * 40); },
    still() { pose(1.2, 0.4); },
  };
}

/* ------------------------------------------------------------ Abrasive water jet */
export function makeWaterjet() {
  const g = new THREE.Group();
  const W = 1.7, D = 1.15, H = 0.45;
  // Tank walls
  g.add(box(W, H, D, M.frame, { r: 0.04, y: H / 2 }));
  const water = box(W - 0.1, 0.01, D - 0.1, M.water, { r: 0, y: H - 0.04 });
  water.castShadow = false;
  g.add(water);
  for (let i = -6; i <= 6; i++) g.add(box(0.012, 0.05, D - 0.12, M.steel, { r: 0, x: i * 0.12, y: H - 0.01 }));
  const plateY = H + 0.025;
  g.add(box(1.2, 0.02, 0.8, M.alu, { r: 0.004, y: plateY }));
  // Rails and bridge
  for (const s of [-1, 1]) g.add(box(0.06, 0.06, D + 0.1, M.shell, { r: 0.015, x: s * (W / 2 + 0.02), y: H + 0.03 }));
  const bridge = new THREE.Group();
  for (const s of [-1, 1]) bridge.add(box(0.12, 0.34, 0.14, M.shell, { r: 0.03, x: s * (W / 2 + 0.02), y: 0.2 }));
  bridge.add(box(W + 0.16, 0.14, 0.16, M.orange, { r: 0.035, y: 0.38 }));
  const head = new THREE.Group();
  head.add(box(0.13, 0.2, 0.12, M.shell, { r: 0.025, y: 0.32, z: 0.12 }));
  head.add(cyl(0.022, 0.022, 0.16, M.steel, { y: 0.14, z: 0.12 }));
  head.add(cyl(0.01, 0.018, 0.06, M.frame, { y: 0.04, z: 0.12 }));
  // Hose loop
  const hose = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 8, 24, Math.PI), M.frame);
  hose.position.set(0, 0.45, 0.12);
  hose.rotation.y = Math.PI / 2;
  head.add(hose);
  const jet = cyl(0.004, 0.004, 0.03, M.jet, { y: -0.005, z: 0.12 });
  jet.castShadow = false;
  head.add(jet);
  bridge.add(head);
  bridge.position.y = H + 0.03;
  g.add(bridge);
  // Spray
  const sprayN = 60;
  const sprayGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(sprayN * 3);
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const spray = new THREE.Points(sprayGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.012, transparent: true, opacity: 0.8 }));
  g.add(spray);

  const path = gearPath(0.05, 0.02, 0.26, 8, 0.16, 500).map((v) => v.setY(plateY + 0.011));
  const geo = new THREE.BufferGeometry().setFromPoints(path);
  g.add(new THREE.Line(geo, M.cut));
  for (const [cx, cz] of [[-0.42, -0.2], [-0.42, 0.2]]) {
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(gearPath(cx, cz, 0.11, 6, 0.2, 200).map((v) => v.setY(plateY + 0.011))), M.cut));
  }

  const CYCLE = 11;
  function pose(p) {
    const n = Math.max(2, Math.floor(p * path.length));
    geo.setDrawRange(0, n);
    const pt = path[Math.min(n, path.length - 1)];
    bridge.position.z = pt.z - 0.12;
    head.position.x = pt.x;
    return pt;
  }
  return {
    group: g,
    update(time) {
      const p = Math.min(1, ((time % CYCLE) / CYCLE) / 0.88);
      const pt = pose(p);
      const on = p < 1;
      jet.visible = on;
      spray.visible = on;
      for (let i = 0; i < sprayN; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.06;
        sp[i * 3] = pt.x + Math.cos(a) * r;
        sp[i * 3 + 1] = plateY + 0.015 + Math.random() * 0.05 * (1 - r / 0.06);
        sp[i * 3 + 2] = pt.z + Math.sin(a) * r;
      }
      sprayGeo.attributes.position.needsUpdate = true;
    },
    still() { pose(0.55); spray.visible = false; },
  };
}

/* ------------------------------------------------------------ Groups for the story */
export function makePrintFarm() {
  const g = new THREE.Group();
  const parts = [];
  const a = makePrinter({ material: M.print, speed: 0.9, offset: 0 });
  const b = makePrinter({ material: M.printAlt, speed: 1.1, offset: 5 });
  const c = makePrinter({ material: M.shellDark, speed: 1, offset: 9 });
  const metal = makeMetalPrinter();
  a.group.position.set(-0.8, 0, 0.75);
  b.group.position.set(0.75, 0, 0.85);
  c.group.position.set(-0.85, 0, -0.8);
  metal.group.position.set(0.8, 0, -0.75);
  for (const x of [a, b, c, metal]) { g.add(x.group); parts.push(x); }
  g.scale.setScalar(0.72);
  return {
    group: g,
    update(t, dt) { parts.forEach((x) => x.update(t, dt)); },
    still() { parts.forEach((x) => x.still()); },
  };
}

/* ------------------------------------------------------------ Hero: printer and finished parts */
function finishedVase(material, n = 54, h = 0.0055) {
  const geo = new THREE.CylinderGeometry(1, 1, h, 6, 1);
  const mesh = new THREE.InstancedMesh(geo, material, n);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const r = 0.07 + 0.035 * Math.sin(t * Math.PI * 1.1);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.03);
    mesh.setMatrixAt(i, mtx.compose(p.set(0, h * (i + 0.5), 0), q, sc.set(r, 1, r)));
  }
  return mesh;
}

function printedGear(material) {
  const pts = gearPath(0, 0, 0.12, 12, 0.14, 240);
  const shape = new THREE.Shape(pts.map((v) => new THREE.Vector2(v.x, v.z)));
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.035, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 2 });
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function makeHeroSet() {
  const g = new THREE.Group();
  const printer = makePrinter({ offset: 6.5 });
  g.add(printer.group);
  const vase = finishedVase(M.printAlt);
  vase.position.set(0.82, 0, 0.42);
  g.add(vase);
  const gear = printedGear(M.print);
  gear.position.set(0.62, 0.034, 0.78);
  g.add(gear);
  const gear2 = printedGear(M.shellDark);
  gear2.scale.setScalar(0.7);
  gear2.position.set(0.9, 0.024, 0.86);
  gear2.rotation.y = 0.4;
  g.add(gear2);
  return {
    group: g,
    update(t, dt) { printer.update(t, dt); },
    still() { printer.still(); },
  };
}
