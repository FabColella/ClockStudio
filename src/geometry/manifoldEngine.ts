import Module from 'manifold-3d';
import opentype from 'opentype.js';
import {
  BezelConfig,
  CenterCapConfig,
  DecorSvgConfig,
  DecorTextConfig,
  getEffectiveSplitMode,
  HandKind,
  MECH_SIZE_MM,
  MinuteTrackConfig,
  NumberConfig,
  PENDULUM_MECH_HEIGHT_MM,
  PlateConfig,
  PlateCutMode,
  ProjectConfig,
  RADIO_MECH_HEIGHT_MM,
  SHAFT_FRONT_WALL,
  SHAFT_HOLE_DIAM_MM,
  SingleTickConfig,
} from '../models/config';
import { buildHandManifold, compileMathExpr } from './handsEngine';
import { buildDecorSvgPolygons } from './svgParser';

let wasmPromise: Promise<any> | null = null;

export async function getManifold(): Promise<any> {
  if (!wasmPromise) {
    wasmPromise = Module().then((m: any) => {
      m.setup();
      return m;
    });
  }
  return wasmPromise;
}

export interface MeshBuffers {
  positions: Float32Array;
  indices: Uint32Array;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
}

export interface AssemblyOutput {
  quads: MeshBuffers[];
  plateAccents?: MeshBuffers[];
  bezel?: MeshBuffers;
  centerCap?: MeshBuffers;
  bowtieKeys?: MeshBuffers[];
  numbers: Record<number, MeshBuffers>;
  ticks: Record<number, MeshBuffers>;
  minuteTrack?: MeshBuffers;
  hands: Partial<Record<HandKind, MeshBuffers>>;
  decor?: Partial<Record<'text1' | 'text2' | 'svg', MeshBuffers>>;
}

function cloneMeshBuffers(b: MeshBuffers): MeshBuffers {
  return {
    positions: b.positions.slice(),
    indices: b.indices.slice(),
    boundsMin: [...b.boundsMin],
    boundsMax: [...b.boundsMax],
  };
}

export function manifoldToBuffers(mf: any): MeshBuffers {
  const mesh = mf.getMesh();
  const numVert = mesh.numVert;
  const numProp = mesh.numProp;
  const positions = new Float32Array(numVert * 3);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let i = 0; i < numVert; i++) {
    const x = mesh.vertProperties[i * numProp];
    const y = mesh.vertProperties[i * numProp + 1];
    const z = mesh.vertProperties[i * numProp + 2];
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const indices = new Uint32Array(mesh.triVerts);
  return {
    positions,
    indices,
    boundsMin: numVert > 0 ? [minX, minY, minZ] : [0, 0, 0],
    boundsMax: numVert > 0 ? [maxX, maxY, maxZ] : [0, 0, 0],
  };
}

// Persistent worker-side caches (pure JS buffers & parsed opentype fonts)
const parsedFontsCache = new Map<string, { byteLen: number; font: any }>();
let lastCoreCacheKey = '';
let lastCoreResult: Omit<AssemblyOutput, 'hands' | 'bezel' | 'centerCap'> | null = null;
const handBufferCache = new Map<HandKind, { key: string; buf: MeshBuffers }>();
let lastBezelCache: { key: string; buf: MeshBuffers } | null = null;
let lastCapCache: { key: string; buf: MeshBuffers } | null = null;

function getParsedFonts(fontBuffers: Record<string, ArrayBuffer>): {
  map: Map<string, any>;
  fallback: any | null;
} {
  const map = new Map<string, any>();
  let fallback: any | null = null;
  for (const [name, buf] of Object.entries(fontBuffers || {})) {
    const cached = parsedFontsCache.get(name);
    if (cached && cached.byteLen === buf.byteLength) {
      map.set(name, cached.font);
      if (!fallback) fallback = cached.font;
      continue;
    }
    try {
      const f = opentype.parse(buf);
      parsedFontsCache.set(name, { byteLen: buf.byteLength, font: f });
      map.set(name, f);
      if (!fallback) fallback = f;
    } catch {
      // skip invalid font
    }
  }
  return { map, fallback };
}

export function plateShapeToFormula(cfg: PlateConfig): string {
  const lobes = Math.max(4, Math.round(cfg.scallop_lobes || 12));
  switch (cfg.shape) {
    case 'scalloped':
      return `R * (1 + 0.06 * cos(${lobes} * theta))`;
    case 'squircle':
      return 'R / pow(pow(abs(cos(theta)), 4) + pow(abs(sin(theta)), 4), 0.25)';
    case 'rect':
      return 'R / max(abs(cos(theta)), abs(sin(theta))) * 0.92';
    case 'octagon':
      return 'R * (1 + 0.03 * cos(8 * theta))';
    case 'dodecagon':
      return 'R * (1 + 0.02 * cos(12 * theta))';
    case 'hexagon':
      return 'R * (1 + 0.05 * cos(6 * theta))';
    case 'star':
      return `R * (0.91 + 0.09 * cos(${lobes} * theta))`;
    case 'gear':
      return `R * (0.93 + 0.07 * step(0, cos(${lobes} * theta)))`;
    case 'sunburst_frame':
      return `R * (0.82 + 0.18 * pow(abs(cos(${lobes} * 0.5 * theta)), 3))`;
    case 'round':
    case 'ring':
    case 'arch':
    default:
      return 'R';
  }
}

export function plateStyleToFormula(cfg: PlateConfig): string {
  const d = Number(Math.max(0, cfg.style_depth_mm || 0).toFixed(2));
  const lobes = Math.max(2, Math.round(cfg.style_lobes || 12));
  const rim = Number(Math.max(4, cfg.rim_width_mm || 18).toFixed(1));
  switch (cfg.style) {
    case 'flat':
      return '0';
    case 'rim':
      return `step(R - ${rim}, r) * ${d}`;
    case 'recessed':
      return `(1 - step(R - ${rim}, r)) * -${d}`;
    case 'fluted':
      return `${d} * 0.5 * (1 + cos(${lobes} * theta))`;
    case 'concentric':
    case 'bullseye':
      return `${d} * 0.5 * (1 + sin(r * 0.18))`;
    case 'sunburst':
      return `${d} * 0.5 * (1 + cos(${lobes} * theta)) * smoothstep(20, R, r)`;
    case 'spiral':
    case 'turbine':
      return `${d} * 0.5 * (1 + sin(${lobes} * theta + r * 0.06))`;
    case 'checkerboard':
      return `${d} * step(0, sin(r * 0.15) * sin(${lobes} * theta))`;
    case 'guilloche':
      return `${d} * 0.5 * (1 + cos(${lobes} * theta + 3 * sin(r * 0.14)))`;
    case 'tri_wave':
    case 'radial_wave':
    case 'pleated':
    default:
      return `${d} * 0.5 * (1 + sin(r * 0.12) * cos(${lobes} * theta))`;
  }
}

export function buildPlate2D(M: any, cfg: PlateConfig): any {
  const { CrossSection } = M;
  const R = cfg.diameter_mm * 0.5;
  const shape = cfg.shape;
  const aspect = Math.max(0.55, Math.min(1.75, cfg.aspect_ratio || 1.0));
  const applyAspect = (cs: any) => (Math.abs(aspect - 1.0) > 1e-3 ? cs.scale([1.0, aspect]) : cs);

  if (cfg.custom_shape_formula_enabled && cfg.shape_formula_r?.trim()) {
    const compiled = compileMathExpr(cfg.shape_formula_r);
    if (compiled.fn) {
      const steps = 192;
      const pts: [number, number][] = [];
      for (let i = 0; i < steps; i++) {
        const theta = (2 * Math.PI * i) / steps;
        const val = compiled.fn(i / steps, R, { theta, R, r: R });
        const rr = Number.isFinite(val) ? Math.max(20, Math.min(R * 1.5, val)) : R;
        pts.push([rr * Math.cos(theta), rr * Math.sin(theta)]);
      }
      const cs = new CrossSection([pts]);
      if (!cs.isEmpty()) return applyAspect(cs);
    }
  }

  if (shape === 'hexagon') {
    const pts: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = ((30 + 60 * i) * Math.PI) / 180;
      pts.push([R * Math.cos(a), R * Math.sin(a)]);
    }
    return applyAspect(new CrossSection([pts]));
  }
  if (shape === 'octagon') {
    const pts: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const a = ((22.5 + 45 * i) * Math.PI) / 180;
      pts.push([R * Math.cos(a), R * Math.sin(a)]);
    }
    return applyAspect(new CrossSection([pts]));
  }
  if (shape === 'dodecagon') {
    const pts: [number, number][] = [];
    for (let i = 0; i < 12; i++) {
      const a = ((15 + 30 * i) * Math.PI) / 180;
      pts.push([R * Math.cos(a), R * Math.sin(a)]);
    }
    return applyAspect(new CrossSection([pts]));
  }
  if (shape === 'squircle') {
    const rF = R * 0.28;
    return applyAspect(CrossSection.square([2 * (R - rF), 2 * (R - rF)], true).offset(rF, 'Round'));
  }
  if (shape === 'rect') {
    const rF = Math.min(R * 0.12, 22);
    return applyAspect(CrossSection.square([2 * (R - rF), 2 * (R - rF)], true).offset(rF, 'Round'));
  }
  if (shape === 'arch') {
    // Classic arched mantle/wall silhouette: rounded bottom rectangle + semicircular top dome
    const rArch = R * 0.88;
    const topDome = CrossSection.circle(rArch, 72).translate([0, R - rArch]);
    const botH = R + (R - rArch);
    const botBox = CrossSection.square([2 * rArch - 12, botH - 12], true)
      .offset(6, 'Round')
      .translate([0, -R + botH * 0.5]);
    return applyAspect(topDome.add(botBox));
  }
  if (shape === 'scalloped') {
    const lobes = Math.max(6, Math.round(cfg.scallop_lobes));
    const steps = Math.max(192, lobes * 24);
    const pts: [number, number][] = [];
    for (let i = 0; i < steps; i++) {
      const th = (2 * Math.PI * i) / steps;
      const rr = R * (1 - 0.055 + 0.055 * Math.cos(lobes * th));
      pts.push([rr * Math.cos(th), rr * Math.sin(th)]);
    }
    return applyAspect(new CrossSection([pts]));
  }
  if (shape === 'star') {
    const lobes = Math.max(5, Math.round(cfg.scallop_lobes || 12));
    const pts: [number, number][] = [];
    for (let i = 0; i < lobes * 2; i++) {
      const a = (Math.PI * i) / lobes + Math.PI * 0.5;
      const rr = i % 2 === 0 ? R : R * 0.82;
      pts.push([rr * Math.cos(a), rr * Math.sin(a)]);
    }
    return applyAspect(new CrossSection([pts]).offset(-3, 'Round').offset(3, 'Round'));
  }
  if (shape === 'gear') {
    const teeth = Math.max(8, Math.round(cfg.scallop_lobes || 16));
    const step = (2 * Math.PI) / teeth;
    const pts: [number, number][] = [];
    const rRoot = R * 0.88;
    for (let i = 0; i < teeth; i++) {
      const a = i * step;
      pts.push(
        [rRoot * Math.cos(a - step * 0.28), rRoot * Math.sin(a - step * 0.28)],
        [R * Math.cos(a - step * 0.16), R * Math.sin(a - step * 0.16)],
        [R * Math.cos(a + step * 0.16), R * Math.sin(a + step * 0.16)],
        [rRoot * Math.cos(a + step * 0.28), rRoot * Math.sin(a + step * 0.28)]
      );
    }
    return applyAspect(new CrossSection([pts]));
  }
  if (shape === 'sunburst_frame') {
    const rays = Math.max(8, Math.round(cfg.scallop_lobes || 12));
    const step = (2 * Math.PI) / rays;
    const pts: [number, number][] = [];
    const rCore = R * 0.72;
    for (let i = 0; i < rays; i++) {
      const a = i * step + Math.PI * 0.5;
      const rPeak = i % 2 === 0 ? R : R * 0.88;
      pts.push(
        [rCore * Math.cos(a - step * 0.42), rCore * Math.sin(a - step * 0.42)],
        [rPeak * Math.cos(a), rPeak * Math.sin(a)],
        [rCore * Math.cos(a + step * 0.42), rCore * Math.sin(a + step * 0.42)]
      );
    }
    return applyAspect(new CrossSection([pts]));
  }
  if (shape === 'ring') {
    const outer = CrossSection.circle(R, 96);
    const innerR = Math.max(R - Math.max(cfg.rim_width_mm, 12), 48);
    const ring = outer.subtract(CrossSection.circle(innerR, 96));
    const hub = CrossSection.circle(44, 64);
    const spoke = CrossSection.square([2 * (R - 2), 18], true);
    return applyAspect(ring.add(hub).add(spoke.rotate(45)).add(spoke.rotate(135)));
  }
  return applyAspect(CrossSection.circle(R, 72));
}

