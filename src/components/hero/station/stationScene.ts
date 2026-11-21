/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// kobeta_three/index.html 의 3D 장면(걷는 나무 건물)을 컴포넌트용으로 옮긴 것. 테스트 브랜치 전용.
/* eslint-disable */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface StationOptions { getT: () => number; }
export interface StationScene { resize: () => void; start: () => void; stop: () => void; dispose: () => void; }

/* =====================================================================
   설정 (CONFIG) — 주요 수치는 모두 여기서 조정
   ===================================================================== */
const CONFIG = {
  callsign: 'SideOn',
  frequency: 'AI',
  signSubline: 'AX CONSULTING · AI EDUCATION · MVP',
  walk: {
    speed: 0.85,        // m/s, 전진 속도
    cycle: 2.6,         // 초, 네 다리 한 주기
    duty: 0.62,         // 한 다리가 땅에 붙어 있는 비율
    stepHeight: 0.6,    // 발 들어올리는 높이 (m)
    legHeight: 4.7,     // 지면에서 몸체 바닥까지 높이
    bob: 0.09,          // 걸음마다 위아래 출렁임
    roll: 0.022,        // 좌우 롤링 (rad)
  },
  wind: { strength: 1.0, speed: 1.1, dirDeg: 37, gustiness: 0.35 },
  grass: {
    count: 90000, mobileCount: 28000,
    tile: 64,               // 방송국 주위로 풀이 깔리는 범위 (m)
    height: 0.8,
    lodDistance: 48,        // 이 거리부터 풀 밀도 감소
    rootColor: '#1c2610', tipColor: '#c59a52',
  },
  bloom: { strength: 0.55, radius: 0.5, threshold: 1.05 },
  sunset: {
    horizon: '#ff9a5c', mid: '#ee6c70', zenith: '#583a7c', top: '#15163a',
    sun: '#ffc48a', fog: '#d6806e', fogDensity: 0.0085,
    sunElevation: 7, sunAzimuth: 12,   // 도 단위
  },
  light: { sun: 3.2, sunColor: '#ffb07a', hemi: 0.9, hemiSky: '#9a8ad0', hemiGround: '#5a3a30', env: 0.45, exposure: 1.05 },
  beaconPeriod: 3.2,      // 항공 경고등 점멸 주기 (초)
  waveInterval: 3.2,      // 전파 링 발생 간격 (초)
  waveLife: 6.5,
  windowFlicker: 0.08,
  post: { grain: 0.045, vignette: 1.0 },
  shadowMap: 2048, mobileShadowMap: 1024,
  maxDPR: 2,
  screenShift: 0.17,      // 데스크톱에서 피사체를 화면 오른쪽으로 미는 비율
};

/* 카메라 키프레임 (방송국 로컬 좌표: +Z = 진행 방향, az는 +Z에서 +X쪽으로 도는 각도) */
const CAM_KEYS = [
  { az: -70, dist: 78,  h: 5.0, tx: 0,    ty: 11.0, tz: 0,    fov: 30 }, // 01 원경 실루엣
  { az: 34,  dist: 24,  h: 7.0, tx: 0.3,  ty: 8.2,  tz: 0,    fov: 40 }, // 02 간판 측면
  { az: 60,  dist: 10.5, h: 1.1, tx: 2.8, ty: 2.0,  tz: 1.8,  fov: 50 }, // 03 다리 로우앵글
  { az: 12,  dist: 11.5, h: 8.6, tx: -0.3, ty: 9.2, tz: 2.9,  fov: 38 }, // 04a 스튜디오 창
  { az: 40,  dist: 11,  h: 8.0, tx: 2.6,  ty: 20.0, tz: -2.0, fov: 54 }, // 04b 철탑 틸트업
  { az: 192, dist: 72,  h: 6.0, tx: 0,    ty: 10.0, tz: 12,   fov: 30 }, // 05 노을 속으로
];

/* =====================================================================
   유틸
   ===================================================================== */
const V3 = THREE.Vector3;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const easeInOutCubic = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
const deg = d => d * Math.PI / 180;
const _up = new V3(0, 1, 0);
function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
}
const mul = (a, b) => a.clone().multiply(b);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s);
function segM(p, q) {
  const d = new V3().subVectors(q, p); const len = d.length();
  const quat = new THREE.Quaternion().setFromUnitVectors(_up, d.clone().normalize());
  return { m: new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), quat, new V3(1, 1, 1)), len };
}
function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const R = rng(879);

// 값 노이즈 (지형/바람)
function hash2(ix, iz) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function heightAt(x, z) {
  let h = 0, amp = 1, f = 1 / 95;
  for (let o = 0; o < 4; o++) { h += (vnoise(x * f + o * 17.3, z * f - o * 9.1) - 0.5) * amp; amp *= 0.45; f *= 2.1; }
  return h * 9;
}
// 방송국이 걷는 길 (s = 누적 거리)
const pathPos = (s, out) => out.set(16 * Math.sin(s * 0.011), 0, -s);
const pathDir = (s, out) => out.set(16 * 0.011 * Math.cos(s * 0.011), 0, -1).normalize();

/* 병합 빌더: 같은 재질의 지오메트리를 하나로 합쳐 draw call 절감 */
const WORLD_UV = { wood: 0.4, brick: 0.8 };
function worldUV(g, s) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    for (let k = i; k < i + 3; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k); let u, v;
      if (nx >= ny && nx >= nz) { u = z; v = y; } else if (ny >= nz) { u = x; v = z; } else { u = x; v = y; }
      uv.setXY(k, u * s, v * s);
    }
  }
  uv.needsUpdate = true;
}
class Builder {
  constructor() { this.parts = {}; this.counts = {}; }
  add(key, geo, m, color = '#ffffff') {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = color.isColor ? color : new THREE.Color(color);
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.clearGroups();
    (this.parts[key] ||= []).push(g);
    const start = this.counts[key] || 0; this.counts[key] = start + n;
    return { start, count: n };
  }
  merged(key) { return mergeGeometries(this.parts[key], false); }
  build(parent, mats, noShadow = new Set()) {
    const out = {};
    for (const [key, list] of Object.entries(this.parts)) {
      const g = mergeGeometries(list, false);
      if (WORLD_UV[key]) worldUV(g, WORLD_UV[key]);
      const mesh = new THREE.Mesh(g, mats[key]);
      mesh.castShadow = !noShadow.has(key);
      mesh.receiveShadow = !noShadow.has(key);
      parent.add(mesh); out[key] = mesh;
    }
    return out;
  }
}
function rod(B, key, p, q, r, col, seg = 5) { const { m, len } = segM(p, q); return B.add(key, cyl(r, r, len, seg), m, col); }
function sagPoints(p, q, sag, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push(new V3().lerpVectors(p, q, t).add(new V3(0, -sag * 4 * t * (1 - t), 0))); }
  return pts;
}

/* =====================================================================
   절차적 CanvasTexture
   ===================================================================== */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function toTex(c, repeat = false) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function makePlankTexture() {
  const S = 512, [c, x] = canvas(S, S), r = rng(11);
  x.fillStyle = '#cfc4b2'; x.fillRect(0, 0, S, S);
  let px = 0;
  while (px < S) {
    const w = Math.min(S - px, (26 + r() * 26) | 0), l = 0.8 + r() * 0.32;
    x.fillStyle = `rgb(${Math.min(255, 210 * l) | 0},${Math.min(255, 198 * l) | 0},${Math.min(255, 180 * l) | 0})`;
    x.fillRect(px, 0, w, S);
    for (let g = 0; g < 7; g++) {
      x.strokeStyle = `rgba(70,50,35,${0.05 + r() * 0.09})`; x.lineWidth = 0.6 + r() * 1.3;
      x.beginPath(); const gx = px + r() * w; x.moveTo(gx, 0);
      for (let y = 0; y <= S; y += 32) x.lineTo(gx + Math.sin(y * 0.02 + g) * 2 * r(), y);
      x.stroke();
    }
    if (r() < 0.35) { x.fillStyle = 'rgba(60,40,28,0.35)'; x.beginPath(); x.ellipse(px + w / 2, r() * S, w * 0.18, w * 0.32, 0, 0, 7); x.fill(); }
    x.fillStyle = 'rgba(30,20,14,0.75)'; x.fillRect(px, 0, 2, S);
    x.fillStyle = 'rgba(255,245,230,0.18)'; x.fillRect(px + 2, 0, 1, S);
    for (const ny of [S * 0.1, S * 0.6]) {
      const nx = px + w / 2;
      x.fillStyle = 'rgba(40,25,20,0.9)'; x.beginPath(); x.arc(nx, ny, 1.7, 0, 7); x.fill();
      if (r() < 0.7) {
        const len = 40 + r() * 130, gr = x.createLinearGradient(0, ny, 0, ny + len);
        gr.addColorStop(0, 'rgba(150,62,24,0.6)'); gr.addColorStop(1, 'rgba(150,62,24,0)');
        x.fillStyle = gr; x.fillRect(nx - 1.5 - r() * 2, ny, 3 + r() * 3, len);
      }
    }
    px += w;
  }
  for (let i = 0; i < 80; i++) { x.fillStyle = `rgba(80,58,40,${0.08 + r() * 0.2})`; x.beginPath(); x.ellipse(r() * S, r() * S, 3 + r() * 16, 2 + r() * 7, r() * 3, 0, 7); x.fill(); }
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,250,240,${0.04 + r() * 0.08})`; x.fillRect(r() * S, r() * S, 10 + r() * 40, 30 + r() * 120); }
  const gb = x.createLinearGradient(0, S, 0, S * 0.8);
  gb.addColorStop(0, 'rgba(50,35,25,0.5)'); gb.addColorStop(1, 'rgba(50,35,25,0)');
  x.fillStyle = gb; x.fillRect(0, S * 0.8, S, S * 0.2);
  return toTex(c, true);
}
function makeBrickTexture() {
  const [c, x] = canvas(256, 256), r = rng(5);
  x.fillStyle = '#6b5a4e'; x.fillRect(0, 0, 256, 256);
  const bh = 32, bw = 64;
  for (let row = 0; row < 8; row++) {
    const off = (row % 2) * bw / 2;
    for (let col = -1; col < 5; col++) {
      const l = 0.72 + r() * 0.42;
      x.fillStyle = `rgb(${150 * l | 0},${72 * l | 0},${54 * l | 0})`;
      x.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
      if (r() < 0.3) { x.fillStyle = 'rgba(20,10,8,.3)'; x.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4); }
    }
  }
  for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.2})`; x.fillRect(r() * 256, r() * 256, 2, 2); }
  return toTex(c, true);
}
function makeTubeTexture() {
  const [c, x] = canvas(256, 256);
  const g = x.createRadialGradient(128, 150, 10, 128, 150, 190);
  g.addColorStop(0, '#ffb35e'); g.addColorStop(0.45, '#a8461a'); g.addColorStop(1, '#2a0e05');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 3; k++) {
    const rx = 18 + k * 80;
    x.fillStyle = 'rgba(25,10,6,.85)'; x.fillRect(rx, 20, 62, 236);
    for (let row = 0; row < 3; row++) {
      const ry = 34 + row * 72;
      x.fillStyle = 'rgba(55,25,12,1)'; x.fillRect(rx + 4, ry + 46, 54, 6);
      for (let t = 0; t < 3; t++) {
        const tx = rx + 12 + t * 19, ty = ry + 22;
        const gg = x.createRadialGradient(tx, ty, 1, tx, ty, 15);
        gg.addColorStop(0, 'rgba(255,245,210,1)'); gg.addColorStop(0.35, 'rgba(255,150,60,.95)'); gg.addColorStop(1, 'rgba(255,90,20,0)');
        x.fillStyle = gg; x.fillRect(tx - 16, ty - 22, 32, 46);
        x.strokeStyle = 'rgba(255,210,160,.5)'; x.lineWidth = 1; x.beginPath(); x.ellipse(tx, ty, 6, 15, 0, 0, Math.PI * 2); x.stroke();
      }
    }
    x.fillStyle = 'rgba(255,225,180,.85)'; x.beginPath(); x.arc(rx + 31, 240, 7, 0, 7); x.fill();
  }
  return toTex(c);
}
function makeStudioTexture() {
  const [c, x] = canvas(512, 256);
  let g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#ffd394'); g.addColorStop(0.55, '#e08a4a'); g.addColorStop(1, '#6a2c14');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  g = x.createRadialGradient(300, 10, 4, 300, 10, 170); g.addColorStop(0, 'rgba(255,244,220,.95)'); g.addColorStop(1, 'rgba(255,240,210,0)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 10; i++) for (let j = 0; j < 3; j++) {
    const px = 14 + i * 50, py = 22 + j * 48;
    x.fillStyle = 'rgba(110,48,20,.32)'; x.fillRect(px, py, 42, 40);
    x.strokeStyle = 'rgba(255,225,180,.16)'; x.lineWidth = 1;
    for (let k = 4; k < 42; k += 7) { x.beginPath(); x.moveTo(px + k, py); x.lineTo(px + k, py + 40); x.stroke(); }
  }
  x.fillStyle = 'rgba(255,242,220,.95)'; x.beginPath(); x.arc(460, 60, 19, 0, 7); x.fill();
  x.strokeStyle = '#3a1a0c'; x.lineWidth = 2; x.beginPath(); x.moveTo(460, 60); x.lineTo(460, 46); x.moveTo(460, 60); x.lineTo(470, 64); x.stroke();
  const dark = '#2a120a';
  x.fillStyle = dark;
  x.beginPath(); x.arc(150, 140, 22, 0, 7); x.fill();
  x.beginPath(); x.ellipse(150, 200, 62, 42, 0, Math.PI, 0); x.fill();
  x.fillRect(88, 198, 124, 10);
  x.strokeStyle = dark; x.lineWidth = 5; x.beginPath(); x.arc(150, 138, 27, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
  x.fillRect(119, 132, 9, 18); x.fillRect(172, 132, 9, 18);
  x.lineWidth = 4; x.beginPath(); x.moveTo(222, 256); x.lineTo(222, 150); x.lineTo(186, 126); x.stroke();
  x.beginPath(); x.ellipse(182, 124, 8, 15, -0.6, 0, 7); x.fill();
  x.fillStyle = '#3a1c10'; x.fillRect(350, 96, 120, 64);
  for (const cx of [380, 440]) { x.fillStyle = '#1e0c06'; x.beginPath(); x.arc(cx, 118, 24, 0, 7); x.fill(); x.fillStyle = '#a0603a'; x.beginPath(); x.arc(cx, 118, 6, 0, 7); x.fill(); }
  x.fillStyle = '#22100a'; x.beginPath(); x.moveTo(0, 204); x.lineTo(512, 192); x.lineTo(512, 256); x.lineTo(0, 256); x.fill();
  x.fillStyle = 'rgba(255,200,140,.35)'; x.fillRect(0, 202, 512, 2);
  const cols = ['#ffb347', '#9fe07a', '#ffd27a', '#ff6a3a'];
  for (let i = 0; i < 28; i++) { x.fillStyle = cols[i % 4]; x.fillRect(24 + i * 17, 212 - i * 0.2, 6, 4); x.fillStyle = 'rgba(255,220,180,.3)'; x.fillRect(26 + i * 17, 222, 2, 20); }
  g = x.createLinearGradient(0, 0, 512, 256); g.addColorStop(0.3, 'rgba(255,255,255,0)'); g.addColorStop(0.42, 'rgba(255,255,255,.12)'); g.addColorStop(0.5, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  return toTex(c);
}
function makeRoomTexture() {
  const [c, x] = canvas(256, 256), r = rng(3);
  let g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#ffcb88'); g.addColorStop(1, '#8a3c18');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  g = x.createRadialGradient(128, 46, 3, 128, 46, 120); g.addColorStop(0, 'rgba(255,248,225,1)'); g.addColorStop(1, 'rgba(255,240,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  for (const sy of [130, 180, 230]) {
    x.fillStyle = 'rgba(50,22,10,.85)'; x.fillRect(0, sy, 256, 6);
    let bx = 6; while (bx < 250) { const w = 10 + r() * 22; x.fillStyle = `rgba(${60 + r() * 60 | 0},${30 + r() * 30 | 0},${15},${0.7})`; x.fillRect(bx, sy - 22 - r() * 14, w - 3, 36); bx += w; }
  }
  return toTex(c);
}
function makeSignTexture() {
  const W = 1024, H = 320, [c, x] = canvas(W, H), r = rng(87);
  x.fillStyle = '#24413d'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 5; i++) { const y = i * 64; x.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.05})`; x.fillRect(0, y, W, 64); x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, y, W, 2); }
  for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(${120 + r() * 30 | 0},${85 + r() * 20 | 0},55,${0.25 + r() * 0.4})`; x.beginPath(); x.ellipse(r() * W, r() * H, 4 + r() * 30, 2 + r() * 10, r() * 3, 0, 7); x.fill(); }
  const [lc, lx] = canvas(W, H);
  const cs = CONFIG.callsign + ' ', fq = CONFIG.frequency;
  let size = 200;
  lx.font = `900 ${size}px 'Noto Serif KR', Georgia, serif`;
  let w1 = lx.measureText(cs).width, w2 = lx.measureText(fq).width;
  if (w1 + w2 > 940) { size = Math.floor(size * 940 / (w1 + w2)); lx.font = `900 ${size}px 'Noto Serif KR', Georgia, serif`; w1 = lx.measureText(cs).width; w2 = lx.measureText(fq).width; }
  const sx = (W - (w1 + w2)) / 2;
  lx.textBaseline = 'alphabetic';
  lx.fillStyle = '#efe2c4'; lx.fillText(cs, sx, 212);
  lx.fillStyle = '#d9583c'; lx.fillText(fq, sx + w1, 212);
  lx.font = `600 34px 'Noto Serif KR', Georgia, serif`; lx.textAlign = 'center'; lx.fillStyle = '#efe2c4';
  lx.fillText(CONFIG.signSubline, W / 2, 284);
  lx.strokeStyle = '#efe2c4'; lx.lineWidth = 6; lx.strokeRect(16, 16, W - 32, H - 32);
  lx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 280; i++) {
    const s = r() < 0.85 ? 1 + r() * 6 : 6 + r() * 24;
    lx.beginPath(); lx.ellipse(r() * W, r() * H, s, s * (0.4 + r() * 0.8), r() * 3, 0, 7); lx.fill();
  }
  for (let i = 0; i < 12; i++) { lx.beginPath(); lx.ellipse(sx + w1 * 0.62 + (r() - 0.5) * 120, 140 + (r() - 0.5) * 90, 10 + r() * 26, 6 + r() * 16, r() * 3, 0, 7); lx.fill(); }
  lx.lineWidth = 2;
  for (let i = 0; i < 40; i++) { lx.beginPath(); const px = r() * W, py = r() * H; lx.moveTo(px, py); lx.lineTo(px + 20 + r() * 80, py + (r() - 0.5) * 6); lx.stroke(); }
  x.drawImage(lc, 0, 0);
  for (let i = 0; i < 9; i++) {
    const nx = 40 + i * 118; x.fillStyle = '#2a1a12'; x.beginPath(); x.arc(nx, 10, 4, 0, 7); x.fill();
    const len = 60 + r() * 180, g = x.createLinearGradient(0, 10, 0, 10 + len);
    g.addColorStop(0, 'rgba(150,70,30,.65)'); g.addColorStop(1, 'rgba(150,70,30,0)');
    x.fillStyle = g; x.fillRect(nx - 3, 10, 6 + r() * 4, len);
  }
  const gg = x.createLinearGradient(0, 0, 0, H); gg.addColorStop(0, 'rgba(0,0,0,0)'); gg.addColorStop(1, 'rgba(30,15,5,.38)');
  x.fillStyle = gg; x.fillRect(0, 0, W, H);
  return toTex(c);
}
function makeOnAirTexture() {
  const [c, x] = canvas(256, 80);
  x.fillStyle = '#0c0303'; x.fillRect(0, 0, 256, 80);
  x.strokeStyle = '#5a0e0c'; x.lineWidth = 4; x.strokeRect(4, 4, 248, 72);
  x.font = "600 44px 'IBM Plex Mono', monospace"; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = '#ff2a1a'; x.shadowBlur = 14; x.fillStyle = '#ff4a36'; x.fillText('ON AIR', 128, 42);
  return toTex(c);
}

