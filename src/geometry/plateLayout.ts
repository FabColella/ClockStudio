import { HandKind, ProjectConfig, shouldSplitPlate } from '../models/config';

export interface PlacedItem {
  id: string;
  label: string;
  kind: 'plate' | 'number' | 'tick' | 'hand';
  colorHex: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
}

export interface PrintPlate {
  index: number;
  colorHex: string;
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
  kind: 'plate' | 'number' | 'tick' | 'hand';
  colorHex: string;
  w: number;
  h: number;
}

export function computePlateArrangement(
  cfg: ProjectConfig,
  gapMm = 8,
  marginMm = 10,
  actualSizes?: Record<string, { w: number; h: number }>
): ArrangementResult {
  const bedX = Math.max(60, cfg.printer.bed_x_mm);
  const bedY = Math.max(60, cfg.printer.bed_y_mm);
  const usableW = Math.max(10, bedX - 2 * marginMm);
  const usableH = Math.max(10, bedY - 2 * marginMm);

  const rawItems: RawItem[] = [];
  const diam = cfg.plate.diameter_mm;
  const split = shouldSplitPlate(cfg.plate, Math.min(bedX, bedY));
  const use3 =
    split &&
    (cfg.plate.split_mode === 'tri' ||
      (cfg.plate.split_mode === 'auto' && cfg.plate.style === 'tri_wave'));
  const plateColor = cfg.quadrant_color.toUpperCase();

  if (!split) {
    rawItems.push({ id: 'plate-1', label: 'Plate', kind: 'plate', colorHex: plateColor, w: diam, h: diam });
  } else if (use3) {
    const pw = Math.round(diam * 0.87);
    const ph = Math.round(diam * 0.55);
    for (let i = 1; i <= 3; i++) {
      rawItems.push({ id: `plate-${i}`, label: `P${i}`, kind: 'plate', colorHex: plateColor, w: pw, h: ph });
    }
  } else {
    const pw = Math.round(diam * 0.54);
    for (let i = 1; i <= 4; i++) {
      rawItems.push({ id: `plate-${i}`, label: `Q${i}`, kind: 'plate', colorHex: plateColor, w: pw, h: pw });
    }
  }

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
    });
  }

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
    });
  }

  const byColor = new Map<string, RawItem[]>();
  for (const it of rawItems) {
    const list = byColor.get(it.colorHex) ?? [];
    list.push(it);
    byColor.set(it.colorHex, list);
  }

  const plates: PrintPlate[] = [];
  const unplaced: string[] = [];
  let plateIdx = 1;

  for (const [colorHex, group] of byColor.entries()) {
    group.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));

    let current: PrintPlate = { index: plateIdx++, colorHex, bedX, bedY, items: [] };
    let cursorX = marginMm;
    let cursorY = marginMm;
    let shelfH = 0;

    for (const item of group) {
      let iw = item.w;
      let ih = item.h;
      let rotated = false;

      const fitsNormal = iw <= usableW && ih <= usableH;
      const fitsRotated = ih <= usableW && iw <= usableH;
      if (!fitsNormal && !fitsRotated) {
        unplaced.push(item.label);
        continue;
      }

      // Try to fit on current shelf (normal or rotated 90 deg)
      const remW = bedX - marginMm - cursorX;
      const remH = bedY - marginMm - cursorY;
      if (iw <= remW && ih <= remH) {
        // fits normal on current shelf
      } else if (ih <= remW && iw <= remH) {
        [iw, ih] = [ih, iw];
        rotated = true;
      } else {
        // Move to next shelf; prefer shorter height to pack more rows
        cursorX = marginMm;
        cursorY += shelfH + gapMm;
        shelfH = 0;
        if (fitsRotated && (!fitsNormal || iw < ih)) {
          [iw, ih] = [ih, iw];
          rotated = true;
        }
      }

      if (cursorY + ih > bedY - marginMm) {
        if (current.items.length > 0) plates.push(current);
        current = { index: plateIdx++, colorHex, bedX, bedY, items: [] };
        cursorX = marginMm;
        cursorY = marginMm;
        shelfH = 0;
      }

      current.items.push({
        id: item.id,
        label: item.label,
        kind: item.kind,
        colorHex,
        x: cursorX,
        y: cursorY,
        w: iw,
        h: ih,
        rotated,
      });
      cursorX += iw + gapMm;
      shelfH = Math.max(shelfH, ih);
    }

    if (current.items.length > 0) plates.push(current);
  }

  return { plates, unplaced };
}
