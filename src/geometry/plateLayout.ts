import { getEffectiveSplitMode, HandKind, ProjectConfig, shouldFlipItemFaceDown } from '../models/config';
import { MeshBuffers } from './manifoldEngine';

export type LayoutItemKind =
  | 'plate'
  | 'plate_accent'
  | 'bowtie'
  | 'bezel'
  | 'cap'
  | 'number'
  | 'tick'
  | 'track'
  | 'decor'
  | 'hand';

export interface PlacedItem {
  id: string;
  label: string;
  kind: LayoutItemKind;
  colorHex: string;
  x: number;
  y: number;
  w: number;
  h: number;
  centerX: number;
  centerY: number;
  rotated: boolean;
  rotationDeg: number;
}

export interface PrintPlate {
  index: number;
  colorHex: string;
  isMultiColor?: boolean;
  bedX: number;
  bedY: number;
  items: PlacedItem[];
}

export interface ArrangementResult {
  plates: PrintPlate[];
  unplaced: string[];
}

interface RawItem {
  id: string;
  label: string;
  kind: LayoutItemKind;
  colorHex: string;
  w: number;
  h: number;
  flipFaceDown: boolean;
  mesh?: MeshBuffers;
}

interface RasterMask {
  cols: number;
  rows: number;
  wMm: number;
  hMm: number;
  minX: number;
  minY: number;
  cells: Uint8Array;
}

const CELL_MM = 2.0;

interface Point2D {
  x: number;
  y: number;
}

/**
 * Computes the 2D convex hull of a mesh's XY projection (centered at its bounding-box center)
 * using 0.5 mm X-bucketing followed by Andrew's monotone chain.
 */
function compute2DConvexHull(mesh: MeshBuffers, flipY: boolean): Point2D[] {
  const p = mesh.positions;
  const nVerts = Math.floor(p.length / 3);
  if (nVerts === 0) return [];

  const cx = 0.5 * (mesh.boundsMin[0] + mesh.boundsMax[0]);
  const cy = 0.5 * (mesh.boundsMin[1] + mesh.boundsMax[1]);
  const minDx = mesh.boundsMin[0] - cx;
  const maxDx = mesh.boundsMax[0] - cx;
  const bucketSize = 0.5;
  const nBuckets = Math.max(1, Math.ceil((maxDx - minDx) / bucketSize) + 1);

  const minYArr = new Float32Array(nBuckets).fill(Infinity);
  const maxYArr = new Float32Array(nBuckets).fill(-Infinity);
  const minXAtMinY = new Float32Array(nBuckets);
  const maxXAtMaxY = new Float32Array(nBuckets);

  for (let i = 0; i < nVerts; i++) {
    const dx = p[i * 3] - cx;
    const rawDy = p[i * 3 + 1] - cy;
    const dy = flipY ? -rawDy : rawDy;
    const b = Math.min(nBuckets - 1, Math.max(0, Math.floor((dx - minDx) / bucketSize)));
    if (dy < minYArr[b]) {
      minYArr[b] = dy;
      minXAtMinY[b] = dx;
    }
    if (dy > maxYArr[b]) {
      maxYArr[b] = dy;
      maxXAtMaxY[b] = dx;
    }
  }

  const pts: Point2D[] = [];
  for (let b = 0; b < nBuckets; b++) {
    if (minYArr[b] !== Infinity) {
      pts.push({ x: minXAtMinY[b], y: minYArr[b] });
      if (maxYArr[b] !== minYArr[b] || maxXAtMaxY[b] !== minXAtMinY[b]) {
        pts.push({ x: maxXAtMaxY[b], y: maxYArr[b] });
      }
    }
  }

  if (pts.length <= 2) return pts;
  pts.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const pt of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) {
      lower.pop();
    }
    lower.push(pt);
  }

  const upper: Point2D[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const pt = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) {
      upper.pop();
    }
    upper.push(pt);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function selectCandidateAngles(hull: Point2D[], usableW: number, usableH: number): number[] {
  if (hull.length === 0) return [0, 90];

  const fitting: Array<{ rot: number; w: number; h: number }> = [];
  for (let rot = 0; rot < 360; rot += 5) {
    const rad = (rot * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of hull) {
      const rx = pt.x * c - pt.y * s;
      const ry = pt.x * s + pt.y * c;
      if (rx < minX) minX = rx;
      if (ry < minY) minY = ry;
      if (rx > maxX) maxX = rx;
      if (ry > maxY) maxY = ry;
    }
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    if (w <= usableW && h <= usableH) {
      fitting.push({ rot, w, h });
    }
  }

  if (fitting.length === 0) return [];

  const chosen = new Set<number>();
  const fittingSet = new Set(fitting.map((f) => f.rot));

  for (const card of [0, 90, 180, 270]) {
    if (fittingSet.has(card)) chosen.add(card);
  }

  const addWithOpposite = (rot: number) => {
    chosen.add(rot);
    const opp = (rot + 180) % 360;
    if (fittingSet.has(opp)) chosen.add(opp);
  };

  let bestH = fitting[0];
  let bestW = fitting[0];
  let bestArea = fitting[0];
  let bestMaxDim = fitting[0];

  for (const f of fitting) {
    if (f.h < bestH.h) bestH = f;
    if (f.w < bestW.w) bestW = f;
    if (f.w * f.h < bestArea.w * bestArea.h) bestArea = f;
    if (Math.max(f.w, f.h) < Math.max(bestMaxDim.w, bestMaxDim.h)) bestMaxDim = f;
  }

  addWithOpposite(bestH.rot);
  addWithOpposite(bestW.rot);
  addWithOpposite(bestArea.rot);
  addWithOpposite(bestMaxDim.rot);

  return Array.from(chosen).slice(0, 12);
}