function extrudeWithTopBevel(M: any, cs2d: any, thickness: number, bevelMm = 0): any {
  const { Manifold } = M;
  const thick = Math.max(0.5, thickness);
  const bev = Math.max(0, Math.min(bevelMm || 0, thick * 0.45));
  if (bev < 0.08) {
    return Manifold.extrude(cs2d, thick);
  }
  const steps = 4;
  const baseH = thick - bev;
  let vol = Manifold.extrude(cs2d, baseH + 0.04);
  const dz = bev / steps;
  for (let s = 1; s <= steps; s++) {
    const inset = (bev * s) / (steps + 0.5);
    const inset2d = cs2d.offset(-inset, 'Round');
    if (inset2d.isEmpty()) break;
    vol = vol.add(Manifold.extrude(inset2d, dz + 0.04).translate([0, 0, baseH + (s - 1) * dz]));
  }
  return vol;
}

function parallelStripes2D(M: any, ext: number, pitch: number, gw: number, angleDeg = 0, offset = 0): any {
  const { CrossSection } = M;
  const nSteps = Math.ceil(ext / pitch) + 1;
  let stripes = CrossSection.square([gw, 2 * ext], true).translate([offset + pitch * 0.5, 0]);
  stripes = stripes.add(CrossSection.square([gw, 2 * ext], true).translate([offset - pitch * 0.5, 0]));
  for (let k = 1; k < nSteps; k++) {
    stripes = stripes
      .add(CrossSection.square([gw, 2 * ext], true).translate([offset + (k + 0.5) * pitch, 0]))
      .add(CrossSection.square([gw, 2 * ext], true).translate([offset - (k + 0.5) * pitch, 0]));
  }
  return angleDeg ? stripes.rotate(angleDeg) : stripes;
}

function concentricRings2D(M: any, cx: number, cy: number, maxR: number, pitch: number, gw: number, minR = pitch): any {
  const { CrossSection } = M;
  const rings: any[] = [];
  for (let r = minR; r <= maxR; r += pitch) {
    const outer = CrossSection.circle(r + gw * 0.5, 64).translate([cx, cy]);
    const inner = r - gw * 0.5 > 0.5 ? CrossSection.circle(r - gw * 0.5, 64).translate([cx, cy]) : null;
    rings.push(inner ? outer.subtract(inner) : outer);
  }
  return rings.reduce((a, b) => a.add(b));
}

function meshToManifold(M: any, verts: number[], faces: number[]): any {
  const mesh = new M.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(verts),
    triVerts: new Uint32Array(faces),
  });
  return M.Manifold.ofMesh(mesh);
}

/**
 * Builds a single smooth watertight polar heightfield volume from z = zBaseFloor up to z = thick + z(r, theta).
 */
function buildContinuousHeightfieldManifold(
  M: any,
  maxRadius: number,
  thick: number,
  maxDepth: number,
  evalZ: (r: number, theta: number) => number
): { mf: any; maxTopZ: number } {
  const nRings = 42;
  const nSec = 132;
  const zFloor = Math.max(1.8, thick - maxDepth - 1.0);
  const verts: number[] = [];
  const faces: number[] = [];
  let maxTopZ = thick;

  // Vertex 0: top center (r = 0)
  const zCenter = Math.max(zFloor + 0.4, thick + Math.max(-maxDepth, Math.min(maxDepth, evalZ(0, 0))));
  verts.push(0, 0, zCenter);
  if (zCenter > maxTopZ) maxTopZ = zCenter;

  // Top grid vertices: 1 .. nRings * nSec
  for (let ri = 1; ri <= nRings; ri++) {
    const r = (maxRadius * ri) / nRings;
    for (let si = 0; si < nSec; si++) {
      const th = (2 * Math.PI * si) / nSec;
      const raw = evalZ(r, th);
      const dz = Number.isFinite(raw) ? Math.max(-maxDepth, Math.min(maxDepth, raw)) : 0;
      const z = Math.max(zFloor + 0.35, thick + dz);
      if (z > maxTopZ) maxTopZ = z;
      verts.push(r * Math.cos(th), r * Math.sin(th), z);
    }
  }

  // Bottom center vertex
  const botCenterIdx = 1 + nRings * nSec;
  verts.push(0, 0, zFloor);

  // Bottom outer ring vertices: botCenterIdx + 1 .. botCenterIdx + nSec
  const botRingBase = botCenterIdx + 1;
  for (let si = 0; si < nSec; si++) {
    const th = (2 * Math.PI * si) / nSec;
    verts.push(maxRadius * Math.cos(th), maxRadius * Math.sin(th), zFloor);
  }

  const topIdx = (ri: number, si: number) => 1 + (ri - 1) * nSec + (si % nSec);

  // Top center fan
  for (let si = 0; si < nSec; si++) {
    faces.push(0, topIdx(1, si), topIdx(1, si + 1));
  }

  // Top radial quads
  for (let ri = 1; ri < nRings; ri++) {
    for (let si = 0; si < nSec; si++) {
      const a = topIdx(ri, si);
      const b = topIdx(ri + 1, si);
      const c = topIdx(ri + 1, si + 1);
      const d = topIdx(ri, si + 1);
      faces.push(a, b, c, a, c, d);
    }
  }

  // Outer cylindrical wall down to zFloor
  for (let si = 0; si < nSec; si++) {
    const nsi = (si + 1) % nSec;
    const t0 = topIdx(nRings, si);
    const t1 = topIdx(nRings, nsi);
    const b0 = botRingBase + si;
    const b1 = botRingBase + nsi;
    faces.push(t0, b0, b1, t0, b1, t1);
  }

  // Bottom cap fan (CW from top = CCW outward normal -Z)
  for (let si = 0; si < nSec; si++) {
    const nsi = (si + 1) % nSec;
    faces.push(botCenterIdx, botRingBase + nsi, botRingBase + si);
  }

  return { mf: meshToManifold(M, verts, faces), maxTopZ };
}

function seamDovetailTabs2D(M: any, R: number, depth = 10, rInOverride?: number): { tabs: any; count: number; positions: number[] } {
  const { CrossSection } = M;
  const rIn = rInOverride ?? 44;
  const rOut = Math.max(rIn + 14, R - 18);
  let positions: number[];
  if (rOut - rIn < 24) positions = [0.5 * (rIn + rOut)];
  else if (R >= 145) positions = [rIn + 0.3 * (rOut - rIn), rIn + 0.72 * (rOut - rIn)];
  else positions = [0.5 * (rIn + rOut)];

  const tabs = positions.map(
    (ry) =>
      new CrossSection([
        [
          [0.5, ry - 5],
          [0.5, ry + 5],
          [-depth, ry + 8],
          [-depth, ry - 8],
        ],
      ])
  );
  return { tabs: tabs.reduce((a, b) => a.add(b)), count: positions.length, positions };
}

function buildBowtieSocket2D(M: any, halfLen = 10, neckHalfW = 4.5, flareHalfW = 7.8): any {
  const { CrossSection } = M;
  return new CrossSection([
    [
      [-halfLen, -flareHalfW],
      [0, -neckHalfW],
      [halfLen, -flareHalfW],
      [halfLen, flareHalfW],
      [0, neckHalfW],
      [-halfLen, flareHalfW],
    ],
  ]);
}

export interface PlateBuildOutput {
  quadMfs: any[];
  bowtieKeyMfs: any[];
  frontZ: number;
  outer2D: any;
}

