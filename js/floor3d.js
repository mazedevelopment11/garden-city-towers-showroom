// Procedural 3D floor plate: a cut-away architectural model of one tower floor,
// built from boxes so it needs no model files and runs offline.
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';

const H = 2.7;      // ceiling height
const BAL = 1.7;    // terrace depth
const WALL = 0.12;

// Plate: west half x −22..−3, core −3..3, east half 3..22; corridor z −0.9..0.9.
const SLOTS = {
  NW: { x0: -22, x1: -3, z0: -10, z1: -0.9, ext: 'n', mirror: false },
  NE: { x0: 3, x1: 22, z0: -10, z1: -0.9, ext: 'n', mirror: true },
  SW: { x0: -22, x1: -3, z0: 0.9, z1: 10, ext: 's', mirror: false },
  SE: { x0: 3, x1: 22, z0: 0.9, z1: 10, ext: 's', mirror: true },
  W: { x0: -22, x1: -3, z0: -10, z1: 10, ext: 'both', mirror: false },
  E: { x0: 3, x1: 22, z0: -10, z1: 10, ext: 'both', mirror: true },
};

const STATUS_COLOR = { available: 0x1aa58f, reserved: 0xe2a03f, sold: 0x5d636e };

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 28);
const SPH = new THREE.SphereGeometry(1, 20, 14);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeMaterials() {
  const oak = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#d8b88a'; g.fillRect(0, 0, w, h);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      let x = (r * 173) % 300 - 300;
      while (x < w) {
        const len = 220 + ((r * 37 + x) % 140);
        const l = 70 + ((r * 13 + x * 7) % 14);
        g.fillStyle = `hsl(33, 42%, ${l}%)`;
        g.fillRect(x, r * h / rows, len, h / rows);
        g.fillStyle = 'rgba(120, 85, 45, .08)';
        for (let k = 0; k < 6; k++) g.fillRect(x, r * h / rows + 6 + k * 9, len, 1.5);
        g.fillStyle = 'rgba(90, 60, 30, .35)';
        g.fillRect(x, r * h / rows, 2, h / rows);
        x += len;
      }
      g.fillStyle = 'rgba(90, 60, 30, .3)';
      g.fillRect(0, r * h / rows, w, 1.5);
    }
  });
  oak.wrapS = oak.wrapT = THREE.RepeatWrapping;

  const deck = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8f7b64'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#9a866d' : '#86735c'; g.fillRect(0, i * 16, w, 14); }
  });
  deck.wrapS = deck.wrapT = THREE.RepeatWrapping;

  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  return {
    oak, deck,
    tile: std(0xe7e2d9, { roughness: 0.4 }),
    wall: std(0xf3ede3),
    wallCap: std(0xcdbfa9),
    slab: std(0xe6e0d6, { roughness: 0.7 }),
    slabEdge: std(0xbfb4a3),
    core: std(0x2c3343, { roughness: 0.6 }),
    coreTop: std(0x3a4356),
    lobby: std(0xcfc6b8, { roughness: 0.35 }),
    wood: std(0xc9a072, { roughness: 0.6 }),
    woodDark: std(0x7b5c3e, { roughness: 0.6 }),
    fabric: std(0xeee6d8),
    fabric2: std(0xd8c8ae),
    rug: std(0xcfc0a6),
    accent: std(0x2f2b28, { roughness: 0.4 }),
    white: std(0xf8f5ef, { roughness: 0.35 }),
    stone: std(0xe3dbcf, { roughness: 0.3 }),
    gold: std(0xc8a35f, { metalness: 0.7, roughness: 0.35 }),
    water: std(0x9cc7d4, { roughness: 0.1 }),
    leaf: std(0x56804c),
    leaf2: std(0x6d9a5a),
    pot: std(0xd9cfc1),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9cfe0, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
    mullion: std(0x3b4048, { roughness: 0.4, metalness: 0.4 }),
    ceiling: std(0xfbf8f3, { side: THREE.DoubleSide, emissive: 0x9d968c, emissiveIntensity: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffc77a, emissiveIntensity: 0.0, roughness: 0.5 }),
    edgeGlow: new THREE.MeshBasicMaterial({ color: 0xf1d39a, transparent: true, opacity: 0.0 }),
  };
}

