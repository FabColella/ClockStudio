import { describe, expect, it } from 'vitest';
import { MeshBuffers } from '../geometry/manifoldEngine';
import { computePlateArrangement } from '../geometry/plateLayout';
import { defaultProjectConfig } from '../models/config';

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
});
