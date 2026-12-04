import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/*
  One WebGL canvas showing one or more machines on a soft studio floor.
  - Renders only while the canvas is on screen.
  - `show(i)` swaps machines with a short rise and turn.
  - `setTurn(rad)` lets the page turn the active machine (scroll-linked).
  - Under reduced motion it draws one still frame per change.
*/
export function canWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}

export class Stage {
  constructor(canvas, { models, views, reduced = false, drag = false, onReady }) {
    this.canvas = canvas;
    this.models = models;
    this.views = views; // per model: { cam: [x,y,z], look: [x,y,z], fov }
    this.reduced = reduced;
    this.active = 0;
    this.turn = 0;
    this.turnNow = 0;
    this.blend = 1; // 0..1 entrance of the active model
    this.onReady = onReady;

    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    this.scene = scene;

    scene.add(new THREE.HemisphereLight(0xfff6ec, 0xb9a48f, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(2.5, 4.5, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -2.2; key.shadow.camera.right = 2.2;
    key.shadow.camera.top = 2.2; key.shadow.camera.bottom = -2.2;
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 12;
    key.shadow.radius = 6;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffd9b8, 0.7);
    rim.position.set(-3, 2.5, -2.5);
    scene.add(rim);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    this.root = new THREE.Group();
    scene.add(this.root);
    models.forEach((m, i) => {
      m.group.visible = i === 0;
      this.root.add(m.group);
      if (reduced) m.still();
    });

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.setView(0, true);

    this.clock = new THREE.Timer();
    this.drag = 0; this.dragNow = 0;
    if (drag) this.bindDrag();
    this.visible = false;
    this.raf = 0;
    this.loop = this.loop.bind(this);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.io = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      if (this.visible && !this.reduced) this.start();
      else this.stop();
    }, { rootMargin: '100px' });
    this.io.observe(canvas);
    this.resize();
    this.draw(0);
    onReady?.();
  }

  setView(i, snap = false) {
    const v = this.views[i] || this.views[0];
    this.view = v;
    if (snap) {
      this.camPos.set(...v.cam);
      this.camLook.set(...v.look);
    }
  }

  show(i) {
    if (i === this.active) return;
    this.prev = this.active;
    this.active = i;
    this.blend = this.reduced ? 1 : 0;
    this.models.forEach((m, k) => { m.group.visible = k === i || k === this.prev; });
    this.setView(i, this.reduced);
    if (this.reduced) {
      this.models.forEach((m, k) => { m.group.visible = k === i; });
      this.draw(0);
    }
  }

  setTurn(rad) {
    this.turn = rad;
    if (this.reduced) { this.turnNow = rad; this.draw(0); }
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Pull the camera back on narrow frames so the machine stays whole
    this.fit = Math.max(1, 1.25 / this.camera.aspect) * (h < 520 ? 1.18 : 1);
    this.camera.updateProjectionMatrix();
    if (this.reduced || !this.raf) this.draw(0);
  }

  start() { if (!this.raf) { this.clock.update(); this.raf = requestAnimationFrame(this.loop); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  loop() {
    this.raf = requestAnimationFrame(this.loop);
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.draw(dt);
  }

  draw(dt) {
    const t = this.clock.getElapsed();
    const ease = 1 - Math.pow(0.0015, dt || 0);

    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt * 1.6);
    const b = this.blend;
    const e = 1 - Math.pow(1 - b, 3);

    this.models.forEach((m, k) => {
      if (!m.group.visible) return;
      if (k === this.active) {
        m.group.position.y = (1 - e) * -0.35;
        m.group.rotation.y = this.baseTurn(k) + this.turnNow + this.dragNow + (1 - e) * -0.9;
        const s = 0.85 + 0.15 * e;
        m.group.scale.setScalar((m.baseScale ??= m.group.scale.x) * s);
        if (!this.reduced) m.update(t, dt);
      } else {
        const out = e;
        m.group.position.y = -out * 0.5;
        m.group.rotation.y = this.baseTurn(k) + out * 0.9;
        m.group.scale.setScalar((m.baseScale ??= m.group.scale.x) * (1 - out * 0.25));
        if (b >= 1) m.group.visible = false;
      }
    });

    this.turnNow += (this.turn - this.turnNow) * (this.reduced ? 1 : ease);
    if (!this.dragging) this.drag *= this.reduced ? 1 : Math.pow(0.4, dt || 0); // drift back to the set pose
    this.dragNow += (this.drag - this.dragNow) * (this.reduced ? 1 : Math.min(1, ease * 1.5));
    const v = this.view;
    const target = new THREE.Vector3(...v.cam).multiplyScalar(this.fit || 1);
    const look = new THREE.Vector3(...v.look);
    if (this.reduced || !dt) { this.camPos.copy(target); this.camLook.copy(look); }
    else { this.camPos.lerp(target, ease); this.camLook.lerp(look, ease); }
    this.camera.position.copy(this.camPos);
    this.camera.fov = v.fov || 30;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.camLook);
    this.renderer.render(this.scene, this.camera);
  }

  /** Drag sideways to turn the machine; vertical drags still scroll the page. */
  bindDrag() {
    const c = this.canvas;
    let x0 = 0, d0 = 0;
    c.addEventListener('pointerdown', (e) => { this.dragging = true; x0 = e.clientX; d0 = this.drag; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.drag = d0 + (e.clientX - x0) * 0.008;
      if (this.reduced || !this.raf) { this.dragNow = this.drag; this.draw(0); }
    });
    const end = () => { this.dragging = false; };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  baseTurn(k) { return this.views[k]?.turn ?? 0; }

  dispose() {
    this.stop();
    this.ro.disconnect();
    this.io.disconnect();
    this.renderer.dispose();
  }
}
