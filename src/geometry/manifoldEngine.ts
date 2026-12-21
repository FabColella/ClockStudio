import Module from 'manifold-3d';
import opentype from 'opentype.js';
import {
  HandKind,
  MECH_SIZE_MM,
  NumberConfig,
  PlateConfig,
  ProjectConfig,
  SHAFT_FRONT_WALL,
  SHAFT_HOLE_DIAM_MM,
  SingleTickConfig,
  shouldSplitPlate,
} from '../models/config';
import { buildHandsManifolds, compileMathExpr } from './handsEngine';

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

export function plateShapeToFormula(cfg: PlateConfig): string {
  const lobes = Math.max(4, Math.round(cfg.scallop_lobes || 12));
  switch (cfg.shape) {
    case 'scalloped':
      return `R * (1 + 0.06 * cos(${lobes} * theta))`;
    case 'squircle':
      return 'R / pow(pow(abs(cos(theta)), 4) + pow(abs(sin(theta)), 4), 0.25)';
    case 'octagon':
      return 'R * (1 + 0.03 * cos(8 * theta))';
    case 'hexagon':
      return 'R * (1 + 0.05 * cos(6 * theta))';
    case 'star':
      return 'R * (0.93 + 0.07 * cos(12 * theta))';
    case 'round':
    case 'ring':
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
    case 'radial_rays':
      return `${d} * 0.5 * (1 + cos(${lobes} * theta)) * smoothstep(20, R, r)`;
    case 'spiral':
    case 'turbine':
      return `${d} * 0.5 * (1 + sin(${lobes} * theta + r * 0.06))`;
    case 'checkerboard':
      return `${d} * step(0, sin(r * 0.15) * sin(${lobes} * theta))`;
    case 'tri_wave':
    case 'radial_wave':
    case 'pleated':
    default:
      return `${d} * 0.5 * (1 + sin(r * 0.12) * cos(${lobes} * theta))`;
  }
}

function buildPlate2D(M: any, cfg: PlateConfig): any {
  const { CrossSection } = M;
  const R = cfg.diameter_mm * 0.5;
  const shape = cfg.shape;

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
      if (!cs.isEmpty()) return cs;
    }
  }

  if (shape === 'octagon') {
    const pts: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const a = ((22.5 + 45 * i) * Math.PI) / 180;
      pts.push([R * Math.cos(a), R * Math.sin(a)]);
    }
    return new CrossSection([pts]);
  }
  if (shape === 'dodecagon') {
    const pts: [number, number][] = [];
    for (let i = 0; i < 12; i++) {
      const a = ((15 + 30 * i) * Math.PI) / 180;
      pts.push([R * Math.cos(a), R * Math.sin(a)]);
    }
    return new CrossSection([pts]);
  }
  if (shape === 'squircle') {
    const rF = R * 0.28;
    return CrossSection.square([2 * (R - rF), 2 * (R - rF)], true).offset(rF, 'Round');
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
    return new CrossSection([pts]);
  }
  if (shape === 'ring') {
    const outer = CrossSection.circle(R, 96);
    const innerR = Math.max(R - Math.max(cfg.rim_width_mm, 12), 48);
    const ring = outer.subtract(CrossSection.circle(innerR, 96));
    const hub = CrossSection.circle(44, 64);
    const spoke = CrossSection.square([2 * (R - 2), 18], true);
    return ring.add(hub).add(spoke.rotate(45)).add(spoke.rotate(135));
  }
  return CrossSection.circle(R, 64);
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

function seamDovetailTabs2D(M: any, R: number, depth = 10): any {
  const { CrossSection } = M;
  const rIn = 44;
  const rOut = R - 18;
  let positions: number[];
  if (rOut - rIn < 24) positions = [0.5 * (rIn + rOut)];
  else if (R >= 145) positions = [rIn + 0.3 * (rOut - rIn), rIn + 0.72 * (rOut - rIn)];
  else positions = [0.5 * (rIn + rOut)];

  const tabs = positions.map((ry) =>
    new CrossSection([
      [
        [0.5, ry - 5],
        [0.5, ry + 5],
        [-depth, ry + 8],
        [-depth, ry - 8],
      ],
    ])
  );
  return tabs.reduce((a, b) => a.add(b));
}

