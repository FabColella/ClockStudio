import { DecorSvgPreset } from '../models/config';

type Pt = [number, number];

function presetPolygons(preset: DecorSvgPreset): Pt[][] {
  const loops: Pt[][] = [];
  if (preset === 'sunburst') {
    const rays = 16;
    const pts: Pt[] = [];
    for (let i = 0; i < rays * 2; i++) {
      const a = (Math.PI * i) / rays;
      const r = i % 2 === 0 ? 50 : i % 4 === 1 ? 22 : 32;
      pts.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    loops.push(pts);
    const hole: Pt[] = [];
    for (let i = 0; i < 32; i++) {
      const a = (2 * Math.PI * i) / 32;
      hole.push([12 * Math.cos(a), -12 * Math.sin(a)]);
    }
    loops.push(hole);
    return loops;
  }

  if (preset === 'gear') {
    const teeth = 12;
    const pts: Pt[] = [];
    const step = (2 * Math.PI) / teeth;
    for (let i = 0; i < teeth; i++) {
      const a0 = i * step;
      pts.push(
        [38 * Math.cos(a0 - step * 0.28), 38 * Math.sin(a0 - step * 0.28)],
        [49 * Math.cos(a0 - step * 0.16), 49 * Math.sin(a0 - step * 0.16)],
        [49 * Math.cos(a0 + step * 0.16), 49 * Math.sin(a0 + step * 0.16)],
        [38 * Math.cos(a0 + step * 0.28), 38 * Math.sin(a0 + step * 0.28)]
      );
    }
    loops.push(pts);
    // Spoked cutouts (4 kidney windows + center hole)
    for (let k = 0; k < 4; k++) {
      const base = (k * Math.PI) / 2;
      const win: Pt[] = [];
      for (let s = 0; s <= 10; s++) {
        const a = base + 0.22 + (s / 10) * (Math.PI * 0.5 - 0.44);
        win.push([31 * Math.cos(a), 31 * Math.sin(a)]);
      }
      for (let s = 10; s >= 0; s--) {
        const a = base + 0.25 + (s / 10) * (Math.PI * 0.5 - 0.5);
        win.push([16 * Math.cos(a), 16 * Math.sin(a)]);
      }
      loops.push(win.reverse());
    }
    const centerHole: Pt[] = [];
    for (let i = 0; i < 28; i++) {
      const a = (2 * Math.PI * i) / 28;
      centerHole.push([10 * Math.cos(a), -10 * Math.sin(a)]);
    }
    loops.push(centerHole);
    return loops;
  }

  if (preset === 'botanical') {
    // Symmetrical 6-petal rosette
    for (let k = 0; k < 6; k++) {
      const base = (k * Math.PI) / 3;
      const petal: Pt[] = [];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const t = (2 * Math.PI * i) / n;
        const lx = 26 + 21 * Math.cos(t);
        const ly = 9.5 * Math.sin(t) * (0.65 + 0.35 * Math.cos(t));
        petal.push([
          lx * Math.cos(base) - ly * Math.sin(base),
          lx * Math.sin(base) + ly * Math.cos(base),
        ]);
      }
      loops.push(petal);
    }
    return loops;
  }

  if (preset === 'minimal_crest') {
    // Horological diamond shield crest with inner cutout
    loops.push([
      [0, 50],
      [34, 14],
      [22, -44],
      [0, -50],
      [-22, -44],
      [-34, 14],
    ]);
    loops.push([
      [0, 38],
      [-24, 11],
      [-15, -35],
      [0, -40],
      [15, -35],
      [24, 11],
    ]);
    loops.push([
      [0, 22],
      [11, 0],
      [0, -22],
      [-11, 0],
    ]);
    return loops;
  }

  // Default: 'compass' 8-point nautical horological star + ring
  const star: Pt[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * i) / 8;
    const r = i % 4 === 0 ? 50 : i % 2 === 0 ? 34 : 13;
    star.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  loops.push(star);
  const hole: Pt[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (2 * Math.PI * i) / 28;
    hole.push([8.5 * Math.cos(a), -8.5 * Math.sin(a)]);
  }
  loops.push(hole);
  return loops;
}

