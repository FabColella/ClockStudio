import {
  HandAttachmentConfig,
  HandCenterlinePreset,
  HandKind,
  HandsConfig,
  HandStylePreset,
  HandTipPreset,
  HandWidthPreset,
  ProjectConfig,
  SingleHandConfig,
} from '../models/config';

type ExprNode = (t: number, L: number, vars?: Record<string, number>) => number;

function clampVal(x: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, x));
}

function smoothstepVal(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-9) return x >= edge1 ? 1 : 0;
  const k = clampVal((x - edge0) / denom, 0, 1);
  return k * k * (3 - 2 * k);
}

const MATH_FUNCS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  abs: (x) => Math.abs(x),
  sqrt: (x) => Math.sqrt(Math.max(0, x)),
  pow: (a, b) => Math.pow(a, b),
  exp: (x) => Math.exp(clampVal(x, -20, 20)),
  log: (x) => Math.log(Math.max(1e-9, x)),
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  clamp: (x, a, b) => clampVal(x, a, b),
  smoothstep: (e0, e1, x) => smoothstepVal(e0, e1, x),
  step: (edge, x) => (x < edge ? 0 : 1),
};

interface Token {
  type: 'num' | 'id' | 'op' | 'lparen' | 'rparen' | 'comma';
  value: string;
}

function tokenize(expr: string): { tokens?: Token[]; error?: string } {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let s = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) s += expr[i++];
      if (isNaN(Number(s))) return { error: `Invalid number: ${s}` };
      tokens.push({ type: 'num', value: s });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let s = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) s += expr[i++];
      tokens.push({ type: 'id', value: s });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i++;
      continue;
    }
    return { error: `Unexpected character: '${ch}'` };
  }
  return { tokens };
}

export function compileMathExpr(expr: string): { fn?: ExprNode; error?: string } {
  const trimmed = expr.trim();
  if (!trimmed) return { error: 'Empty expression' };
  const tokRes = tokenize(trimmed);
  if (!tokRes.tokens) return { error: tokRes.error };
  const tokens = tokRes.tokens;
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  function parseExpr(): ExprNode {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      const l = left;
      left = op === '+' ? (t, L, v) => l(t, L, v) + right(t, L, v) : (t, L, v) => l(t, L, v) - right(t, L, v);
    }
    return left;
  }

  function parseTerm(): ExprNode {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
      const op = consume().value;
      const right = parsePower();
      const l = left;
      left =
        op === '*'
          ? (t, L, v) => l(t, L, v) * right(t, L, v)
          : (t, L, v) => {
              const d = right(t, L, v);
              return Math.abs(d) < 1e-9 ? 0 : l(t, L, v) / d;
            };
    }
    return left;
  }

  function parsePower(): ExprNode {
    const base = parseUnary();
    if (peek()?.type === 'op' && peek()!.value === '^') {
      consume();
      const exp = parsePower();
      return (t, L, v) => Math.pow(base(t, L, v), exp(t, L, v));
    }
    return base;
  }

  function parseUnary(): ExprNode {
    if (peek()?.type === 'op' && peek()!.value === '-') {
      consume();
      const node = parseUnary();
      return (t, L, v) => -node(t, L, v);
    }
    if (peek()?.type === 'op' && peek()!.value === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): ExprNode {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') {
      consume();
      const v = Number(tok.value);
      return () => v;
    }
    if (tok.type === 'lparen') {
      consume();
      const node = parseExpr();
      if (peek()?.type !== 'rparen') throw new Error('Missing closing parenthesis');
      consume();
      return node;
    }
    if (tok.type === 'id') {
      consume();
      const name = tok.value;
      if (peek()?.type === 'lparen') {
        const fn = MATH_FUNCS[name];
        if (!fn) throw new Error(`Unknown function: ${name}`);
        consume();
        const args: ExprNode[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseExpr());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseExpr());
          }
        }
        if (peek()?.type !== 'rparen') throw new Error(`Missing ')' after ${name}(`);
        consume();
        return (t, L, vars) => fn(...args.map((a) => a(t, L, vars)));
      }
      if (name === 't') return (t) => t;
      if (name === 'L') return (_t, L) => L;
      if (name === 'pi' || name === 'PI') return () => Math.PI;
      if (name === 'e' || name === 'E') return () => Math.E;
      if (name === 'theta' || name === 'R' || name === 'r' || name === 'x' || name === 'y') {
        return (_t, _L, vars) => (vars && name in vars ? vars[name] : 0);
      }
      throw new Error(`Unknown identifier: ${name}`);
    }
    throw new Error(`Unexpected token: ${tok.value}`);
  }

  try {
    const node = parseExpr();
    if (pos < tokens.length) {
      return { error: `Unexpected token: ${tokens[pos].value}` };
    }
    const testVal = node(0.5, 100);
    if (!Number.isFinite(testVal)) {
      return { error: 'Expression produced non-finite value' };
    }
    return { fn: node };
  } catch (err: any) {
    return { error: String(err?.message ?? err) };
  }
}

