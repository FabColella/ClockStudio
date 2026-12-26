import { describe, expect, it } from 'vitest';
import { computeAssembly, MeshBuffers } from '../geometry/manifoldEngine';
import { computePlateArrangement } from '../geometry/plateLayout';
import { defaultProjectConfig, projectConfigFromRaw, shouldFlipItemFaceDown } from '../models/config';

function makeRightTriangleWedge(legMm: number): MeshBuffers {
  const positions = new Float32Array([
    0, 0, 0,
    legMm, 0, 0,
    0, legMm, 0,
    0, 0, 8,
    legMm, 0, 8,
    0, legMm, 8,
  ]);
  const indices = new Uint32Array([0, 1, 2, 3, 5, 4]);
  return {
    positions,
    indices,
    boundsMin: [0, 0, 0],
    boundsMax: [legMm, legMm, 8],
  };
}

describe('computePlateArrangement', () => {
  it('groups items by filament color across build plates', () => {
    const cfg = defaultProjectConfig();
    const res = computePlateArrangement(cfg);
    expect(res.unplaced).toHaveLength(0);
    expect(res.plates.length).toBeGreaterThanOrEqual(2);
    const colors = new Set(res.plates.map((p) => p.colorHex));
    expect(colors.has('#EDEBE4')).toBe(true);
    expect(colors.has('#1A1A1A')).toBe(true);
  });

  it('flags oversized items when bed is too small', () => {
    const cfg = defaultProjectConfig();
    cfg.plate.split_mode = 'single';
    cfg.plate.diameter_mm = 340;
    cfg.printer.bed_x_mm = 180;
    cfg.printer.bed_y_mm = 180;
    const res = computePlateArrangement(cfg);
    expect(res.unplaced).toContain('Plate');
  });

  it('nests two 165mm triangular wedges onto a single 256x256 bed via 2D silhouette rotation', () => {
    const cfg = defaultProjectConfig();
    cfg.printer.bed_x_mm = 256;
    cfg.printer.bed_y_mm = 256;
    cfg.plate.split_mode = 'half';
    for (let h = 1; h <= 12; h++) cfg.numbers[h].visible = false;
    cfg.hands.hour.visible = false;
    cfg.hands.minute.visible = false;

    // Two 165x165 bounding boxes would NEVER fit side-by-side (165+165 > 256),
    // but two right-triangle silhouettes rotated 180° nest hypotenuse-to-hypotenuse on 1 plate!
    const w1 = makeRightTriangleWedge(165);
    const w2 = makeRightTriangleWedge(165);
    const res = computePlateArrangement(
      cfg,
      6,
      10,
      { 'plate-1': { w: 165, h: 165 }, 'plate-2': { w: 165, h: 165 } },
      { 'plate-1': w1, 'plate-2': w2 }
    );
    expect(res.unplaced).toHaveLength(0);
    expect(res.plates).toHaveLength(1);
    expect(res.plates[0].items).toHaveLength(2);
  });

  it('fits all 3 parts of a 340mm tri-split faceplate on 260x260 and 256x256 beds via fine-angle rotation', async () => {
    const cfg = defaultProjectConfig();
    cfg.plate.diameter_mm = 340;
    cfg.plate.split_mode = 'tri';
    for (let h = 1; h <= 12; h++) cfg.numbers[h].visible = false;
    cfg.hands.hour.visible = false;
    cfg.hands.minute.visible = false;

    const asm = await computeAssembly(cfg, {}, true);
    expect(asm.quads).toHaveLength(3);

    const actualSizes: Record<string, { w: number; h: number }> = {};
    const actualMeshes: Record<string, MeshBuffers> = {};
    asm.quads.forEach((q, i) => {
      actualMeshes[`plate-${i + 1}`] = q;
      actualSizes[`plate-${i + 1}`] = {
        w: Math.max(1, q.boundsMax[0] - q.boundsMin[0]),
        h: Math.max(1, q.boundsMax[1] - q.boundsMin[1]),
      };
    });

    for (const bedSize of [260, 256]) {
      cfg.printer.bed_x_mm = bedSize;
      cfg.printer.bed_y_mm = bedSize;
      const res = computePlateArrangement(cfg, 8, 10, actualSizes, actualMeshes);
      expect(res.unplaced).toHaveLength(0);
      const placedPlates = res.plates.flatMap((p) => p.items.filter((it) => it.kind === 'plate'));
      expect(placedPlates).toHaveLength(3);
    }
  });

  it('applies part_gap_mm to space out numbers on the build plate', () => {
    const cfg = defaultProjectConfig();
    cfg.printer.bed_x_mm = 260;
    cfg.printer.bed_y_mm = 260;
    cfg.plate.split_mode = 'single';
    cfg.plate.diameter_mm = 100;
    cfg.hands.hour.visible = false;
    cfg.hands.minute.visible = false;
    for (let h = 1; h <= 12; h++) {
      cfg.numbers[h].visible = h <= 4;
      cfg.numbers[h].color_hex = '#1A1A1A';
      cfg.numbers[h].height_mm = 40;
    }

    const resSmall = computePlateArrangement(cfg, 4, 10);
    const resLarge = computePlateArrangement(cfg, 18, 10);

    const numPlateSmall = resSmall.plates.find((p) => p.items.some((it) => it.kind === 'number'))!;
    const numPlateLarge = resLarge.plates.find((p) => p.items.some((it) => it.kind === 'number'))!;
    expect(numPlateSmall.items).toHaveLength(4);
    expect(numPlateLarge.items).toHaveLength(4);

    const minEdgeGap = (items: typeof numPlateLarge.items) => {
      let minG = Infinity;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          const gx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
          const gy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
          minG = Math.min(minG, Math.hypot(gx, gy));
        }
      }
      return minG;
    };

    const gapSmall = minEdgeGap(numPlateSmall.items);
    const gapLarge = minEdgeGap(numPlateLarge.items);
    expect(gapLarge).toBeGreaterThanOrEqual(16);
    expect(gapLarge).toBeGreaterThan(gapSmall);
  });

  it('respects per-item face_down_targets and preserves defaults on legacy configs', () => {
    const cfg = defaultProjectConfig();
    expect(shouldFlipItemFaceDown(cfg.printer, 'plate')).toBe(false);

    cfg.printer.face_down_pei = true;
    expect(shouldFlipItemFaceDown(cfg.printer, 'plate')).toBe(true);
    expect(shouldFlipItemFaceDown(cfg.printer, 'number')).toBe(true);
    expect(shouldFlipItemFaceDown(cfg.printer, 'hand')).toBe(false);
    expect(shouldFlipItemFaceDown(cfg.printer, 'bowtie')).toBe(false);

    cfg.printer.face_down_targets.numbers = false;
    cfg.printer.face_down_targets.hands = true;
    expect(shouldFlipItemFaceDown(cfg.printer, 'number')).toBe(false);
    expect(shouldFlipItemFaceDown(cfg.printer, 'hand')).toBe(true);

    const legacy = projectConfigFromRaw({ printer: { face_down_pei: true } });
    expect(legacy.printer.face_down_targets.plate).toBe(true);
    expect(legacy.printer.face_down_targets.numbers).toBe(true);
    expect(legacy.printer.face_down_targets.hands).toBe(false);
  });
});