export function buildPlateManifoldsDetailed(
  M: any,
  cfg: PlateConfig,
  clearance: number,
  bedMinMm: number
): PlateBuildOutput {
  const { Manifold, CrossSection } = M;
  const R = cfg.diameter_mm * 0.5;
  const maxR = R * Math.max(1.0, cfg.aspect_ratio || 1.0) * 1.15;
  const thick = Math.max(6, cfg.thickness_mm);
  const styleD = Math.max(1, cfg.style_depth_mm);
  const styleLobes = cfg.style_lobes ?? cfg.scallop_lobes;
  const outer2D = buildPlate2D(M, cfg);

  let plate = extrudeWithTopBevel(M, outer2D, thick, cfg.bevel_mm);
  let topZ = thick;
  const grooveD = Math.min(styleD, Math.max(thick * 0.38, 1.5));

  if (cfg.custom_bump_formula_enabled && cfg.bump_formula_z?.trim()) {
    const compiledZ = compileMathExpr(cfg.bump_formula_z);
    if (compiledZ.fn) {
      const zFloor = Math.max(1.8, thick - styleD - 1.0);
      const hf = buildContinuousHeightfieldManifold(M, maxR + 6, thick, styleD, (r, theta) =>
        compiledZ.fn!(r / Math.max(1, R), R, { r, R, theta })
      );
      const baseSlab = Manifold.extrude(outer2D, zFloor + 0.2);
      const clipTop = Manifold.extrude(outer2D, styleD * 2 + thick + 6).translate([0, 0, zFloor]);
      plate = baseSlab.add(hf.mf.intersect(clipTop));
      topZ = hf.maxTopZ;
    }
  } else if (cfg.style === 'guilloche') {
    const lobes = Math.max(6, Math.round(styleLobes));
    const zFloor = Math.max(1.8, thick - styleD * 0.6 - 1.0);
    const hf = buildContinuousHeightfieldManifold(M, maxR + 6, thick, styleD, (r, theta) =>
      styleD * 0.5 * Math.cos(lobes * theta + 3.0 * Math.sin(r * 0.14)) * (r > 18 ? 1 : r / 18)
    );
    const baseSlab = Manifold.extrude(outer2D, zFloor + 0.2);
    const clipTop = Manifold.extrude(outer2D, styleD * 2 + thick + 6).translate([0, 0, zFloor]);
    plate = baseSlab.add(hf.mf.intersect(clipTop));
    topZ = hf.maxTopZ;
  } else if (cfg.style === 'rim') {
    const rimW = Math.max(6, Math.min(cfg.rim_width_mm, R - 46));
    const inner = outer2D.offset(-rimW);
    const rim2D = outer2D.subtract(inner);
    plate = plate.add(extrudeWithTopBevel(M, rim2D, styleD, cfg.bevel_mm * 0.5).translate([0, 0, thick]));
    topZ = thick + styleD;
  } else if (cfg.style === 'recessed') {
    const rimW = Math.max(6, Math.min(cfg.rim_width_mm, R - 46));
    const inner = outer2D.offset(-rimW);
    const recD = Math.min(styleD, Math.max(thick - 3, 1.5));
    plate = plate.subtract(Manifold.extrude(inner, recD + 1).translate([0, 0, thick - recD]));
  } else if (cfg.style === 'fluted') {
    const lobes = Math.max(6, Math.round(styleLobes));
    const fluteD = Math.min(styleD, thick * 0.35);
    const baseG = CrossSection.square([maxR - 40, 5], true).translate([45 + (maxR - 40) * 0.5, 0]);
    let grooves = baseG;
    for (let i = 1; i < lobes; i++) {
      grooves = grooves.add(baseG.rotate((360 * i) / lobes));
    }
    plate = plate.subtract(Manifold.extrude(grooves, fluteD + 1).translate([0, 0, thick - fluteD]));
  } else if (cfg.style === 'linear_slats' || cfg.style === 'quad_slats') {
    const p = Math.max(6, cfg.diameter_mm / Math.max(12, styleLobes * 2.5));
    const gw = p * 0.45;
    const ext = maxR * 1.45;
    const nSteps = Math.ceil(ext / p) + 1;
    let stripes = CrossSection.square([gw, 2 * ext], true)
      .translate([p * 0.5, 0])
      .add(CrossSection.square([gw, 2 * ext], true).translate([-p * 0.5, 0]));
    for (let k = 1; k < nSteps; k++) {
      stripes = stripes
        .add(CrossSection.square([gw, 2 * ext], true).translate([(k + 0.5) * p, 0]))
        .add(CrossSection.square([gw, 2 * ext], true).translate([-(k + 0.5) * p, 0]));
    }
    if (cfg.style === 'quad_slats') {
      const q1 = CrossSection.square([ext, ext], false).translate([0, 0]);
      const q3 = CrossSection.square([ext, ext], false).translate([-ext, -ext]);
      const q2 = CrossSection.square([ext, ext], false).translate([-ext, 0]);
      const q4 = CrossSection.square([ext, ext], false).translate([0, -ext]);
      const vPart = stripes.intersect(q1.add(q3));
      const hPart = stripes.rotate(90).intersect(q2.add(q4));
      stripes = vPart.add(hPart);
    }
    stripes = stripes.subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(stripes, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'asym_flow') {
    const p = Math.max(6.5, cfg.diameter_mm / Math.max(14, styleLobes * 2.4));
    const gw = p * 0.46;
    const big = maxR + 12;
    const q1 = CrossSection.square([big, big], false).translate([0, 0]);
    const q2 = CrossSection.square([big, big], false).translate([-big, 0]);
    const q3 = CrossSection.square([big, big], false).translate([-big, -big]);
    const q4 = CrossSection.square([big, big], false).translate([0, -big]);
    const hStripes = parallelStripes2D(M, maxR + 10, p, gw, 90);
    const arcsQ2 = concentricRings2D(M, -R * 0.9, R * 0.1, maxR * 1.9, p, gw);
    const arcsQ4 = concentricRings2D(M, R * 0.9, -R * 0.1, maxR * 1.9, p, gw);
    const seams = CrossSection.square([2 * big, 1.2], true).add(CrossSection.square([1.2, 2 * big], true));
    const cut2D = hStripes
      .intersect(q1.add(q3))
      .add(arcsQ2.intersect(q2))
      .add(arcsQ4.intersect(q4))
      .add(seams)
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'asym_geo') {
    const p = Math.max(7, cfg.diameter_mm / Math.max(12, styleLobes * 2.0));
    const gw = p * 0.46;
    const big = maxR + 12;
    const z1 = new CrossSection([
      [
        [-big, R * 0.55],
        [-big, R * 0.1],
        [R * 0.1, -big],
        [R * 0.55, -big],
      ],
    ]);
    const z2 = CrossSection.square([big - R * 0.15, big + R * 0.15], false)
      .translate([R * 0.15, -R * 0.15])
      .subtract(z1);
    const z3 = CrossSection.square([big + R * 0.15, big - R * 0.15], false)
      .translate([-big, -big])
      .subtract(z1);
    const z4 = outer2D.offset(8).subtract(z1.add(z2).add(z3));
    const cut2D = parallelStripes2D(M, maxR + 10, p, gw, 45)
      .intersect(z1)
      .add(parallelStripes2D(M, maxR + 10, p, gw, 0).intersect(z2))
      .add(parallelStripes2D(M, maxR + 10, p, gw, -45).intersect(z3))
      .add(parallelStripes2D(M, maxR + 10, p, gw, 45, p * 0.5).intersect(z4))
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'tri_wave') {
    const p = Math.max(6.5, cfg.diameter_mm / Math.max(14, styleLobes * 2.4));
    const gw = p * 0.46;
    const armLen = 0.85 * maxR;
    const arms = [90, 210, 330].map((a) =>
      CrossSection.square([armLen, gw * 0.8], false).translate([0, -gw * 0.4]).rotate(a)
    );
    const ySkel = arms.reduce((a, b) => a.add(b));
    let bands = ySkel.offset(gw * 0.35, 'Round');
    for (let rOff = p; rOff <= maxR * 1.15; rOff += p) {
      bands = bands.add(ySkel.offset(rOff + gw, 'Round').subtract(ySkel.offset(rOff, 'Round')));
    }
    const cut2D = bands.intersect(outer2D.offset(6)).subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'pleated') {
    const n = Math.max(24, Math.round(styleLobes) * 3);
    const rCap = maxR + 4;
    const zBot = thick - 0.5;
    const zTopC = thick + 0.2;
    const verts: number[] = [0, 0, zBot, 0, 0, zTopC];
    const mPts = 2 * n;
    for (let i = 0; i < mPts; i++) {
      const ang = (Math.PI * i) / n;
      const zP = thick + (i % 2 === 0 ? styleD : 0);
      verts.push(rCap * Math.cos(ang), rCap * Math.sin(ang), zP);
    }
    for (let i = 0; i < mPts; i++) {
      const ang = (Math.PI * i) / n;
      verts.push(rCap * Math.cos(ang), rCap * Math.sin(ang), zBot);
    }
    const faces: number[] = [];
    for (let i = 0; i < mPts; i++) {
      const ni = (i + 1) % mPts;
      const t0 = 2 + i;
      const t1 = 2 + ni;
      const b0 = 2 + mPts + i;
      const b1 = 2 + mPts + ni;
      faces.push(1, t0, t1, 0, b1, b0, t0, b0, b1, t0, b1, t1);
    }
    const cap = meshToManifold(M, verts, faces).intersect(
      Manifold.extrude(outer2D, styleD + 2).translate([0, 0, thick - 0.6])
    );
    plate = plate.add(cap);
    topZ = thick + styleD;
  } else if (cfg.style === 'turbine') {
    const rimW = Math.max(6, Math.min(cfg.rim_width_mm, R - 46));
    const inner2D = outer2D.offset(-rimW);
    if (!inner2D.isEmpty()) {
      plate = plate.subtract(Manifold.extrude(inner2D, grooveD + 1).translate([0, 0, thick - grooveD]));
      const zLo = thick - grooveD - 0.4;
      const rW = maxR + 2;
      const clipVol = Manifold.extrude(inner2D, styleD + grooveD + 2).translate([0, 0, zLo - 0.5]);
      for (let k = 0; k < 12; k++) {
        const a0 = (k * 30 * Math.PI) / 180;
        const a1 = ((k + 1) * 30 * Math.PI) / 180;
        const wv = [
          0, 0, zLo,
          rW * Math.cos(a0), rW * Math.sin(a0), zLo,
          rW * Math.cos(a1), rW * Math.sin(a1), zLo,
          0, 0, thick - grooveD * 0.5,
          rW * Math.cos(a0), rW * Math.sin(a0), thick - grooveD,
          rW * Math.cos(a1), rW * Math.sin(a1), thick,
        ];
        const wf = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5];
        plate = plate.add(meshToManifold(M, wv, wf).intersect(clipVol));
      }
    }
  } else if (cfg.style === 'concentric') {
    const p = Math.max(8, R / Math.max(5, Math.round(styleLobes * 0.5)));
    const gw = p * 0.42;
    const cut2D = concentricRings2D(M, 0, 0, maxR, p, gw, Math.max(12, p)).intersect(outer2D.offset(-2));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'sunburst') {
    const lobes = Math.max(8, Math.round(styleLobes));
    const dAng = (2 * Math.PI) / lobes;
    const halfW = dAng * 0.24;
    const r0 = 14;
    const r1 = maxR + 4;
    const rays: any[] = [];
    for (let i = 0; i < lobes; i++) {
      const a = i * dAng;
      rays.push(
        new CrossSection([
          [
            [r0 * Math.cos(a - halfW), r0 * Math.sin(a - halfW)],
            [r1 * Math.cos(a - halfW), r1 * Math.sin(a - halfW)],
            [r1 * Math.cos(a + halfW), r1 * Math.sin(a + halfW)],
            [r0 * Math.cos(a + halfW), r0 * Math.sin(a + halfW)],
          ],
        ])
      );
    }
    const cut2D = rays.reduce((a, b) => a.add(b)).intersect(outer2D.offset(2));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'spiral') {
    const arms = Math.max(3, Math.round(styleLobes / 2));
    const segs = 28;
    const gw = Math.max(2.5, R * 0.032);
    const armParts: any[] = [];
    for (let a = 0; a < arms; a++) {
      const baseAngle = (2 * Math.PI * a) / arms;
      for (let s = 0; s < segs; s++) {
        const t = s / segs;
        const r = 12 + t * (maxR - 10);
        const th = baseAngle + t * Math.PI * 1.35;
        const segLen = Math.max(4, (maxR / segs) * 2.2);
        const deg = (th * 180) / Math.PI + 52;
        armParts.push(
          CrossSection.square([segLen, gw], true)
            .rotate(deg)
            .translate([r * Math.cos(th), r * Math.sin(th)])
        );
      }
    }
    const cut2D = armParts
      .reduce((a, b) => a.add(b))
      .intersect(outer2D.offset(-1))
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'chevron') {
    const p = Math.max(7, cfg.diameter_mm / Math.max(12, styleLobes * 2.2));
    const gw = p * 0.44;
    const ext = maxR + 12;
    const right = CrossSection.square([ext, 2 * ext], false).translate([0, -ext]);
    const left = CrossSection.square([ext, 2 * ext], false).translate([-ext, -ext]);
    const cut2D = parallelStripes2D(M, maxR + 10, p, gw, 45)
      .intersect(right)
      .add(parallelStripes2D(M, maxR + 10, p, gw, -45).intersect(left))
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'honeycomb') {
    const pitch = Math.max(16, cfg.diameter_mm / Math.max(6, Math.round(styleLobes * 0.6)));
    const cellR = pitch * 0.42;
    const dy = pitch * Math.sqrt(3) * 0.5;
    const cells: any[] = [];
    const nx = Math.ceil(maxR / pitch) + 1;
    const ny = Math.ceil(maxR / dy) + 1;
    for (let j = -ny; j <= ny; j++) {
      for (let i = -nx; i <= nx; i++) {
        const cx = (i + (j & 1 ? 0.5 : 0)) * pitch;
        const cy = j * dy;
        if (Math.hypot(cx, cy) > maxR + cellR || Math.hypot(cx, cy) < 12) continue;
        cells.push(CrossSection.circle(cellR, 6).translate([cx, cy]));
      }
    }
    if (cells.length) {
      const cut2D = cells.reduce((a, b) => a.add(b)).intersect(outer2D.offset(-4));
      plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
    }
  } else if (cfg.style === 'checkerboard') {
    const cell = Math.max(14, cfg.diameter_mm / Math.max(6, Math.round(styleLobes * 0.7)));
    const n = Math.ceil(maxR / cell) + 1;
    const squares: any[] = [];
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        if ((i + j) % 2 !== 0) continue;
        const cx = i * cell;
        const cy = j * cell;
        if (Math.hypot(cx, cy) > maxR + cell) continue;
        squares.push(CrossSection.square([cell * 0.96, cell * 0.96], true).translate([cx, cy]));
      }
    }
    if (squares.length) {
      const cut2D = squares
        .reduce((a, b) => a.add(b))
        .intersect(outer2D.offset(-2))
        .subtract(CrossSection.circle(6, 24));
      plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
    }
  } else if (cfg.style === 'bullseye') {
    const steps = Math.min(8, Math.max(3, Math.round(styleLobes / 3)));
    const stepH = styleD / steps;
    for (let i = 1; i <= steps; i++) {
      const frac = 1 - (i - 1) / steps;
      const rDisc = Math.max(16, R * frac);
      plate = plate.add(
        Manifold.extrude(CrossSection.circle(rDisc, 64), stepH).translate([0, 0, thick + (i - 1) * stepH])
      );
    }
    topZ = thick + styleD;
  } else if (cfg.style === 'radial_wave') {
    const lobes = Math.max(6, Math.round(styleLobes));
    const nRings = 6;
    const segs = 72;
    const rings: any[] = [];
    const gw = Math.max(2.5, R * 0.028);
    const amp = R * 0.032;
    for (let ri = 1; ri <= nRings; ri++) {
      const rBase = 24 + ((maxR - 32) * ri) / nRings;
      const outerPts: [number, number][] = [];
      const innerPts: [number, number][] = [];
      for (let s = 0; s < segs; s++) {
        const th = (2 * Math.PI * s) / segs;
        const r = rBase + amp * Math.cos(lobes * th);
        outerPts.push([(r + gw * 0.5) * Math.cos(th), (r + gw * 0.5) * Math.sin(th)]);
        innerPts.push([(r - gw * 0.5) * Math.cos(th), (r - gw * 0.5) * Math.sin(th)]);
      }
      rings.push(new CrossSection([outerPts]).subtract(new CrossSection([innerPts])));
    }
    const cut2D = rings.reduce((a, b) => a.add(b)).intersect(outer2D.offset(-2));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  }

  // Central shaft hole
  const shaftHole = Manifold.cylinder(topZ + 6, SHAFT_HOLE_DIAM_MM * 0.5, SHAFT_HOLE_DIAM_MM * 0.5, 32).translate([
    0,
    0,
    -3,
  ]);
  plate = plate.subtract(shaftHole);

  // Back movement pocket (Standard 56x56, Radio DCF 56x70, or Pendulum 56x110 + bottom rod slot)
  const frontWall = Math.min(SHAFT_FRONT_WALL[Math.round(cfg.shaft_length_mm)] ?? 6.0, Math.max(2, thick - 2));
  const pocketZMax = thick - frontWall;
  const mType = cfg.movement_type || 'standard_56';
  const mechW = MECH_SIZE_MM + 2 * clearance;
  const mechH =
    (mType === 'radio_70'
      ? RADIO_MECH_HEIGHT_MM
      : mType === 'pendulum'
        ? PENDULUM_MECH_HEIGHT_MM
        : MECH_SIZE_MM) +
    2 * clearance;
  const mechOffsetY = mType === 'pendulum' ? -18.0 : 0.0;

  if (pocketZMax > 0.5) {
    const pocket = Manifold.cube([mechW, mechH, pocketZMax + 1], true).translate([
      0,
      mechOffsetY,
      (pocketZMax - 1) * 0.5,
    ]);
    plate = plate.subtract(pocket);
    if (mType === 'pendulum') {
      // Rear pendulum rod swing channel exiting bottom edge
      const slot = Manifold.cube([20, maxR + 20, pocketZMax + 1], true).translate([
        0,
        -(maxR * 0.5 + 24),
        (pocketZMax - 1) * 0.5,
      ]);
      plate = plate.subtract(slot);
    }
  }

  // Rear LED Halo Strip Channel + bottom cable exit groove
  if (cfg.led_channel) {
    const ledR = Math.max(52, Math.min(R - 12, cfg.led_channel_radius_mm || R * 0.72));
    const ledW = Math.max(5, Math.min(18, cfg.led_channel_width_mm || 10));
    const ledD = Math.min(Math.max(2, cfg.led_channel_depth_mm || 4), Math.max(1.5, thick - 2.2));
    const ledRing2D = CrossSection.circle(ledR + ledW * 0.5, 80)
      .subtract(CrossSection.circle(Math.max(10, ledR - ledW * 0.5), 80))
      .add(CrossSection.square([5.5, maxR], false).translate([-2.75, -maxR - 4]));
    const clippedLed = ledRing2D.intersect(outer2D.offset(-4));
    if (!clippedLed.isEmpty()) {
      plate = plate.subtract(Manifold.extrude(clippedLed, ledD + 1).translate([0, 0, -1]));
    }
  }

  // Keyhole mount
  const kyBase = mechOffsetY + mechH * 0.5 + 15;
  if (cfg.keyhole_mount && kyBase + 10 < R * (cfg.aspect_ratio || 1) - 6) {
    const khDepth = Math.min(Math.max(thick - 2.4, 3.6), 6.0);
    const entryZ = Math.min(2.0, khDepth * 0.45);
    const entry2D = CrossSection.circle(5, 16)
      .translate([0, kyBase])
      .add(CrossSection.square([4.6, 10], true).translate([0, kyBase + 5]))
      .add(CrossSection.circle(2.3, 12).translate([0, kyBase + 10]));
    const inner2D = CrossSection.circle(5, 16)
      .translate([0, kyBase])
      .add(CrossSection.square([10, 10], true).translate([0, kyBase + 5]))
      .add(CrossSection.circle(5, 16).translate([0, kyBase + 10]));
    plate = plate
      .subtract(Manifold.extrude(entry2D, entryZ + 1.05).translate([0, 0, -1]))
      .subtract(Manifold.extrude(inner2D, khDepth - entryZ).translate([0, 0, entryZ]));
  }

  // Rear Wall Standoff Bosses (4 perimeter pads along Z < 0, keeping clock parallel to wall)
  if (cfg.wall_standoffs && (cfg.standoff_height_mm || 0) > 0.2) {
    const sh = Math.max(1, Math.min(15, cfg.standoff_height_mm));
    const sr = Math.max(48, R - 20);
    for (let i = 0; i < 4; i++) {
      const a = ((45 + i * 90) * Math.PI) / 180;
      const pad2d = CrossSection.circle(8, 24)
        .translate([sr * Math.cos(a), sr * Math.sin(a) * (cfg.aspect_ratio || 1)])
        .intersect(outer2D.offset(-4));
      if (!pad2d.isEmpty()) {
        plate = plate.add(Manifold.extrude(pad2d, sh + 0.4).translate([0, 0, -sh]));
      }
    }
  }

  const effSplit = getEffectiveSplitMode(cfg, bedMinMm);
  if (effSplit === 'single') {
    return { quadMfs: [plate], bowtieKeyMfs: [], frontZ: topZ, outer2D };
  }

  const big = maxR + 60;
  const seamOffDeg = cfg.seam_angle_deg || 0;
  const zLo = -(cfg.wall_standoffs ? (cfg.standoff_height_mm || 4) + 2 : 2);
  const zHi = topZ + 4;
  const blindZ = Math.max(2, Math.min(cfg.dovetail_depth_mm, thick - 0.8));
  const jointMode = cfg.dovetail_mode || 'blind';
  const bowtieKeyMfs: any[] = [];

  if (effSplit === 'hub_quad') {
    // Central uncut hub (housing entire 56x56 movement pocket + keyhole!) + 4 outer sectors
    const hubR = Math.max(52, Math.min(R * 0.56, 74));
    const hubBase2D = CrossSection.circle(hubR, 64);
    let hubMask2D = hubBase2D;
    const outerSectors: any[] = [];

    // 4 radial tabs around the hub perimeter + sector-to-sector tabs
    const ringTabInfo = seamDovetailTabs2D(M, R, 9, hubR + 8);
    for (let k = 0; k < 4; k++) {
      const a0Deg = seamOffDeg + 90 * k;
      const a1Deg = seamOffDeg + 90 * (k + 1);
      const a0 = (a0Deg * Math.PI) / 180;
      const a1 = (a1Deg * Math.PI) / 180;
      const am = 0.5 * (a0 + a1);
      const hubTabAngle = a0Deg + 45;
      const hubTab = new CrossSection([
        [
          [-5, hubR - 0.5],
          [5, hubR - 0.5],
          [7.5, hubR + 8.5],
          [-7.5, hubR + 8.5],
        ],
      ]).rotate(hubTabAngle - 90);
      hubMask2D = hubMask2D.add(hubTab);

      const wedge = new CrossSection([
        [
          [0, 0],
          [big * 1.5 * Math.cos(a0), big * 1.5 * Math.sin(a0)],
          [big * 2.0 * Math.cos(am), big * 2.0 * Math.sin(am)],
          [big * 1.5 * Math.cos(a1), big * 1.5 * Math.sin(a1)],
        ],
      ]).subtract(hubBase2D.offset(clearance));

      const outTab = ringTabInfo.tabs.rotate(a0Deg - 90);
      const inSlot = ringTabInfo.tabs.rotate(a1Deg - 90).offset(clearance);
      const sec2D = wedge.subtract(hubTab.offset(clearance)).add(outTab).subtract(inSlot);
      outerSectors.push(sec2D);
    }

    const extrudeJointMask = (joint2D: any, plain2D: any) => {
      if (jointMode === 'blind') {
        return Manifold.extrude(joint2D, blindZ - zLo + 0.02)
          .translate([0, 0, zLo])
          .add(Manifold.extrude(plain2D, zHi - blindZ).translate([0, 0, blindZ]));
      }
      return Manifold.extrude(joint2D, zHi - zLo).translate([0, 0, zLo]);
    };

    const out: any[] = [plate.intersect(extrudeJointMask(hubMask2D, hubBase2D))];
    for (let k = 0; k < 4; k++) {
      const a0 = ((seamOffDeg + 90 * k) * Math.PI) / 180;
      const a1 = ((seamOffDeg + 90 * (k + 1)) * Math.PI) / 180;
      const am = 0.5 * (a0 + a1);
      const plainWedge = new CrossSection([
        [
          [0, 0],
          [big * 1.5 * Math.cos(a0), big * 1.5 * Math.sin(a0)],
          [big * 2.0 * Math.cos(am), big * 2.0 * Math.sin(am)],
          [big * 1.5 * Math.cos(a1), big * 1.5 * Math.sin(a1)],
        ],
      ]).subtract(hubBase2D);
      out.push(plate.intersect(extrudeJointMask(outerSectors[k], plainWedge)));
    }
    return { quadMfs: out, bowtieKeyMfs, frontZ: topZ, outer2D };
  }

  const count = effSplit === 'half' ? 2 : effSplit === 'tri' ? 3 : effSplit === 'hex' ? 6 : 4;
  const stepDeg = 360 / count;
  const startBase = effSplit === 'tri' ? 90 : 0;
  const tabInfo = seamDovetailTabs2D(M, R);

  if (jointMode === 'bowtie') {
    const socketBase = buildBowtieSocket2D(M, 10, 4.2, 7.4);
    const key2D = socketBase.offset(-clearance);
    const keyThick = Math.max(2, blindZ - 0.3);
    const singleKey = Manifold.extrude(key2D, keyThick);

    let allSockets2D: any = null;
    for (let k = 0; k < count; k++) {
      // For 'half' (count = 2), there are 2 radial half-seams (0° and 180°)
      const seamDeg = startBase + seamOffDeg + stepDeg * k;
      for (const ry of tabInfo.positions) {
        const sock = socketBase.translate([0, ry]).rotate(seamDeg - 90);
        allSockets2D = allSockets2D ? allSockets2D.add(sock) : sock;
        bowtieKeyMfs.push(singleKey.translate([0, 0, 0]));
      }
    }
    if (allSockets2D) {
      const sockCut = Manifold.extrude(allSockets2D.offset(clearance * 0.5), blindZ + 1.2).translate([0, 0, -1]);
      plate = plate.subtract(sockCut);
    }
  }

  const out: any[] = [];
  for (let k = 0; k < count; k++) {
    const d0 = startBase + seamOffDeg + stepDeg * k;
    const d1 = startBase + seamOffDeg + stepDeg * (k + 1);
    const a0 = (d0 * Math.PI) / 180;
    const a1 = (d1 * Math.PI) / 180;
    const am = 0.5 * (a0 + a1);
    let sector: any;
    if (count === 2) {
      // Half-plane box rotated by d0
      sector = CrossSection.square([big * 3, big * 1.6], false)
        .translate([-big * 1.5, 0])
        .rotate(d0);
    } else {
      sector = new CrossSection([
        [
          [0, 0],
          [big * 1.5 * Math.cos(a0), big * 1.5 * Math.sin(a0)],
          [big * 2.0 * Math.cos(am), big * 2.0 * Math.sin(am)],
          [big * 1.5 * Math.cos(a1), big * 1.5 * Math.sin(a1)],
        ],
      ]);
    }

    let maskVol: any;
    if (jointMode === 'bowtie') {
      maskVol = Manifold.extrude(sector, zHi - zLo).translate([0, 0, zLo]);
    } else {
      // Notice seam k is along angle d0 (which is local +Y rotated by d0 - 90)
      const outTab = tabInfo.tabs.rotate(d0 - 90);
      const inSlot = tabInfo.tabs.rotate(d1 - 90).offset(clearance);
      const mask2D = sector.add(outTab).subtract(inSlot);
      if (jointMode === 'blind') {
        const low = Manifold.extrude(mask2D, blindZ - zLo + 0.02).translate([0, 0, zLo]);
        const high = Manifold.extrude(sector, zHi - blindZ).translate([0, 0, blindZ]);
        maskVol = low.add(high);
      } else {
        maskVol = Manifold.extrude(mask2D, zHi - zLo).translate([0, 0, zLo]);
      }
    }
    out.push(plate.intersect(maskVol));
  }
  return { quadMfs: out, bowtieKeyMfs, frontZ: topZ, outer2D };
}