export function buildPlateManifolds(M: any, cfg: PlateConfig, clearance: number, bedMinMm: number): any[] {
  const { Manifold, CrossSection } = M;
  const R = cfg.diameter_mm * 0.5;
  const thick = Math.max(6, cfg.thickness_mm);
  const styleD = Math.max(1, cfg.style_depth_mm);
  const styleLobes = cfg.style_lobes ?? cfg.scallop_lobes;
  const outer2D = buildPlate2D(M, cfg);

  let plate = Manifold.extrude(outer2D, thick);
  let topZ = thick;
  const grooveD = Math.min(styleD, Math.max(thick * 0.38, 1.5));

  if (cfg.custom_bump_formula_enabled && cfg.bump_formula_z?.trim()) {
    const compiledZ = compileMathExpr(cfg.bump_formula_z);
    if (compiledZ.fn) {
      const rings = 6;
      const sectors = 18;
      const rMin = 24;
      const rMax = R - 2;
      const dr = (rMax - rMin) / rings;
      const dTheta = (2 * Math.PI) / sectors;
      for (let ri = 0; ri < rings; ri++) {
        const r0 = rMin + ri * dr;
        const r1 = r0 + dr * 0.85;
        const rMid = 0.5 * (r0 + r1);
        for (let si = 0; si < sectors; si++) {
          const th0 = si * dTheta;
          const th1 = th0 + dTheta * 0.85;
          const thMid = 0.5 * (th0 + th1);
          const rawZ = compiledZ.fn(ri / rings, R, { r: rMid, R, theta: thMid });
          const zVal = Number.isFinite(rawZ) ? Math.max(-styleD, Math.min(styleD, rawZ)) : 0;
          if (Math.abs(zVal) < 0.25) continue;
          const patch = new CrossSection([
            [
              [r0 * Math.cos(th0), r0 * Math.sin(th0)],
              [r1 * Math.cos(th0), r1 * Math.sin(th0)],
              [r1 * Math.cos(th1), r1 * Math.sin(th1)],
              [r0 * Math.cos(th1), r0 * Math.sin(th1)],
            ],
          ]);
          if (patch.isEmpty()) continue;
          if (zVal > 0) {
            plate = plate.add(Manifold.extrude(patch, zVal).translate([0, 0, thick]));
            topZ = Math.max(topZ, thick + zVal);
          } else {
            const cutD = Math.min(-zVal, Math.max(thick - 3, 1.0));
            plate = plate.subtract(Manifold.extrude(patch, cutD + 0.5).translate([0, 0, thick - cutD]));
          }
        }
      }
    }
  } else if (cfg.style === 'rim') {
    const rimW = Math.max(6, Math.min(cfg.rim_width_mm, R - 46));
    const inner = outer2D.offset(-rimW);
    const rim2D = outer2D.subtract(inner);
    plate = plate.add(Manifold.extrude(rim2D, styleD).translate([0, 0, thick]));
    topZ = thick + styleD;
  } else if (cfg.style === 'recessed') {
    const rimW = Math.max(6, Math.min(cfg.rim_width_mm, R - 46));
    const inner = outer2D.offset(-rimW);
    const recD = Math.min(styleD, Math.max(thick - 3, 1.5));
    plate = plate.subtract(Manifold.extrude(inner, recD + 1).translate([0, 0, thick - recD]));
  } else if (cfg.style === 'fluted') {
    const lobes = Math.max(6, Math.round(styleLobes));
    const fluteD = Math.min(styleD, thick * 0.35);
    const baseG = CrossSection.square([R - 43, 5], true).translate([45 + (R - 43) * 0.5, 0]);
    let grooves = baseG;
    for (let i = 1; i < lobes; i++) {
      grooves = grooves.add(baseG.rotate((360 * i) / lobes));
    }
    plate = plate.subtract(Manifold.extrude(grooves, fluteD + 1).translate([0, 0, thick - fluteD]));
  } else if (cfg.style === 'linear_slats' || cfg.style === 'quad_slats') {
    const p = Math.max(6, cfg.diameter_mm / Math.max(12, styleLobes * 2.5));
    const gw = p * 0.45;
    const ext = R * 1.45;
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
    const big = R + 12;
    const q1 = CrossSection.square([big, big], false).translate([0, 0]);
    const q2 = CrossSection.square([big, big], false).translate([-big, 0]);
    const q3 = CrossSection.square([big, big], false).translate([-big, -big]);
    const q4 = CrossSection.square([big, big], false).translate([0, -big]);
    const hStripes = parallelStripes2D(M, R + 10, p, gw, 90);
    const arcsQ2 = concentricRings2D(M, -R * 0.9, R * 0.1, R * 1.9, p, gw);
    const arcsQ4 = concentricRings2D(M, R * 0.9, -R * 0.1, R * 1.9, p, gw);
    const seams = CrossSection.square([2 * big, 1.2], true).add(CrossSection.square([1.2, 2 * big], true));
    const cut2D = hStripes.intersect(q1.add(q3))
      .add(arcsQ2.intersect(q2))
      .add(arcsQ4.intersect(q4))
      .add(seams)
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'asym_geo') {
    const p = Math.max(7, cfg.diameter_mm / Math.max(12, styleLobes * 2.0));
    const gw = p * 0.46;
    const big = R + 12;
    const z1 = new CrossSection([
      [
        [-big, R * 0.55],
        [-big, R * 0.1],
        [R * 0.1, -big],
        [R * 0.55, -big],
      ],
    ]);
    const z2 = CrossSection.square([big - R * 0.15, big + R * 0.15], false).translate([R * 0.15, -R * 0.15]).subtract(z1);
    const z3 = CrossSection.square([big + R * 0.15, big - R * 0.15], false).translate([-big, -big]).subtract(z1);
    const z4 = outer2D.offset(8).subtract(z1.add(z2).add(z3));
    const cut2D = parallelStripes2D(M, R + 10, p, gw, 45).intersect(z1)
      .add(parallelStripes2D(M, R + 10, p, gw, 0).intersect(z2))
      .add(parallelStripes2D(M, R + 10, p, gw, -45).intersect(z3))
      .add(parallelStripes2D(M, R + 10, p, gw, 45, p * 0.5).intersect(z4))
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'tri_wave') {
    const p = Math.max(6.5, cfg.diameter_mm / Math.max(14, styleLobes * 2.4));
    const gw = p * 0.46;
    const armLen = 0.85 * R;
    const arms = [90, 210, 330].map((a) =>
      CrossSection.square([armLen, gw * 0.8], false).translate([0, -gw * 0.4]).rotate(a)
    );
    const ySkel = arms.reduce((a, b) => a.add(b));
    let bands = ySkel.offset(gw * 0.35, 'Round');
    for (let rOff = p; rOff <= R * 1.15; rOff += p) {
      bands = bands.add(ySkel.offset(rOff + gw, 'Round').subtract(ySkel.offset(rOff, 'Round')));
    }
    const cut2D = bands.intersect(outer2D.offset(6)).subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'pleated') {
    const n = Math.max(24, Math.round(styleLobes) * 3);
    const rCap = R + 4;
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
      const rW = R + 2;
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
    const cut2D = concentricRings2D(M, 0, 0, R, p, gw, Math.max(12, p)).intersect(outer2D.offset(-2));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'sunburst') {
    const lobes = Math.max(8, Math.round(styleLobes));
    const dAng = (2 * Math.PI) / lobes;
    const halfW = dAng * 0.24;
    const r0 = 14;
    const r1 = R + 4;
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
        const r = 12 + t * (R - 10);
        const th = baseAngle + t * Math.PI * 1.35;
        const segLen = Math.max(4, (R / segs) * 2.2);
        const deg = (th * 180) / Math.PI + 52;
        armParts.push(
          CrossSection.square([segLen, gw], true)
            .rotate(deg)
            .translate([r * Math.cos(th), r * Math.sin(th)])
        );
      }
    }
    const cut2D = armParts.reduce((a, b) => a.add(b)).intersect(outer2D.offset(-1)).subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'chevron') {
    const p = Math.max(7, cfg.diameter_mm / Math.max(12, styleLobes * 2.2));
    const gw = p * 0.44;
    const ext = R + 12;
    const right = CrossSection.square([ext, 2 * ext], false).translate([0, -ext]);
    const left = CrossSection.square([ext, 2 * ext], false).translate([-ext, -ext]);
    const cut2D = parallelStripes2D(M, R + 10, p, gw, 45).intersect(right)
      .add(parallelStripes2D(M, R + 10, p, gw, -45).intersect(left))
      .subtract(CrossSection.circle(5.5, 24));
    plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
  } else if (cfg.style === 'honeycomb') {
    const pitch = Math.max(16, cfg.diameter_mm / Math.max(6, Math.round(styleLobes * 0.6)));
    const cellR = pitch * 0.42;
    const dy = pitch * Math.sqrt(3) * 0.5;
    const cells: any[] = [];
    const nx = Math.ceil(R / pitch) + 1;
    const ny = Math.ceil(R / dy) + 1;
    for (let j = -ny; j <= ny; j++) {
      for (let i = -nx; i <= nx; i++) {
        const cx = (i + (j & 1 ? 0.5 : 0)) * pitch;
        const cy = j * dy;
        if (Math.hypot(cx, cy) > R + cellR || Math.hypot(cx, cy) < 12) continue;
        cells.push(CrossSection.circle(cellR, 6).translate([cx, cy]));
      }
    }
    if (cells.length) {
      const cut2D = cells.reduce((a, b) => a.add(b)).intersect(outer2D.offset(-4));
      plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
    }
  } else if (cfg.style === 'checkerboard') {
    const cell = Math.max(14, cfg.diameter_mm / Math.max(6, Math.round(styleLobes * 0.7)));
    const n = Math.ceil(R / cell) + 1;
    const squares: any[] = [];
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        if ((i + j) % 2 !== 0) continue;
        const cx = i * cell;
        const cy = j * cell;
        if (Math.hypot(cx, cy) > R + cell) continue;
        squares.push(CrossSection.square([cell * 0.96, cell * 0.96], true).translate([cx, cy]));
      }
    }
    if (squares.length) {
      const cut2D = squares.reduce((a, b) => a.add(b)).intersect(outer2D.offset(-2)).subtract(CrossSection.circle(6, 24));
      plate = plate.subtract(Manifold.extrude(cut2D, grooveD + 2).translate([0, 0, thick - grooveD]));
    }
  } else if (cfg.style === 'bullseye') {
    const steps = Math.min(8, Math.max(3, Math.round(styleLobes / 3)));
    const stepH = styleD / steps;
    for (let i = 1; i <= steps; i++) {
      const frac = 1 - (i - 1) / steps;
      const rDisc = Math.max(16, R * frac);
      plate = plate.add(Manifold.extrude(CrossSection.circle(rDisc, 64), stepH).translate([0, 0, thick + (i - 1) * stepH]));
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
      const rBase = 24 + ((R - 32) * ri) / nRings;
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
  const shaftHole = Manifold.cylinder(topZ + 4, SHAFT_HOLE_DIAM_MM * 0.5, SHAFT_HOLE_DIAM_MM * 0.5, 32).translate([0, 0, -2]);
  plate = plate.subtract(shaftHole);

  // Back movement pocket (56x56 mm + clearance)
  const frontWall = Math.min(SHAFT_FRONT_WALL[Math.round(cfg.shaft_length_mm)] ?? 6.0, Math.max(2, thick - 2));
  const pocketZMax = thick - frontWall;
  if (pocketZMax > 0.5) {
    const mSize = MECH_SIZE_MM + 2 * clearance;
    const pocket = Manifold.cube([mSize, mSize, pocketZMax + 1], true).translate([0, 0, (pocketZMax - 1) * 0.5]);
    plate = plate.subtract(pocket);
  }

  // Keyhole mount
  if (cfg.keyhole_mount) {
    const ky = MECH_SIZE_MM * 0.5 + 16;
    if (ky + 10 < R - 6) {
      const khDepth = Math.min(Math.max(thick - 2.4, 3.6), 6.0);
      const entryZ = Math.min(2.0, khDepth * 0.45);
      const entry2D = CrossSection.circle(5, 16)
        .translate([0, ky])
        .add(CrossSection.square([4.6, 10], true).translate([0, ky + 5]))
        .add(CrossSection.circle(2.3, 12).translate([0, ky + 10]));
      const inner2D = CrossSection.circle(5, 16)
        .translate([0, ky])
        .add(CrossSection.square([10, 10], true).translate([0, ky + 5]))
        .add(CrossSection.circle(5, 16).translate([0, ky + 10]));
      plate = plate
        .subtract(Manifold.extrude(entry2D, entryZ + 1.05).translate([0, 0, -1]))
        .subtract(Manifold.extrude(inner2D, khDepth - entryZ).translate([0, 0, entryZ]));
    }
  }

  const doSplit = shouldSplitPlate(cfg, bedMinMm);
  if (!doSplit) return [plate];

  const big = R + 40;
  const baseTabs = seamDovetailTabs2D(M, R);
  const zLo = -2;
  const zHi = topZ + 2;
  const blindZ = Math.max(2, Math.min(cfg.dovetail_depth_mm, thick - 0.8));

  const use3 = cfg.split_mode === 'tri' || (cfg.split_mode === 'auto' && cfg.style === 'tri_wave');
  const count = use3 ? 3 : 4;
  const stepDeg = 360 / count;
  const out: any[] = [];

  for (let k = 0; k < count; k++) {
    const a0 = ((use3 ? 90 : 0) + stepDeg * k) * (Math.PI / 180);
    const a1 = ((use3 ? 90 : 0) + stepDeg * (k + 1)) * (Math.PI / 180);
    const am = 0.5 * (a0 + a1);
    const sector = new CrossSection([
      [
        [0, 0],
        [big * 1.5 * Math.cos(a0), big * 1.5 * Math.sin(a0)],
        [big * 2.0 * Math.cos(am), big * 2.0 * Math.sin(am)],
        [big * 1.5 * Math.cos(a1), big * 1.5 * Math.sin(a1)],
      ],
    ]);
    const baseRot = use3 ? stepDeg : 0;
    const outTab = baseTabs.rotate(baseRot + stepDeg * k);
    const inSlot = baseTabs.rotate(baseRot + stepDeg * ((k - 1 + count) % count)).offset(clearance);
    const mask2D = sector.add(outTab).subtract(inSlot);

    let maskVol: any;
    if (cfg.dovetail_mode === 'blind') {
      const low = Manifold.extrude(mask2D, blindZ - zLo + 0.02).translate([0, 0, zLo]);
      const high = Manifold.extrude(sector, zHi - blindZ).translate([0, 0, blindZ]);
      maskVol = low.add(high);
    } else {
      maskVol = Manifold.extrude(mask2D, zHi - zLo).translate([0, 0, zLo]);
    }
    out.push(plate.intersect(maskVol));
  }
  return out;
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
    cs = new CrossSection([[[hl, 0], [0, hw], [-hl, 0], [0, -hw]]]);
  } else if (shape === 'tapered') {
    const hl = tc.length * 0.5;
    const hwOut = tc.width * 0.5;
    const hwIn = Math.max(0.6, tc.width * 0.22);
    cs = new CrossSection([[[hl, -hwOut], [hl, hwOut], [-hl, hwIn], [-hl, -hwIn]]]);
  } else if (shape === 'rounded') {
    const r = Math.min(tc.width * 0.45, tc.length * 0.45);
    cs = CrossSection.square([Math.max(1, tc.length - 2 * r), Math.max(1, tc.width - 2 * r)], true).offset(r, 'Round');
  } else {
    cs = CrossSection.square([tc.length, tc.width], true);
  }
  return cs.rotate(thetaDeg).translate([rMid * Math.cos(rad), rMid * Math.sin(rad)]);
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

function pathCommandsToCrossSection(M: any, commands: any[]): any | null {
  const { CrossSection } = M;
  const polygons: [number, number][][] = [];
  let cur: [number, number][] = [];

  for (const cmd of commands) {
    if (cmd.type === 'M') {
      if (cur.length >= 3) polygons.push(cur);
      cur = [[cmd.x, -cmd.y]];
    } else if (cmd.type === 'L') {
      cur.push([cmd.x, -cmd.y]);
    } else if (cmd.type === 'Q') {
      const p0 = cur[cur.length - 1] ?? [0, 0];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * cmd.x1 + t * t * cmd.x;
        const y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * -cmd.y1 + t * t * -cmd.y;
        cur.push([x, y]);
      }
    } else if (cmd.type === 'C') {
      const p0 = cur[cur.length - 1] ?? [0, 0];
      for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const x =
          (1 - t) ** 3 * p0[0] +
          3 * (1 - t) ** 2 * t * cmd.x1 +
          3 * (1 - t) * t ** 2 * cmd.x2 +
          t ** 3 * cmd.x;
        const y =
          (1 - t) ** 3 * p0[1] +
          3 * (1 - t) ** 2 * t * -cmd.y1 +
          3 * (1 - t) * t ** 2 * -cmd.y2 +
          t ** 3 * -cmd.y;
        cur.push([x, y]);
      }
    } else if (cmd.type === 'Z') {
      if (cur.length >= 3) polygons.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 3) polygons.push(cur);
  if (polygons.length === 0) return null;
  return new CrossSection(polygons, 'EvenOdd');
}