// ───────────────────────── furniture (front faces +Z, bottom at y=0) ─────────────────────────
function F(M, lamps) {
  const box = (g, mat, w, h, d, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(BOX, mat);
    m.scale.set(w, h, d); m.position.set(x, y + h / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m); return m;
  };
  const cyl = (g, mat, r, h, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(CYL, mat);
    m.scale.set(r, h, r); m.position.set(x, y + h / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m); return m;
  };
  const sph = (g, mat, r, x, y, z, sy = 1) => {
    const m = new THREE.Mesh(SPH, mat);
    m.scale.set(r, r * sy, r); m.position.set(x, y, z);
    m.castShadow = true; g.add(m); return m;
  };
  const G = () => new THREE.Group();
  return {
    box, cyl, sph,
    sofa(len = 2.6) {
      const g = G();
      box(g, M.fabric2, len, 0.42, 0.95);
      box(g, M.fabric, len - 0.3, 0.14, 0.72, 0, 0.42, 0.08);
      box(g, M.fabric2, len, 0.42, 0.24, 0, 0.42, -0.36);
      box(g, M.fabric2, 0.18, 0.2, 0.95, -len / 2 + 0.09, 0.42);
      box(g, M.fabric2, 0.18, 0.2, 0.95, len / 2 - 0.09, 0.42);
      for (let i = -1; i <= 1; i += 2) box(g, M.rug, 0.42, 0.36, 0.12, i * len * 0.28, 0.56, -0.2);
      return g;
    },
    armchair() {
      const g = G();
      box(g, M.fabric, 0.85, 0.42, 0.85);
      box(g, M.fabric, 0.85, 0.4, 0.18, 0, 0.42, -0.33);
      box(g, M.wood, 0.85, 0.06, 0.85, 0, 0, 0);
      return g;
    },
    coffee() {
      const g = G();
      cyl(g, M.wood, 0.55, 0.32);
      cyl(g, M.stone, 0.58, 0.04, 0, 0.32);
      box(g, M.accent, 0.3, 0.06, 0.22, 0.15, 0.36, 0.05);
      sph(g, M.leaf2, 0.09, -0.18, 0.44, -0.1);
      return g;
    },
    tv() {
      const g = G();
      box(g, M.woodDark, 2.2, 0.45, 0.42);
      box(g, M.accent, 1.65, 0.92, 0.05, 0, 0.9, -0.12);
      return g;
    },
    dining(len = 2.0, seats = 6) {
      const g = G();
      box(g, M.wood, len, 0.05, 1.0, 0, 0.72);
      box(g, M.woodDark, 0.12, 0.72, 0.6, -len / 2 + 0.25);
      box(g, M.woodDark, 0.12, 0.72, 0.6, len / 2 - 0.25);
      const per = Math.floor(seats / 2) - 1;
      for (let i = 0; i < per; i++) {
        const x = (i - (per - 1) / 2) * 0.7;
        for (const s of [-1, 1]) {
          const c = G();
          box(c, M.fabric, 0.46, 0.06, 0.46, 0, 0.44);
          box(c, M.fabric, 0.46, 0.46, 0.06, 0, 0.5, -0.2);
          box(c, M.woodDark, 0.06, 0.44, 0.06);
          c.position.set(x, 0, s * 0.68); c.rotation.y = s > 0 ? Math.PI : 0;
          g.add(c);
        }
      }
      for (const s of [-1, 1]) {
        const c = G();
        box(c, M.fabric, 0.46, 0.06, 0.46, 0, 0.44);
        box(c, M.fabric, 0.46, 0.46, 0.06, 0, 0.5, -0.2);
        c.position.set(s * (len / 2 + 0.4), 0, 0); c.rotation.y = -s * Math.PI / 2;
        g.add(c);
      }
      const pend = box(g, M.lamp, 0.9, 0.08, 0.18, 0, 1.9, 0); lamps.push(pend);
      return g;
    },
    bed(w = 1.8) {
      const g = G();
      box(g, M.wood, w + 0.1, 0.3, 2.15);
      box(g, M.white, w, 0.22, 2.0, 0, 0.3, 0.05);
      box(g, M.fabric2, w + 0.04, 0.08, 1.25, 0, 0.48, 0.45);
      box(g, M.fabric2, w + 0.3, 1.1, 0.1, 0, 0, -1.05);
      for (const s of [-1, 1]) {
        box(g, M.white, w * 0.4, 0.14, 0.38, s * w * 0.23, 0.52, -0.72);
        box(g, M.woodDark, 0.5, 0.48, 0.42, s * (w / 2 + 0.42), 0, -0.82);
        const l = cyl(g, M.lamp, 0.09, 0.22, s * (w / 2 + 0.42), 0.48, -0.85); lamps.push(l);
      }
      return g;
    },
    wardrobe(len = 2.0) {
      const g = G();
      box(g, M.wood, len, 2.3, 0.6);
      const n = Math.max(2, Math.round(len / 0.6));
      for (let i = 1; i < n; i++) box(g, M.woodDark, 0.02, 2.2, 0.02, -len / 2 + (len / n) * i, 0.05, 0.3);
      return g;
    },
    kitchen(len = 3.6) {
      const g = G();
      box(g, M.white, len, 0.88, 0.65);
      box(g, M.stone, len + 0.02, 0.04, 0.67, 0, 0.88);
      box(g, M.white, len - 0.9, 0.72, 0.36, -0.45, 1.5, -0.14);
      box(g, M.white, 0.85, 2.3, 0.66, len / 2 - 0.42);
      box(g, M.accent, 0.6, 0.02, 0.45, -len * 0.2, 0.92);
      box(g, M.gold, 0.04, 0.3, 0.04, len * 0.05, 0.92, -0.2);
      return g;
    },
    island(len = 1.9) {
      const g = G();
      box(g, M.wood, len, 0.9, 0.95);
      box(g, M.stone, len + 0.12, 0.05, 1.05, 0, 0.9);
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.55;
        cyl(g, M.gold, 0.03, 0.7, x, 0, 0.75);
        cyl(g, M.fabric2, 0.19, 0.06, x, 0.7, 0.75);
      }
      for (let i = 0; i < 2; i++) { const l = sph(g, M.lamp, 0.13, (i - 0.5) * 0.8, 2.05, 0); lamps.push(l); }
      return g;
    },
    tub() {
      const g = G();
      box(g, M.white, 1.7, 0.55, 0.8);
      box(g, M.water, 1.45, 0.02, 0.58, 0, 0.5);
      return g;
    },
    vanity() {
      const g = G();
      box(g, M.woodDark, 1.4, 0.82, 0.5);
      box(g, M.stone, 1.45, 0.04, 0.52, 0, 0.82);
      box(g, M.water, 1.2, 0.8, 0.03, 0, 1.15, -0.24);
      return g;
    },
    shower() {
      const g = G();
      box(g, M.tile, 1.0, 0.04, 1.0);
      box(g, M.glass, 0.02, 2.1, 1.0, 0.5, 0, 0);
      box(g, M.gold, 0.25, 0.02, 0.25, 0, 2.1, -0.3);
      return g;
    },
    washer() {
      const g = G();
      box(g, M.white, 0.62, 0.86, 0.62);
      cyl(g, M.accent, 0.2, 0.02, 0, 0.45, 0.31).rotation.x = Math.PI / 2;
      return g;
    },
    lounger() {
      const g = G();
      box(g, M.wood, 0.72, 0.28, 1.8);
      box(g, M.white, 0.66, 0.08, 1.2, 0, 0.28, 0.25);
      const back = box(g, M.white, 0.66, 0.08, 0.6, 0, 0.42, -0.55); back.rotation.x = 0.6;
      return g;
    },
    plant(s = 1) {
      const g = G();
      cyl(g, M.pot, 0.22 * s, 0.45 * s);
      sph(g, M.leaf, 0.34 * s, 0, 0.75 * s, 0, 1.3);
      sph(g, M.leaf2, 0.22 * s, 0.12 * s, 1.05 * s, 0.05 * s, 1.2);
      return g;
    },
    floorLamp() {
      const g = G();
      cyl(g, M.gold, 0.02, 1.5);
      const l = cyl(g, M.lamp, 0.2, 0.28, 0, 1.4); lamps.push(l);
      return g;
    },
    piano() {
      const g = G();
      box(g, M.accent, 1.5, 0.3, 1.9, 0, 0.7);
      box(g, M.accent, 0.1, 0.7, 0.1, -0.6, 0, 0.7);
      box(g, M.accent, 0.1, 0.7, 0.1, 0.6, 0, 0.7);
      box(g, M.accent, 0.1, 0.7, 0.1, 0, 0, -0.8);
      box(g, M.white, 1.3, 0.04, 0.2, 0, 0.96, 0.95);
      return g;
    },
  };
}

