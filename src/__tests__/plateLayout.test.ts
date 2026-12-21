import { describe, expect, it } from 'vitest';
import { computePlateArrangement } from '../geometry/plateLayout';
import { defaultProjectConfig } from '../models/config';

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
});
