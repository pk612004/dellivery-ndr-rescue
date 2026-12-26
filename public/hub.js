// The parcel hub: every box is one real conversation. Waiting for a reply = riding the belt; an outcome sends the box to its bay.
import * as T from '/vendor/three.js';
import { el } from '/ui.js';

const INK = 0x16202e, INK2 = 0x2a3a52, TAPE = 0xffc62e, GLYPH = { en: 'A', hinglish: 'Hi', hi: 'अ', ta: 'த' };
export const BAYS = {
  belt: { name: 'Waiting for a reply', at: [-6.5, 0] }, ops: { name: 'Ops desk', at: [4, -4.1], color: 0xe8842a },
  rescued: { name: 'Rescued', at: [11.4, -4.1], color: 0x1f9d63 }, back: { name: 'Going back', at: [4, 3.7], color: 0xd2454b }, closed: { name: 'Closed', at: [11.4, 3.7], color: 0x7d8b9f },
};
const HALF = 4, RAD = 2.9, LOOP = 4 * HALF + 2 * Math.PI * RAD, TOP = 0.95, SHOWN = 30; // 30 boxes fit on the belt and in each bay
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

function beltPoint(s) { // clockwise round a racetrack
  s = ((s % LOOP) + LOOP) % LOOP; const [cx, cz] = BAYS.belt.at, arc = Math.PI * RAD;
  if (s < 2 * HALF) return [cx - HALF + s, cz - RAD, 0];
  s -= 2 * HALF; if (s < arc) { const a = s / RAD; return [cx + HALF + Math.sin(a) * RAD, cz - Math.cos(a) * RAD, -a]; }
  s -= arc; if (s < 2 * HALF) return [cx + HALF - s, cz + RAD, -Math.PI];
  const a = (s - 2 * HALF) / RAD; return [cx - HALF - Math.sin(a) * RAD, cz + Math.cos(a) * RAD, -Math.PI - a];
}
function bayPoint(bay, i) { // 5 x 3 on the floor of the bay, then a second layer
  const [x, z] = BAYS[bay].at, layer = Math.floor(i / 15), k = i % 15;
  return [x - 2.1 + (k % 5) * 1.05, 0.75 + layer * 0.86, z - 0.95 + Math.floor(k / 5) * 1.05];
}

function label(text) { // cardboard with yellow tape and the letter of the customer's script
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#d79a5b'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#c98847'; for (let i = 0; i < 128; i += 8) g.fillRect(0, i, 128, 1);
  g.fillStyle = '#ffc62e'; g.fillRect(52, 0, 24, 128);
  g.fillStyle = '#fff'; g.fillRect(28, 34, 72, 60); g.fillStyle = '#16202e'; g.font = '700 46px Mukta, "Mukta Malar", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 68);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

// The street is a rounded rectangle; clockwise seen from above, starting on the far side.
const ROAD = { x0: -15.4, x1: 18, z0: -8.7, z1: 8.3, r: 3.3 }; ROAD.w = ROAD.x1 - ROAD.x0 - 2 * ROAD.r; ROAD.d = ROAD.z1 - ROAD.z0 - 2 * ROAD.r; ROAD.arc = (Math.PI / 2) * ROAD.r; ROAD.len = 2 * (ROAD.w + ROAD.d) + 4 * ROAD.arc;
const roadAt = (x) => ROAD.w + 2 * ROAD.arc + ROAD.d + (ROAD.x1 - ROAD.r - x); // distance to a point on the near side
function roadPoint(s) {
  s = ((s % ROAD.len) + ROAD.len) % ROAD.len; const { x0, x1, z0, z1, r, w, d, arc } = ROAD, q = Math.PI / 2;
  const bend = (cx, cz, from, u) => { const a = from + u / r; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r, -a]; };
  if (s < w) return [x0 + r + s, z0, q]; s -= w; if (s < arc) return bend(x1 - r, z0 + r, -q, s); s -= arc;
  if (s < d) return [x1, z0 + r + s, 0]; s -= d; if (s < arc) return bend(x1 - r, z1 - r, 0, s); s -= arc;
  if (s < w) return [x1 - r - s, z1, -q]; s -= w; if (s < arc) return bend(x0 + r, z1 - r, q, s); s -= arc;
  if (s < d) return [x0, z1 - r - s, Math.PI]; s -= d; return bend(x0 + r, z0 + r, Math.PI, s);
}