export function handCenterlineToFormula(hand: SingleHandConfig): string {
  const cPreset: HandCenterlinePreset =
    hand.centerline_preset ??
    (hand.preset === 'wiggly_straight' ? 'wiggly_straight' : hand.preset === 'spiral' ? 'spiral' : 'straight');
  if (cPreset === 'wiggly_straight') {
    const fadeEnd = Number(clampVal(hand.wave_end_t, 0.2, 0.95).toFixed(2));
    const fadeStart = Number(Math.max(0, fadeEnd - 0.15).toFixed(2));
    const freq2 = Number((hand.wave_frequency * 2).toFixed(2));
    const amp = Number(hand.wave_amplitude_mm.toFixed(2));
    return `sin(t * pi * ${freq2}) * ${amp} * (1 - smoothstep(${fadeStart}, ${fadeEnd}, t))`;
  }
  if (cPreset === 'serpentine') {
    const amp = Number(hand.wave_amplitude_mm.toFixed(2));
    const freq = Number((hand.wave_frequency * 2).toFixed(2));
    return `sin(t * pi * ${freq}) * ${amp} * sin(t * pi)`;
  }
  if (cPreset === 'spiral') {
    const bend = Number((hand.spiral_turns * 10).toFixed(2));
    return `-${bend} * t^2`;
  }
  return '0';
}

export function handWidthToFormula(hand: SingleHandConfig): string {
  const baseW = Number(Math.max(1.2, hand.base_width_mm).toFixed(2));
  const tipW = Number(Math.max(0.8, hand.tip_width_mm).toFixed(2));
  const taperW = `${baseW} + (${tipW} - ${baseW}) * t`;
  const wPreset: HandWidthPreset =
    hand.width_preset ??
    (hand.preset === 'baton' ? 'baton' : hand.preset === 'swell_taper' ? 'swell_taper' : 'taper');
  if (wPreset === 'baton') {
    return `${baseW}`;
  }
  if (wPreset === 'swell_taper') {
    const sp = Number(clampVal(hand.swell_pos, 0.15, 0.85).toFixed(2));
    const amt = Number(Math.max(0, hand.swell_amount).toFixed(2));
    return `max(0.8, (${taperW}) + exp(-pow((t - ${sp}) / 0.18, 2)) * ${amt})`;
  }
  if (wPreset === 'dauphine') {
    const peak = Number((baseW * 1.45).toFixed(2));
    return `max(0.8, ${baseW} * 0.55 + (${peak} - ${baseW} * 0.55) * smoothstep(0, 0.18, t) * (1 - smoothstep(0.18, 1.0, t)) + ${tipW} * t)`;
  }
  if (wPreset === 'cathedral') {
    const amt = Number(Math.max(3, hand.swell_amount || baseW * 0.7).toFixed(2));
    return `max(0.9, (${taperW}) + exp(-pow((t - 0.55) / 0.16, 2)) * ${amt})`;
  }
  if (wPreset === 'spade') {
    const amt = Number(Math.max(4, hand.swell_amount || baseW * 0.95).toFixed(2));
    return `max(0.9, ${baseW} * 0.65 + exp(-pow((t - 0.76) / 0.11, 2)) * ${amt} - (${baseW} * 0.65 - ${tipW}) * smoothstep(0.82, 1.0, t))`;
  }
  return taperW;
}

export function presetToFormulas(hand: SingleHandConfig): { centerline: string; width: string } {
  return {
    centerline: handCenterlineToFormula(hand),
    width: handWidthToFormula(hand),
  };
}