export function buildPlateManifolds(M: any, cfg: PlateConfig, clearance: number, bedMinMm: number): any[] {
  return buildPlateManifoldsDetailed(M, cfg, clearance, bedMinMm).quadMfs;
}

export function buildBezelManifold(M: any, outer2D: any, bz: BezelConfig, frontZ: number): any | null {
  if (!bz?.visible) return null;
  const { Manifold } = M;
  const w = Math.max(3, bz.width_mm);
  const h = Math.max(1, bz.height_mm);
  const inner = outer2D.offset(-w);
  const ring2D = inner.isEmpty() ? outer2D : outer2D.subtract(inner);
  if (ring2D.isEmpty()) return null;

  let vol: any;
  if (bz.profile === 'stepped') {
    const outerHalf = outer2D.subtract(outer2D.offset(-w * 0.55));
    vol = Manifold.extrude(ring2D, h * 0.55).add(
      Manifold.extrude(outerHalf, h * 0.45 + 0.05).translate([0, 0, h * 0.55 - 0.05])
    );
  } else if (bz.profile === 'grooved') {
    const midGroove = outer2D.offset(-w * 0.35).subtract(outer2D.offset(-w * 0.65));
    vol = Manifold.extrude(ring2D, h);
    if (!midGroove.isEmpty()) {
      vol = vol.subtract(Manifold.extrude(midGroove, h * 0.45 + 0.5).translate([0, 0, h * 0.55]));
    }
  } else if (bz.profile === 'beveled') {
    vol = extrudeWithTopBevel(M, ring2D, h, Math.max(0.6, bz.bevel_mm));
  } else {
    vol = Manifold.extrude(ring2D, h);
  }
  return vol.translate([0, 0, frontZ + bz.z_offset_mm]);
}

