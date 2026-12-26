import {
  HandKind,
  MECH_SIZE_MM,
  PENDULUM_MECH_HEIGHT_MM,
  ProjectConfig,
  RADIO_MECH_HEIGHT_MM,
  SHAFT_FRONT_WALL,
} from '../models/config';
import { AssemblyOutput, getManifold, manifoldToBuffers, MeshBuffers } from './manifoldEngine';

export interface ThinZoneHighlight {
  label: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  thicknessMm: number;
}

export interface DiagnosticIssue {
  severity: 'ok' | 'warn' | 'error';
  code: string;
  messageKey: string;
  params?: Record<string, string | number>;
}

export interface ColorBomEntry {
  colorHex: string;
  colorName: string;
  partCount: number;
  volumeCm3: number;
  massG: number;
}

export interface PrintabilityReport {
  overallStatus: 'ok' | 'warn' | 'error';
  issues: DiagnosticIssue[];
  thinZones: ThinZoneHighlight[];
  minWallMm: number;
  handSweepClearanceMm: number;
  totalVolumeCm3: number;
  totalMassG: number;
  bomByColor: ColorBomEntry[];
}

export function computeMeshVolumeMm3(buf?: MeshBuffers): number {
  if (!buf || buf.indices.length < 3) return 0;
  const p = buf.positions;
  const idx = buf.indices;
  let vol6 = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const i0 = idx[i] * 3;
    const i1 = idx[i + 1] * 3;
    const i2 = idx[i + 2] * 3;
    const ax = p[i0], ay = p[i0 + 1], az = p[i0 + 2];
    const bx = p[i1], by = p[i1 + 1], bz = p[i1 + 2];
    const cx = p[i2], cy = p[i2 + 1], cz = p[i2 + 2];
    vol6 += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return Math.abs(vol6) / 6.0;
}

const ISLAND_NUMBER_HOURS = new Set([4, 6, 8, 9, 10]);