export function applyHandPreset(hand: SingleHandConfig, preset: HandStylePreset): void {
  hand.preset = preset;
  if (preset === 'custom_formula') {
    hand.advanced_mode = true;
    return;
  }
  hand.advanced_mode = false;
  switch (preset) {
    case 'classic':
      hand.wave_amplitude_mm = 0;
      hand.spiral_turns = 0;
      hand.swell_amount = 0;
      hand.tip_circle_diam_mm = 0;
      break;
    case 'baton':
      hand.tip_width_mm = hand.base_width_mm;
      hand.wave_amplitude_mm = 0;
      hand.spiral_turns = 0;
      hand.swell_amount = 0;
      hand.tip_circle_diam_mm = 0;
      break;
    case 'wiggly_straight':
      hand.wave_amplitude_mm = Math.max(4, hand.length_mm * 0.05);
      hand.wave_frequency = 2.5;
      hand.wave_end_t = 0.65;
      hand.spiral_turns = 0;
      hand.swell_amount = 0;
      hand.tip_circle_diam_mm = 0;
      hand.formula_centerline = 'sin(t * pi * 5) * 6 * (1 - smoothstep(0.55, 0.85, t))';
      break;
    case 'spiral':
      hand.spiral_turns = 1.5;
      hand.wave_amplitude_mm = 0;
      hand.swell_amount = 0;
      hand.tip_circle_diam_mm = 0;
      break;
    case 'swell_taper':
      hand.swell_pos = 0.45;
      hand.swell_amount = Math.max(4, hand.base_width_mm * 0.8);
      hand.wave_amplitude_mm = 0;
      hand.spiral_turns = 0;
      hand.tip_circle_diam_mm = 0;
      break;
    case 'tip_circle':
      hand.tip_circle_enabled = true;
      hand.tip_preset = 'hollow_ring';
      hand.tip_circle_diam_mm = Math.max(10, hand.base_width_mm * 1.8);
      hand.tip_circle_hole_mm = hand.tip_circle_diam_mm * 0.5;
      hand.tip_circle_pos = 0.82;
      hand.wave_amplitude_mm = 0;
      hand.spiral_turns = 0;
      hand.swell_amount = 0;
      break;
  }
}

export interface HandOutlineResult {
  points: [number, number][];
  centerPts: [number, number][];
  widths: number[];
  leftSide: [number, number][];
  rightSide: [number, number][];
  tipCenter?: [number, number];
  tipDir?: [number, number];
  error?: string;
}