export function buildCenterCapManifold(M: any, cap: CenterCapConfig, clearance: number): any | null {
  if (!cap?.visible) return null;
  const { Manifold, CrossSection } = M;
  const rOut = Math.max(4, cap.diameter_mm * 0.5);
  const h = Math.max(1.2, cap.height_mm);
  const base2D = CrossSection.circle(rOut, 48);

  let topVol: any;
  if (cap.profile === 'domed') {
    topVol = extrudeWithTopBevel(M, base2D, h, Math.min(rOut * 0.45, h * 0.65));
  } else if (cap.profile === 'beveled') {
    topVol = extrudeWithTopBevel(M, base2D, h, Math.min(2.0, h * 0.45));
  } else {
    topVol = Manifold.extrude(base2D, h);
  }

  // Hollow press-fit inner skirt extending -Z to grip collar / brass nut
  const stemD = Math.max(0.8, cap.stem_depth_mm);
  const rIn = Math.min(rOut - 1.0, Math.max(2.0, (cap.inner_diam_mm + clearance) * 0.5));
  const skirt2D = base2D.subtract(CrossSection.circle(rIn, 40));
  const skirtVol = Manifold.extrude(skirt2D, stemD + 0.1).translate([0, 0, -stemD]);
  return topVol.add(skirtVol);
}

export function buildTick2D(M: any, tc: SingleTickConfig): any {
  const { CrossSection } = M;
  const thetaDeg = 90 - tc.hour * 30 + tc.angle_offset_deg;
  const rInner = Math.max(10, tc.r_outer - tc.length);
  const rMid = 0.5 * (tc.r_outer + rInner);
  const rad = (thetaDeg * Math.PI) / 180;
  const shape = tc.shape || 'rect';
  let cs: any;
  if (shape === 'circle') {
    cs = CrossSection.circle(Math.max(1, tc.width * 0.5), 24);
  } else if (shape === 'diamond') {
    const hl = tc.length * 0.5;
    const hw = tc.width * 0.5;
    cs = new CrossSection([
      [
        [hl, 0],
        [0, hw],
        [-hl, 0],
        [0, -hw],
      ],
    ]);
  } else if (shape === 'triangle') {
    const hl = tc.length * 0.5;
    const hw = tc.width * 0.5;
    cs = new CrossSection([
      [
        [hl, -hw],
        [hl, hw],
        [-hl, 0],
      ],
    ]);
  } else if (shape === 'tapered') {
    const hl = tc.length * 0.5;
    const hwOut = tc.width * 0.5;
    const hwIn = Math.max(0.6, tc.width * 0.22);
    cs = new CrossSection([
      [
        [hl, -hwOut],
        [hl, hwOut],
        [-hl, hwIn],
        [-hl, -hwIn],
      ],
    ]);
  } else if (shape === 'rounded') {
    const r = Math.min(tc.width * 0.45, tc.length * 0.45);
    cs = CrossSection.square([Math.max(1, tc.length - 2 * r), Math.max(1, tc.width - 2 * r)], true).offset(
      r,
      'Round'
    );
  } else {
    cs = CrossSection.square([tc.length, tc.width], true);
  }
  return cs.rotate(thetaDeg).translate([rMid * Math.cos(rad), rMid * Math.sin(rad)]);
}

export function buildMinuteTrack2D(M: any, mt: MinuteTrackConfig): any | null {
  if (!mt?.visible) return null;
  const { CrossSection } = M;
  const rOut = Math.max(25, mt.r_outer);
  const len = Math.max(1.5, mt.length);
  const w = Math.max(0.8, mt.width);
  const rIn = Math.max(10, rOut - len);
  const rMid = 0.5 * (rOut + rIn);
  const parts: any[] = [];

  for (let m = 0; m < 60; m++) {
    if (mt.skip_hours && m % 5 === 0) continue;
    const deg = 90 - m * 6;
    const rad = (deg * Math.PI) / 180;
    let item: any;
    if (mt.style === 'dots') {
      item = CrossSection.circle(w * 0.5, 16).translate([rMid * Math.cos(rad), rMid * Math.sin(rad)]);
    } else {
      item = CrossSection.square([len, w], true)
        .rotate(deg)
        .translate([rMid * Math.cos(rad), rMid * Math.sin(rad)]);
    }
    parts.push(item);
  }

  if (mt.style === 'railroad') {
    const rw = Math.max(0.8, mt.rail_ring_width || 1.6);
    const outerRing = CrossSection.circle(rOut, 96).subtract(CrossSection.circle(Math.max(4, rOut - rw), 96));
    const innerRing = CrossSection.circle(rIn + rw, 96).subtract(CrossSection.circle(Math.max(4, rIn), 96));
    parts.push(outerRing, innerRing);
  }

  if (parts.length === 0) return null;
  return parts.reduce((a, b) => a.add(b));
}

const ROMAN_NUMERALS: Record<number, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
  7: 'VII',
  8: 'VIII',
  9: 'IX',
  10: 'X',
  11: 'XI',
  12: 'XII',
};