export function analyzeClockPrintability(
  cfg: ProjectConfig,
  geo: AssemblyOutput | null
): PrintabilityReport {
  const issues: DiagnosticIssue[] = [];
  const thinZones: ThinZoneHighlight[] = [];

  const thick = cfg.plate.thickness_mm;
  const frontWall = Math.min(
    SHAFT_FRONT_WALL[Math.round(cfg.plate.shaft_length_mm)] ?? 6.0,
    Math.max(2, thick - 2)
  );
  const pocketZMax = Math.max(0, thick - frontWall);
  const mType = cfg.plate.movement_type || 'standard_56';
  const mechHalfW = MECH_SIZE_MM * 0.5 + cfg.clearance_mm;
  const mechHalfH =
    (mType === 'radio_70'
      ? RADIO_MECH_HEIGHT_MM
      : mType === 'pendulum'
        ? PENDULUM_MECH_HEIGHT_MM
        : MECH_SIZE_MM) *
      0.5 +
    cfg.clearance_mm;
  const mechCenterY = mType === 'pendulum' ? -18.0 : 0.0;

  const threshold = Math.max(0.6, cfg.thin_wall.threshold_mm || 1.6);
  let minWallMm = frontWall;

  if (frontWall < threshold) {
    thinZones.push({
      label: 'Movement Front Wall',
      x: 0,
      y: mechCenterY,
      z: thick - frontWall * 0.5,
      w: mechHalfW * 2,
      h: mechHalfH * 2,
      d: Math.max(0.6, frontWall),
      thicknessMm: frontWall,
    });
  }

  const plateFrontZ = geo?.quads?.length
    ? geo.quads.reduce((mx, q) => Math.max(mx, q.boundsMax[2]), thick)
    : thick + (cfg.plate.style === 'rim' || cfg.plate.style === 'bullseye' || cfg.plate.style === 'pleated' ? cfg.plate.style_depth_mm : 0);

  // 1. Check each visible number pocket against back face (Z=0), movement pocket, and LED channel
  let floatingIslandCount = 0;
  let narrowStrokeCount = 0;
  const minNozzleStroke = 2.0 * (cfg.printer.nozzle_diam_mm || 0.4);

  for (let h = 1; h <= 12; h++) {
    const nc = cfg.numbers[h];
    if (!nc?.visible) continue;
    const nBuf = geo?.numbers?.[h];
    const mode = nc.plate_cut_mode ?? 'auto';

    // Check narrow stroke risk
    const estStroke = nc.height_mm * 0.11 * Math.min(nc.scale_x, nc.scale_y) + 2 * nc.boldness_mm;
    if (estStroke < minNozzleStroke) {
      narrowStrokeCount++;
    }

    // Check floating islands on through-cut Arabic digits (4, 6, 8, 9, 10, or zero_pad)
    if (
      mode === 'through' &&
      !nc.roman_numeral &&
      !nc.stencil_bridges &&
      (ISLAND_NUMBER_HOURS.has(h) || (nc.zero_pad && h < 10))
    ) {
      floatingIslandCount++;
    }

    if (mode === 'front' || mode === 'auto') {
      const pocketBottomZ =
        mode === 'front'
          ? nc.z_offset - cfg.clearance_mm
          : 0.5 * (Math.max(0, nc.z_offset) + Math.min(plateFrontZ, nc.z_offset + nc.thickness)) -
            cfg.clearance_mm;

      if (pocketBottomZ < plateFrontZ) {
        const halfW = nBuf ? 0.5 * (nBuf.boundsMax[0] - nBuf.boundsMin[0]) : nc.height_mm * 0.35;
        const halfH = nBuf ? 0.5 * (nBuf.boundsMax[1] - nBuf.boundsMin[1]) : nc.height_mm * 0.5;

        const overlapsMech =
          Math.abs(nc.x) - halfW < mechHalfW &&
          Math.abs(nc.y - mechCenterY) - halfH < mechHalfH;

        const rearCeilingZ = overlapsMech ? pocketZMax : 0;
        const remainingFloor = pocketBottomZ - rearCeilingZ;
        if (remainingFloor < minWallMm) minWallMm = remainingFloor;

        if (remainingFloor < threshold) {
          thinZones.push({
            label: `#${h}`,
            x: nc.x,
            y: nc.y,
            z: Math.max(0.2, 0.5 * (pocketBottomZ + rearCeilingZ)),
            w: halfW * 2,
            h: halfH * 2,
            d: Math.max(0.8, Math.abs(remainingFloor) + 1.0),
            thicknessMm: remainingFloor,
          });
        }
      }
    }
  }

  // Also check Decor pocket depths against rear movement cavity
  for (const dk of ['text1', 'text2', 'svg'] as const) {
    const dc: any = cfg.decor?.[dk];
    if (!dc?.visible) continue;
    const dMode = dc.plate_cut_mode ?? 'front';
    if (dMode === 'front') {
      const zBottom = plateFrontZ + dc.z_offset_mm - dc.thickness_mm - cfg.clearance_mm;
      const dx = dk === 'svg' ? dc.x_mm : dc.curved ? 0 : dc.x_mm;
      const dy = dk === 'svg' ? dc.y_mm : dc.curved ? (dc.arc_dir === 'bottom' ? -dc.radius_mm : dc.radius_mm) : dc.y_mm;
      const overlapsMech = Math.abs(dx) < mechHalfW + 12 && Math.abs(dy - mechCenterY) < mechHalfH + 12;
      const rearCeiling = overlapsMech ? pocketZMax : 0;
      const rem = zBottom - rearCeiling;
      if (rem < minWallMm) minWallMm = rem;
      if (rem < threshold) {
        thinZones.push({
          label: dk,
          x: dx,
          y: dy,
          z: Math.max(0.2, 0.5 * (zBottom + rearCeiling)),
          w: 44,
          h: 22,
          d: Math.max(1.0, Math.abs(rem) + 1.0),
          thicknessMm: rem,
        });
      }
    }
  }

  if (minWallMm <= 0.05) {
    issues.push({
      severity: 'error',
      code: 'pocket_breakthrough',
      messageKey: 'analysis.err_breakthrough',
      params: { min: minWallMm.toFixed(2) },
    });
  } else if (thinZones.length > 0) {
    issues.push({
      severity: 'warn',
      code: 'thin_wall',
      messageKey: 'analysis.warn_thin_wall',
      params: { count: thinZones.length, min: minWallMm.toFixed(2), threshold: threshold.toFixed(1) },
    });
  }

  if (floatingIslandCount > 0) {
    issues.push({
      severity: 'warn',
      code: 'floating_islands',
      messageKey: 'analysis.warn_islands',
      params: { count: floatingIslandCount },
    });
  }

  if (narrowStrokeCount > 0) {
    issues.push({
      severity: 'warn',
      code: 'narrow_strokes',
      messageKey: 'analysis.warn_narrow',
      params: { count: narrowStrokeCount, minW: minNozzleStroke.toFixed(2) },
    });
  }

  // 2. 360-degree Hand Sweep Z-Clearance check
  const maxSweepR = Math.max(
    cfg.hands.hour.visible ? cfg.hands.hour.length_mm : 0,
    cfg.hands.minute.visible ? cfg.hands.minute.length_mm : 0,
    cfg.hands.second.visible ? cfg.hands.second.length_mm : 0
  );

  // Lowest spinning hand bottom Z in viewport/assembly stack: hour hand sits at plateFrontZ + 3.0
  const lowestHandZ = cfg.hands.hour.visible
    ? plateFrontZ + 3.0
    : cfg.hands.minute.visible
      ? plateFrontZ + 6.5
      : cfg.hands.second.visible
        ? plateFrontZ + 10.0 - (cfg.hands.attachment.second_attachment_mode === 'pin' ? cfg.hands.attachment.second_pin_length_mm : 0)
        : Infinity;

  let highestObstacleInSweepZ = plateFrontZ;
  for (let h = 1; h <= 12; h++) {
    const nc = cfg.numbers[h];
    if (nc?.visible) {
      const nDistInner = Math.max(0, Math.hypot(nc.x, nc.y) - nc.height_mm * 0.55);
      if (nDistInner <= maxSweepR) {
        highestObstacleInSweepZ = Math.max(highestObstacleInSweepZ, nc.z_offset + nc.thickness);
      }
    }
    const tc = cfg.ticks[h];
    if (tc?.visible) {
      const tInner = tc.r_outer - tc.length;
      if (tInner <= maxSweepR) {
        highestObstacleInSweepZ = Math.max(highestObstacleInSweepZ, plateFrontZ + tc.z_offset);
      }
    }
  }
  if (cfg.plate.bezel?.visible) {
    const bzInner = cfg.plate.diameter_mm * 0.5 - cfg.plate.bezel.width_mm;
    if (bzInner <= maxSweepR) {
      highestObstacleInSweepZ = Math.max(
        highestObstacleInSweepZ,
        plateFrontZ + cfg.plate.bezel.z_offset_mm + cfg.plate.bezel.height_mm
      );
    }
  }

  const handSweepClearanceMm =
    lowestHandZ === Infinity ? 99 : Number((lowestHandZ - highestObstacleInSweepZ).toFixed(2));

  if (handSweepClearanceMm < 0.2) {
    issues.push({
      severity: 'error',
      code: 'hand_collision',
      messageKey: 'analysis.err_hand_collision',
      params: { gap: handSweepClearanceMm.toFixed(1) },
    });
  } else if (handSweepClearanceMm < 1.2) {
    issues.push({
      severity: 'warn',
      code: 'hand_tight',
      messageKey: 'analysis.warn_hand_tight',
      params: { gap: handSweepClearanceMm.toFixed(1) },
    });
  }

  // 3. BOM & Filament Mass calculation across all visible meshes
  const density = Math.max(0.5, cfg.hands.filament_density_g_cm3 || 1.24);
  const partInfill = 0.22; // Realistic 3D-printed plate/number average effective density factor (~22% infill + walls)
  const handInfill = Math.max(0.3, cfg.hands.infill_factor || 0.95);

  const bomMap = new Map<string, { partCount: number; volMm3: number; massG: number }>();
  const addPart = (hex: string, buf: MeshBuffers | undefined, effFactor: number) => {
    if (!buf || buf.positions.length === 0) return;
    const norm = hex.trim().toUpperCase();
    const volMm3 = computeMeshVolumeMm3(buf);
    const massG = (volMm3 / 1000.0) * density * effFactor;
    const cur = bomMap.get(norm) ?? { partCount: 0, volMm3: 0, massG: 0 };
    cur.partCount += 1;
    cur.volMm3 += volMm3;
    cur.massG += massG;
    bomMap.set(norm, cur);
  };

  if (geo) {
    geo.quads.forEach((q) => addPart(cfg.quadrant_color, q, partInfill));
    geo.plateAccents?.forEach((a) => addPart(cfg.plate.secondary_color_hex, a, 0.55));
    geo.bowtieKeys?.forEach((k) => addPart(cfg.quadrant_color, k, 0.85));
    if (cfg.plate.bezel?.visible && geo.bezel) addPart(cfg.plate.bezel.color_hex, geo.bezel, 0.45);
    if (cfg.plate.center_cap?.visible && geo.centerCap) addPart(cfg.plate.center_cap.color_hex, geo.centerCap, 0.85);
    if (cfg.minute_track?.visible && geo.minuteTrack) addPart(cfg.minute_track.color_hex, geo.minuteTrack, 0.75);
    for (const [hStr, nb] of Object.entries(geo.numbers)) {
      const nc = cfg.numbers[Number(hStr)];
      if (nc?.visible) addPart(nc.color_hex, nb, 0.35);
    }
    for (const [hStr, tb] of Object.entries(geo.ticks)) {
      const tc = cfg.ticks[Number(hStr)];
      if (tc?.visible) addPart(tc.color_hex, tb, 0.65);
    }
    for (const k of ['hour', 'minute', 'second'] as HandKind[]) {
      if (cfg.hands[k]?.visible && geo.hands[k]) {
        addPart(cfg.hands[k].color_hex, geo.hands[k], handInfill);
      }
    }
    for (const dk of ['text1', 'text2', 'svg'] as const) {
      if (cfg.decor?.[dk]?.visible && geo.decor?.[dk]) {
        addPart(cfg.decor[dk].color_hex, geo.decor[dk], 0.65);
      }
    }
  }

  const palette = cfg.printer.available_colors;
  const bomByColor: ColorBomEntry[] = Array.from(bomMap.entries())
    .map(([colorHex, info]) => {
      const found = palette.find((c) => c.hex.toUpperCase() === colorHex);
      return {
        colorHex,
        colorName: found ? found.name : colorHex,
        partCount: info.partCount,
        volumeCm3: Number((info.volMm3 / 1000.0).toFixed(2)),
        massG: Number(info.massG.toFixed(1)),
      };
    })
    .sort((a, b) => b.massG - a.massG);

  const totalVolumeCm3 = Number(bomByColor.reduce((s, b) => s + b.volumeCm3, 0).toFixed(1));
  const totalMassG = Number(bomByColor.reduce((s, b) => s + b.massG, 0).toFixed(1));

  if (issues.length === 0) {
    issues.push({
      severity: 'ok',
      code: 'all_clear',
      messageKey: 'analysis.status_all_ok',
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warn');

  return {
    overallStatus: hasError ? 'error' : hasWarn ? 'warn' : 'ok',
    issues,
    thinZones,
    minWallMm: Number(minWallMm.toFixed(2)),
    handSweepClearanceMm,
    totalVolumeCm3,
    totalMassG,
    bomByColor,
  };
}

/**
 * Generates a compact 2-piece 3D-printable Fit & Tolerance Calibration Coupon:
 * 1) Base block (36 x 28 x 6 mm) with female dovetail slot, inset bar pocket (at clearance_mm),
 *    and Hour / Minute / Second shaft fit test holes (at attachment.clearance_mm).
 * 2) Mating male Dovetail + Inlay test plug.
 */
export async function buildCalibrationCouponMeshes(
  cfg: ProjectConfig
): Promise<{ base: MeshBuffers; plug: MeshBuffers }> {
  const M = await getManifold();
  const { Manifold, CrossSection } = M;
  const clr = Math.max(0.02, cfg.clearance_mm);
  const hClr = Math.max(0, cfg.hands.attachment.clearance_mm);
  const at = cfg.hands.attachment;

  // Base block 36 x 28 x 6 mm
  const base2D = CrossSection.square([34, 26], true).offset(1.5, 'Round');
  let base3D = Manifold.extrude(base2D, 6.0);

  // Female dovetail socket on -X edge (blind 4.2 mm, CCW winding)
  const dove2D = new CrossSection([
    [
      [-18.6, -4.5],
      [-10.0, -6.8],
      [-10.0, 6.8],
      [-18.6, 4.5],
    ],
  ]);
  base3D = base3D.subtract(Manifold.extrude(dove2D.offset(clr), 4.4).translate([0, 0, -0.2]));

  // Front inlay pocket (10 x 14 mm rounded rect, 3.2 mm deep from top Z=6)
  const inlay2D = CrossSection.square([8.0, 12.0], true).offset(1.2, 'Round').translate([0, 2]);
  base3D = base3D.subtract(Manifold.extrude(inlay2D.offset(clr), 3.5).translate([0, 0, 6.0 - 3.2]));

  // Three shaft fit test holes along right side (+X = 11.5 mm)
  const hourHole = CrossSection.circle((at.hour_hole_mm + hClr) * 0.5, 32).translate([11.5, 7.5]);
  const mw = at.minute_hole_w_mm + hClr;
  const mh = at.minute_hole_h_mm + hClr;
  const minHoleRaw =
    at.shaft_type === 'euroshaft'
      ? CrossSection.circle(mw * 0.5, 32).intersect(CrossSection.square([mw + 2, mh], true))
      : CrossSection.circle(mw * 0.5, 32);
  const minHole = minHoleRaw.translate([11.5, 0]);
  const secHole = CrossSection.circle((at.second_hole_mm + hClr) * 0.5, 24).translate([11.5, -7.5]);

  base3D = base3D.subtract(
    Manifold.extrude(hourHole.add(minHole).add(secHole), 8.0).translate([0, 0, -1.0])
  );

  // Mating test plug: male dovetail tab + inlay bar (CCW winding)
  const maleDove = Manifold.extrude(
    new CrossSection([
      [
        [0, -4.5],
        [8.5, -6.8],
        [8.5, 6.8],
        [0, 4.5],
      ],
    ]),
    4.0
  );
  const maleInlay = Manifold.extrude(CrossSection.square([8.0, 12.0], true).offset(1.2, 'Round'), 3.2).translate([
    16,
    0,
    0,
  ]);
  const plug3D = maleDove.add(maleInlay);

  return {
    base: manifoldToBuffers(base3D),
    plug: manifoldToBuffers(plug3D),
  };
}
