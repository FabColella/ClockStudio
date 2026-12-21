import { describe, expect, it } from 'vitest';
import { defaultProjectConfig, projectConfigFromRaw, shouldSplitPlate } from '../models/config';
import { AppStore } from '../state/store';

describe('ProjectConfig', () => {
  it('creates default config with 12 numbers and 12 ticks', () => {
    const cfg = defaultProjectConfig();
    expect(cfg.language).toBe('en');
    expect(cfg.theme).toBe('light');
    expect(Object.keys(cfg.numbers)).toHaveLength(12);
    expect(Object.keys(cfg.ticks)).toHaveLength(12);
  });

  it('loads legacy JSON presets cleanly', () => {
    const loaded = projectConfigFromRaw({
      quadrant_color: '#FFFFFF',
      plate: { diameter_mm: 360, shape: 'octagon' },
      '12': { height_mm: 140 },
    });
    expect(loaded.plate.diameter_mm).toBe(360);
    expect(loaded.plate.shape).toBe('octagon');
    expect(loaded.numbers[12].height_mm).toBe(140);
    expect(shouldSplitPlate(loaded.plate, 260)).toBe(true);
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
});