function pathCommandsToPolygons(commands: any[], italicShear = 0): [number, number][][] {
  const polygons: [number, number][][] = [];
  let cur: [number, number][] = [];
  const pt = (x: number, y: number): [number, number] => [x + y * italicShear, y];

  for (const cmd of commands) {
    if (cmd.type === 'M') {
      if (cur.length >= 3) polygons.push(cur);
      cur = [pt(cmd.x, -cmd.y)];
    } else if (cmd.type === 'L') {
      cur.push(pt(cmd.x, -cmd.y));
    } else if (cmd.type === 'Q') {
      const p0 = cur[cur.length - 1] ?? [0, 0];
      const rawX0 = p0[0] - p0[1] * italicShear;
      const rawY0 = p0[1];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const x = (1 - t) * (1 - t) * rawX0 + 2 * (1 - t) * t * cmd.x1 + t * t * cmd.x;
        const y = (1 - t) * (1 - t) * rawY0 + 2 * (1 - t) * t * -cmd.y1 + t * t * -cmd.y;
        cur.push(pt(x, y));
      }
    } else if (cmd.type === 'C') {
      const p0 = cur[cur.length - 1] ?? [0, 0];
      const rawX0 = p0[0] - p0[1] * italicShear;
      const rawY0 = p0[1];
      for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const x =
          (1 - t) ** 3 * rawX0 +
          3 * (1 - t) ** 2 * t * cmd.x1 +
          3 * (1 - t) * t ** 2 * cmd.x2 +
          t ** 3 * cmd.x;
        const y =
          (1 - t) ** 3 * rawY0 +
          3 * (1 - t) ** 2 * t * -cmd.y1 +
          3 * (1 - t) * t ** 2 * -cmd.y2 +
          t ** 3 * -cmd.y;
        cur.push(pt(x, y));
      }
    } else if (cmd.type === 'Z') {
      if (cur.length >= 3) polygons.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 3) polygons.push(cur);
  return polygons;
}

function pathCommandsToCrossSection(M: any, commands: any[], italicDeg = 0): any | null {
  const { CrossSection } = M;
  const shear = Math.abs(italicDeg) > 0.05 ? Math.tan((italicDeg * Math.PI) / 180) : 0;
  const polygons = pathCommandsToPolygons(commands, shear);
  if (polygons.length === 0) return null;
  return new CrossSection(polygons, 'EvenOdd');
}

const ISLAND_CHARS = new Set(['0', '4', '6', '8', '9', 'A', 'B', 'D', 'O', 'P', 'Q', 'R', 'a', 'b', 'd', 'e', 'g', 'o', 'p', 'q']);

function applyStencilBridgeToChar(M: any, charCs: any, ch: string, bridgeWidthMm: number): any {
  if (!ISLAND_CHARS.has(ch)) return charCs;
  const { CrossSection } = M;
  const b = charCs.bounds();
  const cx = 0.5 * (b.min[0] + b.max[0]);
  const h = b.max[1] - b.min[1] + 6;
  const bw = Math.max(1.2, bridgeWidthMm);
  const slit = CrossSection.square([bw, h], true).translate([cx, 0.5 * (b.min[1] + b.max[1])]);
  const cut = charCs.subtract(slit);
  return cut.isEmpty() ? charCs : cut;
}

function glyphPathToCrossSection(M: any, font: any, text: string, cfg: NumberConfig): any {
  const { CrossSection } = M;
  let cs: any = null;
  const useBridges = Boolean(cfg.stencil_bridges);
  const bridgeW = Math.max(1.2, cfg.bridge_width_mm ?? 2.2);

  if (text.length <= 1) {
    cs = pathCommandsToCrossSection(M, font.getPath(text, 0, 0, 100).commands, cfg.italic_deg);
    if (!cs) return CrossSection.square([cfg.height_mm * 0.5, cfg.height_mm], true);
    const b = cs.bounds();
    const h = Math.max(1e-3, b.max[1] - b.min[1]);
    const s = cfg.height_mm / h;
    cs = cs.scale([s * cfg.scale_x, s * cfg.scale_y]);
    if (useBridges) cs = applyStencilBridgeToChar(M, cs, text[0] ?? '', bridgeW);
  } else {
    const glyphs: Array<{ cs: any; ch: string }> = [];
    let maxH = 0;
    for (let i = 0; i < text.length; i++) {
      const glyph = font.charToGlyph(text[i]);
      const chCs = pathCommandsToCrossSection(M, glyph.getPath(0, 0, 100).commands, cfg.italic_deg);
      if (chCs) {
        const gb = chCs.bounds();
        const gh = Math.max(1e-3, gb.max[1] - gb.min[1]);
        if (gh > maxH) maxH = gh;
        glyphs.push({ cs: chCs, ch: text[i] });
      }
    }
    if (glyphs.length === 0) return CrossSection.square([cfg.height_mm * 0.5, cfg.height_mm], true);

    const s = cfg.height_mm / Math.max(1e-3, maxH);
    let xCursor = 0;
    for (const { cs: rawCh, ch } of glyphs) {
      let scaled = rawCh.scale([s, s]);
      if (useBridges) scaled = applyStencilBridgeToChar(M, scaled, ch, bridgeW);
      const gb = scaled.bounds();
      const gw = gb.max[0] - gb.min[0];
      const cy = 0.5 * (gb.min[1] + gb.max[1]);
      const placed = scaled.translate([xCursor - gb.min[0], -cy]);
      cs = cs ? cs.add(placed) : placed;
      xCursor += gw + cfg.char_spacing_mm;
    }
    if (Math.abs(cfg.scale_x - 1.0) > 1e-3 || Math.abs(cfg.scale_y - 1.0) > 1e-3) {
      cs = cs.scale([cfg.scale_x, cfg.scale_y]);
    }
  }

  const nb = cs.bounds();
  cs = cs.translate([-0.5 * (nb.min[0] + nb.max[0]), -0.5 * (nb.min[1] + nb.max[1])]);
  if (Math.abs(cfg.boldness_mm) > 0.05) {
    const bolded = cs.offset(cfg.boldness_mm, 'Round');
    if (!bolded.isEmpty()) cs = bolded;
  }
  if (cfg.corner_round_mm > 0.05) {
    const r = cfg.corner_round_mm;
    const opened = cs.offset(-r, 'Round');
    if (!opened.isEmpty()) cs = opened.offset(r, 'Round');
    const closed = cs.offset(r, 'Round').offset(-r, 'Round');
    if (!closed.isEmpty()) cs = closed;
  }
  if (Math.abs(cfg.angle_deg) > 1e-3) cs = cs.rotate(cfg.angle_deg);
  return cs;
}

export function formatHourLabel(cfg: NumberConfig): string {
  if (cfg.roman_numeral) {
    if (cfg.hour === 4 && cfg.watchmaker_four) return 'IIII';
    return ROMAN_NUMERALS[cfg.hour] ?? String(cfg.hour);
  }
  if (cfg.zero_pad && cfg.hour < 10) {
    return `0${cfg.hour}`;
  }
  return String(cfg.hour);
}

export function buildNumber2D(M: any, cfg: NumberConfig, font: any | null): any {
  const { CrossSection } = M;
  const label = formatHourLabel(cfg);
  if (font) {
    return glyphPathToCrossSection(M, font, label, cfg);
  }
  const w = cfg.height_mm * (label.length > 1 ? 0.72 : 0.48) * cfg.scale_x;
  const h = cfg.height_mm * cfg.scale_y;
  let cs = CrossSection.square([w, h], true);
  if (Math.abs(cfg.angle_deg) > 1e-3) cs = cs.rotate(cfg.angle_deg);
  return cs;
}

export function buildDecorText2D(M: any, dt: DecorTextConfig, font: any | null): any | null {
  if (!dt?.visible || !dt.text?.trim()) return null;
  const { CrossSection } = M;
  const rawText = dt.text.trim();

  if (!font) {
    const w = Math.max(8, rawText.length * dt.height_mm * 0.65);
    return CrossSection.square([w, dt.height_mm], true).translate([dt.x_mm, dt.y_mm]);
  }

  const charItems: Array<{ cs: any | null; width: number }> = [];
  let maxCapH = 0;
  // Probe 'H' for uniform cap-height scaling across all letters
  const probeH = pathCommandsToCrossSection(M, font.charToGlyph('H').getPath(0, 0, 100).commands, 0);
  if (probeH) {
    const hb = probeH.bounds();
    maxCapH = hb.max[1] - hb.min[1];
  }

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (ch === ' ') {
      charItems.push({ cs: null, width: 42 });
      continue;
    }
    const glyph = font.charToGlyph(ch);
    const chCs = pathCommandsToCrossSection(M, glyph.getPath(0, 0, 100).commands, 0);
    if (chCs && !chCs.isEmpty()) {
      const b = chCs.bounds();
      if (b.max[1] - b.min[1] > maxCapH) maxCapH = b.max[1] - b.min[1];
      charItems.push({ cs: chCs, width: Math.max(8, b.max[0] - b.min[0]) });
    }
  }
  if (charItems.every((c) => !c.cs)) return null;

  const scale = dt.height_mm / Math.max(1e-3, maxCapH || 70);
  const scaledChars = charItems.map((it) => {
    if (!it.cs) return { cs: null, w: it.width * scale };
    let sc = it.cs.scale([scale, scale]);
    if (Math.abs(dt.boldness_mm) > 0.04) {
      const b = sc.offset(dt.boldness_mm, 'Round');
      if (!b.isEmpty()) sc = b;
    }
    const bb = sc.bounds();
    const cx = 0.5 * (bb.min[0] + bb.max[0]);
    const cy = 0.5 * (bb.min[1] + bb.max[1]);
    return { cs: sc.translate([-cx, -cy]), w: Math.max(1.5, bb.max[0] - bb.min[0]) };
  });

  const spacing = dt.letter_spacing_mm;
  const totalW =
    scaledChars.reduce((acc, c) => acc + c.w, 0) + Math.max(0, scaledChars.length - 1) * spacing;

  let combined: any = null;
  if (!dt.curved) {
    let cursor = -totalW * 0.5;
    for (const item of scaledChars) {
      if (item.cs) {
        const placed = item.cs.translate([dt.x_mm + cursor + item.w * 0.5, dt.y_mm]);
        combined = combined ? combined.add(placed) : placed;
      }
      cursor += item.w + spacing;
    }
    return combined;
  }

  // Curved arc layout along circle of radius dt.radius_mm
  const R = Math.max(18, dt.radius_mm);
  const isTop = dt.arc_dir !== 'bottom';
  const totalRad = totalW / R;
  const centerDeg = (isTop ? 90 : -90) + (dt.angle_offset_deg || 0);
  const centerRad = (centerDeg * Math.PI) / 180;
  let arcCursor = -totalW * 0.5;

  for (const item of scaledChars) {
    const midArc = arcCursor + item.w * 0.5;
    const dTheta = midArc / R;
    // Top reads left-to-right clockwise (-dTheta); Bottom reads left-to-right counter-clockwise (+dTheta)
    const theta = isTop ? centerRad - dTheta : centerRad + dTheta;
    if (item.cs) {
      const rotDeg = (theta * 180) / Math.PI + (isTop ? -90 : 90);
      const px = R * Math.cos(theta);
      const py = R * Math.sin(theta);
      const placed = item.cs.rotate(rotDeg).translate([px, py]);
      combined = combined ? combined.add(placed) : placed;
    }
    arcCursor += item.w + spacing;
  }
  return combined;
}

export function buildDecorSvg2D(M: any, ds: DecorSvgConfig): any | null {
  if (!ds?.visible) return null;
  const { CrossSection } = M;
  const polys = buildDecorSvgPolygons(ds.preset, ds.custom_svg, ds.size_mm, ds.rotation_deg);
  if (polys.length === 0) return null;
  const cs = new CrossSection(polys, 'EvenOdd');
  if (cs.isEmpty()) return null;
  return cs.translate([ds.x_mm, ds.y_mm]);
}

