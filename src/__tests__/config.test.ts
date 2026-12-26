import { describe, expect, it } from 'vitest';
import { computeAssembly } from '../geometry/manifoldEngine';
import { defaultProjectConfig, projectConfigFromRaw, shouldSplitPlate } from '../models/config';
import { AppStore } from '../state/store';

const sampleModules = import.meta.glob('../../public/samples/[0-9]*.json', {
  eager: true,
  import: 'default',
}) as Record<string, Record<string, any>>;

describe('ProjectConfig', () => {
  it('creates default config with 12 numbers and 12 ticks', () => {
    const cfg = defaultProjectConfig();
    expect(cfg.language).toBe('en');
    expect(cfg.theme).toBe('light');
    expect(Object.keys(cfg.numbers)).toHaveLength(12);
    expect(Object.keys(cfg.ticks)).toHaveLength(12);
  });

  it('loads legacy JSON presets cleanly and auto-registers custom filament colors', () => {
    const loaded = projectConfigFromRaw({
      quadrant_color: '#FFFFFF',
      plate: { diameter_mm: 360, shape: 'octagon' },
      '12': { height_mm: 140, color_hex: '#C10000' },
    });
    expect(loaded.plate.diameter_mm).toBe(360);
    expect(loaded.plate.shape).toBe('octagon');
    expect(loaded.numbers[12].height_mm).toBe(140);
    expect(shouldSplitPlate(loaded.plate, 260)).toBe(true);
    expect(loaded.printer.available_colors.some((c) => c.hex === '#C10000')).toBe(true);
  });

  it('records sequential undo and redo snapshots accurately', () => {
    const store = new AppStore();
    const origX = store.config.numbers[12].x;

    const snap0 = JSON.stringify(store.config);
    store.config.numbers[12].x = origX + 10;
    store.pushUndoSnapshot(snap0);

    const snap1 = JSON.stringify(store.config);
    store.config.numbers[12].x = origX + 25;
    store.pushUndoSnapshot(snap1);

    store.undo();
    expect(store.config.numbers[12].x).toBe(origX + 10);

    store.redo();
    expect(store.config.numbers[12].x).toBe(origX + 25);

    store.undo();
    store.undo();
    expect(store.config.numbers[12].x).toBeCloseTo(origX);
  });

  it('loads and generates valid 3D geometry for all 14 bundled sample JSON files', async () => {
    const entries = Object.entries(sampleModules);
    expect(entries.length).toBeGreaterThanOrEqual(14);
    for (const [path, raw] of entries) {
      const cfg = projectConfigFromRaw(raw);
      const paletteHexes = new Set(cfg.printer.available_colors.map((c) => c.hex.toUpperCase()));
      expect(paletteHexes.has(cfg.quadrant_color.toUpperCase()), `${path} quadrant_color in palette`).toBe(true);

      const res = await computeAssembly(cfg, {}, true);
      expect(res.quads.length, `${path} produces valid plate mesh(es)`).toBeGreaterThanOrEqual(1);
    }
  });
});