/**
 * Projects a 3D mesh rotated by `rotDeg` around its XY center onto a 2D boolean occupancy grid.
 */
function buildRotatedMask(
  mesh: MeshBuffers,
  rotDeg: number,
  flipY: boolean,
  gridCols: number,
  gridRows: number
): RasterMask {
  const cx = 0.5 * (mesh.boundsMin[0] + mesh.boundsMax[0]);
  const cy = 0.5 * (mesh.boundsMin[1] + mesh.boundsMax[1]);
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  const p = mesh.positions;
  const nVerts = Math.floor(p.length / 3);
  if (nVerts === 0) {
    return { cols: 1, rows: 1, wMm: 1, hMm: 1, minX: -0.5, minY: -0.5, cells: new Uint8Array([1]) };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const rxArr = new Float32Array(nVerts);
  const ryArr = new Float32Array(nVerts);

  for (let i = 0; i < nVerts; i++) {
    const dx = p[i * 3] - cx;
    const rawDy = p[i * 3 + 1] - cy;
    const dy = flipY ? -rawDy : rawDy;
    const rx = dx * c - dy * s;
    const ry = dx * s + dy * c;
    rxArr[i] = rx;
    ryArr[i] = ry;
    if (rx < minX) minX = rx;
    if (ry < minY) minY = ry;
    if (rx > maxX) maxX = rx;
    if (ry > maxY) maxY = ry;
  }

  const wMm = Math.max(1, maxX - minX);
  const hMm = Math.max(1, maxY - minY);
  const cols = Math.min(gridCols, Math.max(1, Math.ceil(wMm / CELL_MM)));
  const rows = Math.min(gridRows, Math.max(1, Math.ceil(hMm / CELL_MM)));
  const cells = new Uint8Array(cols * rows);

  // Mark triangle bounding boxes & vertices at CELL_MM resolution (fast & conservative)
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    const x0 = rxArr[i0] - minX, y0 = ryArr[i0] - minY;
    const x1 = rxArr[i1] - minX, y1 = ryArr[i1] - minY;
    const x2 = rxArr[i2] - minX, y2 = ryArr[i2] - minY;

    const cMin = Math.max(0, Math.floor(Math.min(x0, x1, x2) / CELL_MM));
    const cMax = Math.min(cols - 1, Math.floor(Math.max(x0, x1, x2) / CELL_MM));
    const rMin = Math.max(0, Math.floor(Math.min(y0, y1, y2) / CELL_MM));
    const rMax = Math.min(rows - 1, Math.floor(Math.max(y0, y1, y2) / CELL_MM));

    if (cMax - cMin <= 1 && rMax - rMin <= 1) {
      for (let rr = rMin; rr <= rMax; rr++) {
        for (let cc = cMin; cc <= cMax; cc++) cells[rr * cols + cc] = 1;
      }
      continue;
    }

    // Barycentric point-in-triangle check for larger triangles
    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    for (let rr = rMin; rr <= rMax; rr++) {
      const py = (rr + 0.5) * CELL_MM;
      for (let cc = cMin; cc <= cMax; cc++) {
        if (cells[rr * cols + cc]) continue;
        const px = (cc + 0.5) * CELL_MM;
        if (Math.abs(denom) < 1e-6) {
          cells[rr * cols + cc] = 1;
          continue;
        }
        const u = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / denom;
        const v = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / denom;
        const w = 1 - u - v;
        if (u >= -0.15 && v >= -0.15 && w >= -0.15) {
          cells[rr * cols + cc] = 1;
        }
      }
    }
  }

  return { cols, rows, wMm, hMm, minX, minY, cells };
}