function glyphPathToCrossSection(M: any, font: any, text: string, cfg: NumberConfig): any {
  const { CrossSection } = M;
  let cs: any = null;

  if (text.length <= 1) {
    cs = pathCommandsToCrossSection(M, font.getPath(text, 0, 0, 100).commands);
    if (!cs) return CrossSection.square([cfg.height_mm * 0.5, cfg.height_mm], true);
    const b = cs.bounds();
    const h = Math.max(1e-3, b.max[1] - b.min[1]);
    const s = cfg.height_mm / h;
    cs = cs.scale([s * cfg.scale_x, s * cfg.scale_y]);
  } else {
    const glyphs: any[] = [];
    let maxH = 0;
    for (let i = 0; i < text.length; i++) {
      const glyph = font.charToGlyph(text[i]);
      const chCs = pathCommandsToCrossSection(M, glyph.getPath(0, 0, 100).commands);
      if (chCs) {
        const gb = chCs.bounds();
        const gh = Math.max(1e-3, gb.max[1] - gb.min[1]);
        if (gh > maxH) maxH = gh;
        glyphs.push(chCs);
      }
    }
    if (glyphs.length === 0) return CrossSection.square([cfg.height_mm * 0.5, cfg.height_mm], true);

    const s = cfg.height_mm / Math.max(1e-3, maxH);
    let xCursor = 0;
    for (const rawCh of glyphs) {
      const scaled = rawCh.scale([s, s]);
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
  if (Math.abs(cfg.boldness_mm) > 0.05) cs = cs.offset(cfg.boldness_mm);
  if (Math.abs(cfg.angle_deg) > 1e-3) cs = cs.rotate(cfg.angle_deg);
  return cs;
}

export function buildNumber2D(M: any, cfg: NumberConfig, font: any | null): any {
  const { CrossSection } = M;
  const label = cfg.roman_numeral ? (ROMAN_NUMERALS[cfg.hour] ?? String(cfg.hour)) : String(cfg.hour);
  if (font) {
    return glyphPathToCrossSection(M, font, label, cfg);
  }
  // Clean geometric fallback when no TTF/OTF font is loaded yet
  const w = cfg.height_mm * (label.length > 1 ? 0.72 : 0.48) * cfg.scale_x;
  const h = cfg.height_mm * cfg.scale_y;
  let cs = CrossSection.square([w, h], true);
  if (Math.abs(cfg.angle_deg) > 1e-3) cs = cs.rotate(cfg.angle_deg);
  return cs;
}

export async function computeAssembly(
  cfg: ProjectConfig,
  fontBuffers: Record<string, ArrayBuffer>,
  skipBooleans = false
): Promise<{
  quads: MeshBuffers[];
  numbers: Record<number, MeshBuffers>;
  ticks: Record<number, MeshBuffers>;
  hands: Partial<Record<HandKind, MeshBuffers>>;
}> {
  const M = await getManifold();
  const { Manifold } = M;
  const parsedFonts = new Map<string, any>();
  let fallbackFont: any = null;
  for (const [name, buf] of Object.entries(fontBuffers || {})) {
    try {
      const f = opentype.parse(buf);
      parsedFonts.set(name, f);
      if (!fallbackFont) fallbackFont = f;
    } catch {
      // skip invalid font
    }
  }
  const bedMin = Math.min(cfg.printer.bed_x_mm, cfg.printer.bed_y_mm);
  const clearance = cfg.clearance_mm;

  const quadMfs = buildPlateManifolds(M, cfg.plate, clearance, bedMin);
  const frontZ = quadMfs.reduce((mx, q) => Math.max(mx, q.boundingBox().max[2]), 0);

  // Ticks
  const tickMfs: Record<number, any> = {};
  const tick2Ds: Record<number, any> = {};
  for (let h = 1; h <= 12; h++) {
    const tc = cfg.ticks[h];
    if (!tc?.visible) continue;
    const t2d = buildTick2D(M, tc);
    tick2Ds[h] = t2d;
    const tm = Manifold.extrude(t2d, Math.max(0.5, tc.thickness)).translate([
      0,
      0,
      frontZ + tc.z_offset - tc.thickness,
    ]);
    tickMfs[h] = tm;
    if (!skipBooleans) {
      const tCut = Manifold.extrude(t2d.offset(clearance), tc.thickness + 2 * clearance).translate([
        0,
        0,
        frontZ + tc.z_offset - tc.thickness - clearance,
      ]);
      for (let qi = 0; qi < quadMfs.length; qi++) {
        quadMfs[qi] = quadMfs[qi].subtract(tCut);
      }
    }
  }

  // Numbers
  const numMfs: Record<number, any> = {};
  const num2Ds: Record<number, any> = {};
  for (let h = 1; h <= 12; h++) {
    const nc = cfg.numbers[h];
    if (!nc?.visible) continue;
    const numFont = parsedFonts.get(nc.font_name) ?? fallbackFont;
    const n2d = buildNumber2D(M, nc, numFont).translate([nc.x, nc.y]);
    num2Ds[h] = n2d;
    let nm = Manifold.extrude(n2d, Math.max(0.5, nc.thickness)).translate([0, 0, nc.z_offset]);

    if (!skipBooleans) {
      const mode = nc.plate_cut_mode ?? (nc.force_cut_quadrant ? 'front' : 'auto');
      const numZ0 = nc.z_offset;
      const numZ1 = nc.z_offset + Math.max(0.5, nc.thickness);

      for (let qi = 0; qi < quadMfs.length; qi++) {
        const qb = quadMfs[qi].boundingBox();
        const nb = nm.boundingBox();
        if (nb.max[0] < qb.min[0] || nb.min[0] > qb.max[0] || nb.max[1] < qb.min[1] || nb.min[1] > qb.max[1]) {
          continue;
        }
        const cut2d = n2d.offset(clearance);
        if (mode === 'front') {
          const cutZ0 = numZ0 - clearance;
          const cutZ1 = qb.max[2] + 2;
          if (cutZ1 > cutZ0) {
            const cutVol = Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]);
            quadMfs[qi] = quadMfs[qi].subtract(cutVol);
          }
        } else if (mode === 'back') {
          const cutZ0 = qb.min[2] - 2;
          const cutZ1 = numZ1 + clearance;
          if (cutZ1 > cutZ0) {
            const cutVol = Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]);
            quadMfs[qi] = quadMfs[qi].subtract(cutVol);
          }
        } else if (mode === 'through') {
          const cutZ0 = qb.min[2] - 2;
          const cutZ1 = qb.max[2] + 2;
          if (cutZ1 > cutZ0) {
            const cutVol = Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]);
            quadMfs[qi] = quadMfs[qi].subtract(cutVol);
          }
        } else if (mode === 'none') {
          if (numZ1 > qb.min[2] && numZ0 < qb.max[2]) {
            nm = nm.subtract(quadMfs[qi].translate([0, 0, -clearance]));
            nm = nm.subtract(quadMfs[qi].translate([0, 0, clearance]));
          }
        } else {
          // 'auto': split overlapping Z interval in half so both parts stay as thick as possible
          const overlapMin = Math.max(numZ0, qb.min[2]);
          const overlapMax = Math.min(numZ1, qb.max[2]);
          if (overlapMax > overlapMin) {
            const zMid = 0.5 * (overlapMin + overlapMax);
            const fromFront = 0.5 * (numZ0 + numZ1) >= 0.5 * (qb.min[2] + qb.max[2]);
            const clipQuadZ = (zLo: number, zHi: number) =>
              quadMfs[qi].intersect(
                Manifold.cube([qb.max[0] - qb.min[0] + 4, qb.max[1] - qb.min[1] + 4, zHi - zLo], false).translate([
                  qb.min[0] - 2,
                  qb.min[1] - 2,
                  zLo,
                ])
              );
            if (fromFront) {
              if (numZ0 < zMid) {
                nm = nm.subtract(clipQuadZ(qb.min[2] - 2, zMid + clearance));
              }
              const cutZ0 = zMid - clearance;
              const cutZ1 = qb.max[2] + 2;
              if (cutZ1 > cutZ0) {
                quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
              }
            } else {
              if (numZ1 > zMid) {
                nm = nm.subtract(clipQuadZ(zMid - clearance, qb.max[2] + 2));
              }
              const cutZ0 = qb.min[2] - 2;
              const cutZ1 = zMid + clearance;
              if (cutZ1 > cutZ0) {
                quadMfs[qi] = quadMfs[qi].subtract(Manifold.extrude(cut2d, cutZ1 - cutZ0).translate([0, 0, cutZ0]));
              }
            }
          }
        }
      }
    }
    numMfs[h] = nm;
  }

  if (!skipBooleans) {
    // Number-vs-Number relief cutting (force_cut_numbers first, then front-to-back)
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

    // Number-vs-Tick booleans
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
            tickMfs[th] = tickMfs[th].subtract(Manifold.extrude(num2Ds[nh].offset(clearance), cutZ1 - cutZ0).translate([0, 0, cutZ0]));
          }
        } else {
          const cutZ0 = tb.min[2] - clearance;
          const cutZ1 = tb.max[2] + clearance;
          if (cutZ1 > cutZ0) {
            numMfs[nh] = numMfs[nh].subtract(Manifold.extrude(tick2Ds[th].offset(clearance), cutZ1 - cutZ0).translate([0, 0, cutZ0]));
          }
        }
      }
    }
  }

  // Return numbers in local coordinates (0, 0, 0)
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

  const handMfs = buildHandsManifolds(M, cfg);
  const handsOut: Partial<Record<HandKind, MeshBuffers>> = {};
  for (const [k, hm] of Object.entries(handMfs)) {
    if (hm) handsOut[k as HandKind] = manifoldToBuffers(hm);
  }

  return {
    quads: quadMfs.map(manifoldToBuffers),
    numbers: numbersOut,
    ticks: ticksOut,
    hands: handsOut,
  };
}
