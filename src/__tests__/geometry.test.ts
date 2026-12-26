import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  analyzeClockPrintability,
  buildCalibrationCouponMeshes,
  computeMeshVolumeMm3,
} from '../geometry/analysisEngine';
import {
  export3mfBlob,
  exportCalibrationCoupon3mfBlob,
  exportStlZipBlob,
} from '../geometry/exporter';
import { computeAssembly, formatHourLabel } from '../geometry/manifoldEngine';
import { buildDecorSvgPolygons, parseSvgToPolygons } from '../geometry/svgParser';
import { defaultProjectConfig } from '../models/config';
import {
  decodeProjectFromUrlToken,
  encodeProjectToUrlToken,
} from '../state/persistence';

describe('Manifold 3D Horological Geometry & Analysis Suite', () => {
  it('builds watertight assemblies across new plate shapes, guilloche, bezel, cap, track, and decor', async () => {
    const cfg = defaultProjectConfig();
    cfg.plate.shape = 'arch';
    cfg.plate.aspect_ratio = 1.15;
    cfg.plate.style = 'guilloche';
    cfg.plate.style_depth_mm = 2.5;
    cfg.plate.bevel_mm = 1.2;
    cfg.plate.color_split_depth_mm = 1.0;
    cfg.plate.led_channel = true;
    cfg.plate.wall_standoffs = true;
    cfg.plate.bezel.visible = true;
    cfg.plate.center_cap.visible = true;
    cfg.minute_track.visible = true;
    cfg.minute_track.style = 'railroad';
    cfg.decor.text1.visible = true;
    cfg.decor.svg.visible = true;
    cfg.decor.svg.preset = 'gear';

    const res = await computeAssembly(cfg, {});
    expect(res.quads.length).toBeGreaterThanOrEqual(4);
    expect(res.plateAccents?.length).toBeGreaterThan(0);
    expect(res.bezel?.positions.length).toBeGreaterThan(0);
    expect(res.centerCap?.positions.length).toBeGreaterThan(0);
    expect(res.minuteTrack?.positions.length).toBeGreaterThan(0);
    expect(res.decor?.text1?.positions.length).toBeGreaterThan(0);
    expect(res.decor?.svg?.positions.length).toBeGreaterThan(0);

    for (const q of res.quads) {
      expect(computeMeshVolumeMm3(q)).toBeGreaterThan(100);
    }
  });

  it('supports hub_quad and bowtie split joints with printable bowtie keys', async () => {
    const cfg = defaultProjectConfig();
    cfg.plate.split_mode = 'half';
    cfg.plate.dovetail_mode = 'bowtie';
    const bowtieRes = await computeAssembly(cfg, {}, true);
    expect(bowtieRes.quads).toHaveLength(2);
    expect(bowtieRes.bowtieKeys?.length).toBeGreaterThanOrEqual(2);

    cfg.plate.split_mode = 'hub_quad';
    cfg.plate.dovetail_mode = 'blind';
    const hubRes = await computeAssembly(cfg, {}, true);
    expect(hubRes.quads).toHaveLength(5); // 1 central hub + 4 outer sectors
  });

  it('formats watchmaker IIII and zero-padded numbers accurately', () => {
    const cfg = defaultProjectConfig();
    cfg.numbers[4].roman_numeral = true;
    cfg.numbers[4].watchmaker_four = false;
    expect(formatHourLabel(cfg.numbers[4])).toBe('IV');
    cfg.numbers[4].watchmaker_four = true;
    expect(formatHourLabel(cfg.numbers[4])).toBe('IIII');

    cfg.numbers[7].roman_numeral = false;
    cfg.numbers[7].zero_pad = true;
    expect(formatHourLabel(cfg.numbers[7])).toBe('07');
  });

  it('parses custom SVG paths, circles, rects, and polygons cleanly without DOM', () => {
    const svg = `
      <svg viewBox="0 0 100 100">
        <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" />
        <circle cx="50" cy="50" r="18" />
        <rect x="42" y="42" width="16" height="16" />
        <polygon points="50,5 60,20 40,20" />
      </svg>
    `;
    const loops = parseSvgToPolygons(svg);
    expect(loops.length).toBe(4);
    const scaled = buildDecorSvgPolygons('custom', svg, 60, 45);
    expect(scaled.length).toBe(4);
  });

  it('detects thin walls, floating islands, hand collisions, and builds calibration coupons', async () => {
    const cfg = defaultProjectConfig();
    // Force floating island warning on through-cut 8
    cfg.numbers[8].plate_cut_mode = 'through';
    cfg.numbers[8].stencil_bridges = false;
    // Force pocket breakthrough over movement cavity
    cfg.numbers[12].x = 0;
    cfg.numbers[12].y = 10;
    cfg.numbers[12].z_offset = 2.0;
    cfg.numbers[12].plate_cut_mode = 'front';
    // Force hand collision
    cfg.numbers[3].z_offset = 22.0;
    cfg.numbers[3].thickness = 12.0;
    cfg.numbers[3].x = 60;
    cfg.numbers[3].y = 0;

    const geo = await computeAssembly(cfg, {}, true);
    const rep = analyzeClockPrintability(cfg, geo);
    expect(rep.overallStatus).toBe('error');
    const codes = rep.issues.map((i) => i.code);
    expect(codes).toContain('pocket_breakthrough');
    expect(codes).toContain('floating_islands');
    expect(codes).toContain('hand_collision');
    expect(rep.bomByColor.length).toBeGreaterThanOrEqual(2);

    const coupon = await buildCalibrationCouponMeshes(cfg);
    expect(computeMeshVolumeMm3(coupon.base)).toBeGreaterThan(500);
    expect(computeMeshVolumeMm3(coupon.plug)).toBeGreaterThan(100);

    const coupon3mf = await exportCalibrationCoupon3mfBlob(cfg);
    const zip = await JSZip.loadAsync(await coupon3mf.arrayBuffer());
    const modelXml = await zip.file('3D/3dmodel.model')!.async('string');
    expect(modelXml).toContain('Calibration_Base_Socket_Shafts');
    expect(modelXml).toContain('Calibration_Plug_Dovetail_Inlay');
  });

  it('exports AMS In-Place multi-color 3MF assemblies and Face-Down PEI STL ZIPs', async () => {
    const cfg = defaultProjectConfig();
    cfg.plate.split_mode = 'single';
    cfg.plate.diameter_mm = 220;
    cfg.printer.export_mode = 'ams_inplace';
    cfg.printer.face_down_pei = true;
    cfg.minute_track.visible = true;

    const geo = await computeAssembly(cfg, {}, true);
    const blob3mf = await export3mfBlob(
      geo.quads,
      geo.numbers,
      geo.ticks,
      cfg,
      geo.hands,
      geo
    );
    const zip3mf = await JSZip.loadAsync(await blob3mf.arrayBuffer());
    const modelXml = await zip3mf.file('3D/3dmodel.model')!.async('string');
    expect(modelXml).toContain('<components>');
    expect(modelXml).toContain('_AMS_Assembly');

    const stlBlob = await exportStlZipBlob(
      geo.quads,
      geo.numbers,
      geo.ticks,
      geo.hands,
      geo,
      true
    );
    const stlZip = await JSZip.loadAsync(await stlBlob.arrayBuffer());
    expect(stlZip.file('Piatto_Unico.stl')).toBeTruthy();
    expect(stlZip.file('Traccia_60_Minuti.stl')).toBeTruthy();
  });

  it('round-trips ProjectConfig through compressed URL share tokens', async () => {
    const cfg = defaultProjectConfig();
    cfg.plate.shape = 'gear';
    cfg.plate.diameter_mm = 412;
    cfg.decor.text1.visible = true;
    cfg.decor.text1.text = 'MILANO HOROLOGY';

    const token = await encodeProjectToUrlToken(cfg);
    expect(token.length).toBeGreaterThan(20);
    const decoded = await decodeProjectFromUrlToken(token);
    expect(decoded?.plate?.shape).toBe('gear');
    expect(decoded?.plate?.diameter_mm).toBe(412);
    expect(decoded?.decor?.text1?.text).toBe('MILANO HOROLOGY');
  });
});