export function sampleHandOutline(hand: SingleHandConfig, segments = 80): HandOutlineResult {
  const L = Math.max(15, hand.length_mm);
  const tail = Math.max(0, hand.tail_length_mm);
  const baseW = Math.max(1.2, hand.base_width_mm);
  const tipW = Math.max(0.8, hand.tip_width_mm);

  const useCenterFormula = hand.centerline_formula_enabled ?? hand.advanced_mode;
  const useWidthFormula = hand.width_formula_enabled ?? hand.advanced_mode;
  const cPreset: HandCenterlinePreset =
    hand.centerline_preset ??
    (hand.preset === 'wiggly_straight' ? 'wiggly_straight' : hand.preset === 'spiral' ? 'spiral' : 'straight');
  const wPreset: HandWidthPreset =
    hand.width_preset ??
    (hand.preset === 'baton' ? 'baton' : hand.preset === 'swell_taper' ? 'swell_taper' : 'taper');
  const tipCircleOn =
    (hand.tip_circle_enabled ?? (hand.preset === 'tip_circle' || hand.tip_circle_diam_mm > 0.5)) &&
    hand.tip_circle_diam_mm > 0.5;
  const tipPreset: HandTipPreset =
    hand.tip_preset ??
    (tipCircleOn ? (hand.tip_circle_hole_mm > 0.4 ? 'hollow_ring' : 'solid_disc') : 'none');

  let customY: ExprNode | undefined;
  let customW: ExprNode | undefined;
  let error: string | undefined;

  if (useCenterFormula) {
    const cy = compileMathExpr(hand.formula_centerline || '0');
    if (cy.error) error = `y(t): ${cy.error}`;
    else customY = cy.fn;
  }
  if (useWidthFormula) {
    const cw = compileMathExpr(hand.formula_width || `${baseW}`);
    if (!error && cw.error) error = `w(t): ${cw.error}`;
    else customW = cw.fn;
  }

  const centerPts: [number, number][] = [];
  const widths: number[] = [];

  // Counterweight tail along -X
  const tailSegs = tail > 0.5 ? 10 : 0;
  for (let i = tailSegs; i >= 1; i--) {
    const u = i / tailSegs;
    const x = -tail * u;
    const w = baseW * (1 - 0.12 * u);
    centerPts.push([x, 0]);
    widths.push(w);
  }

  let tipCenter: [number, number] | undefined =
    (tipPreset === 'tail_ring' || tipPreset === 'tail_disc') && hand.tip_circle_diam_mm > 0.5
      ? [-tail, 0]
      : undefined;
  let tipDir: [number, number] = [1, 0];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = t * L;
    let y = 0;
    let w = baseW + (tipW - baseW) * t;

    if (useCenterFormula && customY) {
      const yv = customY(t, L);
      y = Number.isFinite(yv) ? clampVal(yv, -L, L) : 0;
    } else if (cPreset === 'wiggly_straight') {
      const fadeEnd = clampVal(hand.wave_end_t, 0.2, 0.95);
      const fade = 1 - smoothstepVal(fadeEnd - 0.15, fadeEnd, t);
      y = Math.sin(t * Math.PI * 2 * hand.wave_frequency) * hand.wave_amplitude_mm * fade;
    } else if (cPreset === 'serpentine') {
      y = Math.sin(t * Math.PI * 2 * hand.wave_frequency) * hand.wave_amplitude_mm * Math.sin(t * Math.PI);
    } else if (cPreset === 'spiral') {
      const bend = hand.spiral_turns * 10;
      y = -bend * t * t;
    }

    if (useWidthFormula && customW) {
      const wv = customW(t, L);
      w = Number.isFinite(wv) ? clampVal(wv, 0.8, 60) : baseW;
    } else if (wPreset === 'swell_taper') {
      const sp = clampVal(hand.swell_pos, 0.15, 0.85);
      const d = (t - sp) / 0.18;
      const swell = Math.exp(-d * d) * Math.max(0, hand.swell_amount);
      w = Math.max(0.8, w + swell);
    } else if (wPreset === 'dauphine') {
      const peak = baseW * 1.45;
      const rise = smoothstepVal(0, 0.18, t);
      const fall = 1 - smoothstepVal(0.18, 1.0, t);
      w = Math.max(0.8, baseW * 0.55 + (peak - baseW * 0.55) * rise * fall + tipW * t * 0.85);
    } else if (wPreset === 'cathedral') {
      const amt = Math.max(3, hand.swell_amount || baseW * 0.7);
      const d = (t - 0.55) / 0.16;
      w = Math.max(0.9, w + Math.exp(-d * d) * amt);
    } else if (wPreset === 'spade') {
      const amt = Math.max(4, hand.swell_amount || baseW * 0.95);
      const d = (t - 0.76) / 0.11;
      w = Math.max(
        0.9,
        baseW * 0.65 + Math.exp(-d * d) * amt - (baseW * 0.65 - tipW) * smoothstepVal(0.82, 1.0, t)
      );
    } else if (wPreset === 'baton') {
      w = baseW;
    }

    centerPts.push([x, y]);
    widths.push(w);

    if (
      (tipPreset === 'hollow_ring' ||
        tipPreset === 'solid_disc' ||
        tipPreset === 'breguet_moon' ||
        tipPreset === 'arrow_tip') &&
      hand.tip_circle_diam_mm > 0.5 &&
      !tipCenter &&
      t >= clampVal(tipPreset === 'arrow_tip' ? 0.92 : hand.tip_circle_pos, 0.2, 0.99)
    ) {
      tipCenter = [x, y];
      if (centerPts.length >= 2) {
        const prev = centerPts[centerPts.length - 2];
        const dx = x - prev[0];
        const dy = y - prev[1];
        const dl = Math.hypot(dx, dy) || 1;
        tipDir = [dx / dl, dy / dl];
      }
    }
  }

  const leftSide: [number, number][] = [];
  const rightSide: [number, number][] = [];
  const n = centerPts.length;

  for (let i = 0; i < n; i++) {
    const prev = centerPts[Math.max(0, i - 1)];
    const next = centerPts[Math.min(n - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const hw = widths[i] * 0.5;
    leftSide.push([centerPts[i][0] + nx * hw, centerPts[i][1] + ny * hw]);
    rightSide.push([centerPts[i][0] - nx * hw, centerPts[i][1] - ny * hw]);
  }

  const points: [number, number][] = [...rightSide, ...leftSide.slice().reverse()];
  return { points, centerPts, widths, leftSide, rightSide, tipCenter, tipDir, error };
}

function polygonAreaAndCentroid(pts: [number, number][]): {
  area: number;
  cx: number;
  cy: number;
} {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    const cross = x0 * y1 - x1 * y0;
    a2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = a2 * 0.5;
  if (Math.abs(area) < 1e-6) return { area: 0, cx: 0, cy: 0 };
  return { area: Math.abs(area), cx: cx / (6 * area), cy: cy / (6 * area) };
}

export interface HandPhysicsResult {
  massG: number;
  unbalanceGCm: number;
  centroidXMm: number;
  maxMassG: number;
  maxUnbalanceGCm: number;
  maxLengthMm: number;
  lengthMm: number;
  status: 'ok' | 'warn' | 'overload';
  adviceKeys: string[];
}

const TORQUE_LIMITS = {
  standard: {
    hour: { maxLengthMm: 130, maxMassG: 10.0, maxUnbalanceGCm: 8.0 },
    minute: { maxLengthMm: 160, maxMassG: 8.0, maxUnbalanceGCm: 6.0 },
    second: { maxLengthMm: 90, maxMassG: 0.6, maxUnbalanceGCm: 0.5 },
  },
  high_torque: {
    hour: { maxLengthMm: 300, maxMassG: 25.0, maxUnbalanceGCm: 60.0 },
    minute: { maxLengthMm: 400, maxMassG: 20.0, maxUnbalanceGCm: 50.0 },
    second: { maxLengthMm: 125, maxMassG: 1.2, maxUnbalanceGCm: 1.5 },
  },
};

export function computeHandPhysics(
  kind: HandKind,
  hand: SingleHandConfig,
  cfg: HandsConfig
): HandPhysicsResult {
  const outline = sampleHandOutline(hand, 64);
  const body = polygonAreaAndCentroid(outline.points);
  const skelFactor = hand.skeleton_cutout ? 0.62 : 1.0;
  const effBodyArea = body.area * skelFactor;

  const collarR = Math.max(2, cfg.attachment.collar_diameter_mm * 0.5);
  const collarArea = Math.PI * collarR * collarR;
  const collarVolMm3 = collarArea * (hand.thickness_mm + cfg.attachment.collar_height_mm);

  let tipArea = 0;
  let tipCx = 0;
  let tipCy = 0;
  const tipPreset = hand.tip_preset ?? 'none';
  if (tipPreset !== 'none' && hand.tip_circle_diam_mm > 0.5 && outline.tipCenter) {
    const rOut = hand.tip_circle_diam_mm * 0.5;
    if (tipPreset === 'arrow_tip') {
      tipArea = rOut * rOut * 1.1;
    } else {
      const hasHole =
        tipPreset === 'hollow_ring' || tipPreset === 'tail_ring' || tipPreset === 'breguet_moon';
      const rIn = hasHole ? Math.max(0, Math.min(rOut - 0.6, hand.tip_circle_hole_mm * 0.5)) : 0;
      tipArea = Math.PI * (rOut * rOut - rIn * rIn);
    }
    tipCx = outline.tipCenter[0];
    tipCy = outline.tipCenter[1];
  }

  const totalAreaMm2 = effBodyArea + tipArea;
  const ridgeBonus = (hand.ridge_height_mm ?? 0) > 0.05 ? 1 + (hand.ridge_height_mm! * 0.35) / Math.max(0.8, hand.thickness_mm) : 1.0;
  const bodyVolMm3 = effBodyArea * hand.thickness_mm * ridgeBonus;
  const tipVolMm3 = tipArea * hand.thickness_mm;
  const totalVolMm3 = bodyVolMm3 + tipVolMm3 + collarVolMm3;

  const density = Math.max(0.5, cfg.filament_density_g_cm3);
  const infill = clampVal(cfg.infill_factor, 0.2, 1.0);
  const massG = (totalVolMm3 / 1000.0) * density * infill;

  const netCx = totalAreaMm2 > 1e-6 ? (effBodyArea * body.cx + tipArea * tipCx) / totalAreaMm2 : 0;
  const netCy = totalAreaMm2 > 1e-6 ? (effBodyArea * body.cy + tipArea * tipCy) / totalAreaMm2 : 0;
  const bodyMassG = ((bodyVolMm3 + tipVolMm3) / 1000.0) * density * infill;
  const unbalanceGCm = bodyMassG * (Math.hypot(netCx, netCy) / 10.0);

  const limits = TORQUE_LIMITS[cfg.movement_torque][kind];
  const massRatio = massG / limits.maxMassG;
  const unbalRatio = unbalanceGCm / limits.maxUnbalanceGCm;
  const lenRatio = hand.length_mm / limits.maxLengthMm;
  const worst = Math.max(massRatio, unbalRatio, lenRatio);

  const status: 'ok' | 'warn' | 'overload' =
    worst > 1.0 ? 'overload' : worst > 0.78 ? 'warn' : 'ok';

  const adviceKeys: string[] = [];
  if (unbalRatio > 0.85) adviceKeys.push('hands.advice_counterweight');
  if (massRatio > 0.85) adviceKeys.push('hands.advice_reduce_thickness');
  if (lenRatio > 1.0 || worst > 1.0) {
    if (cfg.movement_torque === 'standard') adviceKeys.push('hands.advice_high_torque');
  }
  if (status === 'ok') adviceKeys.push('hands.advice_ok');

  return {
    massG,
    unbalanceGCm,
    centroidXMm: netCx,
    maxMassG: limits.maxMassG,
    maxUnbalanceGCm: limits.maxUnbalanceGCm,
    maxLengthMm: limits.maxLengthMm,
    lengthMm: hand.length_mm,
    status,
    adviceKeys,
  };
}

/**
 * Solves for the counterweight tail length (0..maxTailMm) that minimizes static unbalance (g*cm).
 */
export function solveBalancedTailLength(
  kind: HandKind,
  hand: SingleHandConfig,
  cfg: HandsConfig
): { tailLengthMm: number; enableTailDisc: boolean; tailDiscDiamMm: number } {
  const maxTail = Math.min(85, Math.round(hand.length_mm * 0.68));
  const probe = { ...hand };
  let bestTail = hand.tail_length_mm;
  let bestUnbal = Infinity;

  for (let t = 0; t <= maxTail; t += 1) {
    probe.tail_length_mm = t;
    const p = computeHandPhysics(kind, probe, cfg);
    if (p.unbalanceGCm < bestUnbal) {
      bestUnbal = p.unbalanceGCm;
      bestTail = t;
    }
  }
  // Fine 0.2mm refinement around bestTail
  for (let t = Math.max(0, bestTail - 1); t <= Math.min(maxTail, bestTail + 1); t += 0.2) {
    probe.tail_length_mm = Number(t.toFixed(1));
    const p = computeHandPhysics(kind, probe, cfg);
    if (p.unbalanceGCm < bestUnbal) {
      bestUnbal = p.unbalanceGCm;
      bestTail = Number(t.toFixed(1));
    }
  }

  // If even at maxTail unbalance is still > 35% of limit and tip_preset is 'none', suggest/size a tail counterweight disc
  const limits = TORQUE_LIMITS[cfg.movement_torque][kind];
  if (bestUnbal > limits.maxUnbalanceGCm * 0.35 && (hand.tip_preset ?? 'none') === 'none') {
    let bestDiam = 0;
    const discProbe = { ...hand, tail_length_mm: Math.min(maxTail, Math.round(hand.length_mm * 0.42)), tip_preset: 'tail_disc' as HandTipPreset, tip_circle_enabled: true };
    let minDiscUnbal = bestUnbal;
    for (let d = 8; d <= 26; d += 0.5) {
      discProbe.tip_circle_diam_mm = d;
      const p = computeHandPhysics(kind, discProbe, cfg);
      if (p.unbalanceGCm < minDiscUnbal) {
        minDiscUnbal = p.unbalanceGCm;
        bestDiam = d;
      }
    }
    if (bestDiam > 0) {
      return {
        tailLengthMm: discProbe.tail_length_mm,
        enableTailDisc: true,
        tailDiscDiamMm: bestDiam,
      };
    }
  }

  return { tailLengthMm: bestTail, enableTailDisc: false, tailDiscDiamMm: hand.tip_circle_diam_mm };
}

function ensureCcw(poly: [number, number][]): [number, number][] {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a2 += x0 * y1 - x1 * y0;
  }
  return a2 < 0 ? poly.slice().reverse() : poly;
}