function parsePathData(d: string): Pt[][] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const loops: Pt[][] = [];
  let cur: Pt[] = [];
  let cx = 0, cy = 0;
  let sx = 0, sy = 0;
  let prevCtrlX = 0, prevCtrlY = 0;
  let prevCmd = '';
  let idx = 0;

  const hasNum = () => idx < tokens.length && !/^[a-zA-Z]$/.test(tokens[idx]);
  const nextNum = () => Number(tokens[idx++]);

  const pushLoop = () => {
    if (cur.length >= 3) loops.push(cur);
    cur = [];
  };

  while (idx < tokens.length) {
    const tok = tokens[idx];
    let cmd = prevCmd;
    if (/^[a-zA-Z]$/.test(tok)) {
      cmd = tok;
      idx++;
    } else if (!cmd) {
      idx++;
      continue;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      pushLoop();
      const x = nextNum() + (isRel ? cx : 0);
      const y = nextNum() + (isRel ? cy : 0);
      cx = sx = x;
      cy = sy = y;
      cur.push([cx, -cy]);
      prevCmd = isRel ? 'l' : 'L';
      while (hasNum()) {
        const lx = nextNum() + (isRel ? cx : 0);
        const ly = nextNum() + (isRel ? cy : 0);
        cx = lx;
        cy = ly;
        cur.push([cx, -cy]);
      }
    } else if (upper === 'L') {
      while (hasNum()) {
        cx = nextNum() + (isRel ? cx : 0);
        cy = nextNum() + (isRel ? cy : 0);
        cur.push([cx, -cy]);
      }
      prevCmd = cmd;
    } else if (upper === 'H') {
      while (hasNum()) {
        cx = nextNum() + (isRel ? cx : 0);
        cur.push([cx, -cy]);
      }
      prevCmd = cmd;
    } else if (upper === 'V') {
      while (hasNum()) {
        cy = nextNum() + (isRel ? cy : 0);
        cur.push([cx, -cy]);
      }
      prevCmd = cmd;
    } else if (upper === 'C') {
      while (hasNum()) {
        const x1 = nextNum() + (isRel ? cx : 0);
        const y1 = nextNum() + (isRel ? cy : 0);
        const x2 = nextNum() + (isRel ? cx : 0);
        const y2 = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        const x0 = cx, y0 = cy;
        for (let i = 1; i <= 10; i++) {
          const t = i / 10;
          const mt = 1 - t;
          const px = mt ** 3 * x0 + 3 * mt ** 2 * t * x1 + 3 * mt * t ** 2 * x2 + t ** 3 * x;
          const py = mt ** 3 * y0 + 3 * mt ** 2 * t * y1 + 3 * mt * t ** 2 * y2 + t ** 3 * y;
          cur.push([px, -py]);
        }
        prevCtrlX = x2;
        prevCtrlY = y2;
        cx = x;
        cy = y;
      }
      prevCmd = cmd;
    } else if (upper === 'S') {
      while (hasNum()) {
        const x1 = prevCmd.toUpperCase() === 'C' || prevCmd.toUpperCase() === 'S' ? 2 * cx - prevCtrlX : cx;
        const y1 = prevCmd.toUpperCase() === 'C' || prevCmd.toUpperCase() === 'S' ? 2 * cy - prevCtrlY : cy;
        const x2 = nextNum() + (isRel ? cx : 0);
        const y2 = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        const x0 = cx, y0 = cy;
        for (let i = 1; i <= 10; i++) {
          const t = i / 10;
          const mt = 1 - t;
          const px = mt ** 3 * x0 + 3 * mt ** 2 * t * x1 + 3 * mt * t ** 2 * x2 + t ** 3 * x;
          const py = mt ** 3 * y0 + 3 * mt ** 2 * t * y1 + 3 * mt * t ** 2 * y2 + t ** 3 * y;
          cur.push([px, -py]);
        }
        prevCtrlX = x2;
        prevCtrlY = y2;
        cx = x;
        cy = y;
        prevCmd = cmd;
      }
    } else if (upper === 'Q') {
      while (hasNum()) {
        const x1 = nextNum() + (isRel ? cx : 0);
        const y1 = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        const x0 = cx, y0 = cy;
        for (let i = 1; i <= 8; i++) {
          const t = i / 8;
          const mt = 1 - t;
          const px = mt * mt * x0 + 2 * mt * t * x1 + t * t * x;
          const py = mt * mt * y0 + 2 * mt * t * y1 + t * t * y;
          cur.push([px, -py]);
        }
        prevCtrlX = x1;
        prevCtrlY = y1;
        cx = x;
        cy = y;
      }
      prevCmd = cmd;
    } else if (upper === 'A') {
      while (hasNum()) {
        const rx = Math.abs(nextNum());
        const ry = Math.abs(nextNum());
        const xRot = (nextNum() * Math.PI) / 180;
        const largeArc = nextNum() !== 0;
        const sweep = nextNum() !== 0;
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        if (rx < 1e-5 || ry < 1e-5 || (Math.abs(x - cx) < 1e-6 && Math.abs(y - cy) < 1e-6)) {
          cur.push([x, -y]);
        } else {
          const arcPts = sampleSvgArc(cx, cy, rx, ry, xRot, largeArc, sweep, x, y, 16);
          for (const p of arcPts) cur.push([p[0], -p[1]]);
        }
        cx = x;
        cy = y;
      }
      prevCmd = cmd;
    } else if (upper === 'Z') {
      cx = sx;
      cy = sy;
      pushLoop();
      prevCmd = 'Z';
    } else {
      // Skip unsupported args safely
      while (hasNum()) nextNum();
      prevCmd = cmd;
    }
  }
  pushLoop();
  return loops;
}

