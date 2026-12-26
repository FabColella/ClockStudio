import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { export3mfBlob } from '../geometry/exporter';
import {
  applyHandPreset,
  compileMathExpr,
  computeHandPhysics,
  sampleHandOutline,
  solveBalancedTailLength,
} from '../geometry/handsEngine';
import { MeshBuffers } from '../geometry/manifoldEngine';
import { defaultProjectConfig } from '../models/config';

function makeBoxMesh(w: number, h: number, d: number): MeshBuffers {
  const positions = new Float32Array([
    0, 0, 0, w, 0, 0, w, h, 0, 0, h, 0,
    0, 0, d, w, 0, d, w, h, d, 0, h, d,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    2, 3, 7, 2, 7, 6,
    0, 4, 7, 0, 7, 3,
    1, 2, 6, 1, 6, 5,
  ]);
  return { positions, indices, boundsMin: [0, 0, 0], boundsMax: [w, h, d] };
}

describe('handsEngine math parser', () => {
  it('evaluates valid math expressions with functions', () => {
    const res = compileMathExpr('sin(t * pi * 2) * 5 * (1 - smoothstep(0.5, 0.8, t))');
    expect(res.error).toBeUndefined();
    expect(res.fn).toBeDefined();
    expect(res.fn!(0, 100)).toBeCloseTo(0, 5);
    expect(res.fn!(0.25, 100)).toBeCloseTo(5, 3);
    expect(res.fn!(0.95, 100)).toBeCloseTo(0, 5);
  });

  it('rejects invalid expressions cleanly', () => {
    expect(compileMathExpr('sin(t').error).toBeTruthy();
    expect(compileMathExpr('unknown_fn(t)').error).toBeTruthy();
    expect(compileMathExpr('').error).toBeTruthy();
  });
});

describe('sampleHandOutline presets', () => {
  const signedArea = (pts: [number, number][]) => {
    let a2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      a2 += x0 * y1 - x1 * y0;
    }
    return a2 * 0.5;
  };

  it('produces CCW (positive area) outlines for presets', () => {
    const cfg = defaultProjectConfig();
    for (const preset of ['classic', 'wiggly_straight', 'spiral', 'swell_taper', 'tip_circle'] as const) {
      const hand = { ...cfg.hands.minute };
      applyHandPreset(hand, preset);
      const out = sampleHandOutline(hand, 40);
      expect(out.points.length).toBeGreaterThan(20);
      if (preset !== 'spiral') {
        expect(signedArea(out.points)).toBeGreaterThan(0);
      }
    }
  });

  it('generates distinct geometry for wiggly_straight, swell_taper, and tip_circle', () => {
    const cfg = defaultProjectConfig();
    const classic = { ...cfg.hands.minute };
    applyHandPreset(classic, 'classic');
    const wiggly = { ...cfg.hands.minute };
    applyHandPreset(wiggly, 'wiggly_straight');
    const tip = { ...cfg.hands.minute };
    applyHandPreset(tip, 'tip_circle');

    const maxAbsY = (pts: [number, number][]) => Math.max(...pts.map((p) => Math.abs(p[1])));
    expect(maxAbsY(sampleHandOutline(wiggly, 64).points)).toBeGreaterThan(
      maxAbsY(sampleHandOutline(classic, 64).points) + 2
    );
    expect(sampleHandOutline(tip, 64).tipCenter).toBeDefined();
  });
});

describe('computeHandPhysics', () => {
  it('reduces unbalance when counterweight tail is increased', () => {
    const cfg = defaultProjectConfig();
    const shortTail = { ...cfg.hands.minute, tail_length_mm: 5 };
    const longTail = { ...cfg.hands.minute, tail_length_mm: 40 };
    const pShort = computeHandPhysics('minute', shortTail, cfg.hands);
    const pLong = computeHandPhysics('minute', longTail, cfg.hands);
    expect(pLong.unbalanceGCm).toBeLessThan(pShort.unbalanceGCm);
  });

  it('auto-balances hand counterweight and cuts mass with skeleton_cutout', () => {
    const cfg = defaultProjectConfig();
    const unbalanced = { ...cfg.hands.minute, length_mm: 135, tail_length_mm: 0 };
    const before = computeHandPhysics('minute', unbalanced, cfg.hands);
    const sol = solveBalancedTailLength('minute', unbalanced, cfg.hands);
    const balanced = {
      ...unbalanced,
      tail_length_mm: sol.tailLengthMm,
      tip_preset: sol.enableTailDisc ? ('tail_disc' as const) : unbalanced.tip_preset,
      tip_circle_enabled: sol.enableTailDisc || unbalanced.tip_circle_enabled,
      tip_circle_diam_mm: sol.tailDiscDiamMm,
    };
    const after = computeHandPhysics('minute', balanced, cfg.hands);
    expect(after.unbalanceGCm).toBeLessThan(before.unbalanceGCm * 0.45);

    const solidMass = computeHandPhysics('hour', { ...cfg.hands.hour, skeleton_cutout: false }, cfg.hands).massG;
    const skelMass = computeHandPhysics('hour', { ...cfg.hands.hour, skeleton_cutout: true }, cfg.hands).massG;
    expect(skelMass).toBeLessThan(solidMass * 0.8);
  });

  it('flags overload on long heavy hand with standard torque', () => {
    const cfg = defaultProjectConfig();
    cfg.hands.movement_torque = 'standard';
    const heavy = {
      ...cfg.hands.minute,
      length_mm: 200,
      tail_length_mm: 0,
      thickness_mm: 4,
      base_width_mm: 16,
    };
    const pStd = computeHandPhysics('minute', heavy, cfg.hands);
    expect(pStd.status).toBe('overload');

    cfg.hands.movement_torque = 'high_torque';
    const pHi = computeHandPhysics('minute', heavy, cfg.hands);
    expect(pHi.maxLengthMm).toBeGreaterThan(pStd.maxLengthMm);
  });
});

describe('export3mfBlob', () => {
  it('writes valid 3MF relationship URI, colorgroup, transforms, hands, and plate metadata', async () => {
    const cfg = defaultProjectConfig();
    cfg.hands.hour.visible = true;
    cfg.hands.minute.visible = true;

    const blob = await export3mfBlob(
      [makeBoxMesh(200, 200, 10)],
      { 12: makeBoxMesh(20, 40, 8) },
      {},
      cfg,
      { hour: makeBoxMesh(100, 10, 2), minute: makeBoxMesh(140, 8, 2) }
    );

    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const rels = await zip.file('_rels/.rels')!.async('string');
    const model = await zip.file('3D/3dmodel.model')!.async('string');
    const settings = await zip.file('Metadata/model_settings.config')!.async('string');

    expect(rels).toContain('http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel');
    expect(model).toContain('<m:colorgroup id="1">');
    expect(model).toContain('Lancetta_Ore');
    expect(model).toContain('Lancetta_Minuti');
    expect(model).toContain('transform="');
    expect(settings).toContain('<plate>');
    expect(settings).toContain('extruder');
  });
});