export function buildHandManifold(
  M: any,
  kind: HandKind,
  hand: SingleHandConfig,
  attachment: HandAttachmentConfig
): any {
  const { CrossSection, Manifold } = M;
  const outline = sampleHandOutline(hand, 80);

  let body2d = new CrossSection([ensureCcw(outline.points)]);
  const cPreset = hand.centerline_preset ?? 'straight';
  if (body2d.isEmpty() || hand.preset === 'spiral' || cPreset === 'spiral' || cPreset === 'serpentine' || hand.advanced_mode) {
    const quads: any[] = [];
    const n = outline.leftSide.length;
    for (let i = 0; i < n - 1; i++) {
      const l0 = outline.leftSide[i];
      const l1 = outline.leftSide[i + 1];
      const r0 = outline.rightSide[i];
      const r1 = outline.rightSide[i + 1];
      const q = new CrossSection([ensureCcw([r0, r1, l1, l0])]);
      if (!q.isEmpty()) quads.push(q);
    }
    if (quads.length > 0) {
      let acc = quads[0];
      for (let i = 1; i < quads.length; i++) {
        acc = acc.add(quads[i]);
      }
      if (!acc.isEmpty()) body2d = acc;
    }
  }
  if (body2d.isEmpty()) {
    const L = Math.max(15, hand.length_mm);
    const tail = Math.max(0, hand.tail_length_mm);
    const bw = Math.max(1.2, hand.base_width_mm) * 0.5;
    const tw = Math.max(0.8, hand.tip_width_mm) * 0.5;
    body2d = new CrossSection([
      [
        [-tail, -bw],
        [L, -tw],
        [L, tw],
        [-tail, bw],
      ],
    ]);
  }

  const collarR = Math.max(2, attachment.collar_diameter_mm * 0.5);
  const collar2d = CrossSection.circle(collarR, 40);

  // Optional skeletonized inner cutout to reduce mass while keeping outer silhouette
  if (hand.skeleton_cutout) {
    const wall = Math.max(0.8, hand.skeleton_wall_mm ?? 1.6);
    const innerSlot = body2d
      .offset(-wall, 'Round')
      .subtract(CrossSection.circle(collarR + wall, 32));
    if (!innerSlot.isEmpty()) {
      body2d = body2d.subtract(innerSlot);
    }
  }

  body2d = body2d.add(collar2d);

  const tipCircleFallbackOn =
    (hand.tip_circle_enabled ?? (hand.preset === 'tip_circle' || hand.tip_circle_diam_mm > 0.5)) &&
    hand.tip_circle_diam_mm > 0.5;
  const tipPreset: HandTipPreset =
    hand.tip_preset ??
    (tipCircleFallbackOn ? (hand.tip_circle_hole_mm > 0.4 ? 'hollow_ring' : 'solid_disc') : 'none');

  if (tipPreset !== 'none' && hand.tip_circle_diam_mm > 0.5 && outline.tipCenter) {
    const rOut = hand.tip_circle_diam_mm * 0.5;
    const [cx, cy] = outline.tipCenter;
    if (tipPreset === 'arrow_tip') {
      const [dx, dy] = outline.tipDir ?? [1, 0];
      const nx = -dy;
      const ny = dx;
      const arrowPts: [number, number][] = ensureCcw([
        [cx + dx * rOut * 1.45, cy + dy * rOut * 1.45],
        [cx - dx * rOut * 0.55 + nx * rOut * 0.95, cy - dy * rOut * 0.55 + ny * rOut * 0.95],
        [cx - dx * rOut * 0.2, cy - dy * rOut * 0.2],
        [cx - dx * rOut * 0.55 - nx * rOut * 0.95, cy - dy * rOut * 0.55 - ny * rOut * 0.95],
      ]);
      body2d = body2d.add(new CrossSection([arrowPts]));
    } else if (tipPreset === 'breguet_moon') {
      const [dx, dy] = outline.tipDir ?? [1, 0];
      const rIn = Math.min(rOut - 0.9, Math.max(rOut * 0.42, hand.tip_circle_hole_mm * 0.5));
      const ecc = Math.max(0.6, (rOut - rIn) * 0.42);
      body2d = body2d
        .add(CrossSection.circle(rOut, 40).translate([cx, cy]))
        .subtract(CrossSection.circle(rIn, 36).translate([cx + dx * ecc, cy + dy * ecc]));
    } else {
      body2d = body2d.add(CrossSection.circle(rOut, 36).translate([cx, cy]));
      if (tipPreset === 'hollow_ring' || tipPreset === 'tail_ring') {
        const rIn = Math.min(rOut - 0.8, hand.tip_circle_hole_mm * 0.5);
        if (rIn > 0.4) {
          body2d = body2d.subtract(CrossSection.circle(rIn, 32).translate([cx, cy]));
        }
      }
    }
  }

  const thick = Math.max(0.8, hand.thickness_mm);
  let hand3d = body2d.extrude(thick);

  // Optional 3D stepped facet ridge (e.g. Dauphine faceted light-catching spine)
  const ridgeH = hand.ridge_height_mm ?? 0;
  if (ridgeH > 0.08) {
    const steps = 3;
    for (let s = 1; s <= steps; s++) {
      const inset = (s / (steps + 1)) * Math.max(0.6, hand.base_width_mm * 0.28);
      const layer2d = body2d.offset(-inset, 'Round');
      if (layer2d.isEmpty()) break;
      const layerZ = thick + ((s - 1) * ridgeH) / steps;
      hand3d = hand3d.add(Manifold.extrude(layer2d, ridgeH / steps + 0.05).translate([0, 0, layerZ - 0.05]));
    }
  }

  if (attachment.collar_height_mm > 0.1) {
    const boss = collar2d.extrude(thick + attachment.collar_height_mm + Math.max(0, ridgeH));
    hand3d = hand3d.add(boss);
  }

  const clr = Math.max(0, attachment.clearance_mm);
  const totalTopZ = thick + attachment.collar_height_mm + Math.max(0, ridgeH);
  if (kind === 'second' && attachment.second_attachment_mode === 'pin') {
    const innerR = Math.max(0.25, (attachment.second_hole_mm + clr) * 0.5);
    const outerR = Math.max(innerR + 0.55, attachment.second_pin_diam_mm * 0.5 + 0.55);
    const pinH = Math.max(1.0, attachment.second_pin_length_mm);
    const sleeve2d = CrossSection.circle(outerR, 24).subtract(CrossSection.circle(innerR, 20));
    const sleeve3d = sleeve2d.extrude(pinH).translate([0, 0, -pinH]);
    const bore3d = CrossSection.circle(innerR, 20)
      .extrude(totalTopZ + pinH + 2)
      .translate([0, 0, -pinH - 1]);
    return hand3d.add(sleeve3d).subtract(bore3d);
  }

  let hole2d: any;
  if (kind === 'hour') {
    hole2d = CrossSection.circle((attachment.hour_hole_mm + clr) * 0.5, 32);
  } else if (kind === 'minute') {
    const mw = attachment.minute_hole_w_mm + clr;
    const mh = attachment.minute_hole_h_mm + clr;
    if (attachment.shaft_type === 'euroshaft') {
      hole2d = CrossSection.circle(mw * 0.5, 32).intersect(CrossSection.square([mw + 2, mh], true));
    } else {
      hole2d = CrossSection.circle(mw * 0.5, 32);
    }
  } else {
    hole2d = CrossSection.circle((attachment.second_hole_mm + clr) * 0.5, 24);
  }

  const hole3d = hole2d.extrude(totalTopZ + 2).translate([0, 0, -1]);
  return hand3d.subtract(hole3d);
}

export function buildHandsManifolds(M: any, cfg: ProjectConfig): Partial<Record<HandKind, any>> {
  const out: Partial<Record<HandKind, any>> = {};
  for (const kind of ['hour', 'minute', 'second'] as HandKind[]) {
    const hc = cfg.hands[kind];
    if (!hc.visible) continue;
    out[kind] = buildHandManifold(M, kind, hc, cfg.hands.attachment);
  }
  return out;
}