function sampleSvgArc(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phi: number,
  fa: boolean,
  fs: boolean,
  x2: number,
  y2: number,
  segs: number
): Pt[] {
  let rx = rxIn;
  let ry = ryIn;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (x1 - x2) * 0.5;
  const dy2 = (y1 - y2) * 0.5;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }

  const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p);
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p || 1e-9;
  const coef = (fa === fs ? -1 : 1) * Math.sqrt(num / den);
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) * 0.5;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) * 0.5;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    const ang = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const th1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dth = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dth > 0) dth -= 2 * Math.PI;
  if (fs && dth < 0) dth += 2 * Math.PI;

  const pts: Pt[] = [];
  for (let i = 1; i <= segs; i++) {
    const th = th1 + (dth * i) / segs;
    const xr = rx * Math.cos(th);
    const yr = ry * Math.sin(th);
    pts.push([cosPhi * xr - sinPhi * yr + cx, sinPhi * xr + cosPhi * yr + cy]);
  }
  return pts;
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tag.match(re);
  return m ? m[1] : null;
}

export function parseSvgToPolygons(svgText: string): Pt[][] {
  if (!svgText || !svgText.trim()) return [];
  const loops: Pt[][] = [];

  const tagRe = /<(path|circle|ellipse|rect|polygon)\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(svgText)) !== null) {
    const kind = m[1].toLowerCase();
    const tag = m[0];
    if (kind === 'path') {
      const d = getAttr(tag, 'd');
      if (d) loops.push(...parsePathData(d));
    } else if (kind === 'circle' || kind === 'ellipse') {
      const cx = Number(getAttr(tag, 'cx') || 0);
      const cy = Number(getAttr(tag, 'cy') || 0);
      const rx = Number(getAttr(tag, kind === 'circle' ? 'r' : 'rx') || 0);
      const ry = Number(getAttr(tag, kind === 'circle' ? 'r' : 'ry') || 0);
      if (rx > 0 && ry > 0) {
        const pts: Pt[] = [];
        for (let i = 0; i < 40; i++) {
          const a = (2 * Math.PI * i) / 40;
          pts.push([cx + rx * Math.cos(a), -(cy + ry * Math.sin(a))]);
        }
        loops.push(pts);
      }
    } else if (kind === 'rect') {
      const x = Number(getAttr(tag, 'x') || 0);
      const y = Number(getAttr(tag, 'y') || 0);
      const w = Number(getAttr(tag, 'width') || 0);
      const h = Number(getAttr(tag, 'height') || 0);
      if (w > 0 && h > 0) {
        loops.push([
          [x, -y],
          [x + w, -y],
          [x + w, -(y + h)],
          [x, -(y + h)],
        ]);
      }
    } else if (kind === 'polygon') {
      const pStr = getAttr(tag, 'points');
      if (pStr) {
        const nums = pStr.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g)?.map(Number) ?? [];
        const pts: Pt[] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) {
          pts.push([nums[i], -nums[i + 1]]);
        }
        if (pts.length >= 3) loops.push(pts);
      }
    }
  }
  return loops;
}

export function buildDecorSvgPolygons(
  preset: DecorSvgPreset,
  customSvg: string,
  targetSizeMm: number,
  rotationDeg = 0
): Pt[][] {
  let raw = preset === 'custom' && customSvg.trim() ? parseSvgToPolygons(customSvg) : presetPolygons(preset);
  if (raw.length === 0) raw = presetPolygons('compass');

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const loop of raw) {
    for (const [x, y] of loop) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const span = Math.max(1e-3, maxX - minX, maxY - minY);
  const scale = Math.max(4, targetSizeMm) / span;
  const midX = 0.5 * (minX + maxX);
  const midY = 0.5 * (minY + maxY);
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  return raw.map((loop) =>
    loop.map(([x, y]) => {
      const sx = (x - midX) * scale;
      const sy = (y - midY) * scale;
      return [sx * c - sy * s, sx * s + sy * c];
    })
  );
}