function applyPlateCutMode(
  M: any,
  quadMfs: any[],
  part2d: any,
  partMf: any,
  partZ0: number,
  partZ1: number,
  mode: PlateCutMode,
  clearance: number
): any {
  const { Manifold } = M;
  let curMf = partMf;
  const cut2d = part2d.offset(clearance);

  for (let qi = 0; qi < quadMfs.length; qi++) {
    const qb = quadMfs[qi].boundingBox();
    const pb = curMf.boundingBox();
    if (pb.max[0] < qb.min[0] || pb.min[0] > qb.max[0] || pb.max[1] < qb.min[1] || pb.min[1] > qb.max[1]) {
      continue;
    }
    if (mode === 'front') {
      const cutZ0 = partZ0 - clearance;
      const cutZ1 = qb.max[2] + 2;
      if (cutZ1 > cutZ0) {
        quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
      }
    } else if (mode === 'back') {
      const cutZ0 = qb.min[2] - 2;
      const cutZ1 = partZ1 + clearance;
      if (cutZ1 > cutZ0) {
        quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
      }
    } else if (mode === 'through') {
      const cutZ0 = qb.min[2] - 2;
      const cutZ1 = qb.max[2] + 2;
      if (cutZ1 > cutZ0) {
        quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
      }
    } else if (mode === 'none') {
      if (partZ1 > qb.min[2] && partZ0 < qb.max[2]) {
        curMf = curMf.subtract(quadMfs[qi].translate([0, 0, -clearance]));
        curMf = curMf.subtract(quadMfs[qi].translate([0, 0, clearance]));
      }
    } else {
      // 'auto': split overlapping Z interval in half
      const overlapMin = Math.max(partZ0, qb.min[2]);
      const overlapMax = Math.min(partZ1, qb.max[2]);
      if (overlapMax > overlapMin) {
        const zMid = 0.5 * (overlapMin + overlapMax);
        const fromFront = 0.5 * (partZ0 + partZ1) >= 0.5 * (qb.min[2] + qb.max[2]);
        const clipQuadZ = (zLo: number, zHi: number) =>
          quadMfs[qi].intersect(
            Manifold.cube([qb.max[0] - qb.min[0] + 4, qb.max[1] - qb.min[1] + 4, zHi - zLo], false).translate([
              qb.min[0] - 2,
              qb.min[1] - 2,
              zLo,
            ])
          );
        if (fromFront) {
          if (partZ0 < zMid) curMf = curMf.subtract(clipQuadZ(qb.min[2] - 2, zMid + clearance));
          const cutZ0 = zMid - clearance;
          const cutZ1 = qb.max[2] + 2;
          if (cutZ1 > cutZ0) {
            quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
          }
        } else {
          if (partZ1 > zMid) curMf = curMf.subtract(clipQuadZ(zMid - clearance, qb.max[2] + 2));
          const cutZ0 = qb.min[2] - 2;
          const cutZ1 = zMid + clearance;
          if (cutZ1 > cutZ0) {
            quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
          }
        }
      }
    }
  }
  return curMf;
}

function buildCoreGeometryCacheKey(cfg: ProjectConfig, fontNames: string[], skipBooleans: boolean): string {
  const { bezel, center_cap, secondary_color_hex, ...plateCore } = cfg.plate;
  void bezel;
  void center_cap;
  void secondary_color_hex;

  const numsCore: Record<number, any> = {};
  for (let h = 1; h <= 12; h++) {
    const { color_hex, is_accent, ...nc } = cfg.numbers[h];
    void color_hex;
    void is_accent;
    numsCore[h] = nc;
  }
  const ticksCore: Record<number, any> = {};
  for (let h = 1; h <= 12; h++) {
    const { color_hex, ...tc } = cfg.ticks[h];
    void color_hex;
    ticksCore[h] = tc;
  }
  const { color_hex: mtCol, ...mtCore } = cfg.minute_track;
  void mtCol;
  const { color_hex: d1Col, ...d1Core } = cfg.decor.text1;
  const { color_hex: d2Col, ...d2Core } = cfg.decor.text2;
  const { color_hex: dsCol, ...dsCore } = cfg.decor.svg;
  void d1Col;
  void d2Col;
  void dsCol;

  return JSON.stringify({
    skipBooleans,
    clearance: cfg.clearance_mm,
    bedMin: Math.min(cfg.printer.bed_x_mm, cfg.printer.bed_y_mm),
    fonts: fontNames,
    plate: plateCore,
    nums: numsCore,
    ticks: ticksCore,
    mt: mtCore,
    decor: { d1Core, d2Core, dsCore },
  });
}

