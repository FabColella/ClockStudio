import { getEffectiveSplitMode, HandKind, ProjectConfig } from '../models/config';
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
  mesh?: MeshBuffers;
}

interface RasterMask {
  cols: number;
  rows: number;
  wMm: number;
  hMm: number;
  cells: Uint8Array;
}

const CELL_MM = 3.0;

/**
 * Projects a 3D mesh rotated by `rotDeg` around its XY center onto a 2D boolean occupancy grid,
 * dilated by `padCells` to enforce inter-part clearance.
 */
function buildRotatedMask(mesh: MeshBuffers, rotDeg: number, padMm: number): RasterMask {
  const cx = 0.5 * (mesh.boundsMin[0] + mesh.boundsMax[0]);
  const cy = 0.5 * (mesh.boundsMin[1] + mesh.boundsMax[1]);
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  const p = mesh.positions;
  const nVerts = Math.floor(p.length / 3);
  if (nVerts === 0) {
    return { cols: 1, rows: 1, wMm: 1, hMm: 1, cells: new Uint8Array([1]) };
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const rxArr = new Float32Array(nVerts);
  const ryArr = new Float32Array(nVerts);

  for (let i = 0; i < nVerts; i++) {
    const dx = p[i * 3] - cx;
    const dy = p[i * 3 + 1] - cy;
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
  const cols = Math.max(1, Math.ceil(wMm / CELL_MM));
  const rows = Math.max(1, Math.ceil(hMm / CELL_MM));
  const raw = new Uint8Array(cols * rows);

  // Mark triangle bounding boxes & vertices at 3mm resolution (fast & conservative)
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
        for (let cc = cMin; cc <= cMax; cc++) raw[rr * cols + cc] = 1;
      }
      continue;
    }

    // Barycentric point-in-triangle check for larger triangles
    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    for (let rr = rMin; rr <= rMax; rr++) {
      const py = (rr + 0.5) * CELL_MM;
      for (let cc = cMin; cc <= cMax; cc++) {
        if (raw[rr * cols + cc]) continue;
        const px = (cc + 0.5) * CELL_MM;
        if (Math.abs(denom) < 1e-6) {
          raw[rr * cols + cc] = 1;
          continue;
        }
        const u = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / denom;
        const v = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / denom;
        const w = 1 - u - v;
        if (u >= -0.15 && v >= -0.15 && w >= -0.15) {
          raw[rr * cols + cc] = 1;
        }
      }
    }
  }

  // Dilate by padCells for inter-part gap
  const padCells = Math.max(1, Math.ceil((padMm * 0.5) / CELL_MM));
  const cells = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c0 = 0; c0 < cols; c0++) {
      if (!raw[r * cols + c0]) continue;
      const rLo = Math.max(0, r - padCells);
      const rHi = Math.min(rows - 1, r + padCells);
      const cLo = Math.max(0, c0 - padCells);
      const cHi = Math.min(cols - 1, c0 + padCells);
      for (let rr = rLo; rr <= rHi; rr++) {
        for (let cc = cLo; cc <= cHi; cc++) {
          cells[rr * cols + cc] = 1;
        }
      }
    }
  }

  return { cols, rows, wMm, hMm, cells };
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

  for (const item of sorted) {
    const angles =
      item.kind === 'plate' || item.kind === 'hand'
        ? [0, 45, 90, 135, 180, 225, 270, 315]
        : [0, 90];

    const candidates: Array<{ rot: number; mask: RasterMask }> = [];
    for (const rot of angles) {
      if (item.mesh && item.mesh.positions.length > 0) {
        const mask = buildRotatedMask(item.mesh, rot, gapMm);
        if (mask.wMm <= usableW && mask.hMm <= usableH && mask.cols <= gridCols && mask.rows <= gridRows) {
          candidates.push({ rot, mask });
        }
      } else if (rot === 0 || rot === 90) {
        const wMm = rot === 90 ? item.h : item.w;
        const hMm = rot === 90 ? item.w : item.h;
        if (wMm <= usableW && hMm <= usableH) {
          const cols = Math.max(1, Math.min(gridCols, Math.ceil((wMm + gapMm * 0.5) / CELL_MM)));
          const rows = Math.max(1, Math.min(gridRows, Math.ceil((hMm + gapMm * 0.5) / CELL_MM)));
          const cells = new Uint8Array(cols * rows);
          cells.fill(1);
          candidates.push({ rot, mask: { cols, rows, wMm, hMm, cells } });
        }
      }
    }

    if (candidates.length === 0) {
      unplaced.push(item.label);
      continue;
    }

    // Prefer orientations with smaller Y height to pack tightly from bottom-left
    candidates.sort((a, b) => a.mask.hMm - b.mask.hMm);

    let placed = false;
    for (const entry of plates) {
      const occ = entry.occ;
      for (const cand of candidates) {
        const { cols, rows, cells, wMm, hMm } = cand.mask;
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
              for (let mr = 0; mr < rows; mr++) {
                const bRow = (gr + mr) * gridCols + gc;
                const mRow = mr * cols;
                for (let mc = 0; mc < cols; mc++) {
                  if (cells[mRow + mc]) occ[bRow + mc] = 1;
                }
              }
              entry.plate.items.push({
                id: item.id,
                label: item.label,
                kind: item.kind,
                colorHex: item.colorHex,
                x: marginMm + gc * CELL_MM,
                y: marginMm + gr * CELL_MM,
                w: wMm,
                h: hMm,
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
      const { cols, rows, cells, wMm, hMm } = cand.mask;
      for (let mr = 0; mr < rows; mr++) {
        const bRow = mr * gridCols;
        const mRow = mr * cols;
        for (let mc = 0; mc < cols; mc++) {
          if (cells[mRow + mc]) occ[bRow + mc] = 1;
        }
      }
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
  const diam = cfg.plate.diameter_mm;
  const aspect = cfg.plate.aspect_ratio || 1.0;
  const effSplit = getEffectiveSplitMode(cfg.plate, Math.min(bedX, bedY));
  const plateColor = cfg.quadrant_color.toUpperCase();

  const addPlatePiece = (idx: number, label: string, estW: number, estH: number) => {
    const id = `plate-${idx}`;
    const act = actualSizes?.[id];
    rawItems.push({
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
      rawItems.push({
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
      rawItems.push({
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
    rawItems.push({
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
    rawItems.push({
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
      rawItems.push({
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
      rawItems.push({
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
      rawItems.push({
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
      rawItems.push({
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
    rawItems.push({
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