/* =====================================================================
   부트스트랩 / 폴백
   ===================================================================== */
let isMobile = false;
let reduceMotion = false;
const _detect = () => { isMobile = matchMedia('(max-width: 820px)').matches || /Mobi|Android/i.test(navigator.userAgent);
reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches; };
const RM = reduceMotion ? 0.3 : 1;
function hasWebGL2() { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } }
export { hasWebGL2 };

export async function createStationScene(canvasEl: HTMLCanvasElement, opts: StationOptions): Promise<StationScene> {
  _detect();
  const _off: (() => void)[] = [];
  const _on = (t: any, ev: string, fn: any, o?: any) => { t.addEventListener(ev, fn, o); _off.push(() => t.removeEventListener(ev, fn, o)); };
  const VW = () => Math.max(1, canvasEl.parentElement ? canvasEl.parentElement.clientWidth : innerWidth);
  const VH = () => Math.max(1, canvasEl.parentElement ? canvasEl.parentElement.clientHeight : innerHeight);
  if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);

  // 스펙 표기를 CONFIG와 동기화
  const spec = (k, v, u) => { const el = document.querySelector(`[data-spec="${k}"]`); if (el) el.innerHTML = `${v}<small>${u}</small>`; };
  spec('stride', (CONFIG.walk.speed * CONFIG.walk.cycle).toFixed(1), 'm');
  spec('cycle', CONFIG.walk.cycle.toFixed(1), 's');
  spec('beacon', CONFIG.beaconPeriod.toFixed(1), 's');

  const SUN_DIR = new V3(
    -Math.sin(deg(CONFIG.sunset.sunAzimuth)) * Math.cos(deg(CONFIG.sunset.sunElevation)),
    Math.sin(deg(CONFIG.sunset.sunElevation)),
    -Math.cos(deg(CONFIG.sunset.sunAzimuth)) * Math.cos(deg(CONFIG.sunset.sunElevation))).normalize();
  const WIND = new THREE.Vector2(Math.cos(deg(CONFIG.wind.dirDeg)), Math.sin(deg(CONFIG.wind.dirDeg)));
  const FOG_COLOR = new THREE.Color(CONFIG.sunset.fog);

  /* ---------- 렌더러 ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: false, powerPreference: 'high-performance' });
  const DPR = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : CONFIG.maxDPR);
  renderer.setPixelRatio(DPR);
  renderer.setSize(VW(), VH());
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = CONFIG.light.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(FOG_COLOR, CONFIG.sunset.fogDensity);
  const camera = new THREE.PerspectiveCamera(36, VW() / VH(), 0.1, 2000);

  /* =====================================================================
     하늘 (셰이더 그라데이션 + 태양 + 구름)
     ===================================================================== */
  const NOISE_GLSL = `
    float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
    float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
      return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y); }
    float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.3); a*=.5; } return s; }`;
  const sunCol = new THREE.Color(CONFIG.sunset.sun);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uHorizon: { value: new THREE.Color(CONFIG.sunset.horizon) }, uMid: { value: new THREE.Color(CONFIG.sunset.mid) },
      uZenith: { value: new THREE.Color(CONFIG.sunset.zenith) }, uTop: { value: new THREE.Color(CONFIG.sunset.top) },
      uSunCol: { value: sunCol }, uFog: { value: FOG_COLOR }, uSunDir: { value: SUN_DIR }, uTime: { value: 0 },
    },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = vec4(p.xy, p.w*0.99995, p.w); }`,
    fragmentShader: `uniform vec3 uHorizon,uMid,uZenith,uTop,uSunCol,uFog,uSunDir; uniform float uTime; varying vec3 vDir;
      ${NOISE_GLSL}
      void main(){
        vec3 d = normalize(vDir); float el = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, el));
        col = mix(col, uZenith, smoothstep(0.12, 0.48, el));
        col = mix(col, uTop, smoothstep(0.42, 1.0, el));
        float sd = max(dot(d, uSunDir), 0.0);
        col *= 0.72;
        col += uSunCol * pow(sd, 7.0) * 0.3 * (1.0 - smoothstep(0.0, 0.55, el));
        col += uSunCol * pow(sd, 90.0) * 0.6;
        if (el > 0.0) {
          vec2 uv = d.xz / (el + 0.1);
          uv = vec2(uv.x * 0.55, uv.y * 1.6);
          float n = fbm(uv * 0.7 + vec2(uTime * 0.008, uTime * 0.002));
          float cl = smoothstep(0.5, 0.8, n) * smoothstep(0.015, 0.1, el) * (1.0 - smoothstep(0.32, 0.7, el));
          vec3 cc = mix(vec3(0.30, 0.15, 0.27), uSunCol * 1.15, pow(sd, 2.2) * 0.85 + 0.12);
          cc += uSunCol * pow(sd, 14.0) * 0.9;
          col = mix(col, cc, cl * 0.78);
          // 천정의 희미한 별
          float st = step(0.9975, hash12(floor(d.xz / (el + 0.3) * 320.0))) * smoothstep(0.45, 0.9, el);
          col += vec3(st) * 0.5;
        }
        col = mix(uFog, col, smoothstep(-0.02, 0.06, el));
        float disk = smoothstep(0.99955, 0.99975, dot(d, uSunDir));
        col += uSunCol * disk * 18.0 * smoothstep(-0.01, 0.01, el);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const skyGeo = new THREE.SphereGeometry(900, 48, 24);
  const sky = new THREE.Mesh(skyGeo, skyMat); sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);

  // 하늘을 환경맵으로 굽기 (금속/유리 반사용)
  {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(skyGeo, skyMat));
    scene.environment = pmrem.fromScene(envScene, 0.04, 0.1, 2000).texture;
    scene.environmentIntensity = CONFIG.light.env;
    pmrem.dispose();
  }

  /* ---------- 조명 ---------- */
  const hemi = new THREE.HemisphereLight(CONFIG.light.hemiSky, CONFIG.light.hemiGround, CONFIG.light.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(CONFIG.light.sunColor, CONFIG.light.sun);
  sun.castShadow = true;
  const sm = isMobile ? CONFIG.mobileShadowMap : CONFIG.shadowMap;
  sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 16, bottom: -14, near: 1, far: 320 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  /* =====================================================================
     지형 (노이즈 heightfield, 방송국을 따라 재배치)
     ===================================================================== */
  const TER = { N: isMobile ? 140 : 200, size: 500 };
  TER.cell = TER.size / TER.N;
  const NN = TER.N + 1;
  const terGeo = new THREE.PlaneGeometry(TER.size, TER.size, TER.N, TER.N); terGeo.rotateX(-Math.PI / 2);
  terGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(NN * NN * 3), 3));
  const terMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const terrain = new THREE.Mesh(terGeo, terMat); terrain.receiveShadow = true; terrain.frustumCulled = false;
  scene.add(terrain);
  const heights = new Float32Array(NN * NN);
  const halfData = new Uint16Array(NN * NN);
  const heightTex = new THREE.DataTexture(halfData, NN, NN, THREE.RedFormat, THREE.HalfFloatType);
  heightTex.magFilter = heightTex.minFilter = THREE.LinearFilter; heightTex.needsUpdate = true;
  const terOrigin = new THREE.Vector2();
  const tcA = new THREE.Color('#3b4720'), tcB = new THREE.Color('#6d6a2c'), tcC = new THREE.Color('#94763e'), tcLow = new THREE.Color('#26301a'), tcTmp = new THREE.Color();
  let terCenter = new THREE.Vector2(1e9, 1e9);
  function rebuildTerrain(cx, cz) {
    cx = Math.round(cx / TER.cell) * TER.cell; cz = Math.round(cz / TER.cell) * TER.cell;
    terCenter.set(cx, cz);
    const ox = cx - TER.size / 2, oz = cz - TER.size / 2;
    terOrigin.set(ox, oz);
    const pos = terGeo.attributes.position, col = terGeo.attributes.color;
    for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) {
      const k = j * NN + i, x = ox + i * TER.cell, z = oz + j * TER.cell, h = heightAt(x, z);
      heights[k] = h; halfData[k] = THREE.DataUtils.toHalfFloat(h);
      pos.setY(k, h);
      const n1 = vnoise(x * 0.045, z * 0.045), n2 = vnoise(x * 0.13 + 40, z * 0.13 - 7);
      tcTmp.lerpColors(tcA, tcB, smooth(n1));
      if (n2 > 0.62) tcTmp.lerp(tcC, (n2 - 0.62) * 1.8);
      tcTmp.lerp(tcLow, clamp(-h / 10, 0, 0.6));
      col.setXYZ(k, tcTmp.r, tcTmp.g, tcTmp.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true; terGeo.computeVertexNormals();
    terrain.position.set(cx, 0, cz);
    heightTex.needsUpdate = true;
  }

  /* ---------- 원경 언덕 실루엣 ---------- */
  function makeHills(radius, base, amp, color, seed) {
    const seg = 180, pos = [], cols = [], idx = [];
    const top = new THREE.Color(color), bot = FOG_COLOR.clone();
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, u = i / seg * 24;
      const h = base + amp * (vnoise(u, seed) * 0.65 + vnoise(u * 3.1, seed + 5) * 0.35);
      pos.push(Math.cos(a) * radius, h, Math.sin(a) * radius, Math.cos(a) * radius, -40, Math.sin(a) * radius);
      cols.push(top.r, top.g, top.b, bot.r, bot.g, bot.b);
      if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = -5;
    return m;
  }
  const hillColorFar = new THREE.Color().lerpColors(FOG_COLOR, new THREE.Color('#7a4a68'), 0.35);
  const hillColorNear = new THREE.Color().lerpColors(FOG_COLOR, new THREE.Color('#4a2c46'), 0.5);
  const hills = new THREE.Group();
  hills.add(makeHills(640, 8, 46, hillColorFar, 3.3), makeHills(440, 2, 30, hillColorNear, 8.1));
  scene.add(hills);

  /* =====================================================================
     풀 (InstancedBufferGeometry + 바람 셰이더)
     ===================================================================== */
  const GRASS_N = isMobile ? CONFIG.grass.mobileCount : CONFIG.grass.count;
  const feetU = [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0));
  const shared = {
    uTime: { value: 0 }, uCenter: { value: new THREE.Vector2() }, uTile: { value: CONFIG.grass.tile },
    uHeight: { value: heightTex }, uOrigin: { value: terOrigin }, uCell: { value: TER.cell }, uTexN: { value: NN },
    uCam: { value: new V3() }, uSunDir: { value: SUN_DIR }, uFogCol: { value: FOG_COLOR }, uFogDensity: { value: CONFIG.sunset.fogDensity },
  };
  const grassMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: Object.assign({
      uWindDir: { value: WIND }, uWind: { value: CONFIG.wind.strength }, uWindSpeed: { value: CONFIG.wind.speed },
      uFeet: { value: feetU }, uLod: { value: CONFIG.grass.lodDistance }, uBladeH: { value: CONFIG.grass.height },
      uBodyInv: { value: new THREE.Matrix4() },
      uRoot: { value: new THREE.Color(CONFIG.grass.rootColor) }, uTip: { value: new THREE.Color(CONFIG.grass.tipColor) },
      uSunCol: { value: new THREE.Color(CONFIG.light.sunColor).multiplyScalar(1.1) }, uAmb: { value: new THREE.Color('#5d5590').multiplyScalar(0.55) },
    }, shared),
    vertexShader: `
      uniform float uTime, uTile, uCell, uTexN, uWind, uWindSpeed, uLod, uBladeH;
      uniform vec2 uCenter, uOrigin, uWindDir; uniform sampler2D uHeight; uniform vec3 uCam, uSunDir;
      uniform vec4 uFeet[4]; uniform mat4 uBodyInv;
      attribute vec2 aOffset; attribute vec4 aRand;
      varying float vH, vTint, vGust, vShadow, vDepth; varying vec3 vWorld;
      ${NOISE_GLSL}
      float boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax){
        vec3 inv = 1.0/rd; vec3 t0=(bmin-ro)*inv, t1=(bmax-ro)*inv; vec3 tn3=min(t0,t1), tf3=max(t0,t1);
        float tn=max(max(tn3.x,tn3.y),tn3.z), tf=min(min(tf3.x,tf3.y),tf3.z); return tf > max(tn,0.0) ? 1.0 : 0.0; }
      void main(){
        vec2 xz = aOffset + uTile*floor((uCenter - aOffset)/uTile + 0.5);
        vec2 tuv = ((xz - uOrigin)/uCell + 0.5)/uTexN;
        float gy = texture2D(uHeight, tuv).r;
        float dc = distance(xz, uCam.xz);
        float edge = 1.0 - smoothstep(uTile*0.36, uTile*0.5, length(xz - uCenter));
        float lod = 1.0 - smoothstep(uLod*0.3, uLod, dc)*0.78;
        float farFade = 1.0 - smoothstep(uLod, uLod*1.7, dc);
        float keep = step(hash12(aOffset*7.13), lod) * farFade;
        float hgt = aRand.x * uBladeH * edge * keep * smoothstep(0.7, 2.0, dc);
        vec3 p = position; float y = p.y;
        p.x *= 1.0 + smoothstep(8.0, uLod, dc)*2.2;
        float ang = aRand.y*6.2831853; float ca = cos(ang), sa = sin(ang);
        vec3 bp = vec3(p.x*ca, y*hgt, p.x*sa);
        float t = uTime*uWindSpeed;
        float wave = sin(dot(xz, uWindDir)*0.16 - t*1.7);
        float wave2 = sin(dot(xz, vec2(-uWindDir.y, uWindDir.x))*0.07 + t*0.6)*0.5;
        float n = vnoise(xz*0.09 - uWindDir*t*0.55);
        float gust = clamp(0.5 + 0.33*wave + 0.22*wave2 + 0.6*(n-0.5), 0.0, 1.0);
        float flutter = sin(t*4.0 + aRand.z*6.28 + xz.x*0.7)*0.07;
        float bend = (gust*uWind*0.8 + flutter + 0.1) * y*y * hgt;
        bp.xz += uWindDir*bend;
        bp.y -= 0.5*bend*bend/max(hgt, 0.05);
        for (int i=0;i<4;i++){
          vec2 d = xz - uFeet[i].xy; float r = length(d);
          float inf = (1.0 - smoothstep(0.25, 1.6, r))*uFeet[i].z;
          bp.xz += (d/(r+1e-3))*inf*y*hgt*0.9; bp.y *= 1.0 - inf*0.65;
        }
        vec3 world = vec3(xz.x, gy - 0.04, xz.y) + bp;
        vec3 ro = (uBodyInv*vec4(world,1.0)).xyz; vec3 rd = normalize(mat3(uBodyInv)*uSunDir) + vec3(1e-4);
        vShadow = max(boxHit(ro, rd, vec3(-4.0,-0.8,-3.1), vec3(3.9,8.8,3.3)), boxHit(ro, rd, vec3(2.1,5.4,-2.6), vec3(3.4,19.8,-1.3)));
        vH = y; vTint = aRand.w; vGust = gust; vWorld = world;
        vec4 mv = viewMatrix*vec4(world,1.0); vDepth = -mv.z;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `
      uniform vec3 uRoot, uTip, uSunCol, uAmb, uFogCol, uSunDir, uCam; uniform float uFogDensity;
      varying float vH, vTint, vGust, vShadow, vDepth; varying vec3 vWorld;
      void main(){
        vec3 base = mix(uRoot, uTip, smoothstep(0.0, 1.0, vH));
        base *= 0.72 + 0.56*vTint;
        vec3 V = normalize(vWorld - uCam);
        float back = pow(max(dot(V, uSunDir), 0.0), 3.0);
        float lit = 1.0 - vShadow*0.78;
        vec3 col = base*(uAmb + uSunCol*(0.3 + 0.7*vH)*lit*0.75);
        col += uSunCol*back*vH*vH*0.55*lit*(0.6 + 0.4*vTint);
        col *= 0.82 + 0.38*vGust;
        float f = 1.0 - exp(-uFogDensity*uFogDensity*vDepth*vDepth);
        gl_FragColor = vec4(mix(col, uFogCol, f), 1.0);
      }`,
  });
  {
    const segs = 4, pos = [], idx = [];
    for (let i = 0; i < segs; i++) { const y = i / segs, w = 0.032 * Math.pow(1 - y, 0.8); pos.push(-w, y, 0, w, y, 0); }
    pos.push(0, 1, 0);
    for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const a = (segs - 1) * 2; idx.push(a, a + 1, segs * 2);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const off = new Float32Array(GRASS_N * 2), rnd = new Float32Array(GRASS_N * 4), T = CONFIG.grass.tile, gr = rng(42);
    for (let i = 0; i < GRASS_N; i++) {
      off[i * 2] = (gr() - 0.5) * T; off[i * 2 + 1] = (gr() - 0.5) * T;
      rnd[i * 4] = 0.45 + gr() * 0.75; rnd[i * 4 + 1] = gr(); rnd[i * 4 + 2] = gr(); rnd[i * 4 + 3] = gr();
    }
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 2));
    g.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 4));
    g.instanceCount = GRASS_N;
    const grass = new THREE.Mesh(g, grassMat); grass.frustumCulled = false;
    scene.add(grass);
  }

  /* =====================================================================
     재질
     ===================================================================== */
  const plankTex = makePlankTexture(), brickTex = makeBrickTexture();
  const mats = {
    wood: new THREE.MeshStandardMaterial({ map: plankTex, vertexColors: true, roughness: 0.9, metalness: 0 }),
    brick: new THREE.MeshStandardMaterial({ map: brickTex, vertexColors: true, roughness: 0.95 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 }),
    metal2: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35, side: THREE.DoubleSide }),
    iron: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }),
    ceramic: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }),
    plant: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true }),
    glass: new THREE.MeshStandardMaterial({ color: '#ffe2b8', transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0, emissive: '#ff8a3a', emissiveIntensity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
    tube: new THREE.MeshBasicMaterial({ map: makeTubeTexture(), vertexColors: true }),
    studio: new THREE.MeshBasicMaterial({ map: makeStudioTexture(), vertexColors: true }),
    room: new THREE.MeshBasicMaterial({ map: makeRoomTexture(), vertexColors: true }),
    sign: new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.85 }),
    onair: new THREE.MeshBasicMaterial({ map: makeOnAirTexture() }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3, 1.4) }),
  };
  const GLOW_KEYS = new Set(['glass', 'tube', 'studio', 'room', 'onair', 'lamp']);
  const COL = {
    oxblood: '#8a4a3a', teal: '#6c8a80', gray: '#8e8170', cream: '#d8cbb0', darkwood: '#4a382b', iron: '#3a3430',
    brass: '#9a7a46', rust: '#7d3e2a', rust2: '#6a4a38', white: '#e2dccd', red: '#b0392b', tin: '#8f9190', black: '#1d1b1a',
  };

  /* =====================================================================
     방송국 본체 (3층 목조 건물)
     ===================================================================== */
  const root = new THREE.Group();     // 경로 위치 + 진행 방향
  const body = new THREE.Group();     // 출렁임/롤링
  root.add(body); scene.add(root);
  const SB = new Builder();
  const windows = [];

  function faceM(F, c, half, face, u, v) {
    let m;
    switch (face) {
      case '+z': m = M(c[0] + u, c[1] + v, c[2] + half[2]); break;
      case '-z': m = M(c[0] - u, c[1] + v, c[2] - half[2], 0, Math.PI, 0); break;
      case '+x': m = M(c[0] + half[0], c[1] + v, c[2] - u, 0, Math.PI / 2, 0); break;
      default: m = M(c[0] - half[0], c[1] + v, c[2] + u, 0, -Math.PI / 2, 0);
    }
    return mul(F, m);
  }
  function addWindow(F, c, half, face, u, v, w, h, kind, o = {}) {
    const fm = faceM(F, c, half, face, u, v);
    const base = o.bright ?? (0.65 + R() * 0.6);
    const rec = SB.add(kind, new THREE.PlaneGeometry(w, h), mul(fm, M(0, 0, 0.012)), new THREE.Color(base, base, base));
    windows.push({ kind, start: rec.start, count: rec.count, base, seed: R() * 100 });
    const t = 0.09, d = 0.08, fc = o.frame || COL.cream;
    SB.add('wood', box(w + 2 * t, t, d), mul(fm, M(0, h / 2 + t / 2, d / 2)), fc);
    SB.add('wood', box(w + 2 * t + 0.06, t * 1.2, d * 1.8), mul(fm, M(0, -h / 2 - t * 0.6, d * 0.9)), fc);
    SB.add('wood', box(t, h, d), mul(fm, M(-w / 2 - t / 2, 0, d / 2)), fc);
    SB.add('wood', box(t, h, d), mul(fm, M(w / 2 + t / 2, 0, d / 2)), fc);
    if (o.mullions !== false) {
      SB.add('wood', box(0.035, h, 0.03), mul(fm, M(0, 0, 0.03)), fc);
      SB.add('wood', box(w, 0.035, 0.03), mul(fm, M(0, 0, 0.03)), fc);
    }
    if (o.shutters) {
      const sc = o.shutterColor || '#4f6b5a', sw = w / 2 + 0.05;
      if (o.shutters !== 'right') SB.add('wood', box(sw, h + 0.1, 0.04), mul(fm, M(-w / 2 - t - sw / 2, 0, 0.05, 0, 0, o.askew ? 0.07 : 0)), sc);
      if (o.shutters !== 'left') SB.add('wood', box(sw, h + 0.1, 0.04), mul(fm, M(w / 2 + t + sw / 2, o.askew ? -0.06 : 0, 0.05, 0, 0, o.askew ? -0.12 : 0)), sc);
    }
    return fm;
  }
  function addPatch(F, c, half, face, u, v, w, h, col) {
    SB.add('wood', box(w, h, 0.035), mul(faceM(F, c, half, face, u, v), M(0, 0, 0.018, 0, 0, (R() - 0.5) * 0.14)), col);
  }
  function corners(F, c, half, H, col) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) SB.add('wood', box(0.17, H, 0.17), mul(F, M(c[0] + sx * half[0], c[1], c[2] + sz * half[2])), col);
  }
  function insulator(B, m) {
    B.add('metal', cyl(0.022, 0.022, 0.26, 5), mul(m, M(0, 0.13, 0)), COL.iron);
    for (let i = 0; i < 3; i++) B.add('ceramic', cyl(0.07, 0.09, 0.06, 10), mul(m, M(0, 0.1 + i * 0.07, 0)), '#e9e2d0');
  }
  function cable(B, pts, r = 0.035, col = COL.black) {
    B.add('metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 4), r, 5), null, col);
  }

  // --- 하부 프레임 ---
  SB.add('wood', box(7.0, 0.5, 5.8), M(0, -0.25, 0), COL.darkwood);
  for (const z of [-2.0, 2.0]) SB.add('metal', box(7.6, 0.32, 0.28), M(0, -0.62, z), COL.iron);
  for (const x of [-2.5, 0, 2.5]) SB.add('metal', box(0.24, 0.28, 5.4), M(x, -0.6, 0), COL.iron);
  SB.add('metal', cyl(0.55, 0.55, 3.2, 14), M(0, -1.05, 0, 0, 0, Math.PI / 2), '#5d6157');
  for (const x of [-1.1, 1.1]) SB.add('metal', cyl(0.58, 0.58, 0.1, 14), M(x, -1.05, 0, 0, 0, Math.PI / 2), COL.rust);
  for (const x of [-2.5, 2.5]) for (const z of [-2.0, 2.0]) SB.add('metal', cyl(0.36, 0.36, 0.7, 12), M(x, -0.6, z, 0, 0, Math.PI / 2), COL.brass);

  // --- 1층: 송신기실 ---
  const F1 = M(), c1 = [0, 1.35, 0], h1 = [3.1, 1.35, 2.5];
  SB.add('wood', box(6.2, 2.7, 5.0), mul(F1, M(...c1)), COL.oxblood);
  corners(F1, c1, h1, 2.7, COL.cream);
  SB.add('wood', box(6.42, 0.16, 5.22), mul(F1, M(0, 2.62, 0)), COL.cream);
  SB.add('wood', box(6.34, 0.24, 5.14), mul(F1, M(0, 0.12, 0)), '#5a3a2c');
  addWindow(F1, c1, h1, '+x', 1.2, 0.2, 0.8, 0.7, 'tube', { shutters: true });
  addWindow(F1, c1, h1, '+x', -0.9, 0.2, 0.8, 0.7, 'tube');
  addWindow(F1, c1, h1, '-x', 1.5, 0.2, 0.8, 0.7, 'tube', { shutters: 'left', askew: true });
  addWindow(F1, c1, h1, '-x', 0.1, 0.2, 0.6, 0.7, 'tube');
  addWindow(F1, c1, h1, '+z', -2.45, 0.25, 0.48, 0.6, 'tube', { mullions: false });
  // 콜사인 간판 (정면)
  {
    const fm = faceM(F1, c1, h1, '+z', 0.3, 0.38);
    SB.add('sign', new THREE.PlaneGeometry(3.9, 1.2), mul(fm, M(0, 0, 0.05)));
    SB.add('wood', box(4.1, 0.1, 0.08), mul(fm, M(0, 0.65, 0.04)), COL.darkwood);
    SB.add('wood', box(4.1, 0.1, 0.08), mul(fm, M(0, -0.65, 0.04)), COL.darkwood);
    for (const x of [-1.6, 1.6]) SB.add('metal', box(0.06, 0.5, 0.06), mul(fm, M(x, 0.9, 0.04)), COL.rust);
  }
  // 뒷문 + 사다리 + 계단
  {
    const fm = faceM(F1, c1, h1, '-z', -2.3, -0.4);
    SB.add('wood', box(0.92, 1.9, 0.07), mul(fm, M(0, 0, 0.035)), '#3e2a20');
    const r = SB.add('room', new THREE.PlaneGeometry(0.42, 0.32), mul(fm, M(0, 0.55, 0.075)), new THREE.Color(0.8, 0.8, 0.8));
    windows.push({ kind: 'room', start: r.start, count: r.count, base: 0.8, seed: 7 });
    SB.add('wood', box(1.3, 0.1, 0.95), M(2.3, 0.0, -2.98), COL.darkwood);
    for (const x of [1.98, 2.62]) rod(SB, 'metal', new V3(x, 0, -3.42), new V3(x, -3.1, -3.5), 0.03, COL.iron);
    for (let y = -0.3; y > -3.1; y -= 0.32) rod(SB, 'metal', new V3(1.98, y, -3.43 - y * -0.026), new V3(2.62, y, -3.43 - y * -0.026), 0.022, COL.rust);
    for (let i = 0; i < 9; i++) SB.add('wood', box(0.27, 0.06, 0.8), M(1.5 - i * 0.27, 0.28 + i * 0.28, -2.95), COL.gray);
    rod(SB, 'wood', new V3(1.65, 0.1, -3.37), new V3(-0.75, 2.65, -3.37), 0.05, COL.darkwood);
    rod(SB, 'metal', new V3(1.65, 1.1, -3.38), new V3(-0.75, 3.6, -3.38), 0.025, COL.iron);
    for (let i = 0; i < 4; i++) { const x = 1.6 - i * 0.78, y = 0.15 + i * 0.85; rod(SB, 'metal', new V3(x, y, -3.38), new V3(x, y + 1.0, -3.38), 0.022, COL.iron); }
    // 2층 뒷 발코니
    SB.add('wood', box(2.1, 0.12, 0.95), M(-1.45, 2.62, -3.02), COL.darkwood);
    for (const x of [-2.45, -1.45, -0.45]) rod(SB, 'wood', new V3(x, 2.68, -3.45), new V3(x, 3.6, -3.45), 0.03, COL.cream);
    rod(SB, 'wood', new V3(-2.45, 3.6, -3.45), new V3(-0.45, 3.6, -3.45), 0.03, COL.cream);
    rod(SB, 'wood', new V3(-2.45, 3.6, -3.45), new V3(-2.45, 3.6, -2.6), 0.03, COL.cream);
  }
  addPatch(F1, c1, h1, '+x', 0.2, -0.9, 0.7, 0.42, '#a2724e');
  addPatch(F1, c1, h1, '-x', -0.9, 0.75, 0.5, 0.6, '#6b7d6a');
  addPatch(F1, c1, h1, '+z', -2.3, -0.8, 0.55, 0.4, '#b58a5a');
  addPatch(F1, c1, h1, '-z', 0.6, 0.3, 0.8, 0.5, '#9c6a48');
  // 퓨즈 박스 + 계량기
  {
    const fm = faceM(F1, c1, h1, '+x', -2.12, 0.05);
    SB.add('metal', box(0.45, 0.62, 0.16), mul(fm, M(0, 0, 0.08)), '#56685a');
    SB.add('metal', box(0.47, 0.06, 0.2), mul(fm, M(0, 0.33, 0.1)), COL.rust);
    SB.add('metal', cyl(0.14, 0.14, 0.12, 14), mul(fm, M(0, 0.62, 0.06, Math.PI / 2, 0, 0)), '#2a2a28');
    SB.add('ceramic', new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mul(fm, M(0, 0.62, 0.12, Math.PI / 2, 0, 0)), '#cfd6d0');
    rod(SB, 'metal', new V3(0, 0, 0).applyMatrix4(mul(fm, M(0.12, -0.31, 0.06))), new V3(0, 0, 0).applyMatrix4(mul(fm, M(0.12, -1.3, 0.06))), 0.025, COL.tin);
  }

  // --- 2층: 스튜디오 ---
  const F2 = M(0.25, 2.7, 0.15, 0, 0.035, 0), c2 = [0, 1.3, 0], h2 = [3.4, 1.3, 2.8];
  SB.add('wood', box(6.8, 2.6, 5.6), mul(F2, M(...c2)), COL.teal);
  corners(F2, c2, h2, 2.6, COL.cream);
  SB.add('wood', box(6.96, 0.2, 5.76), mul(F2, M(0, 0.1, 0)), COL.cream);
  {
    const fm = addWindow(F2, c2, h2, '+z', -0.4, 0.15, 3.4, 1.3, 'studio', { mullions: false, bright: 1.0 });
    for (const x of [-1.13, 1.13]) SB.add('wood', box(0.06, 1.3, 0.05), mul(fm, M(x, 0, 0.04)), COL.cream);
    SB.add('wood', box(3.4, 0.05, 0.05), mul(fm, M(0, 0.32, 0.04)), COL.cream);
    // ON AIR 램프 하우징
    const om = faceM(F2, c2, h2, '+z', -0.4, 0.98);
    SB.add('metal', box(1.25, 0.36, 0.14), mul(om, M(0, 0, 0.07)), COL.black);
    SB.add('onair', new THREE.PlaneGeometry(1.1, 0.27), mul(om, M(0, 0, 0.142)));
    for (const x of [-0.5, 0.5]) SB.add('metal', box(0.04, 0.2, 0.04), mul(om, M(x, 0.24, 0.07)), COL.iron);
  }
  addWindow(F2, c2, h2, '+x', 1.5, 0.15, 0.9, 0.95, 'room', { shutters: true, shutterColor: '#7a3a2e' });
  addWindow(F2, c2, h2, '+x', -0.6, 0.15, 0.9, 0.95, 'room', { shutters: 'right', askew: true, shutterColor: '#7a3a2e' });
  addWindow(F2, c2, h2, '-x', 1.4, 0.15, 0.8, 0.8, 'room');
  {
    const fm = faceM(F2, c2, h2, '-z', 1.65, -0.3);
    SB.add('wood', box(0.85, 1.85, 0.07), mul(fm, M(0, 0, 0.035)), '#3a2a24');
    const r = SB.add('room', new THREE.PlaneGeometry(0.4, 0.5), mul(fm, M(0, 0.45, 0.075)), new THREE.Color(1, 1, 1));
    windows.push({ kind: 'room', start: r.start, count: r.count, base: 1.0, seed: 13 });
  }
  addPatch(F2, c2, h2, '+x', 0.45, -0.85, 0.8, 0.35, '#9a6a4a');
  addPatch(F2, c2, h2, '-x', -1.7, 0.4, 0.6, 0.9, '#8a5040');
  addPatch(F2, c2, h2, '+z', 2.3, -0.7, 0.7, 0.5, '#c0a27a');
  addPatch(F2, c2, h2, '-z', -1.4, 0.5, 0.5, 0.5, '#a58060');
  // 옥상 데크 + 난간
  SB.add('wood', box(7.3, 0.18, 6.1), mul(F2, M(0, 2.69, 0)), COL.darkwood);
  SB.add('wood', box(7.36, 0.1, 6.16), mul(F2, M(0, 2.62, 0)), COL.cream);
  {
    const P = (x, y, z) => new V3(x, y, z).applyMatrix4(F2);
    for (let x = -3.55; x <= 1.3; x += 0.8) rod(SB, 'wood', P(x, 2.78, 3.0), P(x, 3.7, 3.0), 0.03, COL.cream);
    rod(SB, 'wood', P(-3.55, 3.7, 3.0), P(1.3, 3.7, 3.0), 0.035, COL.cream);
    rod(SB, 'wood', P(-3.55, 3.25, 3.0), P(1.3, 3.25, 3.0), 0.025, COL.cream);
    for (let z = -2.95; z <= 0.3; z += 0.8) rod(SB, 'wood', P(3.6, 2.78, z), P(3.6, 3.7, z), 0.03, COL.cream);
    rod(SB, 'wood', P(3.6, 3.7, -2.95), P(3.6, 3.7, 0.3), 0.035, COL.cream);
    for (let x = 1.4; x <= 3.6; x += 0.73) rod(SB, 'wood', P(x, 2.78, -3.0), P(x, 3.7, -3.0), 0.03, COL.cream);
    rod(SB, 'wood', P(1.4, 3.7, -3.0), P(3.6, 3.7, -3.0), 0.035, COL.cream);
    // 데크 위 상자들
    SB.add('wood', box(0.6, 0.45, 0.5), mul(F2, M(-0.3, 3.0, 2.4, 0, 0.3, 0)), '#7a5a3a');
    SB.add('wood', box(0.45, 0.35, 0.4), mul(F2, M(-0.25, 3.4, 2.4, 0, 0.1, 0)), '#9a7a52');
  }

  // --- 3층: 다락 (엔지니어 방 + 기록 보관실) ---
  const F3 = mul(F2, M(-1.1, 2.78, -0.7, 0, -0.08, 0)), c3 = [0, 1.0, 0], h3 = [2.3, 1.0, 2.0];
  SB.add('wood', box(4.6, 2.0, 4.0), mul(F3, M(...c3)), COL.gray);
  corners(F3, c3, h3, 2.0, '#b8a888');
  {
    const a = Math.atan2(1.25, 2.0);
    const front = mul(F3, M(0, 2.56, 1.22, a, 0, 0)), back = mul(F3, M(0, 2.56, -1.22, -a, 0, 0));
    SB.add('metal', box(5.5, 0.1, 2.85), front, COL.rust);
    SB.add('metal', box(5.5, 0.1, 2.85), back, COL.rust2);
    for (let x = -2.65; x <= 2.7; x += 0.36) { SB.add('metal', box(0.045, 0.05, 2.85), mul(front, M(x, 0.07, 0)), '#6a3424'); SB.add('metal', box(0.045, 0.05, 2.85), mul(back, M(x, 0.07, 0)), '#5a3e30'); }
    SB.add('metal', box(1.4, 0.03, 1.1), mul(front, M(1.3, 0.07, 0.3, 0, 0.05, 0)), '#8c8a80'); // 덧댄 함석
    SB.add('metal', box(5.6, 0.14, 0.3), mul(F3, M(0, 3.28, 0)), '#5a3a2a');
    const tri = new THREE.Shape(); tri.moveTo(-2.0, 0); tri.lineTo(2.0, 0); tri.lineTo(0, 1.25); tri.closePath();
    const gable = new THREE.ExtrudeGeometry(tri, { depth: 0.1, bevelEnabled: false });
    SB.add('wood', gable, mul(F3, M(2.2, 2.0, 0, 0, Math.PI / 2, 0)), COL.gray);
    SB.add('wood', gable, mul(F3, M(-2.3, 2.0, 0, 0, Math.PI / 2, 0)), COL.gray);
    const rm = faceM(F3, c3, h3, '+x', 0, 1.55);
    const r = SB.add('room', new THREE.CircleGeometry(0.28, 18), mul(rm, M(0, 0, 0.012)), new THREE.Color(1.1, 1.1, 1.1));
    windows.push({ kind: 'room', start: r.start, count: r.count, base: 1.1, seed: 21 });
    SB.add('wood', new THREE.TorusGeometry(0.31, 0.05, 6, 18), mul(rm, M(0, 0, 0.04)), COL.cream);
  }
  addWindow(F3, c3, h3, '+z', -1.1, 0.1, 0.7, 0.8, 'room', { shutters: true, shutterColor: '#5e6f7a' });
  addWindow(F3, c3, h3, '+z', 0.95, 0.1, 0.7, 0.8, 'room');
  addWindow(F3, c3, h3, '-z', 0, 0.1, 0.6, 0.6, 'room');
  addWindow(F3, c3, h3, '-x', 0.6, 0.0, 0.6, 0.7, 'room', { shutters: 'left' });
  addPatch(F3, c3, h3, '+z', -0.1, -0.55, 0.6, 0.4, '#6c8a80');
  addPatch(F3, c3, h3, '-x', -1.0, -0.4, 0.5, 0.7, '#a2724e');
  // 다락 사다리 (데크 → 지붕)
  {
    const P = (x, y, z) => new V3(x, y, z).applyMatrix4(F3);
    for (const z of [-1.55, -1.05]) rod(SB, 'metal', P(2.42, 0, z), P(2.42, 2.4, z), 0.025, COL.iron);
    for (let y = 0.3; y < 2.4; y += 0.3) rod(SB, 'metal', P(2.42, y, -1.55), P(2.42, y, -1.05), 0.018, COL.rust);
  }

  // --- 굴뚝 (벽돌 + 함석 배기구) ---
  SB.add('brick', box(0.9, 9.1, 0.9), M(-3.6, 4.25, -1.0));
  SB.add('brick', box(1.05, 0.18, 1.05), M(-3.6, 8.75, -1.0), '#d0c0b0');
  SB.add('metal', cyl(0.22, 0.22, 1.3, 12), M(-3.6, 9.45, -1.0), COL.tin);
  for (const y of [9.05, 9.7]) SB.add('metal', cyl(0.245, 0.245, 0.06, 12), M(-3.6, y, -1.0), COL.rust);
  SB.add('metal', new THREE.ConeGeometry(0.44, 0.32, 12), M(-3.6, 10.36, -1.0), '#6f716e');
  for (let i = 0; i < 3; i++) { const a = i * 2.094; rod(SB, 'metal', new V3(-3.6 + Math.cos(a) * 0.2, 10.05, -1.0 + Math.sin(a) * 0.2), new V3(-3.6 + Math.cos(a) * 0.3, 10.25, -1.0 + Math.sin(a) * 0.3), 0.015, COL.iron); }
  SB.add('metal', box(0.5, 0.4, 0.4), M(-3.25, 1.6, -1.0), COL.tin);
  for (const y of [3.0, 6.2]) SB.add('metal', box(0.96, 0.08, 0.96), M(-3.6, y, -1.0), COL.iron);
  const SMOKE_EMIT = new V3(-3.6, 10.2, -1.0);

  // --- 동축 케이블, 전선, 애자 ---
  {
    const P2 = (x, y, z) => new V3(x, y, z).applyMatrix4(F2);
    const bundle = [P2(2.5, 2.85, -1.6), P2(3.5, 2.82, -2.9), P2(3.56, 1.6, -2.86), P2(3.3, 0.2, -2.7), new V3(3.2, 1.6, -2.6), new V3(2.9, 1.2, -2.58)];
    [[0, 0, 0], [0.07, 0.03, 0.04], [-0.06, 0.05, 0.03]].forEach(([a, b, c], i) => cable(SB, bundle.map(p => p.clone().add(new V3(a, b, c))), i ? 0.026 : 0.04, i === 2 ? '#3a2a20' : COL.black));
    const P3 = (x, y, z) => new V3(x, y, z).applyMatrix4(F3);
    cable(SB, [P3(-1.9, 6.0, 0.05), P3(-1.95, 3.5, 0.1), P3(-2.4, 2.2, 0.35), P3(-2.38, 0.6, 0.4), P2(-3.5, 2.5, 0.7), P2(-3.46, 1.8, 0.9), new V3(-3.18, 2.0, 0.9)], 0.03);
    for (const p of [P2(-3.46, 1.8, 0.9), P3(-2.38, 1.2, 0.4)]) insulator(SB, M(p.x, p.y, p.z, 0, 0, Math.PI / 2));
    // 철탑 ↔ 풍차 사이 장선 안테나
    const a = P2(2.5, 2.78 + 12.2, -2.1), b = P3(-1.9, 6.35, 0);
    cable(SB, sagPoints(a, b, 0.9, 14), 0.012, '#2a2622');
    insulator(SB, M(b.x + 0.25, b.y - 0.15, b.z, 0, 0, Math.PI / 2));
    // 1층 처마 밑 전선
    const wl = [new V3(-2.9, 2.42, 2.62), new V3(-0.4, 2.42, 2.62), new V3(2.6, 2.42, 2.62)];
    for (const p of wl) { SB.add('metal', box(0.04, 0.04, 0.25), M(p.x, p.y, p.z - 0.08), COL.iron); insulator(SB, M(p.x, p.y, p.z + 0.04)); }
    cable(SB, sagPoints(wl[0].clone().add(new V3(0, 0.25, 0.04)), wl[1].clone().add(new V3(0, 0.25, 0.04)), 0.18), 0.012);
    cable(SB, sagPoints(wl[1].clone().add(new V3(0, 0.25, 0.04)), wl[2].clone().add(new V3(0, 0.25, 0.04)), 0.22), 0.012);
  }

  // --- 온실 (데크 오른쪽 앞) ---
  {
    const P = (x, y, z) => new V3(x, y, z).applyMatrix4(F2);
    const x0 = 1.4, x1 = 3.5, z0 = 0.45, z1 = 2.9, y0 = 2.78, y1 = 4.28, yr = 4.83, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const fc = '#d7dccd';
    for (const x of [x0, cx, x1]) for (const z of [z0, z1]) if (x !== cx) rod(SB, 'metal', P(x, y0, z), P(x, y1, z), 0.03, fc);
    for (const x of [x0, x1]) for (const z of [z0 + 0.82, z0 + 1.64]) rod(SB, 'metal', P(x, y0, z), P(x, y1, z), 0.02, fc);
    for (const z of [z0, z1]) { rod(SB, 'metal', P(x0, y1, z), P(x1, y1, z), 0.025, fc); rod(SB, 'metal', P(x0, y1, z), P(cx, yr, z), 0.025, fc); rod(SB, 'metal', P(x1, y1, z), P(cx, yr, z), 0.025, fc); }
    for (const x of [x0, x1]) rod(SB, 'metal', P(x, y1, z0), P(x, y1, z1), 0.025, fc);
    rod(SB, 'metal', P(cx, yr, z0), P(cx, yr, z1), 0.03, fc);
    for (let z = z0 + 0.6; z < z1; z += 0.6) { rod(SB, 'metal', P(x0, y1, z), P(cx, yr, z), 0.015, fc); rod(SB, 'metal', P(x1, y1, z), P(cx, yr, z), 0.015, fc); }
    const wy = (y0 + y1) / 2, wh = y1 - y0 - 0.04, dd = z1 - z0, ww = x1 - x0;
    SB.add('glass', box(0.02, wh, dd), mul(F2, M(x0, wy, cz)));
    SB.add('glass', box(0.02, wh, dd), mul(F2, M(x1, wy, cz)));
    SB.add('glass', box(ww, wh, 0.02), mul(F2, M(cx, wy, z0)));
    SB.add('glass', box(ww, wh, 0.02), mul(F2, M(cx, wy, z1)));
    const ra = Math.atan2(yr - y1, ww / 2), rl = Math.hypot(yr - y1, ww / 2);
    SB.add('glass', box(rl, 0.02, dd), mul(F2, M(cx - ww / 4, (y1 + yr) / 2, cz, 0, 0, ra)));
    SB.add('glass', box(rl, 0.02, dd), mul(F2, M(cx + ww / 4, (y1 + yr) / 2, cz, 0, 0, -ra)));
    const tri = new THREE.Shape(); tri.moveTo(-ww / 2, 0); tri.lineTo(ww / 2, 0); tri.lineTo(0, yr - y1); tri.closePath();
    const tg = new THREE.ExtrudeGeometry(tri, { depth: 0.02, bevelEnabled: false });
    SB.add('glass', tg, mul(F2, M(cx, y1, z0 - 0.01))); SB.add('glass', tg, mul(F2, M(cx, y1, z1 - 0.01)));
    // 선반, 식물, 오래된 수신기
    for (const x of [x0 + 0.3, x1 - 0.3]) for (const y of [3.35, 3.85]) SB.add('wood', box(0.45, 0.05, dd - 0.3), mul(F2, M(x, y, cz)), '#6a4a30');
    const pr = rng(9);
    for (let i = 0; i < 12; i++) {
      const x = i % 2 ? x0 + 0.3 : x1 - 0.3, y = i % 4 < 2 ? 3.38 : 3.88, z = z0 + 0.35 + Math.floor(i / 2) * 0.33;
      SB.add('metal', cyl(0.09, 0.07, 0.14, 8), mul(F2, M(x, y + 0.07, z)), '#9a5a3a');
      SB.add('plant', new THREE.IcosahedronGeometry(0.13 + pr() * 0.1, 0), mul(F2, M(x, y + 0.25, z, pr(), pr(), 0, 1, 1.2 + pr() * 0.5, 1)), pr() > 0.5 ? '#4d6b35' : '#6d8a3e');
    }
    SB.add('plant', new THREE.ConeGeometry(0.28, 1.0, 6), mul(F2, M(cx + 0.4, y0 + 0.6, z1 - 0.4)), '#3f5a2c');
    const radioCols = ['#6b4a30', '#c9b48a', '#3d4a42', '#8a3a2a', '#b8a070'];
    for (let i = 0; i < 5; i++) {
      const y = y0 + 0.16 + i * 0.3, rz = cz - 0.2 + (i % 2) * 0.06;
      SB.add('wood', box(0.55 - i * 0.04, 0.29, 0.34), mul(F2, M(cx - 0.1, y, rz, 0, (i % 3 - 1) * 0.08, 0)), radioCols[i]);
      const r = SB.add('tube', new THREE.PlaneGeometry(0.24, 0.1), mul(F2, M(cx - 0.1, y + 0.03, rz + 0.172, 0, (i % 3 - 1) * 0.08, 0)), new THREE.Color(0.5, 0.5, 0.5));
      windows.push({ kind: 'tube', start: r.start, count: r.count, base: 0.5, seed: 40 + i });
    }
    SB.add('lamp', new THREE.SphereGeometry(0.07, 10, 8), mul(F2, M(cx, 4.5, cz)));
    rod(SB, 'metal', P(cx, 4.55, cz), P(cx, yr, cz), 0.006, COL.black);
  }

  // --- 위성 접시 (데크 왼쪽 앞, 녹슨 파라볼라) ---
  {
    const base = new V3(-2.7, 2.78, 2.35).applyMatrix4(F2);
    rod(SB, 'metal', base, base.clone().add(new V3(0, 0.95, 0)), 0.05, COL.iron);
    const dir = new V3(0.35, 0.75, 0.55).normalize();
    const dg = new THREE.SphereGeometry(0.62, 18, 6, 0, Math.PI * 2, 0, 0.62); dg.translate(0, -0.62, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, -1, 0), dir);
    const center = base.clone().add(new V3(0, 1.05, 0));
    SB.add('metal2', dg, new THREE.Matrix4().compose(center, q, new V3(1, 1, 1)), '#8a5a3e');
    rod(SB, 'metal', center, center.clone().addScaledVector(dir, 0.62), 0.015, COL.iron);
    SB.add('metal', box(0.09, 0.09, 0.14), new THREE.Matrix4().compose(center.clone().addScaledVector(dir, 0.64), q, new V3(1, 1, 1)), COL.white);
  }

  SB.build(body, mats, GLOW_KEYS);
  const glowMeshes = {};
  body.children.forEach(m => { if (m.material === mats.tube) glowMeshes.tube = m; if (m.material === mats.studio) glowMeshes.studio = m; if (m.material === mats.room) glowMeshes.room = m; });

  /* =====================================================================
     부속물 (애니메이션 그룹)
     ===================================================================== */
  function placeIn(parent, obj, F, local) {
    const m = mul(F, local); m.decompose(obj.position, obj.quaternion, obj.scale); parent.add(obj); return obj;
  }

  // --- 송신 안테나 탑 ---
  const tower = placeIn(body, new THREE.Group(), F2, M(2.5, 2.78, -2.1));
  const towerBaseQ = tower.quaternion.clone();
  const TOWER_H = 14;
  let beaconTop, beaconMid;
  {
    const B = new Builder(), H = TOWER_H, b0 = 0.62, b1 = 0.15;
    const corner = (i, y) => { const s = b0 + (b1 - b0) * (y / H); const sx = (i === 0 || i === 3) ? -1 : 1, sz = i < 2 ? -1 : 1; return new V3(sx * s, y, sz * s); };
    for (let k = 0; k < H; k++) {
      const col = Math.floor(k / 2) % 2 === 0 ? COL.red : COL.white;
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        rod(B, 'metal', corner(i, k), corner(i, k + 1), 0.05 * (1 - k / H * 0.5), col);
        rod(B, 'metal', corner(i, k + 1), corner(j, k + 1), 0.022, col);
        rod(B, 'metal', corner(i, k), corner(j, k + 1), 0.016, col, 4);
        rod(B, 'metal', corner(j, k), corner(i, k + 1), 0.016, col, 4);
      }
    }
    B.add('metal', box(1.6, 0.2, 1.6), M(0, 0.1, 0), COL.iron);
    B.add('metal', box(0.5, 0.06, 0.5), M(0, H, 0), COL.iron);
    rod(B, 'metal', new V3(0, H, 0), new V3(0, H + 1.3, 0), 0.03, COL.tin);
    for (const [y, l] of [[12.4, 1.3], [11.0, 1.6], [9.6, 1.9]]) { rod(B, 'metal', new V3(-l, y, 0), new V3(l, y, 0), 0.02, COL.tin); rod(B, 'metal', new V3(0, y - 0.5, -l * 0.7), new V3(0, y - 0.5, l * 0.7), 0.02, COL.tin); }
    for (const x of [-0.25, 0.25]) B.add('metal', cyl(0.06, 0.06, 0.4, 8), M(x, H + 0.15, 0), '#2a2a2a');
    // 지지 와이어
    const anchors = [new V3(3.55, 2.85, -2.95), new V3(3.55, 2.85, 0.25), new V3(-1.1, 2.78, -0.7).add(new V3(2.3, 3.2, 0).applyAxisAngle(_up, -0.08))];
    const base = new V3(2.5, 2.78, -2.1);
    for (const a of anchors) {
      const la = a.clone().sub(base);
      rod(B, 'metal', new V3(0, 10, 0), la, 0.012, '#2a2624', 4);
      rod(B, 'metal', new V3(0, 13.4, 0), la, 0.012, '#2a2624', 4);
      insulator(B, M(la.x, la.y, la.z));
    }
    B.build(tower, mats);
    const bm = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.06, 0.03) });
    beaconTop = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), bm()); beaconTop.position.set(0, H + 1.45, 0); tower.add(beaconTop);
    beaconMid = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), bm()); beaconMid.position.set(0.5, 7.1, 0.5); tower.add(beaconMid);
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.4, 8, 1, true), new THREE.MeshStandardMaterial({ color: '#333', wireframe: true }));
    cage.position.copy(beaconTop.position); tower.add(cage);
  }

  // --- ON AIR 재질 참조, 확성기 혼 ---
  const horns = [];
  {
    const prof = []; for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(0.05 + 0.44 * Math.pow(t, 2.6), t * 1.05)); }
    const hornGeo = new THREE.LatheGeometry(prof, 18);
    const defs = [
      { p: new V3(-3.5, 2.55, 2.9), d: new V3(-0.7, -0.25, 0.7) },
      { p: new V3(3.62, 2.55, -0.6), d: new V3(1, -0.18, -0.15) },
      { p: new V3(0.8, 2.55, -3.0), d: new V3(0.25, -0.2, -1) },
    ];
    for (const def of defs) {
      const g = placeIn(body, new THREE.Group(), F2, M(def.p.x, def.p.y, def.p.z));
      const B = new Builder();
      const q = new THREE.Quaternion().setFromUnitVectors(_up, def.d.clone().normalize());
      const hm = new THREE.Matrix4().compose(new V3(0, -0.15, 0), q, new V3(1, 1, 1));
      B.add('metal2', hornGeo, hm, '#6d7466');
      B.add('metal', new THREE.TorusGeometry(0.49, 0.025, 6, 18), mul(hm, M(0, 1.05, 0, Math.PI / 2, 0, 0)), '#4a5048');
      B.add('metal', cyl(0.12, 0.15, 0.3, 10), mul(hm, M(0, -0.12, 0)), COL.black);
      rod(B, 'metal', new V3(0, -0.15, 0), new V3(0, 0.15, 0), 0.03, COL.iron);
      B.build(g, mats);
      horns.push({ g, q0: g.quaternion.clone(), x: 0, z: 0, vx: 0, vz: 0 });
    }
  }

  // --- 풍차 (소형 풍력 발전기) ---
  let rotor;
  {
    const g = placeIn(body, new THREE.Group(), F3, M(-1.9, 3.25, 0));
    const B = new Builder();
    rod(B, 'metal', new V3(0, 0, 0), new V3(0, 3.0, 0), 0.07, COL.iron);
    for (const [x, z] of [[0.55, 0.55], [-0.55, 0.55], [0, -0.7]]) rod(B, 'metal', new V3(0, 1.1, 0), new V3(x, -0.3, z), 0.025, COL.iron);
    B.add('metal', box(0.3, 0.3, 0.75), M(0, 3.05, 0.05), '#5d6157');
    rod(B, 'metal', new V3(0, 3.05, -0.3), new V3(0, 3.15, -1.4), 0.025, COL.iron);
    B.add('metal', box(0.03, 0.62, 0.85), M(0, 3.2, -1.7), COL.red);
    B.build(g, mats);
    rotor = new THREE.Group(); rotor.position.set(0, 3.05, 0.48); g.add(rotor);
    const RB = new Builder();
    RB.add('metal', new THREE.ConeGeometry(0.13, 0.3, 10), M(0, 0, 0.12, Math.PI / 2, 0, 0), COL.white);
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3, bm = mul(M(0, 0, 0, 0, 0, a), M(0, 0.85, 0, 0, 0.28, 0));
      RB.add('wood', box(0.22, 1.5, 0.035), bm, COL.cream);
      RB.add('wood', box(0.22, 0.3, 0.04), mul(bm, M(0, 0.62, 0)), COL.red);
    }
    RB.build(rotor, mats);
  }

  // --- 망원경 (철탑 옆 관측대) ---
  let teleYaw, telePitch;
  {
    const g = placeIn(body, new THREE.Group(), F2, M(2.75, 2.78, -0.5));
    const B = new Builder();
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.3; rod(B, 'metal', new V3(0, 1.0, 0), new V3(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45), 0.025, COL.brass); }
    B.add('metal', cyl(0.07, 0.07, 0.12, 10), M(0, 1.02, 0), COL.iron);
    B.build(g, mats);
    teleYaw = new THREE.Group(); teleYaw.position.set(0, 1.1, 0); g.add(teleYaw);
    telePitch = new THREE.Group(); teleYaw.add(telePitch);
    const TB = new Builder();
    TB.add('metal', cyl(0.1, 0.12, 1.4, 14), M(0, 0, 0.25, Math.PI / 2, 0, 0), COL.brass);
    TB.add('metal', cyl(0.14, 0.14, 0.32, 14), M(0, 0, 0.98, Math.PI / 2, 0, 0), '#3a2e22');
    TB.add('metal', cyl(0.035, 0.035, 0.22, 8), M(0, 0.05, -0.52, Math.PI / 2 - 0.5, 0, 0), COL.black);
    TB.add('metal', cyl(0.03, 0.03, 0.5, 8), M(0.13, 0.12, 0.3, Math.PI / 2, 0, 0), COL.iron);
    TB.add('metal', box(0.1, 0.1, 0.12), M(0, -0.05, 0), COL.iron);
    TB.build(telePitch, mats);
  }

  /* =====================================================================
     다리 (닭발형 4족 기계 다리 + 2-bone IK)
     ===================================================================== */
  function limbGeo(len, r0, r1, o = {}) {
    const B = new Builder();
    B.add('k', cyl(r1, r0, len, 10), M(0, len / 2, 0), o.color || '#3b3430');
    if (o.collar !== false) { B.add('k', cyl(r0 * 1.3, r0 * 1.3, 0.14, 10), M(0, 0.12, 0), '#8f703f'); B.add('k', cyl(r1 * 1.3, r1 * 1.3, 0.12, 10), M(0, len - 0.1, 0), '#8f703f'); }
    const nr = o.rivets ?? 8;
    if (nr) for (const yy of [0.32, len - 0.3]) { const rr = lerp(r0, r1, yy / len) * 1.02; for (let i = 0; i < nr; i++) { const a = i / nr * Math.PI * 2; B.add('k', new THREE.SphereGeometry(0.022, 5, 4), M(Math.cos(a) * rr, yy, Math.sin(a) * rr), '#7a6a55'); } }
    if (o.plate) B.add('k', box(r0 * 1.1, len * 0.35, 0.03), M(0, len * 0.5, lerp(r0, r1, 0.5) + 0.006), '#9c3f2c');
    return B.merged('k');
  }
  function hubGeo(r) {
    const B = new Builder();
    B.add('k', cyl(r, r, 0.36, 14), null, '#9a7a46');
    B.add('k', cyl(r * 0.5, r * 0.5, 0.46, 10), null, '#2e2a26');
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; B.add('k', cyl(0.03, 0.03, 0.42, 6), M(Math.cos(a) * r * 0.75, 0, Math.sin(a) * r * 0.75), '#3a3430'); }
    return B.merged('k');
  }
  const LEN = { thigh: 2.05, shin: 2.35, meta: 1.15 };
  const LG = {
    thigh: limbGeo(LEN.thigh, 0.2, 0.15, { plate: true }), shin: limbGeo(LEN.shin, 0.16, 0.11), meta: limbGeo(LEN.meta, 0.12, 0.1),
    pOuter: limbGeo(1.1, 0.08, 0.08, { rivets: 6, color: '#5a4a3a', collar: false }),
    pRod: (() => { const g = cyl(0.038, 0.038, 1.25, 8); g.translate(0, 0.625, 0); const B = new Builder(); B.add('k', g, null, '#c8c4b8'); return B.merged('k'); })(),
    hub: hubGeo(0.27), hubS: hubGeo(0.19),
    pad: (() => { const B = new Builder(); B.add('k', new THREE.SphereGeometry(0.3, 12, 8), M(0, 0.15, 0, 0, 0, 0, 1, 0.5, 1.2), '#3b3430'); B.add('k', cyl(0.14, 0.18, 0.2, 10), M(0, 0.28, -0.05), '#8f703f'); return B.merged('k'); })(),
    toe1: (() => { const g = limbGeo(0.55, 0.085, 0.065, { rivets: 0, collar: false }); g.applyMatrix4(M(0, 0, 0, Math.PI / 2, 0, 0)); return g; })(),
    claw: (() => { const g = new THREE.ConeGeometry(0.06, 0.32, 6); g.translate(0, 0.16, 0); g.rotateX(Math.PI / 2); const B = new Builder(); B.add('k', g, null, '#2a2522'); return B.merged('k'); })(),
  };
  const legsGroup = new THREE.Group(); scene.add(legsGroup);
  const mk = g => { const m = new THREE.Mesh(g, mats.iron); m.castShadow = true; m.receiveShadow = true; legsGroup.add(m); return m; };
  const LEGS = [
    { hip: new V3(-2.5, -0.6, 2.0), neutral: new V3(-3.15, 0, 2.3), off: 0.0, side: -1, front: 1 },
    { hip: new V3(2.5, -0.6, 2.0), neutral: new V3(3.15, 0, 2.3), off: 0.5, side: 1, front: 1 },
    { hip: new V3(-2.5, -0.6, -2.0), neutral: new V3(-3.15, 0, -1.7), off: 0.5, side: -1, front: -1 },
    { hip: new V3(2.5, -0.6, -2.0), neutral: new V3(3.15, 0, -1.7), off: 0.0, side: 1, front: -1 },
  ];
  for (const L of LEGS) {
    L.m = { thigh: mk(LG.thigh), shin: mk(LG.shin), meta: mk(LG.meta), pOuter: mk(LG.pOuter), pRod: mk(LG.pRod), hHip: mk(LG.hub), hKnee: mk(LG.hub), hAnkle: mk(LG.hubS) };
    const foot = new THREE.Group(); legsGroup.add(foot); L.footGroup = foot;
    const pad = new THREE.Mesh(LG.pad, mats.iron); pad.castShadow = true; foot.add(pad);
    L.toes = [];
    for (const [ang, zoff, s] of [[-0.55, 0.12, 1], [0, 0.16, 1.1], [0.55, 0.12, 1], [Math.PI, 0.18, 0.7]]) {
      const p1 = new THREE.Group(); p1.position.set(Math.sin(ang) * zoff, 0.14, Math.cos(ang) * zoff); p1.rotation.y = ang; p1.scale.setScalar(s); foot.add(p1);
      const p1b = new THREE.Group(); p1.add(p1b);
      const t1 = new THREE.Mesh(LG.toe1, mats.iron); t1.castShadow = true; p1b.add(t1);
      const p2 = new THREE.Group(); p2.position.set(0, 0, 0.55); p1b.add(p2);
      const t2 = new THREE.Mesh(LG.claw, mats.iron); t2.castShadow = true; p2.add(t2);
      L.toes.push({ p1b, p2 });
    }
    Object.assign(L, { foot: new V3(), start: new V3(), target: new V3(), swinging: false, plantYaw: 0, startYaw: 0, footYaw: 0, lift: 0 });
  }

  /* =====================================================================
     파티클 · 전파
     ===================================================================== */
  // --- 굴뚝 연기 (빌보드 포인트 스프라이트) ---
  const SMOKE_N = 60;
  const smokePos = new Float32Array(SMOKE_N * 3), smokeAge = new Float32Array(SMOKE_N).fill(1), smokeSeed = new Float32Array(SMOKE_N), smokeVel = new Float32Array(SMOKE_N * 3);
  for (let i = 0; i < SMOKE_N; i++) smokeSeed[i] = Math.random();
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('aAge', new THREE.BufferAttribute(smokeAge, 1));
  smokeGeo.setAttribute('aSeed', new THREE.BufferAttribute(smokeSeed, 1));
  const pointScale = { value: 600 };
  const smokeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: pointScale, uLit: { value: new THREE.Color('#f0a882') }, uDark: { value: new THREE.Color('#4a3a48') }, uFogCol: shared.uFogCol, uFogDensity: shared.uFogDensity },
    vertexShader: `attribute float aAge; attribute float aSeed; uniform float uScale; varying float vAge, vSeed, vDepth;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); float size = mix(0.7, 4.6, sqrt(aAge));
        gl_PointSize = aAge >= 1.0 ? 0.0 : size*uScale/max(-mv.z, 0.1); gl_Position = projectionMatrix*mv; vAge = aAge; vSeed = aSeed; vDepth = -mv.z; }`,
    fragmentShader: `uniform vec3 uLit, uDark, uFogCol; uniform float uFogDensity; varying float vAge, vSeed, vDepth;
      void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c);
        float n = sin((c.x + vSeed)*13.0)*sin((c.y - vSeed*2.0)*11.0)*0.07;
        float a = smoothstep(0.5, 0.12, r + n) * pow(1.0 - vAge, 1.4) * smoothstep(0.0, 0.06, vAge) * 0.42;
        vec3 col = mix(uDark, uLit, clamp(0.85 - gl_PointCoord.y*0.7 + vAge*0.2, 0.0, 1.0));
        float f = 1.0 - exp(-uFogDensity*uFogDensity*vDepth*vDepth); col = mix(col, uFogCol, f);
        gl_FragColor = vec4(col, a); }`,
  });
  const smoke = new THREE.Points(smokeGeo, smokeMat); smoke.frustumCulled = false; scene.add(smoke);
  let smokePtr = 0, smokeTimer = 0;

  // --- 반딧불이 / 꽃가루 ---
  {
    const N = isMobile ? 160 : 380, off = new Float32Array(N * 3), seed = new Float32Array(N), fr = rng(77);
    for (let i = 0; i < N; i++) { off[i * 3] = (fr() - 0.5) * 50; off[i * 3 + 1] = fr(); off[i * 3 + 2] = (fr() - 0.5) * 50; seed[i] = fr(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(off, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: Object.assign({ uScale: pointScale }, shared),
      vertexShader: `uniform float uTime, uCell, uTexN, uScale; uniform vec2 uCenter, uOrigin; uniform sampler2D uHeight; uniform vec3 uCam;
        attribute float aSeed; varying float vA;
        void main(){
          float T = 50.0; vec2 o = position.xz;
          vec2 xz = o + T*floor((uCenter - o)/T + 0.5);
          xz += vec2(sin(uTime*0.31 + aSeed*31.0), cos(uTime*0.27 + aSeed*17.0))*1.3;
          float gy = texture2D(uHeight, ((xz - uOrigin)/uCell + 0.5)/uTexN).r;
          vec3 w = vec3(xz.x, gy + 0.35 + position.y*2.6 + sin(uTime*0.7 + aSeed*12.0)*0.3, xz.y);
          vec4 mv = viewMatrix*vec4(w,1.0); gl_Position = projectionMatrix*mv;
          float tw = pow(0.5 + 0.5*sin(uTime*(1.2 + aSeed*1.6) + aSeed*40.0), 3.0);
          float d = -mv.z; vA = tw * (1.0 - smoothstep(22.0, 40.0, d)) * smoothstep(0.5, 2.0, d) * (1.0 - smoothstep(T*0.4, T*0.5, length(xz - uCenter)));
          gl_PointSize = max(1.5, 0.11*uScale/max(d,0.1));
        }`,
      fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, r)*vA; gl_FragColor = vec4(vec3(2.6, 1.7, 0.6), a); }`,
    });
    const flies = new THREE.Points(g, m); flies.frustumCulled = false; scene.add(flies);
  }

  // --- 전파 링 (가산 블렌딩) ---
  const RING_N = 6, rings = [];
  {
    const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2);
    for (let i = 0; i < RING_N; i++) {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
        uniforms: { uAlpha: { value: 0 }, uWidth: { value: 0.03 }, uColor: { value: new THREE.Color(1.3, 0.55, 0.42) } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `uniform float uAlpha, uWidth; uniform vec3 uColor; varying vec2 vUv;
          void main(){ float r = length(vUv*2.0 - 1.0); float band = exp(-pow((r - 0.94)/uWidth, 2.0));
            float inner = (1.0 - smoothstep(0.0, 0.94, r))*0.04; float a = (band + inner)*uAlpha*step(r, 1.0);
            gl_FragColor = vec4(uColor, a); }`,
      });
      const mesh = new THREE.Mesh(g, m); mesh.visible = false; mesh.frustumCulled = false; scene.add(mesh);
      rings.push({ mesh, age: 1 });
    }
  }
  let ringPtr = 0, ringTimer = 0.5, burst = 0;
  _on(window, 'kwlk-tune', () => { burst = 3.0; });

  /* ---------- 전신주 ---------- */
  const POLE_SP = 30, POLE_N = 11;
  const poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const poleGeo = (() => {
    const B = new Builder();
    B.add('k', cyl(0.12, 0.17, 8.5, 7), M(0, 4.25, 0), '#4a3a2e');
    B.add('k', box(2.2, 0.14, 0.14), M(0, 7.9, 0), '#3e3026');
    for (const x of [-0.9, 0, 0.9]) insulator({ add: (k, g, m, c) => B.add('k', g, m, c) }, M(x, 7.97, 0));
    return B.merged('k');
  })();
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, POLE_N); poles.frustumCulled = false; scene.add(poles);
  const wireGeo = new THREE.BufferGeometry();
  const WSEG = 12, wirePos = new Float32Array((POLE_N - 1) * 3 * WSEG * 2 * 3);
  wireGeo.setAttribute('position', new THREE.BufferAttribute(wirePos, 3));
  const wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: '#2a2024' })); wires.frustumCulled = false; scene.add(wires);
  let poleKey = null;
  function updatePoles(stationZ) {
    const k0 = Math.round(stationZ / POLE_SP);
    if (k0 === poleKey) return; poleKey = k0;
    const tops = [], dummy = new THREE.Object3D();
    for (let i = 0; i < POLE_N; i++) {
      const z = (k0 + i - 5) * POLE_SP, x = 16 * Math.sin(-z * 0.011) - 30, y = heightAt(x, z) - 0.2;
      dummy.position.set(x, y, z); dummy.rotation.set(0, 0.08, (hash2(k0 + i, 3) - 0.5) * 0.06); dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix); tops.push(new V3(x, y + 8.2, z));
    }
    poles.instanceMatrix.needsUpdate = true;
    let w = 0;
    for (let i = 0; i < POLE_N - 1; i++) for (const dx of [-0.9, 0, 0.9]) {
      const a = tops[i].clone().add(new V3(dx, 0, 0)), b = tops[i + 1].clone().add(new V3(dx, 0, 0)), pts = sagPoints(a, b, 0.9, WSEG);
      for (let s = 0; s < WSEG; s++) { wirePos.set([pts[s].x, pts[s].y, pts[s].z, pts[s + 1].x, pts[s + 1].y, pts[s + 1].z], w); w += 6; }
    }
    wireGeo.attributes.position.needsUpdate = true;
  }

  /* =====================================================================
     포스트프로세싱
     ===================================================================== */
  const rt = new THREE.WebGLRenderTarget(VW() * DPR, VH() * DPR, { type: THREE.HalfFloatType, samples: isMobile ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(VW(), VH()), CONFIG.bloom.strength, CONFIG.bloom.radius, CONFIG.bloom.threshold);
  if (isMobile) { const os = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => os(Math.round(w * 0.5), Math.round(h * 0.5)); }
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const filmPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: CONFIG.post.grain }, uVig: { value: CONFIG.post.vignette } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5;
        float v = smoothstep(0.9, 0.25, length(d*vec2(1.15,1.0))*uVig); c.rgb *= mix(0.62, 1.0, v);
        float g = fract(sin(dot(vUv*vec2(1234.5,987.6) + fract(uTime)*91.7, vec2(12.9898,78.233)))*43758.5453);
        c.rgb += (g - 0.5)*uGrain; gl_FragColor = c; }`,
  });
  composer.addPass(filmPass);

  /* =====================================================================
     스크롤 · 카메라
     ===================================================================== */
  let scrollT = opts.getT(), scrollTarget = scrollT;
  const mouse = new THREE.Vector2(), mouseS = new THREE.Vector2();
  _on(window, 'pointermove', (e: PointerEvent) => { mouse.set(e.clientX / VW() * 2 - 1, e.clientY / VH() * 2 - 1); }, { passive: true });
  const cam = {};
  function camKey(t) {
    const i = Math.min(Math.floor(t), CAM_KEYS.length - 2), f = easeInOutCubic(clamp(t - i, 0, 1)), a = CAM_KEYS[i], b = CAM_KEYS[i + 1];
    for (const k of ['az', 'dist', 'h', 'tx', 'ty', 'tz', 'fov']) cam[k] = lerp(a[k], b[k], f);
  }
  function applyFilm() {
    const shift = VW() >= 1024 ? CONFIG.screenShift : 0;
    const widthNear = 2 * Math.tan(deg(camera.fov / 2)) * camera.aspect;
    camera.filmOffset = -shift * widthNear * camera.getFilmWidth();
    camera.updateProjectionMatrix();
  }
  function resize() {
    renderer.setSize(Math.max(1, VW()), Math.max(1, VH()));
    camera.aspect = VW() / VH();
    composer.setSize(VW(), VH());
  }

  /* =====================================================================
     루프
     ===================================================================== */
  const st = { s: 0, phase: 0.13, yaw: Math.PI, rootY: 0, bounceY: 0, bounceV: 0, pitch: 0, roll: 0, gust: 1 };
  const tw = { x: 0, z: 0, vx: 0, vz: 0, px: 0, pz: 0 }; // 철탑 2차 모션 스프링
  const tele = { yaw: 0.4, pitch: 0.25, ty: 0.4, tp: 0.25, timer: 2 };
  let time = 0;
  const tmp = new V3(), tmp2 = new V3(), fwd = new V3(), right = new V3(), pole = new V3(), hipW = new V3(), knee = new V3(), ankle = new V3(), padC = new V3();
  const dA = new V3(), dB = new V3(), axis = new V3(), footFwd = new V3(), bodyInv = new THREE.Matrix4(), beaconW = new V3();
  const camPos = new V3(), camTgt = new V3();
  const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

  function solveIK(a, c, l1, l2, poleV, outB, outC) {
    dA.subVectors(c, a); let len = dA.length();
    len = clamp(len, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    dA.normalize(); outC.copy(a).addScaledVector(dA, len);
    const cosA = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    dB.copy(poleV).addScaledVector(dA, -poleV.dot(dA)).normalize();
    outB.copy(a).addScaledVector(dA, l1 * cosA).addScaledVector(dB, l1 * sinA);
  }
  function orient(obj, p, q) { obj.position.copy(p); tmp.subVectors(q, p).normalize(); obj.quaternion.setFromUnitVectors(_up, tmp); }

  function placeRoot(dt, first) {
    pathPos(st.s, tmp); root.position.x = tmp.x; root.position.z = tmp.z;
    pathDir(st.s, fwd);
    st.yaw = first ? Math.atan2(fwd.x, fwd.z) : lerpAngle(st.yaw, Math.atan2(fwd.x, fwd.z), 1 - Math.exp(-3 * dt));
    root.rotation.y = st.yaw;
    fwd.set(Math.sin(st.yaw), 0, Math.cos(st.yaw)); right.set(Math.cos(st.yaw), 0, -Math.sin(st.yaw));
    // 다리 기준점의 지면 높이 → 몸체 높이/기울기
    const hs = LEGS.map(L => { tmp2.copy(L.neutral).applyAxisAngle(_up, st.yaw).add(root.position); return heightAt(tmp2.x, tmp2.z); });
    const avg = (hs[0] + hs[1] + hs[2] + hs[3]) / 4;
    st.rootY = first ? avg : damp(st.rootY, avg, 4, dt);
    root.position.y = st.rootY;
    const pitchT = -Math.atan(((hs[0] + hs[1]) - (hs[2] + hs[3])) / 2 / 4.0) * 0.6;
    const rollT = Math.atan(((hs[1] + hs[3]) - (hs[0] + hs[2])) / 2 / 6.3) * 0.6;
    st.pitch = first ? pitchT : damp(st.pitch, pitchT, 3, dt); st.roll = first ? rollT : damp(st.roll, rollT, 3, dt);
  }

  function initFeet() {
    placeRoot(0, true); root.updateMatrixWorld(true);
    const W = CONFIG.walk;
    for (const L of LEGS) {
      const p = (st.phase + L.off) % 1;
      tmp.copy(L.neutral); root.localToWorld(tmp);
      if (p < W.duty) { L.foot.copy(tmp).addScaledVector(fwd, W.speed * W.cycle * (W.duty / 2 - p)); L.swinging = false; }
      else { const s = (p - W.duty) / (1 - W.duty); L.foot.copy(tmp).addScaledVector(fwd, W.speed * W.cycle * (-W.duty / 2 - s * (1 - W.duty))); L.swinging = true; L.start.copy(L.foot); }
      L.foot.y = heightAt(L.foot.x, L.foot.z); L.plantYaw = L.startYaw = L.footYaw = st.yaw;
    }
  }

  function onLand(L) {
    st.bounceV -= 0.32 * RM;
    tw.vx += 0.035 * RM; tw.vz += 0.03 * L.side * L.front * RM;
    horns.forEach((h, i) => { h.vx += (0.05 + i * 0.01) * RM; h.vz += 0.04 * L.side * RM; });
  }

  function updateStation(dt) {
    const W = CONFIG.walk;
    st.s += W.speed * dt;
    st.phase = (st.phase + dt / W.cycle) % 1;
    placeRoot(dt, false);
    // 몸체 출렁임 · 롤링
    st.bounceV += (-60 * st.bounceY - 9 * st.bounceV) * dt; st.bounceY += st.bounceV * dt;
    const ph = st.phase * Math.PI * 2;
    const bob = -W.bob * Math.cos(ph * 2) * RM;
    const sway = W.roll * Math.sin(ph) * RM;
    body.position.y = W.legHeight + bob + st.bounceY;
    body.rotation.set(st.pitch + 0.008 * Math.sin(ph * 2 + 1) * RM, 0, st.roll + sway);
    root.updateMatrixWorld(true);
    // 2차 모션: 철탑은 몸체 기울기를 늦게 따라간다
    const bx = body.rotation.x, bz = body.rotation.z;
    tw.vx += (-14 * (tw.x - bx) - 2.4 * tw.vx) * dt; tw.x += tw.vx * dt;
    tw.vz += (-14 * (tw.z - bz) - 2.4 * tw.vz) * dt; tw.z += tw.vz * dt;
    tower.quaternion.copy(towerBaseQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((tw.x - bx) * 1.6, 0, (tw.z - bz) * 1.6)));
    for (const h of horns) {
      h.vx += (-40 * h.x - 3.5 * h.vx) * dt; h.x += h.vx * dt; h.vz += (-40 * h.z - 3.5 * h.vz) * dt; h.z += h.vz * dt;
      h.g.quaternion.copy(h.q0).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(h.x * 0.5, 0, h.z * 0.5)));
    }
    // 다리
    const swingDur = (1 - W.duty) * W.cycle;
    LEGS.forEach((L, li) => {
      const p = (st.phase + L.off) % 1;
      tmp.copy(L.neutral); root.localToWorld(tmp); tmp.y = heightAt(tmp.x, tmp.z);
      if (p < W.duty) {
        if (L.swinging) { L.swinging = false; L.foot.copy(L.target); L.plantYaw = L.footYaw; onLand(L); }
        L.lift = 0;
      } else {
        const s = (p - W.duty) / (1 - W.duty);
        if (!L.swinging) { L.swinging = true; L.start.copy(L.foot); L.startYaw = L.plantYaw; }
        const remain = (1 - s) * swingDur + W.duty * W.cycle * 0.5;
        L.target.copy(tmp).addScaledVector(fwd, W.speed * remain); L.target.y = heightAt(L.target.x, L.target.z);
        const e = smooth(s);
        L.foot.lerpVectors(L.start, L.target, e); L.foot.y += Math.sin(Math.PI * s) * W.stepHeight * (0.8 + 0.4 * Math.sin(Math.PI * s));
        L.lift = Math.sin(Math.PI * s); L.footYaw = lerpAngle(L.startYaw, st.yaw, e);
      }
      // IK
      hipW.copy(L.hip); body.localToWorld(hipW);
      footFwd.set(Math.sin(L.footYaw), 0, Math.cos(L.footYaw));
      padC.copy(L.foot); padC.y += 0.16;
      const ang = 0.38 + 0.5 * L.lift;
      ankle.copy(padC).addScaledVector(_up, Math.cos(ang) * LEN.meta).addScaledVector(footFwd, -Math.sin(ang) * LEN.meta);
      pole.copy(fwd).addScaledVector(right, L.side * 0.35).addScaledVector(_up, 0.1);
      solveIK(hipW, ankle, LEN.thigh, LEN.shin, pole, knee, ankle);
      const m = L.m;
      orient(m.thigh, hipW, knee); orient(m.shin, knee, ankle); orient(m.meta, ankle, padC);
      // 관절 허브
      tmp.subVectors(knee, hipW).normalize(); tmp2.subVectors(ankle, knee).normalize();
      axis.crossVectors(tmp, tmp2); if (axis.lengthSq() < 1e-6) axis.copy(right); axis.normalize();
      m.hHip.position.copy(hipW); m.hHip.quaternion.setFromUnitVectors(_up, right);
      m.hKnee.position.copy(knee); m.hKnee.quaternion.setFromUnitVectors(_up, axis);
      m.hAnkle.position.copy(ankle); m.hAnkle.quaternion.setFromUnitVectors(_up, axis);
      // 피스톤 (무릎을 가로지르는 유압 실린더)
      const sideOff = axis.clone().multiplyScalar(0.26 * (axis.dot(right) * L.side >= 0 ? 1 : -1));
      const pA = hipW.clone().addScaledVector(tmp, 0.6).add(sideOff), pB = knee.clone().addScaledVector(tmp2, 1.15).add(sideOff);
      orient(m.pOuter, pA, pB); orient(m.pRod, pB, pA);
      // 발과 발가락
      L.footGroup.position.copy(L.foot); L.footGroup.rotation.set(0, L.footYaw, 0);
      for (let i = 0; i < 4; i++) { const t = L.toes[i]; t.p1b.rotation.x = 0.22 + L.lift * 0.55; t.p2.rotation.x = 0.35 + L.lift * 0.9; }
      // 풀 누르기용 접지 가중치
      const gnd = heightAt(L.foot.x, L.foot.z);
      feetU[li].set(L.foot.x, L.foot.z, 1 - clamp((L.foot.y - gnd) / 0.5, 0, 1), 0);
    });
  }

  function updateCamera(dt) {
    scrollTarget = opts.getT();
    scrollT = damp(scrollT, scrollTarget, reduceMotion ? 8 : 3.2, dt);
    camKey(scrollT);
    mouseS.lerp(mouse, 1 - Math.exp(-2.5 * dt));
    const az = deg(cam.az), cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
    const lx = Math.sin(az) * cam.dist, lz = Math.cos(az) * cam.dist;
    const rp = root.position;
    camPos.set(rp.x + lx * cy + lz * sy, rp.y + cam.h, rp.z - lx * sy + lz * cy);
    camTgt.set(rp.x + cam.tx * cy + cam.tz * sy, rp.y + cam.ty, rp.z - cam.tx * sy + cam.tz * cy);
    if (!reduceMotion) {
      const k = 0.35 + cam.dist * 0.03;
      tmp.subVectors(camTgt, camPos).normalize(); tmp2.crossVectors(tmp, _up).normalize();
      camPos.addScaledVector(tmp2, mouseS.x * k).addScaledVector(_up, -mouseS.y * k * 0.5);
    }
    camPos.y = Math.max(camPos.y, heightAt(camPos.x, camPos.z) + 0.6);
    camera.position.copy(camPos); camera.lookAt(camTgt);
    // 세로 화면에서는 가로 시야가 좁아져 가까운 장면이 잘린다. 기준 비율(0.85)만큼의 가로 시야를 지키도록 세로 화각을 넓힌다
    const PORTRAIT_REF = 0.85;
    camera.fov = camera.aspect < PORTRAIT_REF
      ? Math.min(82, 2 * Math.atan(Math.tan(deg(cam.fov / 2)) * PORTRAIT_REF / camera.aspect) * 180 / Math.PI)
      : cam.fov;
    applyFilm();
    const db = new THREE.Vector2(); renderer.getDrawingBufferSize(db);
    pointScale.value = db.y / (2 * Math.tan(deg(camera.fov / 2)));
  }

  function updateAccessories(dt) {
    // 바람 세기 (돌풍)
    st.gust = clamp(0.75 + CONFIG.wind.gustiness * (vnoise(time * 0.12, 7.7) * 2 - 1) * 1.6, 0.35, 1.25);
    grassMat.uniforms.uWind.value = CONFIG.wind.strength * st.gust;
    // 풍차: 회전 속도 → 창문 밝기
    const omega = (1.0 + 1.6 * st.gust) * (reduceMotion ? 0.5 : 1);
    rotor.rotation.z -= omega * dt;
    const lightFactor = 0.86 + 0.14 * (omega / 3.0);
    // 망원경
    tele.timer -= dt;
    if (tele.timer < 0) { tele.timer = 5 + Math.random() * 6; tele.ty = (Math.random() - 0.5) * 2.4; tele.tp = 0.1 + Math.random() * 0.55; }
    tele.yaw = damp(tele.yaw, tele.ty, 0.5, dt); tele.pitch = damp(tele.pitch, tele.tp, 0.5, dt);
    teleYaw.rotation.y = tele.yaw; telePitch.rotation.x = -tele.pitch;
    // 경고등
    const bp = (time % CONFIG.beaconPeriod) / CONFIG.beaconPeriod;
    const pulse = smooth(clamp(bp / 0.08, 0, 1)) * (1 - smooth(clamp((bp - 0.3) / 0.2, 0, 1)));
    const flash = burst > 0 ? 0.5 + 0.5 * Math.sin(time * 18) : 0;
    beaconTop.material.color.setRGB(1, 0.06, 0.03).multiplyScalar(0.25 + 9 * Math.max(pulse, flash));
    const bp2 = ((time + CONFIG.beaconPeriod * 0.5) % CONFIG.beaconPeriod) / CONFIG.beaconPeriod;
    beaconMid.material.color.setRGB(1, 0.06, 0.03).multiplyScalar(0.2 + 5 * (bp2 < 0.25 ? 1 : 0));
    // ON AIR 지직거림
    if (!st.glitch && Math.random() < dt * 0.35) st.glitch = 0.12 + Math.random() * 0.35;
    let on = 4.6;
    if (st.glitch > 0) { st.glitch -= dt; on = Math.random() < 0.5 ? 0.35 : 4.6; if (st.glitch <= 0) st.glitch = 0; }
    if (burst > 0) on = 6;
    mats.onair.color.setScalar(on);
    // 창문 플리커 (송신 리듬 + 풍차 전력)
    const rhythm = 1 + 0.05 * Math.sin(time * Math.PI * 2 / CONFIG.waveInterval * 2);
    mats.tube.color.setScalar(3.4 * rhythm * lightFactor);
    mats.room.color.setScalar(2.3 * lightFactor);
    mats.studio.color.setScalar(2.1 * lightFactor);
    const ff = CONFIG.windowFlicker;
    for (const w of windows) {
      const v = w.base * (1 + ff * (Math.sin(time * (6 + (w.seed % 5)) + w.seed) * 0.5 + (Math.random() - 0.5) * 0.5));
      const ca = glowMeshes[w.kind].geometry.attributes.color;
      for (let k = w.start; k < w.start + w.count; k++) ca.setXYZ(k, v, v, v);
    }
    for (const k in glowMeshes) glowMeshes[k].geometry.attributes.color.needsUpdate = true;
    // 전파 링
    beaconW.copy(beaconTop.position); tower.localToWorld(beaconW);
    burst = Math.max(0, burst - dt);
    ringTimer -= dt;
    if (ringTimer <= 0) { ringTimer = burst > 0 ? 0.45 : CONFIG.waveInterval; rings[ringPtr].age = 0; rings[ringPtr].mesh.visible = true; ringPtr = (ringPtr + 1) % RING_N; }
    for (const r of rings) {
      if (r.age >= 1) { r.mesh.visible = false; continue; }
      r.age += dt / CONFIG.waveLife;
      const sc = 0.5 + r.age * 40;
      r.mesh.position.copy(beaconW); r.mesh.position.y -= r.age * 1.5; r.mesh.scale.setScalar(sc);
      r.mesh.material.uniforms.uWidth.value = 0.35 / sc + 0.008;
      r.mesh.material.uniforms.uAlpha.value = Math.pow(1 - r.age, 1.7) * Math.min(1, r.age / 0.04) * 0.9;
    }
    // 굴뚝 연기
    smokeTimer -= dt;
    tmp.copy(SMOKE_EMIT); body.localToWorld(tmp);
    if (smokeTimer <= 0) {
      smokeTimer = 0.17;
      const i = smokePtr; smokePtr = (smokePtr + 1) % SMOKE_N;
      smokePos.set([tmp.x + (Math.random() - 0.5) * 0.15, tmp.y, tmp.z + (Math.random() - 0.5) * 0.15], i * 3);
      smokeVel.set([(Math.random() - 0.5) * 0.2, 0.9 + Math.random() * 0.35, (Math.random() - 0.5) * 0.2], i * 3);
      smokeAge[i] = 0;
    }
    const wx = WIND.x * st.gust, wz = WIND.y * st.gust;
    for (let i = 0; i < SMOKE_N; i++) {
      if (smokeAge[i] >= 1) continue;
      smokeAge[i] = Math.min(1, smokeAge[i] + dt / 7.5);
      const a = smokeAge[i], k = i * 3;
      smokeVel[k + 1] *= 1 - dt * 0.18;
      smokePos[k] += (smokeVel[k] + wx * (0.3 + a * 2.0)) * dt;
      smokePos[k + 1] += smokeVel[k + 1] * dt;
      smokePos[k + 2] += (smokeVel[k + 2] + wz * (0.3 + a * 2.0)) * dt;
    }
    smokeGeo.attributes.position.needsUpdate = true; smokeGeo.attributes.aAge.needsUpdate = true;
  }

  initFeet();
  rebuildTerrain(root.position.x, root.position.z);
  updatePoles(root.position.z);

  let last = performance.now(), firstFrame = true;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
    updateStation(dt);
    if (Math.hypot(root.position.x - terCenter.x, root.position.z - terCenter.y) > 40) rebuildTerrain(root.position.x, root.position.z);
    updatePoles(root.position.z);
    updateAccessories(dt);
    updateCamera(dt);
    // 공용 유니폼
    shared.uTime.value = time; shared.uCenter.value.set(root.position.x, root.position.z); shared.uCam.value.copy(camera.position);
    bodyInv.copy(body.matrixWorld).invert(); grassMat.uniforms.uBodyInv.value.copy(bodyInv);
    skyMat.uniforms.uTime.value = time;
    sky.position.copy(camera.position); hills.position.set(camera.position.x, 0, camera.position.z);
    // 태양광 + 그림자 범위를 건물 주변으로 제한
    sun.target.position.set(root.position.x, root.position.y + 9, root.position.z);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 90);
    filmPass.uniforms.uTime.value = time;
    composer.render(dt);
    if (firstFrame) { firstFrame = false; canvasEl.classList.add('ready'); }
  }
  let running = false;
  const start = () => { if (running) return; running = true; last = performance.now(); renderer.setAnimationLoop(frame); };
  const stop = () => { running = false; renderer.setAnimationLoop(null); };
  const dispose = () => {
    stop(); _off.forEach(f => f());
    scene.traverse((o: any) => {
      o.geometry?.dispose?.();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      ms.forEach((m: any) => { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); });
    });
    rt.dispose(); composer.dispose?.(); renderer.dispose();
  };
  return { resize, start, stop, dispose };
}
