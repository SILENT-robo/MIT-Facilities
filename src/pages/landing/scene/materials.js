import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/*
  Matte "studio clay" look: warm off-white bodies, charcoal frames, Manipal
  orange for the parts that move or cut. Shared so every machine reads as one set.
*/
export const M = {
  shell: new THREE.MeshStandardMaterial({ color: 0xeee8e0, roughness: 0.62, metalness: 0 }),
  shellDark: new THREE.MeshStandardMaterial({ color: 0xd9d1c6, roughness: 0.6 }),
  frame: new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.48, metalness: 0.15 }),
  orange: new THREE.MeshStandardMaterial({ color: 0xe5711e, roughness: 0.42 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xb9bfc3, roughness: 0.3, metalness: 0.75 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xd3d7da, roughness: 0.38, metalness: 0.55 }),
  glassDark: new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.38 }),
  glass: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.18 }),
  print: new THREE.MeshStandardMaterial({ color: 0xe5711e, roughness: 0.5 }),
  printAlt: new THREE.MeshStandardMaterial({ color: 0x2f6f8f, roughness: 0.5 }),
  ply: new THREE.MeshStandardMaterial({ color: 0xd8b98a, roughness: 0.8 }),
  water: new THREE.MeshStandardMaterial({ color: 0x7fa9bb, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }),
  screen: new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 0.25, emissive: 0x2a1a0c, emissiveIntensity: 0.6 }),
  glow: new THREE.MeshBasicMaterial({ color: 0xff7a2a }),
  beam: new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.85 }),
  jet: new THREE.MeshBasicMaterial({ color: 0xe8f4f8, transparent: true, opacity: 0.75 }),
  cut: new THREE.LineBasicMaterial({ color: 0x3a2414 }),
};

/** Rounded box, positioned and shadow-enabled. */
export function box(w, h, d, mat, { r = 0.02, x = 0, y = 0, z = 0, seg = 3 } = {}) {
  const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function cyl(rt, rb, h, mat, { x = 0, y = 0, z = 0, seg = 32 } = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A closed outline (gear-like plate) used as the cut path for laser and water jet. */
export function gearPath(cx, cz, r, teeth = 10, depth = 0.12, steps = 360) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const k = Math.sin(a * teeth);
    const rr = r * (1 - depth * (k > 0.35 ? 0 : 1));
    pts.push(new THREE.Vector3(cx + Math.cos(a) * rr, 0, cz + Math.sin(a) * rr));
  }
  return pts;
}