function packGroupWith2DSilhouettes(
  group: RawItem[],
  colorHex: string,
  isMultiColor: boolean,
  bedX: number,
  bedY: number,
  gapMm: number,
  marginMm: number,
  startPlateIndex: number
): { plates: PrintPlate[]; unplaced: string[]; nextPlateIndex: number } {
  const usableW = Math.max(10, bedX - 2 * marginMm);
  const usableH = Math.max(10, bedY - 2 * marginMm);
  const gridCols = Math.max(1, Math.floor(usableW / CELL_MM));
  const gridRows = Math.max(1, Math.floor(usableH / CELL_MM));

  const sorted = group.slice().sort((a, b) => b.w * b.h - a.w * a.h);
  const plates: Array<{ plate: PrintPlate; occ: Uint8Array }> = [];
  const unplaced: string[] = [];
  let plateIdx = startPlateIndex;

  const padCells = gapMm > 0 ? Math.max(1, Math.ceil(gapMm / CELL_MM)) : 0;
  const diskOffsets: Array<[number, number]> = [];
  for (let dr = -padCells; dr <= padCells; dr++) {
    for (let dc = -padCells; dc <= padCells; dc++) {
      if (dr === 0 && dc === 0) continue;
      if (dr * dr + dc * dc <= padCells * padCells) {
        diskOffsets.push([dr, dc]);
      }
    }
  }

  const stampDilated = (occ: Uint8Array, mask: RasterMask, gr: number, gc: number) => {
    const { cols, rows, cells } = mask;
    for (let mr = 0; mr < rows; mr++) {
      const mRow = mr * cols;
      const bRow = (gr + mr) * gridCols + gc;
      for (let mc = 0; mc < cols; mc++) {
        if (!cells[mRow + mc]) continue;
        occ[bRow + mc] = 1;
        if (diskOffsets.length === 0) continue;
        const isBoundary =
          mr === 0 ||
          mr === rows - 1 ||
          mc === 0 ||
          mc === cols - 1 ||
          !cells[(mr - 1) * cols + mc] ||
          !cells[(mr + 1) * cols + mc] ||
          !cells[mRow + mc - 1] ||
          !cells[mRow + mc + 1];
        if (!isBoundary) continue;
        const baseR = gr + mr;
        const baseC = gc + mc;
        for (let d = 0; d < diskOffsets.length; d++) {
          const rr = baseR + diskOffsets[d][0];
          const cc = baseC + diskOffsets[d][1];
          if (rr >= 0 && rr < gridRows && cc >= 0 && cc < gridCols) {
            occ[rr * gridCols + cc] = 1;
          }
        }
      }
    }
  };

  for (const item of sorted) {
    const candidates: Array<{ rot: number; mask: RasterMask }> = [];
    if (item.mesh && item.mesh.positions.length > 0) {
      const hull = compute2DConvexHull(item.mesh, item.flipFaceDown);
      const angles = selectCandidateAngles(hull, usableW, usableH);
      for (const rot of angles) {
        const mask = buildRotatedMask(item.mesh, rot, item.flipFaceDown, gridCols, gridRows);
        if (mask.wMm <= usableW && mask.hMm <= usableH && mask.cols <= gridCols && mask.rows <= gridRows) {
          candidates.push({ rot, mask });
        }
      }
    } else {
      let fallbackAngles = [0, 90];
      const fits090 =
        (item.w <= usableW && item.h <= usableH) || (item.h <= usableW && item.w <= usableH);
      if (!fits090) {
        fallbackAngles = [0, 90, 15, 30, 45, 60, 75];
      }
      for (const rot of fallbackAngles) {
        const rad = (rot * Math.PI) / 180;
        const ac = Math.abs(Math.cos(rad));
        const as = Math.abs(Math.sin(rad));
        const wMm = item.w * ac + item.h * as;
        const hMm = item.w * as + item.h * ac;
        if (wMm <= usableW && hMm <= usableH) {
          const cols = Math.min(gridCols, Math.max(1, Math.ceil(wMm / CELL_MM)));
          const rows = Math.min(gridRows, Math.max(1, Math.ceil(hMm / CELL_MM)));
          const cells = new Uint8Array(cols * rows);
          cells.fill(1);
          candidates.push({
            rot,
            mask: { cols, rows, wMm, hMm, minX: -wMm * 0.5, minY: -hMm * 0.5, cells },
          });
        }
      }
    }

    if (candidates.length === 0) {
      unplaced.push(item.label);
      continue;
    }

    // Prefer orientations with smaller bounding area, then smaller max dimension
    candidates.sort(
      (a, b) =>
        a.mask.wMm * a.mask.hMm - b.mask.wMm * b.mask.hMm ||
        Math.max(a.mask.wMm, a.mask.hMm) - Math.max(b.mask.wMm, b.mask.hMm)
    );

    let placed = false;
    for (const entry of plates) {
      const occ = entry.occ;
      for (const cand of candidates) {
        const { cols, rows, cells, wMm, hMm, minX, minY } = cand.mask;
        const maxR = gridRows - rows;
        const maxC = gridCols - cols;
        for (let gr = 0; gr <= maxR && !placed; gr++) {
          for (let gc = 0; gc <= maxC; gc++) {
            let clash = false;
            for (let mr = 0; mr < rows && !clash; mr++) {
              const bRow = (gr + mr) * gridCols + gc;
              const mRow = mr * cols;
              for (let mc = 0; mc < cols; mc++) {
                if (cells[mRow + mc] && occ[bRow + mc]) {
                  clash = true;
                  break;
                }
              }
            }
            if (!clash) {
              stampDilated(occ, cand.mask, gr, gc);
              const px = marginMm + gc * CELL_MM;
              const py = marginMm + gr * CELL_MM;
              entry.plate.items.push({
                id: item.id,
                label: item.label,
                kind: item.kind,
                colorHex: item.colorHex,
                x: px,
                y: py,
                w: wMm,
                h: hMm,
                centerX: px - minX,
                centerY: py - minY,
                rotated: cand.rot === 90 || cand.rot === 270,
                rotationDeg: cand.rot,
              });
              placed = true;
              break;
            }
          }
        }
        if (placed) break;
      }
      if (placed) break;
    }

    if (!placed) {
      const cand = candidates[0];
      const occ = new Uint8Array(gridCols * gridRows);
      const { wMm, hMm, minX, minY } = cand.mask;
      stampDilated(occ, cand.mask, 0, 0);
      const newPlate: PrintPlate = {
        index: plateIdx++,
        colorHex,
        isMultiColor,
        bedX,
        bedY,
        items: [
          {
            id: item.id,
            label: item.label,
            kind: item.kind,
            colorHex: item.colorHex,
            x: marginMm,
            y: marginMm,
            w: wMm,
            h: hMm,
            centerX: marginMm - minX,
            centerY: marginMm - minY,
            rotated: cand.rot === 90 || cand.rot === 270,
            rotationDeg: cand.rot,
          },
        ],
      };
      plates.push({ plate: newPlate, occ });
    }
  }

  return {
    plates: plates.map((p) => p.plate),
    unplaced,
    nextPlateIndex: plateIdx,
  };
}