// ───────────────────────── scene ─────────────────────────
export class FloorScene {
  constructor(canvas, labelsEl, { onSelect, onRoom } = {}) {
    this.canvas = canvas;
    this.labelsEl = labelsEl;
    this.onSelect = onSelect || (() => {});
    this.onRoom = onRoom || (() => {});
    this.running = false;
    this.mode = 'overview';
    this.units = [];
    this.statusOn = true;
    this.night = false;
    this.sideInset = 0;
    this.tween = null;

    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 900);
    this.camera.position.set(0, 60, 80);

    const c = this.controls = new OrbitControls(this.camera, canvas);
    c.enableDamping = true; c.dampingFactor = 0.08;
    c.enablePan = false;
    c.rotateSpeed = 0.6;

    this.M = makeMaterials();
    this.lampMeshes = [];
    this.F = F(this.M, this.lampMeshes);

    this.buildLights();
    this.buildContext();
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.raycaster = new THREE.Raycaster();
    this.bindPointer();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
  }

  buildLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xe6eeff, 0x3b3128, 0.9);
    s.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffe3c2, 2.4);
    sun.position.set(-26, 42, 24);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 22, bottom: -22, near: 1, far: 120 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    s.add(sun);
    this.fill = new THREE.DirectionalLight(0xc9d8ff, 0.5);
    this.fill.position.set(30, 20, -30);
    s.add(this.fill);
    // A fixed pool of warm interior lights, moved to the live residences at night.
    this.points = [];
    for (let i = 0; i < 8; i++) {
      const p = new THREE.PointLight(0xffc683, 0, 10, 1.6);
      s.add(p); this.points.push(p);
    }
  }

  // Ghost tower above/below the plate and the outside panorama for walk-through.
  buildContext() {
    const ghost = this.ghost = new THREE.Group();
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(46, 0.35, 22));
    for (let i = -9; i <= 4; i++) {
      if (i === 0) continue;
      const mat = new THREE.LineBasicMaterial({ color: 0xd9b26f, transparent: true, opacity: Math.max(0.04, 0.32 - Math.abs(i) * 0.035) });
      const l = new THREE.LineSegments(edges, mat);
      l.position.y = i * 3.4 - 0.18;
      ghost.add(l);
    }
    const coreEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(6, 3.4 * 13, 20));
    const coreLine = new THREE.LineSegments(coreEdges, new THREE.LineBasicMaterial({ color: 0xd9b26f, transparent: true, opacity: 0.08 }));
    coreLine.position.y = 3.4 * -2.5;
    ghost.add(coreLine);
    this.scene.add(ghost);

    this.panoDay = this.paintPanorama(false);
    this.panoNight = this.paintPanorama(true);
    const pano = this.pano = new THREE.Mesh(
      new THREE.CylinderGeometry(170, 170, 150, 64, 1, true),
      new THREE.MeshBasicMaterial({ map: this.panoDay, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false })
    );
    pano.renderOrder = -1;
    this.scene.add(pano);
    const ground = this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(170, 64),
      new THREE.MeshBasicMaterial({ color: 0x3d4a45, transparent: true, opacity: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
  }

  paintPanorama(night) {
    return canvasTex(4096, 1024, (g, w, h) => {
      const hz = h * 0.62;
      const sky = g.createLinearGradient(0, 0, 0, hz);
      if (night) { sky.addColorStop(0, '#050a1a'); sky.addColorStop(0.7, '#13204a'); sky.addColorStop(1, '#3a3558'); }
      else { sky.addColorStop(0, '#5f8fc4'); sky.addColorStop(0.65, '#a9c6df'); sky.addColorStop(1, '#f2dcc0'); }
      g.fillStyle = sky; g.fillRect(0, 0, w, hz + 2);
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      if (night) {
        for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.7})`; g.fillRect(rnd() * w, rnd() * hz * 0.8, 1.6, 1.6); }
      } else {
        const sun = g.createRadialGradient(w * 0.2, hz * 0.55, 0, w * 0.2, hz * 0.55, 380);
        sun.addColorStop(0, 'rgba(255,240,210,.95)'); sun.addColorStop(1, 'rgba(255,240,210,0)');
        g.fillStyle = sun; g.fillRect(0, 0, w, hz);
      }
      // Mountain ranges, seamless around the cylinder.
      const ridge = (base, amp, col, f) => {
        g.fillStyle = col; g.beginPath(); g.moveTo(0, hz + 2);
        for (let x = 0; x <= w; x += 8) {
          const t = (x / w) * Math.PI * 2;
          const y = base - amp * (0.55 * Math.sin(t * f[0] + 1.3) + 0.3 * Math.sin(t * f[1] + 0.4) + 0.15 * Math.sin(t * f[2]));
          g.lineTo(x, y);
        }
        g.lineTo(w, hz + 2); g.closePath(); g.fill();
      };
      ridge(hz - 40, 90, night ? '#141a2e' : '#7f98ad', [2, 5, 13]);
      ridge(hz - 10, 70, night ? '#0e1322' : '#5e7c74', [3, 7, 17]);
      // City below the horizon.
      g.fillStyle = night ? '#0b0f1b' : '#8f8a80'; g.fillRect(0, hz, w, h - hz);
      for (let x = 0; x < w;) {
        const bw = 20 + rnd() * 50, bh = 12 + rnd() * 60 * (rnd() < 0.15 ? 2.5 : 1);
        const top = hz + 30 + rnd() * (h - hz - 60) - bh;
        g.fillStyle = night ? `hsl(225, 20%, ${8 + rnd() * 6}%)` : `hsl(35, 12%, ${60 + rnd() * 22}%)`;
        g.fillRect(x, top, bw, bh + 40);
        for (let wy = top + 4; wy < top + bh; wy += 7)
          for (let wx = x + 3; wx < x + bw - 3; wx += 6)
            if (rnd() < (night ? 0.35 : 0.08)) { g.fillStyle = night ? `rgba(255,${190 + rnd() * 50},120,.9)` : 'rgba(80,100,120,.5)'; g.fillRect(wx, wy, 2.5, 3); }
        x += bw + rnd() * 6;
      }
      const haze = g.createLinearGradient(0, hz - 60, 0, hz + 120);
      haze.addColorStop(0, 'rgba(0,0,0,0)'); haze.addColorStop(0.4, night ? 'rgba(40,40,80,.25)' : 'rgba(240,225,205,.45)'); haze.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = haze; g.fillRect(0, hz - 60, w, 180);
    });
  }

  // ───────── building ─────────
  setFloor(towerId, floor, elevation, units) {
    const key = units.map((u) => u.type).join();
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.clearRoot();
      this.buildCore();
      this.units = units.map((u) => this.buildUnit(u));
      this.buildLabels();
    }
    this.units.forEach((u, i) => { u.data = units[i]; });
    this.floor = floor;
    // Horizon drops as you go higher, so the view from 38 looks down on the city.
    const horizonY = -elevation * 0.22;
    this.pano.position.y = horizonY - 75 + 150 * 0.38;
    this.ground.position.y = horizonY - 30;
    this.refreshStatus();
    this.refreshLabels();
  }

  clearRoot() {
    for (const t of this.texToDispose || []) t.dispose();
    this.texToDispose = [];
    this.root.clear();
    this.lampMeshes.length = 0;
    this.labelsEl.innerHTML = '';
    this.selected = null;
  }

  addBox(parent, mat, w, h, d, x, y, z, shadow = true) {
    const m = new THREE.Mesh(BOX, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.castShadow = shadow; m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  texturedPlane(parent, tex, x0, x1, z0, z1, y, tile) {
    const t = tex.clone();
    t.needsUpdate = true;
    t.repeat.set((x1 - x0) / tile, (z1 - z0) / tile);
    this.texToDispose.push(t);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  buildCore() {
    const M = this.M, g = this.root;
    this.addBox(g, M.slab, 46, 0.4, 22, 0, -0.4, 0);
    this.edgeStrip = this.addBox(g, M.edgeGlow, 46.1, 0.05, 22.1, 0, -0.42, 0, false);
    // Corridors and lift lobby.
    this.addBox(g, M.lobby, 44, 0.02, 1.8, 0, 0, 0, false);
    this.addBox(g, M.lobby, 6, 0.02, 20, 0, 0, 0, false);
    // Lift & stair core.
    const core = new THREE.Group();
    this.addBox(core, M.core, 5.2, H, 3.6, 0, 0, -4.2);
    this.addBox(core, M.core, 5.2, H, 3.6, 0, 0, 4.2);
    this.addBox(core, M.coreTop, 5.3, 0.06, 3.7, 0, H, -4.2, false);
    this.addBox(core, M.coreTop, 5.3, 0.06, 3.7, 0, H, 4.2, false);
    for (const z of [-2.38, 2.38]) for (const x of [-1.6, 0, 1.6]) this.addBox(core, M.gold, 1.0, 2.2, 0.04, x, 0, z, false);
    this.addBox(core, M.wall, 0.12, H, 3.0, -2.9, 0, -8.5);
    this.addBox(core, M.wall, 0.12, H, 3.0, 2.9, 0, -8.5);
    this.addBox(core, M.wall, 0.12, H, 3.0, -2.9, 0, 8.5);
    this.addBox(core, M.wall, 0.12, H, 3.0, 2.9, 0, 8.5);
    const f = this.F;
    for (const z of [-8.6, 8.6]) { const p = f.plant(1.2); p.position.set(0, 0, z); core.add(p); }
    g.add(core);
  }

  // A residence: one or two "halves", each a strip with the terrace on its outer side.
  buildUnit(data) {
    const slot = SLOTS[data.slot];
    const group = new THREE.Group();
    const rooms = [];
    const lamps = [];
    const lampStart = this.lampMeshes.length;
    if (slot.ext === 'both') {
      const mid = (slot.z0 + slot.z1) / 2;
      this.buildHalf(group, { ...slot, z1: mid, ext: 'n' }, 2, { kitchen: true, back: 'open' }, rooms,
        ['Living & Dining', 'Chef’s Kitchen', 'Master Suite', 'Bedroom 2', 'North Terrace']);
      this.buildHalf(group, { ...slot, z0: mid, ext: 's' }, 2, { kitchen: false, back: 'open' }, rooms,
        ['Family Lounge', null, 'Guest Suite', 'Bedroom 4', 'South Terrace']);
    } else {
      this.buildHalf(group, slot, data.beds, { kitchen: true, back: 'wall' }, rooms,
        ['Living & Dining', 'Kitchen', 'Master Suite', 'Bedroom 2', 'Terrace', 'Bedroom 3']);
    }
    lamps.push(...this.lampMeshes.slice(lampStart));

    // Status tint (a translucent lid) + invisible hit volume.
    const w = slot.x1 - slot.x0, d = slot.z1 - slot.z0;
    const cx = (slot.x0 + slot.x1) / 2, cz = (slot.z0 + slot.z1) / 2;
    const tintMat = new THREE.MeshBasicMaterial({ color: 0x1aa58f, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide });
    const tint = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.2, d - 0.2), tintMat);
    tint.rotation.x = -Math.PI / 2;
    tint.position.set(cx, H + 0.03, cz);
    tint.renderOrder = 2;
    group.add(tint);
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w - 0.1, H, d - 0.1)),
      new THREE.LineBasicMaterial({ color: 0xf1d39a, transparent: true, opacity: 0 })
    );
    outline.position.set(cx, H / 2, cz);
    group.add(outline);
    const hit = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ visible: false }));
    hit.scale.set(w, H, d); hit.position.set(cx, H / 2, cz);
    group.add(hit);
    // Ceiling, only shown when walking inside.
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.M.ceiling);
    ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, H, cz); ceil.visible = false;
    group.add(ceil);

    this.root.add(group);
    const u = { data, slot, group, rooms, tint, outline, hit, ceil, lamps, center: new THREE.Vector3(cx, H, cz), w, d };
    hit.userData.unit = u;
    return u;
  }

  buildHalf(parent, s, beds, opts, rooms, names) {
    const M = this.M, f = this.F;
    const w = s.x1 - s.x0, d = s.z1 - s.z0;
    const su = s.mirror ? -1 : 1, sv = s.ext === 'n' ? 1 : -1;
    const ox = s.mirror ? s.x1 : s.x0, oz = s.ext === 'n' ? s.z0 : s.z1;
    const X = (u) => ox + su * u, Z = (v) => oz + sv * v;
    const P = (u, y, v) => new THREE.Vector3(X(u), y, Z(v));
    const place = (obj, u, v, dir) => {
      obj.position.set(X(u), 0, Z(v));
      obj.rotation.y = Math.atan2(su * dir[0], sv * dir[1]);
      parent.add(obj);
      return obj;
    };
    const EXT = [0, -1], BACK = [0, 1], PU = [1, 0], MU = [-1, 0];
    const rect = (u0, u1, v0, v1) => [Math.min(X(u0), X(u1)), Math.max(X(u0), X(u1)), Math.min(Z(v0), Z(v1)), Math.max(Z(v0), Z(v1))];
    const box = (mat, u0, u1, v0, v1, y, h, shadow = true) => {
      const [x0, x1, z0, z1] = rect(u0, u1, v0, v1);
      return this.addBox(parent, mat, x1 - x0, h, z1 - z0, (x0 + x1) / 2, y, (z0 + z1) / 2, shadow);
    };
    // Wall along u at fixed v (or along v at fixed u) with door gaps [[centre, width]].
    const segs = (a0, a1, gaps = []) => {
      const out = []; let a = a0;
      for (const [c, gw] of [...gaps].sort((p, q) => p[0] - q[0])) {
        const g0 = Math.max(a0, c - gw / 2), g1 = Math.min(a1, c + gw / 2);
        if (g0 > a) out.push([a, g0]);
        a = Math.max(a, g1);
      }
      if (a < a1) out.push([a, a1]);
      return out;
    };
    const wallU = (v, u0, u1, gaps, mat = M.wall) => segs(u0, u1, gaps).forEach(([a, b]) => {
      box(mat, a, b, v - WALL / 2, v + WALL / 2, 0, H);
      box(M.wallCap, a, b, v - WALL / 2, v + WALL / 2, H, 0.015, false);
    });
    const wallV = (u, v0, v1, gaps, mat = M.wall) => segs(v0, v1, gaps).forEach(([a, b]) => {
      box(mat, u - WALL / 2, u + WALL / 2, a, b, 0, H);
      box(M.wallCap, u - WALL / 2, u + WALL / 2, a, b, H, 0.015, false);
    });
    const glassU = (v, u0, u1, h = H) => {
      box(M.glass, u0, u1, v - 0.02, v + 0.02, 0, h, false);
      for (let u = u0; u <= u1 + 0.01; u += (u1 - u0) / Math.round((u1 - u0) / 1.6)) box(M.mullion, u - 0.03, u + 0.03, v - 0.04, v + 0.04, 0, h, false);
      box(M.mullion, u0, u1, v - 0.05, v + 0.05, h - 0.05, 0.05, false);
    };
    const glassV = (u, v0, v1, h = H) => {
      box(M.glass, u - 0.02, u + 0.02, v0, v1, 0, h, false);
      for (let v = v0; v <= v1 + 0.01; v += (v1 - v0) / Math.max(1, Math.round((v1 - v0) / 1.6))) box(M.mullion, u - 0.04, u + 0.04, v - 0.03, v + 0.03, 0, h, false);
      box(M.mullion, u - 0.05, u + 0.05, v0, v1, h - 0.05, 0.05, false);
    };

    const m = w * 0.3, bw = beds >= 3 ? w * 0.34 : w * 0.26, L = w - m - bw;
    const uL0 = m, uL1 = m + L, uB0 = uL1;
    const vMid = BAL + (d - BAL) * 0.57;
    const vHall = Math.min(vMid + 1.15, d - 1.7);

    // Floors
    { const [x0, x1, z0, z1] = rect(0, w, BAL, d); this.texturedPlane(parent, M.oak, x0, x1, z0, z1, 0.012, 3.2); }
    { const [x0, x1, z0, z1] = rect(0, w, 0, BAL); this.texturedPlane(parent, M.deck, x0, x1, z0, z1, 0.012, 2); }
    box(M.tile, 0, m * 0.5, vMid, d, 0.014, 0.004, false);
    box(M.tile, uB0, uB0 + bw * 0.6, vHall, d, 0.014, 0.004, false);

    // Envelope
    glassU(BAL, 0, w);
    box(M.glass, 0, w, 0.04, 0.08, 0, 1.05, false);
    box(M.gold, 0, w, 0.03, 0.09, 1.05, 0.04, false);
    box(M.glass, 0.02, 0.06, 0, BAL, 0, 1.05, false);
    glassV(0.06, BAL, d);
    wallV(w - 0.06, 0.0, d);
    if (opts.back === 'wall') wallU(d - 0.06, 0, w, [[uL0 + 0.9, 1.0]]);
    else wallU(d - 0.06, 0, w, [[(uL0 + uL1) / 2, L * 0.8]]);

    // Master suite
    wallV(m, BAL, d, [[vMid - 0.75, 0.9]]);
    wallU(vMid, 0, m, [[m * 0.75, 0.85]]);
    wallV(m * 0.5, vMid, d, [[vMid + 0.55, 0.8]]);
    // Bedroom wing
    wallV(uB0, BAL, d, [[(vMid + vHall) / 2, 0.9]]);
    wallU(vMid, uB0, w, beds >= 3 ? [[uB0 + bw * 0.25, 0.8], [uB0 + bw * 0.75, 0.8]] : [[uB0 + bw * 0.5, 0.85]]);
    if (beds >= 3) wallV(uB0 + bw / 2, BAL, vMid);
    wallU(vHall, uB0, w, [[uB0 + bw * 0.3, 0.8]]);
    wallV(uB0 + bw * 0.6, vHall, d);

    // ── Furniture ──
    // Master
    place(f.bed(1.8), m * 0.5, vMid - 1.15, EXT);
    place(f.armchair(), m * 0.22, BAL + 0.75, PU);
    place(f.floorLamp(), m * 0.1, BAL + 0.3, EXT);
    place(f.wardrobe(Math.max(1.2, d - vMid - 0.5)), m - 0.36, (vMid + d) / 2, MU);
    place(f.tub(), m * 0.25, d - 0.55, EXT);
    place(f.vanity(), 0.36, vMid + 1.05, PU);
    // Living
    place(f.tv(), uL0 + 0.3, BAL + 1.9, PU);
    const rug = new THREE.Group(); f.box(rug, M.rug, 2.6, 0.012, 3.2); place(rug, uL0 + 2.5, BAL + 1.9, PU);
    place(f.coffee(), uL0 + 2.4, BAL + 1.9, PU);
    place(f.sofa(2.7), uL0 + 3.75, BAL + 1.9, MU);
    place(f.armchair(), uL0 + 2.4, BAL + 0.55, BACK);
    place(f.plant(1.1), uL1 - 0.45, BAL + 0.45, EXT);
    if (opts.kitchen) {
      place(f.dining(1.9, 6), uL0 + 1.9, d - 2.45, EXT);
      const kLen = Math.max(2.4, L - 3.0);
      place(f.kitchen(kLen), uL1 - 0.25 - kLen / 2, d - 0.45, EXT);
      place(f.island(1.8), uL1 - 0.25 - kLen / 2, d - 2.05, EXT);
    } else {
      place(f.piano(), uL0 + 1.6, d - 2.2, EXT);
      place(f.sofa(2.2), uL0 + L - 1.5, d - 1.6, EXT);
      place(f.dining(2.6, 8), uL0 + L * 0.6, BAL + 4.4, EXT);
    }
    // Bedrooms
    if (beds >= 3) {
      place(f.bed(1.4), uB0 + bw * 0.25, vMid - 1.15, EXT);
      place(f.bed(1.4), uB0 + bw * 0.75, vMid - 1.15, EXT);
    } else {
      place(f.bed(1.6), uB0 + bw * 0.45, vMid - 1.15, EXT);
      place(f.wardrobe(1.8), w - 0.45, BAL + 1.4, MU);
    }
    place(f.shower(), uB0 + 0.6, d - 0.6, BACK);
    place(f.vanity(), uB0 + bw * 0.38, vHall + 0.4, BACK);
    place(f.washer(), uB0 + bw * 0.8, d - 0.45, EXT);
    // Terrace
    place(f.lounger(), uL0 + L * 0.4, BAL * 0.5, PU);
    place(f.lounger(), uL0 + L * 0.4 + 0.9, BAL * 0.5, PU);
    place(f.plant(0.9), 0.4, BAL * 0.4, EXT);
    place(f.plant(0.9), uL1 + 0.6, BAL * 0.4, EXT);
    place(f.lounger(), m * 0.5, BAL * 0.5, PU);

    // Rooms (for labels and walk-through cameras)
    const R = (name, cu, cv, eye, look) => name && rooms.push({ name, at: P(cu, 1.3, cv), eye: P(eye[0], 1.6, eye[1]), look: P(look[0], look[2] ?? 1.2, look[1]) });
    R(names[0], uL0 + L * 0.45, BAL + 2.0, [uL0 + L * 0.82, BAL + 3.8], [uL0 + L * 0.15, BAL - 0.6]);
    if (opts.kitchen) R(names[1], uL1 - 1.5, d - 1.4, [uL0 + L * 0.35, BAL + 2.4], [uL1 - 1.6, d - 0.6, 1.0]);
    R(names[2], m * 0.5, BAL + 1.8, [m * 0.85, vMid - 0.35], [m * 0.25, BAL - 0.8]);
    R(names[3], beds >= 3 ? uB0 + bw * 0.25 : uB0 + bw * 0.45, BAL + 1.4, [uB0 + bw * 0.25 + 0.4, vMid - 0.3], [uB0 + bw * 0.2, BAL - 0.8]);
    if (beds >= 3 && names[5]) R(names[5], uB0 + bw * 0.75, BAL + 1.4, [uB0 + bw * 0.75 + 0.4, vMid - 0.3], [uB0 + bw * 0.7, BAL - 0.8]);
    R(names[4], uL0 + L * 0.5, BAL * 0.5, [uL0 + L * 0.5, BAL + 0.5], [uL0 + L * 0.45, -60, -2]);
  }

  // ───────── labels ─────────
  buildLabels() {
    this.labelsEl.innerHTML = '';
    for (const u of this.units) {
      const el = document.createElement('div');
      el.className = 'tag unit';
      el.innerHTML = '<div class="chip"><i></i><div><b></b><small></small></div></div><div class="stem"></div>';
      el.addEventListener('click', (e) => { e.stopPropagation(); this.onSelect(u.data.id); });
      this.labelsEl.appendChild(el);
      u.label = el;
      u.roomEls = u.rooms.map((r, i) => {
        const re = document.createElement('div');
        re.className = 'tag room hidden';
        re.innerHTML = `<div class="chip">${r.name}</div><div class="stem"></div>`;
        re.addEventListener('click', (e) => { e.stopPropagation(); this.onRoom(u.data.id, i); });
        this.labelsEl.appendChild(re);
        return re;
      });
    }
  }

  refreshLabels() {
    for (const u of this.units) {
      const d = u.data;
      const hide = this.mode === 'walk' || (this.mode === 'unit');
      u.label.className = `tag unit ${d.status}${this.selected === u ? ' sel' : ''}${hide ? ' hidden' : ''}`;
      u.label.querySelector('i').textContent = d.code;
      u.label.querySelector('b').textContent = d.label;
      u.label.querySelector('small').textContent = `${d.beds} Bed · ${d.area} m²`;
    }
  }

  refreshStatus() {
    for (const u of this.units) {
      const sel = this.selected === u;
      u.tint.material.color.setHex(STATUS_COLOR[u.data.status]);
      const base = u.data.status === 'sold' ? 0.42 : 0.17;
      u.tint.visible = this.mode === 'overview' || this.mode === 'unit';
      u.tint.material.opacity = sel ? 0 : this.statusOn ? base : 0;
      u.outline.material.opacity = sel ? 0.9 : 0;
    }
  }

  setStatusVisible(on) { this.statusOn = on; this.refreshStatus(); }

  setNight(on) {
    this.night = on;
    this.hemi.intensity = on ? 0.38 : 0.9;
    this.hemi.color.setHex(on ? 0x6f7fb8 : 0xe6eeff);
    this.sun.intensity = on ? 0.25 : 2.4;
    this.sun.color.setHex(on ? 0x8fa6ff : 0xffe3c2);
    this.fill.intensity = on ? 0.12 : 0.5;
    this.M.lamp.emissiveIntensity = on ? 2.4 : 0;
    this.M.edgeGlow.opacity = on ? 0.9 : 0;
    this.renderer.toneMappingExposure = on ? 1.25 : 1.05;
    this.pano.material.map = on ? this.panoNight : this.panoDay;
    this.ground.material.color.setHex(on ? 0x0a0e18 : 0x77736a);
    this.placePointLights();
  }

  placePointLights() {
    const spots = [];
    const pick = this.selected ? [this.selected, ...this.units.filter((u) => u !== this.selected)] : this.units;
    for (const u of pick) for (const r of u.rooms) spots.push(r.at);
    this.points.forEach((p, i) => {
      const s = spots[i];
      p.intensity = this.night && s ? 9 : 0;
      if (s) p.position.set(s.x, 2.3, s.z);
    });
  }

  // ───────── camera choreography ─────────
  overviewPose() {
    const a = this.camera.aspect;
    const k = Math.max(1, 1.5 / a) * (this.sideInset ? 1.08 : 1);
    return { pos: new THREE.Vector3(-5 * k, 40 * k, 41 * k), target: new THREE.Vector3(0, -1, 1) };
  }

  intro() {
    this.setMode('overview');
    const o = this.overviewPose();
    this.camera.position.set(0, 3.5, 95);
    this.controls.target.set(0, 1.5, 0);
    this.tweenTo(o.pos, o.target, 2600);
  }

  overview() {
    this.selected = null;
    this.setMode('overview');
    const o = this.overviewPose();
    this.tweenTo(o.pos, o.target, 1400);
    this.refreshStatus(); this.refreshLabels();
  }

  focusUnit(id) {
    const u = this.units.find((x) => x.data.id === id);
    if (!u) return;
    this.selected = u;
    this.setMode('unit');
    const c = u.center.clone().setY(0);
    const away = u.slot.ext === 'both' ? new THREE.Vector3(Math.sign(c.x) * -0.4, 0, 1).normalize()
      : new THREE.Vector3(Math.sign(c.x) * -0.35, 0, u.slot.ext === 'n' ? 1 : -1).normalize();
    const dist = (u.slot.ext === 'both' ? 34 : 25) * Math.max(1, 1.3 / this.camera.aspect);
    const pos = c.clone().addScaledVector(away, dist * 0.62).setY(dist * 0.95);
    this.tweenTo(pos, c, 1300);
    this.refreshStatus(); this.refreshLabels(); this.placePointLights();
  }

  walk(id, roomIdx = 0) {
    const u = this.units.find((x) => x.data.id === id);
    if (!u) return;
    this.selected = u;
    this.roomIdx = roomIdx;
    const r = u.rooms[roomIdx];
    const wasWalking = this.mode === 'walk';
    this.setMode('walk');
    const look = r.look.clone();
    const dir = look.clone().sub(r.eye).normalize();
    const target = r.eye.clone().addScaledVector(dir, 0.6);
    if (!wasWalking) {
      // Drop in from above the room, then settle at eye height.
      this.tweenTo(r.eye.clone().add(new THREE.Vector3(0, 9, 0)).addScaledVector(dir, -4), target, 900, () => this.tweenTo(r.eye, target, 1100));
    } else {
      this.tweenTo(r.eye, target, 1200);
    }
    this.placePointLights();
  }

  setMode(mode) {
    this.mode = mode;
    const c = this.controls;
    const walking = mode === 'walk';
    if (walking) {
      Object.assign(c, { minDistance: 0.6, maxDistance: 0.6, enableZoom: false, rotateSpeed: -0.35, minPolarAngle: 1.0, maxPolarAngle: 2.0 });
    } else {
      Object.assign(c, { minDistance: 8, maxDistance: 95, enableZoom: true, rotateSpeed: 0.6, minPolarAngle: 0.15, maxPolarAngle: 1.32 });
    }
    for (const u of this.units) {
      u.ceil.visible = walking && u === this.selected;
    }
    this.ghost.visible = !walking;
    this.fadePano = walking ? 1 : 0;
    this.refreshStatus();
    if (this.units.length) this.refreshLabels();
  }

  tweenTo(pos, target, ms, done) {
    this.tween = {
      p0: this.camera.position.clone(), p1: pos.clone(),
      t0: this.controls.target.clone(), t1: target.clone(),
      start: performance.now(), ms, done,
    };
    this.controls.enabled = false;
  }

  // ───────── input ─────────
  bindPointer() {
    let down = null;
    this.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; this.onInteract?.(); });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved < 8 && performance.now() - down.t < 500 && this.mode !== 'walk') this.pick(e);
      down = null;
    });
  }

  pick(e) {
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    const hits = this.raycaster.intersectObjects(this.units.map((u) => u.hit), false);
    if (hits.length) this.onSelect(hits[0].object.userData.unit.data.id);
  }

  setSideInset(px) {
    this.sideInset = px;
    this.applyViewOffset();
  }

  applyViewOffset() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.sideInset && w > h) this.camera.setViewOffset(w, h, this.sideInset / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w > h ? 40 : 55;
    this.applyViewOffset();
  }

  start() { if (!this.running) { this.running = true; this.clock.getDelta(); requestAnimationFrame(this.loop); } }
  stop() { this.running = false; }

  loop() {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const tw = this.tween;
    if (tw) {
      const k = Math.min(1, (performance.now() - tw.start) / tw.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(tw.p0, tw.p1, e);
      this.controls.target.lerpVectors(tw.t0, tw.t1, e);
      this.camera.lookAt(this.controls.target);
      if (k >= 1) { this.tween = null; this.controls.enabled = true; tw.done?.(); }
    } else {
      this.controls.update();
    }
    const pm = this.pano.material, gm = this.ground.material;
    pm.opacity += ((this.fadePano || 0) - pm.opacity) * Math.min(1, dt * 3);
    gm.opacity = pm.opacity;
    this.pano.visible = this.ground.visible = pm.opacity > 0.01;
    // Breathing outline on the selected residence.
    if (this.selected && this.mode === 'unit') this.selected.outline.material.opacity = 0.55 + 0.35 * Math.sin(performance.now() / 380);
    this.renderer.render(this.scene, this.camera);
    this.positionLabels();
  }

  positionLabels() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = new THREE.Vector3();
    const put = (el, p, lift = 0) => {
      v.copy(p).project(this.camera);
      if (v.z > 1 || v.z < -1) { el.style.visibility = 'hidden'; return; }
      el.style.visibility = '';
      el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h - lift}px) translate(-50%, -100%)`;
    };
    for (const u of this.units) {
      if (!u.label.classList.contains('hidden')) put(u.label, u.center);
      u.roomEls.forEach((el, i) => {
        const show = u === this.selected && (this.mode === 'unit' || (this.mode === 'walk' && i !== this.roomIdx));
        el.classList.toggle('hidden', !show);
        el.classList.toggle('here', this.mode === 'walk' && i === this.roomIdx);
        if (show) put(el, u.rooms[i].at);
      });
    }
  }
}