export function createHub(host, { onParcel, onBay }) {
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch { return null; } // no WebGL: the console works without it
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(26, 1, 1, 200);
  scene.add(new T.HemisphereLight(0xffffff, 0xffe2a0, 1.9));
  const sun = new T.DirectionalLight(0xffffff, 2.6); sun.position.set(-9, 20, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 16, bottom: -16, far: 60 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; scene.add(sun);
  const floor = new T.Mesh(new T.PlaneGeometry(200, 200), new T.ShadowMaterial({ opacity: 0.2 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  const mat = (color, more) => new T.MeshStandardMaterial({ color, roughness: 0.75, ...more });
  const ink = mat(INK), ink2 = mat(INK2), white = mat(0xffffff), glass = mat(0x9cc3e8, { roughness: 0.2 }), kraft = mat(0xd79a5b);
  const block = (w, h, d, x, y, z, m, parent = scene, r = 0.12) => { const b = new T.Mesh(new T.RoundedBoxGeometry(w, h, d, 3, Math.min(r, h / 2.1, w / 2.1, d / 2.1)), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b); return b; };

  // Belt
  const ring = (inner, outer, depth, m, y) => {
    const s = new T.Shape(), oval = (p, r) => { p.moveTo(-HALF, -r); p.lineTo(HALF, -r); p.absarc(HALF, 0, r, -Math.PI / 2, Math.PI / 2, false); p.lineTo(-HALF, r); p.absarc(-HALF, 0, r, Math.PI / 2, Math.PI * 1.5, false); };
    oval(s, outer); if (inner) { const o = new T.Shape(); oval(o, inner); s.holes.push(o); }
    const mesh = new T.Mesh(new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 40 }), m); mesh.rotation.x = -Math.PI / 2; mesh.position.set(BAYS.belt.at[0], y, BAYS.belt.at[1]); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
  };
  ring(RAD - 0.85, RAD + 0.85, 0.42, ink, 0); ring(RAD + 0.72, RAD + 0.9, 0.2, white, 0.36); ring(RAD - 0.9, RAD - 0.72, 0.2, white, 0.36);
  const slats = Array.from({ length: 46 }, () => block(0.07, 0.04, 1.34, 0, 0.44, 0, ink2, scene, 0.01));
  slats.forEach((s) => { s.castShadow = false; });
  // Bays
  for (const [k, b] of Object.entries(BAYS)) if (b.color) {
    const [x, z] = b.at; block(6, 0.3, 3.9, x, 0.15, z, ink); block(6, 0.12, 0.34, x, 0.33, z + 1.72, mat(b.color), scene, 0.05);
    b.tag = new T.Vector3(x, k === 'rescued' || k === 'ops' ? 3 : 2.7, z - 1.4);
  }
  for (const b of Object.values(BAYS)) if (b.color) for (let i = 0; i < 15; i++) { const m = block(0.86, 0.03, 0.86, b.at[0] - 2.1 + (i % 5) * 1.05, 0.31, b.at[1] - 0.95 + Math.floor(i / 5) * 1.05, ink2, scene, 0.01); m.castShadow = false; } // places waiting to be filled

  // The street round the hub: a green van leaves from Rescued, a red truck from Going back. Scenery, not data.
  const street = new T.Shape(), round = (p, d) => { const [l, r, t, b, c] = [ROAD.x0 - d, ROAD.x1 + d, -ROAD.z1 - d, -ROAD.z0 + d, ROAD.r + d]; p.moveTo(l + c, t); p.lineTo(r - c, t); p.absarc(r - c, t + c, c, -Math.PI / 2, 0, false); p.lineTo(r, b - c); p.absarc(r - c, b - c, c, 0, Math.PI / 2, false); p.lineTo(l + c, b); p.absarc(l + c, b - c, c, Math.PI / 2, Math.PI, false); p.lineTo(l, t + c); p.absarc(l + c, t + c, c, Math.PI, Math.PI * 1.5, false); };
  round(street, 1.45); { const hole = new T.Shape(); round(hole, -1.45); street.holes.push(hole); }
  const tar = new T.Mesh(new T.ExtrudeGeometry(street, { depth: 0.06, bevelEnabled: false, curveSegments: 24 }), ink2); tar.rotation.x = -Math.PI / 2; tar.receiveShadow = true; scene.add(tar);
  for (let i = 0; i < 44; i++) { const [x, z, a] = roadPoint((i * ROAD.len) / 44); const d = block(0.14, 0.03, 0.95, x, 0.075, z, white, scene, 0.01); d.rotation.y = a; d.castShadow = false; }
  const tyre = new T.CylinderGeometry(0.44, 0.44, 0.3, 20);
  const truck = (color, home) => {
    const g = new T.Group(); g.scale.setScalar(0.9); scene.add(g);
    block(2.1, 2.1, 3.1, 0, 1.45, -0.6, mat(color), g); block(2.1, 1.35, 1.3, 0, 1.08, 1.6, white, g, 0.25); block(1.8, 0.6, 0.12, 0, 1.4, 2.22, glass, g, 0.04); block(2.14, 0.34, 2.6, 0, 1.6, -0.6, mat(TAPE), g, 0.03);
    for (const x of [-0.65, 0.65]) block(0.34, 0.2, 0.1, x, 0.78, 2.24, mat(0xffe9a8, { emissive: 0xffd35a, emissiveIntensity: 0.7 }), g, 0.04);
    for (const [x, z] of [[-1, -1.4], [1, -1.4], [-1, 1.5], [1, 1.5]]) { const w = new T.Mesh(tyre, ink); w.rotation.z = Math.PI / 2; w.position.set(x, 0.44, z); w.castShadow = true; g.add(w); }
    return { g, home };
  };
  const dockA = 11.4 - ROAD.x0 - ROAD.r, dockB = roadAt(4), trucks = [truck(0x1f9d63, 0), truck(0xd2454b, 1)];
  function drive(now) { // both trucks swap docks at the same time, so they never share a stretch of road
    const T0 = 15000, t = calm ? 0 : now % (T0 * 2), leg = Math.floor(t / T0), k = Math.min(1, Math.max(0, (t % T0) - 4000) / (T0 - 4000)), e = k * k * (3 - 2 * k), ab = dockB - dockA, ba = ROAD.len - ab;
    for (const { g, home } of trucks) { const out = (home + leg) % 2 === 0, [x, z, a] = roadPoint(out ? dockA + ab * e : dockB + ba * e); g.position.set(x, k > 0 && k < 1 ? Math.sin(now / 45) * 0.02 + 0.06 : 0.06, z); g.rotation.y = a; }
  }
  // Customers' homes and trees behind the street
  const roof = mat(0x16202e), leaf = mat(0x2f9e62), leaf2 = mat(0x1f8450), trunk = mat(0x8a5527), lit = mat(0xffe9a8, { emissive: 0xffd35a, emissiveIntensity: 0.35 });
  const home = (x, z, w, h, color) => {
    const g = new T.Group(); g.position.set(x, 0, z); scene.add(g); block(w, h, 2.2, 0, h / 2, 0, mat(color), g, 0.08);
    if (h < 2.6) { const r = new T.Mesh(new T.ConeGeometry(w * 0.82, 1.25, 4), roof); r.rotation.y = Math.PI / 4; r.scale.z = 2.7 / w; r.position.y = h + 0.6; r.castShadow = true; g.add(r); } else block(w + 0.2, 0.22, 2.4, 0, h + 0.1, 0, roof, g, 0.05);
    block(0.6, 1.05, 0.1, 0, 0.55, 1.1, ink, g, 0.04); for (let y = 1.75; y < h - 0.2; y += 1.05) for (const k of [-0.28, 0.28]) block(w * 0.24, 0.55, 0.1, w * k, y, 1.1, lit, g, 0.03);
  };
  const tree = (x, z, s = 1) => { const g = new T.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); scene.add(g); const t = new T.Mesh(new T.CylinderGeometry(0.13, 0.17, 0.9, 10), trunk); t.position.y = 0.45; const a = new T.Mesh(new T.SphereGeometry(0.78, 18, 14), leaf), b = new T.Mesh(new T.SphereGeometry(0.52, 18, 14), leaf2); a.position.y = 1.45; b.position.set(0.32, 2.05, 0.1); for (const m of [t, a, b]) { m.castShadow = true; g.add(m); } };
  [[-12.6, 2.7, 2.3, 0xffffff], [-8.6, 2.4, 3.9, 0xef7d5a], [-4.8, 2.8, 2.2, 0x6fa8ff], [-0.2, 2.5, 3.2, 0xffffff], [4.2, 2.8, 2.3, 0xef7d5a], [8.2, 2.3, 4.2, 0x6fa8ff], [15.2, 2.8, 2.3, 0xffffff]].forEach(([x, w, h, c]) => home(x, -12.4, w, h, c));
  [[-15.2, -12, 1.1], [-10.6, -12.6], [-6.7, -11.8, 0.85], [-2.5, -12.4, 1.1], [2, -12.2, 0.9], [6.3, -12.5], [10.6, -12, 0.9], [12.6, -12.5, 1.15], [17.6, -11.6, 0.9], [-12.9, -5.4, 0.9], [-12.4, 5.5, 1], [15.9, -0.4, 0.8], [15.9, 5.4, 0.95]].forEach((a) => tree(...a));
  // Two robot carts carry a parcel from the belt to its bay
  const carts = [-1.1, 0.7].map((z, i) => {
    const g = new T.Group(); g.position.set(2.5 + i * 0.2, 0, z); scene.add(g); block(1.25, 0.34, 1.35, 0, 0.42, 0, mat(0x2b5cc4), g); block(1.05, 0.08, 1.1, 0, 0.62, -0.05, ink, g, 0.03); block(0.95, 0.5, 0.2, 0, 0.85, 0.62, white, g, 0.08);
    for (const x of [-0.2, 0.2]) { const e = new T.Mesh(new T.SphereGeometry(0.09, 12, 10), ink); e.position.set(x, 0.9, 0.73); g.add(e); }
    for (const [x, zz] of [[-0.55, -0.42], [0.55, -0.42], [-0.55, 0.42], [0.55, 0.42]]) { const w = new T.Mesh(tyre, ink); w.scale.set(0.5, 0.55, 0.5); w.rotation.z = Math.PI / 2; w.position.set(x, 0.22, zz); g.add(w); }
    return { g, z, base: 2.5 + i * 0.2, busy: false };
  });
  const roll = (c, x, step) => { const d = x - c.g.position.x; if (Math.abs(d) <= step) { c.g.position.x = x; return true; } c.g.position.x += Math.sign(d) * step; c.g.rotation.y = d > 0 ? Math.PI / 2 : -Math.PI / 2; return false; };
  const hop = (o, a, b, t, up) => { const e = t * t * (3 - 2 * t); o.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e + Math.sin(Math.PI * t) * up, a.z + (b.z - a.z) * e); };
  const bits = []; const bitGeo = new T.BoxGeometry(0.2, 0.05, 0.3), paint = [0xffffff, 0x1f9d63, 0xe8842a, 0x2b5cc4, 0xd2454b].map((c) => mat(c));
  function cheer(at) { if (calm) return; for (let i = 0; i < 46; i++) { const m = new T.Mesh(bitGeo, paint[i % 5]); m.position.copy(at); scene.add(m); const a = i * 2.4, r = 1.5 + (i % 7) * 0.5; bits.push({ m, v: new T.Vector3(Math.cos(a) * r, 7 + (i % 5) * 1.1, Math.sin(a) * r), life: 1.9 }); } }
  // Two people at the ops desk
  for (const [x, c] of [[-0.1, 0xe8842a], [0.75, 0x2b5cc4]]) { const p = new T.Group(); p.position.set(x, 0, -4.4 + x); scene.add(p); const body = new T.Mesh(new T.ConeGeometry(0.36, 1.25, 24), mat(c)); body.position.y = 0.62; const head = new T.Mesh(new T.SphereGeometry(0.27, 24, 16), kraft); head.position.y = 1.34; body.castShadow = head.castShadow = true; p.add(body, head); }

  const boxGeo = new T.RoundedBoxGeometry(0.84, 0.8, 0.84, 2, 0.05), skins = {};
  const skin = (lang) => (skins[lang] ??= mat(0xffffff, { map: label(GLYPH[lang] ?? 'A') }));
  const who = el('div', { class: 'who', hidden: true, 'aria-hidden': 'true' }); // name tag that follows the open chat's parcel

  // Real HTML labels, so bays are buttons for keyboard and screen readers too
  const tags = Object.fromEntries(Object.entries(BAYS).map(([k, b]) => { const n = el('b', {}, '0'); const t = el('button', { class: `bay ${k}`, onclick: () => onBay(k) }, n, el('span', {}, b.name)); t.n = n; host.append(t); return [k, t]; }));
  BAYS.belt.tag = new T.Vector3(-6.5, 0.4, 0);
  const tip = el('div', { class: 'tip', hidden: true }); host.prepend(renderer.domElement); host.append(tip, who);

  const parcels = new Map(); let picked = null, hovered = null, near = false, spin = 0, sway = 0, swayTo = 0, W = 1, H = 1;
  function set({ parcels: list, counts }) {
    const seat = {}, seen = new Set(), first = !parcels.size; let drop = 0;
    for (const c of list) {
      const i = (seat[c.bay] = (seat[c.bay] ?? -1) + 1); if (i >= SHOWN) continue;
      seen.add(c.id); let p = parcels.get(c.id);
      if (!p) {
        const m = new T.Mesh(boxGeo, skin(c.lang)); m.castShadow = m.receiveShadow = true; m.userData.id = c.id; m.rotation.y = 0; scene.add(m);
        p = { m, bay: c.bay, fly: null, wait: calm ? 0 : first ? drop++ * 0.025 : 0, tilt: ((hash(c.id) % 100) / 100 - 0.5) * 0.24, fresh: true }; parcels.set(c.id, p);
      } else if (p.bay !== c.bay && !p.ride) { p.was = p.bay; p.bay = c.bay; if (!calm) { const cart = carts.find((x) => !x.busy); const from = p.m.position.clone(); if (cart) { cart.busy = true; p.ride = { cart, step: 0, t: 0, from, x: p.was === 'belt' ? 2.5 : BAYS[p.was].at[0] }; } else p.fly = { t: 0, from }; } }
      p.seat = i; p.info = c;
    }
    for (const [id, p] of parcels) if (!seen.has(id)) { if (p.ride) p.ride.cart.busy = false; scene.remove(p.m); parcels.delete(id); }
    const riding = Math.min(SHOWN, (seat.belt ?? -1) + 1); for (const p of parcels.values()) p.gap = LOOP / Math.max(riding, 12);
    for (const [k, t] of Object.entries(tags)) { const n = (counts[k] ?? 0).toLocaleString('en-IN'); if (t.n.textContent !== n && !first && !calm) t.animate([{ scale: 1 }, { scale: 1.3 }, { scale: 1 }], 500); t.n.textContent = n; }
  }
  const goal = (p) => { if (p.bay !== 'belt') return [...bayPoint(p.bay, p.seat), p.tilt]; const [x, z, a] = beltPoint(p.seat * p.gap + spin); return [x, TOP - 0.08, z, a]; };

  const look = new T.Vector3(1.3, 0, -1.5), eye = new T.Vector3(), wantLook = new T.Vector3(), dir = new T.Vector3(), v = new T.Vector3(); let dist = calm ? 40 : 75;
  function aim(dt) {
    const p = near && parcels.get(picked), a = W / H, half = Math.tan((camera.fov * Math.PI) / 360); let want;
    if (near) { wantLook.set(p ? p.m.position.x * 0.6 : 1.8, 0.4, -0.5); want = 11 / (2 * half); } // desk view: follow the open chat's parcel
    else { wantLook.set(1.9, 0.4, -1.5); want = Math.max(42 / (2 * half * a), 20.5 / (2 * half)); }
    const k = calm ? 1 : 1 - Math.exp(-dt * 3.2); look.lerp(wantLook, k); dist += (want - dist) * k; sway += (swayTo - sway) * k;
    dir.set(Math.sin(-0.16 + sway), near ? 0.62 : 0.95, Math.cos(-0.16 + sway)).normalize(); camera.position.copy(eye.copy(look).addScaledVector(dir, dist)); camera.lookAt(look);
  }
  function place() {
    for (const [k, t] of Object.entries(tags)) { v.copy(BAYS[k].tag).project(camera); t.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) * W) / 2}px,${((1 - v.y) * H) / 2}px)`; }
    const p = parcels.get(picked); who.hidden = !p?.info.customer; if (!who.hidden) { const t = p.info.customer.split(' ')[0]; if (who.textContent !== t) who.textContent = t; v.copy(p.m.position); v.y += 0.75; v.project(camera); who.style.transform = `translate(-50%,-100%) translate(${((v.x + 1) * W) / 2}px,${((1 - v.y) * H) / 2}px)`; }
  }
  let last = performance.now(), visible = true;
  function frame(now) {
    requestAnimationFrame(frame); if (document.hidden || !visible) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; if (!calm) spin += dt * 0.75;
    slats.forEach((s, i) => { const [x, z, a] = beltPoint((i * LOOP) / slats.length + spin); s.position.x = x; s.position.z = z; s.rotation.y = a; });
    const k = calm ? 1 : 1 - Math.exp(-dt * 9);
    for (const p of parcels.values()) {
      const [x, y, z, a] = goal(p), o = p.m.position;
      if (p.fresh) { p.fresh = false; o.set(x, calm ? y : y + 14 + p.wait * 30, z); p.m.rotation.y = a; }
      if (p.ride) { // wait for the cart, hop on, drive down the aisle, hop into the bay
        const r = p.ride, c = r.cart, top = v.set(c.g.position.x, 1.08, c.z); p.m.rotation.set(0, c.g.rotation.y, 0);
        if (r.step === 0) { if (roll(c, r.x, dt * 11)) r.step = 1; } else if (r.step === 1) { r.t = Math.min(1, r.t + dt / 0.6); hop(o, r.from, top, r.t, 2.2); if (r.t === 1) r.step = 2; }
        else if (r.step === 2) { const there = roll(c, BAYS[p.bay].at?.[0] ?? 2.5, dt * 5.5); o.set(c.g.position.x, 1.08 + Math.abs(Math.sin(now / 90)) * 0.05, c.z); if (there) { r.step = 3; r.t = 0; r.from = o.clone(); } }
        else { r.t = Math.min(1, r.t + dt / 0.6); hop(o, r.from, { x, y, z }, r.t, 2.4); if (r.t === 1) { c.busy = false; p.ride = null; if (p.bay === 'rescued') cheer(o); } }
        continue;
      }
      if (p.fly) { const f = p.fly; f.t = Math.min(1, f.t + dt / 1.5); const e = f.t * f.t * (3 - 2 * f.t); o.set(f.from.x + (x - f.from.x) * e, f.from.y + (y - f.from.y) * e + Math.sin(Math.PI * f.t) * 4.5, f.from.z + (z - f.from.z) * e); p.m.rotation.set(0, a + (1 - e) * Math.PI * 2, 0); if (f.t === 1) { p.fly = null; if (p.bay === 'rescued') cheer(o); } continue; }
      const lift = p.info.id === hovered ? 0.35 : 0;
      o.x += (x - o.x) * k; o.z += (z - o.z) * k; o.y += (y + lift - o.y) * k; p.m.rotation.y = a;
    }
    for (const c of carts) if (!c.busy && !calm && roll(c, c.base, dt * 6)) c.g.rotation.y = Math.PI / 2; // back to the belt
    for (let i = bits.length; i--;) { const b = bits[i]; b.life -= dt; b.v.y -= 15 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += dt * 9; b.m.rotation.z += dt * 6; if (b.life < 0) { scene.remove(b.m); bits.splice(i, 1); } }
    drive(now);
    aim(dt); renderer.render(scene, camera); place();
  }
  const ray = new T.Raycaster(), xy = new T.Vector2();
  const hit = (e) => { const r = host.getBoundingClientRect(); xy.set(((e.clientX - r.left) / W) * 2 - 1, 1 - ((e.clientY - r.top) / H) * 2); ray.setFromCamera(xy, camera); return ray.intersectObjects([...parcels.values()].map((p) => p.m))[0]?.object.userData.id ?? null; };
  let drag = null;
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, from: swayTo, moved: false }; });
  addEventListener('pointerup', () => { setTimeout(() => { drag = null; }); });
  cv.addEventListener('pointermove', (e) => {
    if (drag && e.buttons) { const d = e.clientX - drag.x; if (Math.abs(d) > 5) drag.moved = true; swayTo = Math.max(-0.7, Math.min(0.7, drag.from - d / 500)); }
    hovered = hit(e); cv.style.cursor = hovered ? 'pointer' : 'grab'; const p = parcels.get(hovered); tip.hidden = !p || !onParcel.tip;
    if (p) { tip.replaceChildren(...onParcel.tip(p.info)); const r = host.getBoundingClientRect(); tip.style.transform = `translate(${Math.min(e.clientX - r.left + 14, W - 230)}px,${Math.min(e.clientY - r.top + 14, H - 70)}px)`; }
  });
  cv.addEventListener('pointerleave', () => { hovered = null; tip.hidden = true; });
  cv.addEventListener('click', (e) => { if (drag?.moved) return; const id = hit(e); if (id) onParcel(id); });
  new ResizeObserver(() => { W = host.clientWidth; H = host.clientHeight; visible = W > 0 && H > 0; if (!visible) return; renderer.setSize(W, H); host.style.setProperty('--fit', Math.min(1, W / 1500, H / 640).toFixed(3)); camera.aspect = W / H; camera.updateProjectionMatrix(); }).observe(host);
  document.fonts?.load('700 46px Mukta', 'अ').then(() => { for (const [l, m] of Object.entries(skins)) { m.map = label(GLYPH[l] ?? 'A'); m.needsUpdate = true; } }).catch(() => {});
  requestAnimationFrame(frame);
  return { set, pick: (id) => { picked = id; }, near: (on) => { near = on; if (on) swayTo = 0; }, where: (id) => parcels.get(id)?.bay };
}