export function computePlateArrangement(
  cfg: ProjectConfig,
  gapMm?: number,
  marginMm = 10,
  actualSizes?: Record<string, { w: number; h: number }>,
  actualMeshes?: Record<string, MeshBuffers>
): ArrangementResult {
  const effGap = gapMm ?? cfg.printer.part_gap_mm ?? 8;
  const bedX = Math.max(60, cfg.printer.bed_x_mm);
  const bedY = Math.max(60, cfg.printer.bed_y_mm);
  const exportMode = cfg.printer.export_mode || 'by_color';

  const rawItems: RawItem[] = [];
  const pushRaw = (item: Omit<RawItem, 'flipFaceDown'>) => {
    rawItems.push({
      ...item,
      flipFaceDown: shouldFlipItemFaceDown(cfg.printer, item.kind),
    });
  };
  const diam = cfg.plate.diameter_mm;
  const aspect = cfg.plate.aspect_ratio || 1.0;
  const effSplit = getEffectiveSplitMode(cfg.plate, Math.min(bedX, bedY));
  const plateColor = cfg.quadrant_color.toUpperCase();

  const addPlatePiece = (idx: number, label: string, estW: number, estH: number) => {
    const id = `plate-${idx}`;
    const act = actualSizes?.[id];
    pushRaw({
      id,
      label,
      kind: 'plate',
      colorHex: plateColor,
      w: act ? act.w : estW,
      h: act ? act.h : estH,
      mesh: actualMeshes?.[id],
    });
  };

  if (effSplit === 'single') {
    addPlatePiece(1, 'Plate', diam, Math.round(diam * aspect));
  } else if (effSplit === 'half') {
    for (let i = 1; i <= 2; i++) addPlatePiece(i, `H${i}`, diam, Math.round(diam * aspect * 0.52));
  } else if (effSplit === 'tri') {
    for (let i = 1; i <= 3; i++) addPlatePiece(i, `P${i}`, Math.round(diam * 0.87), Math.round(diam * 0.55));
  } else if (effSplit === 'hex') {
    for (let i = 1; i <= 6; i++) addPlatePiece(i, `S${i}`, Math.round(diam * 0.52), Math.round(diam * 0.45));
  } else if (effSplit === 'hub_quad') {
    addPlatePiece(1, 'Hub', 148, 148);
    for (let i = 2; i <= 5; i++) addPlatePiece(i, `Q${i - 1}`, Math.round(diam * 0.54), Math.round(diam * 0.54));
  } else {
    for (let i = 1; i <= 4; i++) addPlatePiece(i, `Q${i}`, Math.round(diam * 0.54), Math.round(diam * 0.54));
  }

  // Optional two-tone plate accents (when separated instead of ams_inplace)
  if (cfg.plate.color_split_depth_mm > 0.08 && exportMode !== 'ams_inplace') {
    const secColor = cfg.plate.secondary_color_hex.toUpperCase();
    for (let i = 1; i <= 6; i++) {
      const id = `accent-${i}`;
      const act = actualSizes?.[id];
      if (!act && !actualMeshes?.[id]) continue;
      pushRaw({
        id,
        label: `A${i}`,
        kind: 'plate_accent',
        colorHex: secColor,
        w: act ? act.w : 60,
        h: act ? act.h : 60,
        mesh: actualMeshes?.[id],
      });
    }
  }

  // Optional Bowtie keys
  if (cfg.plate.dovetail_mode === 'bowtie' && effSplit !== 'single') {
    for (let i = 1; i <= 16; i++) {
      const id = `bowtie-${i}`;
      const act = actualSizes?.[id];
      if (!act && !actualMeshes?.[id]) continue;
      pushRaw({
        id,
        label: `K${i}`,
        kind: 'bowtie',
        colorHex: plateColor,
        w: act ? act.w : 20,
        h: act ? act.h : 16,
        mesh: actualMeshes?.[id],
      });
    }
  }

  // Optional Bezel & Center Cap
  if (cfg.plate.bezel?.visible && exportMode !== 'ams_inplace') {
    const act = actualSizes?.['bezel-1'];
    pushRaw({
      id: 'bezel-1',
      label: 'Bezel',
      kind: 'bezel',
      colorHex: cfg.plate.bezel.color_hex.toUpperCase(),
      w: act ? act.w : diam,
      h: act ? act.h : Math.round(diam * aspect),
      mesh: actualMeshes?.['bezel-1'],
    });
  }

  if (cfg.plate.center_cap?.visible) {
    const d = cfg.plate.center_cap.diameter_mm;
    const act = actualSizes?.['cap-1'];
    pushRaw({
      id: 'cap-1',
      label: 'Cap',
      kind: 'cap',
      colorHex: cfg.plate.center_cap.color_hex.toUpperCase(),
      w: act ? act.w : d,
      h: act ? act.h : d,
      mesh: actualMeshes?.['cap-1'],
    });
  }

  // In 'ams_inplace' mode, face-embedded numbers/ticks/track/decor ride inside the plate quadrants!
  if (exportMode !== 'ams_inplace') {
    for (let h = 1; h <= 12; h++) {
      const nc = cfg.numbers[h];
      if (!nc?.visible) continue;
      const estW = Math.max(6, nc.height_mm * (h >= 10 ? 0.78 : 0.52) * nc.scale_x);
      const estH = Math.max(6, nc.height_mm * nc.scale_y);
      const act = actualSizes?.[`num-${h}`];
      pushRaw({
        id: `num-${h}`,
        label: String(h),
        kind: 'number',
        colorHex: nc.color_hex.toUpperCase(),
        w: act ? act.w : estW,
        h: act ? act.h : estH,
        mesh: actualMeshes?.[`num-${h}`],
      });
    }

    for (let h = 1; h <= 12; h++) {
      const tc = cfg.ticks[h];
      if (!tc?.visible) continue;
      const act = actualSizes?.[`tick-${h}`];
      pushRaw({
        id: `tick-${h}`,
        label: `T${h}`,
        kind: 'tick',
        colorHex: tc.color_hex.toUpperCase(),
        w: act ? act.w : Math.max(2, tc.length),
        h: act ? act.h : Math.max(2, tc.width),
        mesh: actualMeshes?.[`tick-${h}`],
      });
    }

    if (cfg.minute_track?.visible) {
      const act = actualSizes?.['track-1'];
      const d = cfg.minute_track.r_outer * 2;
      pushRaw({
        id: 'track-1',
        label: 'Track',
        kind: 'track',
        colorHex: cfg.minute_track.color_hex.toUpperCase(),
        w: act ? act.w : d,
        h: act ? act.h : d,
        mesh: actualMeshes?.['track-1'],
      });
    }

    for (const dk of ['text1', 'text2', 'svg'] as const) {
      const dc: any = cfg.decor?.[dk];
      if (!dc?.visible) continue;
      const id = `decor-${dk}`;
      const act = actualSizes?.[id];
      pushRaw({
        id,
        label: dk.toUpperCase(),
        kind: 'decor',
        colorHex: String(dc.color_hex).toUpperCase(),
        w: act ? act.w : dk === 'svg' ? dc.size_mm : 80,
        h: act ? act.h : dk === 'svg' ? dc.size_mm : 24,
        mesh: actualMeshes?.[id],
      });
    }
  }

  // Hands are always packed as separate spinning parts
  for (const kind of ['hour', 'minute', 'second'] as HandKind[]) {
    const hc = cfg.hands[kind];
    if (!hc?.visible) continue;
    const act = actualSizes?.[`hand-${kind}`];
    const estW = Math.max(15, hc.length_mm + hc.tail_length_mm);
    const estH = Math.max(8, hc.base_width_mm, cfg.hands.attachment.collar_diameter_mm);
    pushRaw({
      id: `hand-${kind}`,
      label: kind === 'hour' ? 'H' : kind === 'minute' ? 'M' : 'S',
      kind: 'hand',
      colorHex: hc.color_hex.toUpperCase(),
      w: act ? act.w : estW,
      h: act ? act.h : estH,
      mesh: actualMeshes?.[`hand-${kind}`],
    });
  }

  const plates: PrintPlate[] = [];
  const unplaced: string[] = [];
  let plateIdx = 1;

  if (exportMode === 'combined_plates' || exportMode === 'ams_inplace') {
    const primaryHex = rawItems[0]?.colorHex ?? plateColor;
    const res = packGroupWith2DSilhouettes(
      rawItems,
      primaryHex,
      true,
      bedX,
      bedY,
      effGap,
      marginMm,
      plateIdx
    );
    plates.push(...res.plates);
    unplaced.push(...res.unplaced);
  } else {
    const byColor = new Map<string, RawItem[]>();
    for (const it of rawItems) {
      const list = byColor.get(it.colorHex) ?? [];
      list.push(it);
      byColor.set(it.colorHex, list);
    }
    for (const [colorHex, group] of byColor.entries()) {
      const res = packGroupWith2DSilhouettes(
        group,
        colorHex,
        false,
        bedX,
        bedY,
        effGap,
        marginMm,
        plateIdx
      );
      plates.push(...res.plates);
      unplaced.push(...res.unplaced);
      plateIdx = res.nextPlateIndex;
    }
  }

  return { plates, unplaced };
}