export async function computeAssembly(
  cfg: ProjectConfig,
  fontBuffers: Record<string, ArrayBuffer>,
  skipBooleans = false
): Promise<AssemblyOutput> {
  const M = await getManifold();
  const { Manifold } = M;
  const { map: parsedFonts, fallback: fallbackFont } = getParsedFonts(fontBuffers);
  const fontKeyList = Array.from(parsedFonts.keys()).sort();
  const bedMin = Math.min(cfg.printer.bed_x_mm, cfg.printer.bed_y_mm);
  const clearance = cfg.clearance_mm;

  const coreKey = buildCoreGeometryCacheKey(cfg, fontKeyList, skipBooleans);
  let core: Omit<AssemblyOutput, 'hands' | 'bezel' | 'centerCap'>;

  if (lastCoreResult && lastCoreCacheKey === coreKey) {
    core = {
      quads: lastCoreResult.quads.map(cloneMeshBuffers),
      plateAccents: lastCoreResult.plateAccents?.map(cloneMeshBuffers),
      bowtieKeys: lastCoreResult.bowtieKeys?.map(cloneMeshBuffers),
      numbers: Object.fromEntries(
        Object.entries(lastCoreResult.numbers).map(([k, v]) => [Number(k), cloneMeshBuffers(v)])
      ),
      ticks: Object.fromEntries(
        Object.entries(lastCoreResult.ticks).map(([k, v]) => [Number(k), cloneMeshBuffers(v)])
      ),
      minuteTrack: lastCoreResult.minuteTrack ? cloneMeshBuffers(lastCoreResult.minuteTrack) : undefined,
      decor: lastCoreResult.decor
        ? Object.fromEntries(
            Object.entries(lastCoreResult.decor)
              .filter(([, v]) => Boolean(v))
              .map(([k, v]) => [k, cloneMeshBuffers(v!)])
          )
        : undefined,
    };
  } else {
    const plateOut = buildPlateManifoldsDetailed(M, cfg.plate, clearance, bedMin);
    const quadMfs = plateOut.quadMfs;
    const frontZ = plateOut.frontZ;
    const outerPlate2D = plateOut.outer2D;

    // 1. Minute Track
    let minuteTrackMf: any | null = null;
    const mt = cfg.minute_track;
    if (mt?.visible) {
      const mt2d = buildMinuteTrack2D(M, mt);
      if (mt2d && !mt2d.isEmpty()) {
        const mtThick = Math.max(0.5, mt.thickness);
        const mtZ0 = frontZ + mt.z_offset - mtThick;
        const mtZ1 = frontZ + mt.z_offset;
        minuteTrackMf = Manifold.extrude(mt2d, mtThick).translate([0, 0, mtZ0]);
        if (!skipBooleans) {
          minuteTrackMf = applyPlateCutMode(
            M,
            quadMfs,
            mt2d,
            minuteTrackMf,
            mtZ0,
            mtZ1,
            mt.plate_cut_mode ?? 'front',
            clearance
          );
        }
      }
    }

    // 2. Ticks
    const tickMfs: Record<number, any> = {};
    const tick2Ds: Record<number, any> = {};
    for (let h = 1; h <= 12; h++) {
      const tc = cfg.ticks[h];
      if (!tc?.visible) continue;
      const t2d = buildTick2D(M, tc);
      tick2Ds[h] = t2d;
      const tThick = Math.max(0.5, tc.thickness);
      const tZ0 = frontZ + tc.z_offset - tThick;
      const tZ1 = frontZ + tc.z_offset;
      let tm = extrudeWithTopBevel(M, t2d, tThick, tc.bevel_mm).translate([0, 0, tZ0]);
      if (!skipBooleans) {
        tm = applyPlateCutMode(
          M,
          quadMfs,
          t2d,
          tm,
          tZ0,
          tZ1,
          tc.plate_cut_mode ?? 'front',
          clearance
        );
      }
      tickMfs[h] = tm;
    }

    // 3. Decor Inlays (Dial Text 1, Dial Text 2, SVG Emblem)
    const decorMfs: Partial<Record<'text1' | 'text2' | 'svg', any>> = {};
    const buildOneDecor = (key: 'text1' | 'text2' | 'svg', cs2d: any | null, thick: number, zOff: number, cutMode: PlateCutMode) => {
      if (!cs2d || cs2d.isEmpty()) return;
      const t = Math.max(0.5, thick);
      const z0 = frontZ + zOff - t;
      const z1 = frontZ + zOff;
      let dm = Manifold.extrude(cs2d, t).translate([0, 0, z0]);
      if (!skipBooleans) {
        dm = applyPlateCutMode(M, quadMfs, cs2d, dm, z0, z1, cutMode, clearance);
      }
      decorMfs[key] = dm;
    };

    if (cfg.decor?.text1?.visible) {
      const f1 = parsedFonts.get(cfg.decor.text1.font_name) ?? fallbackFont;
      buildOneDecor(
        'text1',
        buildDecorText2D(M, cfg.decor.text1, f1),
        cfg.decor.text1.thickness_mm,
        cfg.decor.text1.z_offset_mm,
        cfg.decor.text1.plate_cut_mode
      );
    }
    if (cfg.decor?.text2?.visible) {
      const f2 = parsedFonts.get(cfg.decor.text2.font_name) ?? fallbackFont;
      buildOneDecor(
        'text2',
        buildDecorText2D(M, cfg.decor.text2, f2),
        cfg.decor.text2.thickness_mm,
        cfg.decor.text2.z_offset_mm,
        cfg.decor.text2.plate_cut_mode
      );
    }
    if (cfg.decor?.svg?.visible) {
      buildOneDecor(
        'svg',
        buildDecorSvg2D(M, cfg.decor.svg),
        cfg.decor.svg.thickness_mm,
        cfg.decor.svg.z_offset_mm,
        cfg.decor.svg.plate_cut_mode
      );
    }

    // 4. Numbers
    const numMfs: Record<number, any> = {};
    const num2Ds: Record<number, any> = {};
    for (let h = 1; h <= 12; h++) {
      const nc = cfg.numbers[h];
      if (!nc?.visible) continue;
      const numFont = parsedFonts.get(nc.font_name) ?? fallbackFont;
      let n2d = buildNumber2D(M, nc, numFont).translate([nc.x, nc.y]);
      if (nc.crop_to_plate) {
        const cropped = n2d.intersect(outerPlate2D);
        if (cropped.isEmpty()) continue;
        n2d = cropped;
      }
      num2Ds[h] = n2d;
      const nThick = Math.max(0.5, nc.thickness);
      let nm = extrudeWithTopBevel(M, n2d, nThick, nc.bevel_mm).translate([0, 0, nc.z_offset]);

      if (!skipBooleans) {
        const mode = nc.plate_cut_mode ?? (nc.force_cut_quadrant ? 'front' : 'auto');
        nm = applyPlateCutMode(M, quadMfs, n2d, nm, nc.z_offset, nc.z_offset + nThick, mode, clearance);
      }
      numMfs[h] = nm;
    }

    if (!skipBooleans) {
      // Number-vs-Number relief cutting
      const ordered = Object.keys(numMfs)
        .map(Number)
        .sort((a, b) => {
          const pa = cfg.numbers[a].force_cut_numbers ? 0 : 1;
          const pb = cfg.numbers[b].force_cut_numbers ? 0 : 1;
          if (pa !== pb) return pa - pb;
          const za = cfg.numbers[a].z_offset + cfg.numbers[a].thickness;
          const zb = cfg.numbers[b].z_offset + cfg.numbers[b].thickness;
          if (zb !== za) return zb - za;
          return a - b;
        });
      for (let i = 0; i < ordered.length; i++) {
        const fh = ordered[i];
        const fb = numMfs[fh].boundingBox();
        for (let j = i + 1; j < ordered.length; j++) {
          const bh = ordered[j];
          const bb = numMfs[bh].boundingBox();
          if (
            fb.max[0] < bb.min[0] || fb.min[0] > bb.max[0] ||
            fb.max[1] < bb.min[1] || fb.min[1] > bb.max[1] ||
            fb.max[2] < bb.min[2] || fb.min[2] > bb.max[2]
          ) {
            continue;
          }
          const cutZ0 = fb.min[2] - clearance;
          const cutZ1 = bb.max[2] + 2;
          if (cutZ1 > cutZ0) {
            const cutVol = Manifold.extrude(num2Ds[fh].offset(clearance), cutZ1 - cutZ0).translate([0, 0, cutZ0]);
            numMfs[bh] = numMfs[bh].subtract(cutVol);
          }
        }
      }

      // Number-vs-Tick & Number-vs-MinuteTrack booleans
      for (const [thStr, tm] of Object.entries(tickMfs)) {
        const th = Number(thStr);
        const tb = tm.boundingBox();
        for (const [nhStr, nm] of Object.entries(numMfs)) {
          const nh = Number(nhStr);
          const nb = nm.boundingBox();
          if (
            tb.max[0] < nb.min[0] || tb.min[0] > nb.max[0] ||
            tb.max[1] < nb.min[1] || tb.min[1] > nb.max[1] ||
            tb.max[2] < nb.min[2] || tb.min[2] > nb.max[2]
          ) {
            continue;
          }
          if (cfg.numbers[nh].force_cut_numbers) {
            const cutZ0 = nb.min[2] - clearance;
            const cutZ1 = nb.max[2] + clearance;
            if (cutZ1 > cutZ0) {
              tickMfs[th] = tickMfs[th].subtract(
                Manifold.extrude(num2Ds[nh].offset(clearance), cutZ1 - cutZ0).translate([0, 0, cutZ0])
              );
            }
          } else {
            const cutZ0 = tb.min[2] - clearance;
            const cutZ1 = tb.max[2] + clearance;
            if (cutZ1 > cutZ0) {
              numMfs[nh] = numMfs[nh].subtract(
                Manifold.extrude(tick2Ds[th].offset(clearance), cutZ1 - cutZ0).translate([0, 0, cutZ0])
              );
            }
          }
        }
      }

      if (minuteTrackMf) {
        const mb = minuteTrackMf.boundingBox();
        for (const [nhStr, nm] of Object.entries(numMfs)) {
          const nh = Number(nhStr);
          const nb = nm.boundingBox();
          if (
            mb.max[0] < nb.min[0] || mb.min[0] > nb.max[0] ||
            mb.max[1] < nb.min[1] || mb.min[1] > nb.max[1] ||
            mb.max[2] < nb.min[2] || mb.min[2] > nb.max[2]
          ) {
            continue;
          }
          const cutZ0 = nb.min[2] - clearance;
          const cutZ1 = nb.max[2] + clearance;
          if (cutZ1 > cutZ0) {
            minuteTrackMf = minuteTrackMf.subtract(
              Manifold.extrude(num2Ds[nh].offset(clearance), cutZ1 - cutZ0).translate([0, 0, cutZ0])
            );
          }
        }
      }
    }

    // Optional Two-Tone Plate Z-Split (color_split_depth_mm)
    let plateAccents: MeshBuffers[] | undefined;
    if (cfg.plate.color_split_depth_mm > 0.08) {
      const zSplit = Math.max(0.8, frontZ - cfg.plate.color_split_depth_mm);
      const accents: MeshBuffers[] = [];
      for (let qi = 0; qi < quadMfs.length; qi++) {
        const qb = quadMfs[qi].boundingBox();
        if (qb.max[2] > zSplit + 0.05) {
          const sx = qb.max[0] - qb.min[0] + 8;
          const sy = qb.max[1] - qb.min[1] + 8;
          const lowBox = Manifold.cube([sx, sy, zSplit - qb.min[2] + 4], false).translate([
            qb.min[0] - 4,
            qb.min[1] - 4,
            qb.min[2] - 4,
          ]);
          const hiBox = Manifold.cube([sx, sy, qb.max[2] - zSplit + 4], false).translate([
            qb.min[0] - 4,
            qb.min[1] - 4,
            zSplit,
          ]);
          const topPart = quadMfs[qi].intersect(hiBox);
          quadMfs[qi] = quadMfs[qi].intersect(lowBox);
          const topBuf = manifoldToBuffers(topPart);
          if (topBuf.positions.length > 0) accents.push(topBuf);
        }
      }
      if (accents.length > 0) plateAccents = accents;
    }

    const numbersOut: Record<number, MeshBuffers> = {};
    for (const [hStr, nm] of Object.entries(numMfs)) {
      const h = Number(hStr);
      const nc = cfg.numbers[h];
      const local = nm.translate([-nc.x, -nc.y, -nc.z_offset]);
      numbersOut[h] = manifoldToBuffers(local);
    }

    const ticksOut: Record<number, MeshBuffers> = {};
    for (const [hStr, tm] of Object.entries(tickMfs)) {
      ticksOut[Number(hStr)] = manifoldToBuffers(tm);
    }

    const decorOut: Partial<Record<'text1' | 'text2' | 'svg', MeshBuffers>> = {};
    for (const k of ['text1', 'text2', 'svg'] as const) {
      if (decorMfs[k]) decorOut[k] = manifoldToBuffers(decorMfs[k]);
    }

    const computedCore: Omit<AssemblyOutput, 'hands' | 'bezel' | 'centerCap'> = {
      quads: quadMfs.map(manifoldToBuffers),
      plateAccents,
      bowtieKeys:
        plateOut.bowtieKeyMfs.length > 0 ? plateOut.bowtieKeyMfs.map(manifoldToBuffers) : undefined,
      numbers: numbersOut,
      ticks: ticksOut,
      minuteTrack: minuteTrackMf ? manifoldToBuffers(minuteTrackMf) : undefined,
      decor: Object.keys(decorOut).length > 0 ? decorOut : undefined,
    };

    lastCoreCacheKey = coreKey;
    lastCoreResult = {
      quads: computedCore.quads.map(cloneMeshBuffers),
      plateAccents: computedCore.plateAccents?.map(cloneMeshBuffers),
      bowtieKeys: computedCore.bowtieKeys?.map(cloneMeshBuffers),
      numbers: Object.fromEntries(
        Object.entries(computedCore.numbers).map(([k, v]) => [Number(k), cloneMeshBuffers(v)])
      ),
      ticks: Object.fromEntries(
        Object.entries(computedCore.ticks).map(([k, v]) => [Number(k), cloneMeshBuffers(v)])
      ),
      minuteTrack: computedCore.minuteTrack ? cloneMeshBuffers(computedCore.minuteTrack) : undefined,
      decor: computedCore.decor
        ? Object.fromEntries(
            Object.entries(computedCore.decor)
              .filter(([, v]) => Boolean(v))
              .map(([k, v]) => [k, cloneMeshBuffers(v!)])
          )
        : undefined,
    };
    core = computedCore;
  }

  // Independent fast-cached Bezel
  let bezelBuf: MeshBuffers | undefined;
  if (cfg.plate.bezel?.visible) {
    const plateFrontEst = core.quads.reduce((mx, q) => Math.max(mx, q.boundsMax[2]), cfg.plate.thickness_mm);
    const actualFront = core.plateAccents?.length
      ? core.plateAccents.reduce((mx, a) => Math.max(mx, a.boundsMax[2]), plateFrontEst)
      : plateFrontEst;
    const bzKey = JSON.stringify({
      shape: cfg.plate.shape,
      diam: cfg.plate.diameter_mm,
      aspect: cfg.plate.aspect_ratio,
      lobes: cfg.plate.scallop_lobes,
      fOn: cfg.plate.custom_shape_formula_enabled,
      fStr: cfg.plate.shape_formula_r,
      frontZ: actualFront,
      bz: { ...cfg.plate.bezel, color_hex: '' },
    });
    if (lastBezelCache && lastBezelCache.key === bzKey) {
      bezelBuf = cloneMeshBuffers(lastBezelCache.buf);
    } else {
      const outer2D = buildPlate2D(M, cfg.plate);
      const bzMf = buildBezelManifold(M, outer2D, cfg.plate.bezel, actualFront);
      if (bzMf) {
        const b = manifoldToBuffers(bzMf);
        lastBezelCache = { key: bzKey, buf: cloneMeshBuffers(b) };
        bezelBuf = b;
      }
    }
  }

  // Independent fast-cached Center Cap
  let centerCapBuf: MeshBuffers | undefined;
  if (cfg.plate.center_cap?.visible) {
    const capKey = JSON.stringify({ cap: { ...cfg.plate.center_cap, color_hex: '' }, clr: cfg.hands.attachment.clearance_mm });
    if (lastCapCache && lastCapCache.key === capKey) {
      centerCapBuf = cloneMeshBuffers(lastCapCache.buf);
    } else {
      const capMf = buildCenterCapManifold(M, cfg.plate.center_cap, cfg.hands.attachment.clearance_mm);
      if (capMf) {
        const b = manifoldToBuffers(capMf);
        lastCapCache = { key: capKey, buf: cloneMeshBuffers(b) };
        centerCapBuf = b;
      }
    }
  }

  // Independent fast-cached Hands (per hand!)
  const handsOut: Partial<Record<HandKind, MeshBuffers>> = {};
  for (const kind of ['hour', 'minute', 'second'] as HandKind[]) {
    const hc = cfg.hands[kind];
    if (!hc?.visible) continue;
    const hKey = JSON.stringify({ att: cfg.hands.attachment, hc: { ...hc, color_hex: '' } });
    const cached = handBufferCache.get(kind);
    if (cached && cached.key === hKey) {
      handsOut[kind] = cloneMeshBuffers(cached.buf);
    } else {
      const hm = buildHandManifold(M, kind, hc, cfg.hands.attachment);
      const hb = manifoldToBuffers(hm);
      handBufferCache.set(kind, { key: hKey, buf: cloneMeshBuffers(hb) });
      handsOut[kind] = hb;
    }
  }

  return {
    ...core,
    bezel: bezelBuf,
    centerCap: centerCapBuf,
    hands: handsOut,
  };
}
