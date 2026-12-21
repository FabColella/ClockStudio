export const PRINTER_BEDS: Record<string, [number, number]> = {
  'Kobra X (260x260)': [260, 260],
  'Standard (256x256)': [256, 256],
  'Compatta (220x220)': [220, 220],
  'Mini (180x180)': [180, 180],
  'Grande (300x300)': [300, 300],
};

export const MECH_SIZE_MM = 56.0;
export const SHAFT_HOLE_DIAM_MM = 8.5;
export const SHAFT_FRONT_WALL: Record<number, number> = { 13: 3.0, 18: 6.0, 22: 9.0 };

export interface FilamentColor {
  name: string;
  hex: string;
}

export const DEFAULT_FILAMENT_COLORS: FilamentColor[] = [
  { name: 'Cream White', hex: '#EDEBE4' },
  { name: 'Pure White', hex: '#FFFFFF' },
  { name: 'Matte Black', hex: '#1A1A1A' },
  { name: 'Titanium Gray', hex: '#8A9099' },
  { name: 'Terracotta', hex: '#C85A32' },
  { name: 'Satin Gold', hex: '#C9A24D' },
  { name: 'Midnight Blue', hex: '#1F3552' },
  { name: 'Forest Green', hex: '#2D4F3C' },
];

export type PlateCutMode = 'auto' | 'front' | 'back' | 'through' | 'none';

export interface NumberConfig {
  hour: number;
  visible: boolean;
  x: number;
  y: number;
  z_offset: number;
  thickness: number;
  height_mm: number;
  angle_deg: number;
  font_name: string;
  is_accent: boolean;
  color_hex: string;
  scale_x: number;
  scale_y: number;
  force_cut_quadrant: boolean;
  force_cut_numbers: boolean;
  plate_cut_mode: PlateCutMode;
  char_spacing_mm: number;
  italic_deg: number;
  boldness_mm: number;
  corner_round_mm: number;
  roman_numeral: boolean;
}

export interface SingleTickConfig {
  hour: number;
  visible: boolean;
  shape: 'rect' | 'rounded' | 'diamond' | 'circle' | 'tapered';
  r_outer: number;
  length: number;
  width: number;
  thickness: number;
  z_offset: number;
  angle_offset_deg: number;
  color_hex: string;
}

export interface PlateConfig {
  shape: string;
  style: string;
  diameter_mm: number;
  thickness_mm: number;
  style_depth_mm: number;
  rim_width_mm: number;
  scallop_lobes: number;
  style_lobes: number;
  shaft_length_mm: number;
  printer_bed: string;
  split_mode: string;
  dovetail_mode: string;
  dovetail_depth_mm: number;
  keyhole_mount: boolean;
  color_split_depth_mm: number;
  secondary_color_hex: string;
  custom_shape_formula_enabled: boolean;
  shape_formula_r: string;
  custom_bump_formula_enabled: boolean;
  bump_formula_z: string;
}

export interface PrinterConfig {
  name: string;
  bed_x_mm: number;
  bed_y_mm: number;
  available_colors: FilamentColor[];
}

export interface ThinWallConfig {
  enabled: boolean;
  threshold_mm: number;
}

export type HandKind = 'hour' | 'minute' | 'second';
export type HandShaftType = 'euroshaft' | 'round';
export type HandCenterlinePreset = 'straight' | 'wiggly_straight' | 'spiral';
export type HandWidthPreset = 'taper' | 'baton' | 'swell_taper';
export type HandTipPreset = 'none' | 'hollow_ring' | 'solid_disc' | 'tail_ring' | 'tail_disc';
export type HandStylePreset =
  | 'classic'
  | 'wiggly_straight'
  | 'spiral'
  | 'swell_taper'
  | 'tip_circle'
  | 'baton'
  | 'custom_formula';
export type MovementTorqueType = 'standard' | 'high_torque';

export interface HandAttachmentConfig {
  shaft_type: HandShaftType;
  hour_hole_mm: number;
  minute_hole_w_mm: number;
  minute_hole_h_mm: number;
  second_hole_mm: number;
  second_attachment_mode: 'hole' | 'pin';
  second_pin_diam_mm: number;
  second_pin_length_mm: number;
  collar_diameter_mm: number;
  collar_height_mm: number;
  clearance_mm: number;
}

export interface SingleHandConfig {
  visible: boolean;
  preset: HandStylePreset;
  length_mm: number;
  tail_length_mm: number;
  base_width_mm: number;
  tip_width_mm: number;
  thickness_mm: number;
  color_hex: string;
  wave_amplitude_mm: number;
  wave_frequency: number;
  wave_end_t: number;
  spiral_turns: number;
  swell_pos: number;
  swell_amount: number;
  tip_circle_diam_mm: number;
  tip_circle_hole_mm: number;
  tip_circle_pos: number;
  advanced_mode: boolean;
  formula_centerline: string;
  formula_width: string;
  centerline_preset?: HandCenterlinePreset;
  width_preset?: HandWidthPreset;
  centerline_formula_enabled?: boolean;
  width_formula_enabled?: boolean;
  tip_circle_enabled?: boolean;
  tip_preset?: HandTipPreset;
}

export interface HandsConfig {
  attachment: HandAttachmentConfig;
  movement_torque: MovementTorqueType;
  filament_density_g_cm3: number;
  infill_factor: number;
  preview_hour: number;
  preview_minute: number;
  preview_second: number;
  hour: SingleHandConfig;
  minute: SingleHandConfig;
  second: SingleHandConfig;
}

export interface ProjectConfig {
  language: string;
  theme: string;
  quadrant_color: string;
  clearance_mm: number;
  plate: PlateConfig;
  numbers: Record<number, NumberConfig>;
  ticks: Record<number, SingleTickConfig>;
  hands: HandsConfig;
  printer: PrinterConfig;
  thin_wall: ThinWallConfig;
}

export function defaultPlateConfig(): PlateConfig {
  return {
    shape: 'round',
    style: 'flat',
    diameter_mm: 340.0,
    thickness_mm: 12.0,
    style_depth_mm: 3.0,
    rim_width_mm: 18.0,
    scallop_lobes: 12,
    style_lobes: 12,
    shaft_length_mm: 18,
    printer_bed: 'Kobra X (260x260)',
    split_mode: 'auto',
    dovetail_mode: 'blind',
    dovetail_depth_mm: 8.0,
    keyhole_mount: true,
    color_split_depth_mm: 0.0,
    secondary_color_hex: '#C85A32',
    custom_shape_formula_enabled: false,
    shape_formula_r: 'R * (1 + 0.06 * cos(12 * theta))',
    custom_bump_formula_enabled: false,
    bump_formula_z: '1.8 * sin(r * 0.12) * cos(6 * theta)',
  };
}

export function defaultNumberConfigs(): Record<number, NumberConfig> {
  const out: Record<number, NumberConfig> = {};
  for (let h = 1; h <= 12; h++) {
    const theta = ((90.0 - h * 30.0) * Math.PI) / 180.0;
    const isCard = h === 12 || h === 3 || h === 6 || h === 9;
    const r = isCard ? 165.0 : 155.0;
    out[h] = {
      hour: h,
      visible: true,
      x: Math.round(r * Math.cos(theta) * 10) / 10,
      y: Math.round(r * Math.sin(theta) * 10) / 10,
      z_offset: -4.0,
      thickness: 8.0,
      height_mm: isCard ? 115.0 : 95.0,
      angle_deg: 0.0,
      font_name: 'DejaVuSerif-Bold.ttf',
      is_accent: h === 2,
      color_hex: h === 2 ? '#1A1A1A' : '#EDEBE4',
      scale_x: 1.0,
      scale_y: 1.0,
      force_cut_quadrant: false,
      force_cut_numbers: false,
      plate_cut_mode: 'auto',
      char_spacing_mm: -3.0,
      italic_deg: 0.0,
      boldness_mm: 0.0,
      corner_round_mm: 0.0,
      roman_numeral: false,
    };
  }
  return out;
}

export function defaultTickConfigs(): Record<number, SingleTickConfig> {
  const out: Record<number, SingleTickConfig> = {};
  for (let h = 1; h <= 12; h++) {
    const isCard = h % 3 === 0;
    out[h] = {
      hour: h,
      visible: false,
      shape: 'rect',
      r_outer: 156.0,
      length: isCard ? 28.0 : 18.0,
      width: isCard ? 7.0 : 4.0,
      thickness: 4.0,
      z_offset: 2.0,
      angle_offset_deg: 0.0,
      color_hex: '#1A1A1A',
    };
  }
  return out;
}

export function defaultHandsConfig(): HandsConfig {
  return {
    attachment: {
      shaft_type: 'euroshaft',
      hour_hole_mm: 5.0,
      minute_hole_w_mm: 3.5,
      minute_hole_h_mm: 2.8,
      second_hole_mm: 0.8,
      second_attachment_mode: 'pin',
      second_pin_diam_mm: 0.8,
      second_pin_length_mm: 4.5,
      collar_diameter_mm: 12.0,
      collar_height_mm: 2.5,
      clearance_mm: 0.15,
    },
    movement_torque: 'standard',
    filament_density_g_cm3: 1.24,
    infill_factor: 0.95,
    preview_hour: 10,
    preview_minute: 10,
    preview_second: 30,
    hour: {
      visible: true,
      preset: 'classic',
      length_mm: 85.0,
      tail_length_mm: 18.0,
      base_width_mm: 9.0,
      tip_width_mm: 3.0,
      thickness_mm: 2.0,
      color_hex: '#1A1A1A',
      wave_amplitude_mm: 5.0,
      wave_frequency: 2.0,
      wave_end_t: 0.65,
      spiral_turns: 1.5,
      swell_pos: 0.45,
      swell_amount: 6.0,
      tip_circle_diam_mm: 14.0,
      tip_circle_hole_mm: 7.0,
      tip_circle_pos: 0.82,
      advanced_mode: false,
      formula_centerline: '0',
      formula_width: '9 + (3 - 9) * t',
      centerline_preset: 'straight',
      width_preset: 'taper',
      centerline_formula_enabled: false,
      width_formula_enabled: false,
      tip_circle_enabled: false,
      tip_preset: 'none',
    },
    minute: {
      visible: true,
      preset: 'wiggly_straight',
      length_mm: 125.0,
      tail_length_mm: 24.0,
      base_width_mm: 7.0,
      tip_width_mm: 2.2,
      thickness_mm: 1.8,
      color_hex: '#1A1A1A',
      wave_amplitude_mm: 6.0,
      wave_frequency: 2.5,
      wave_end_t: 0.65,
      spiral_turns: 1.5,
      swell_pos: 0.45,
      swell_amount: 5.0,
      tip_circle_diam_mm: 12.0,
      tip_circle_hole_mm: 6.0,
      tip_circle_pos: 0.85,
      advanced_mode: false,
      formula_centerline: 'sin(t * pi * 5) * 6 * (1 - smoothstep(0.5, 0.65, t))',
      formula_width: '7 + (2.2 - 7) * t',
      centerline_preset: 'wiggly_straight',
      width_preset: 'taper',
      centerline_formula_enabled: false,
      width_formula_enabled: false,
      tip_circle_enabled: false,
      tip_preset: 'none',
    },
    second: {
      visible: false,
      preset: 'tip_circle',
      length_mm: 130.0,
      tail_length_mm: 30.0,
      base_width_mm: 3.0,
      tip_width_mm: 1.4,
      thickness_mm: 1.2,
      color_hex: '#C85A32',
      wave_amplitude_mm: 3.5,
      wave_frequency: 3.0,
      wave_end_t: 0.65,
      spiral_turns: 1.25,
      swell_pos: 0.45,
      swell_amount: 3.0,
      tip_circle_diam_mm: 11.0,
      tip_circle_hole_mm: 5.5,
      tip_circle_pos: 0.82,
      advanced_mode: false,
      formula_centerline: '0',
      formula_width: '3 + (1.4 - 3) * t',
      centerline_preset: 'straight',
      width_preset: 'taper',
      centerline_formula_enabled: false,
      width_formula_enabled: false,
      tip_circle_enabled: true,
      tip_preset: 'hollow_ring',
    },
  };
}

export function defaultProjectConfig(): ProjectConfig {
  return {
    language: 'en',
    theme: 'light',
    quadrant_color: '#EDEBE4',
    clearance_mm: 0.25,
    plate: defaultPlateConfig(),
    numbers: defaultNumberConfigs(),
    ticks: defaultTickConfigs(),
    hands: defaultHandsConfig(),
    printer: {
      name: 'Kobra X (260x260)',
      bed_x_mm: 260.0,
      bed_y_mm: 260.0,
      available_colors: DEFAULT_FILAMENT_COLORS.map((c) => ({ ...c })),
    },
    thin_wall: {
      enabled: false,
      threshold_mm: 1.6,
    },
  };
}

export function projectConfigFromRaw(raw: Record<string, any>): ProjectConfig {
  const cfg = defaultProjectConfig();
  if (typeof raw.language === 'string') cfg.language = raw.language;
  if (typeof raw.theme === 'string') cfg.theme = raw.theme;
  if (typeof raw.quadrant_color === 'string') cfg.quadrant_color = raw.quadrant_color;
  if (typeof raw.clearance_mm === 'number') cfg.clearance_mm = raw.clearance_mm;

  if (raw.plate && typeof raw.plate === 'object') {
    Object.assign(cfg.plate, raw.plate);
  }
  if (raw.printer && typeof raw.printer === 'object') {
    Object.assign(cfg.printer, raw.printer);
  }
  if (raw.thin_wall && typeof raw.thin_wall === 'object') {
    Object.assign(cfg.thin_wall, raw.thin_wall);
  }
  if (raw.hands && typeof raw.hands === 'object') {
    const hRaw = raw.hands;
    if (hRaw.attachment && typeof hRaw.attachment === 'object') {
      Object.assign(cfg.hands.attachment, hRaw.attachment);
    }
    if (typeof hRaw.movement_torque === 'string') cfg.hands.movement_torque = hRaw.movement_torque;
    if (typeof hRaw.filament_density_g_cm3 === 'number') cfg.hands.filament_density_g_cm3 = hRaw.filament_density_g_cm3;
    if (typeof hRaw.infill_factor === 'number') cfg.hands.infill_factor = hRaw.infill_factor;
    if (typeof hRaw.preview_hour === 'number') cfg.hands.preview_hour = hRaw.preview_hour;
    if (typeof hRaw.preview_minute === 'number') cfg.hands.preview_minute = hRaw.preview_minute;
    if (typeof hRaw.preview_second === 'number') cfg.hands.preview_second = hRaw.preview_second;
    for (const k of ['hour', 'minute', 'second'] as HandKind[]) {
      if (hRaw[k] && typeof hRaw[k] === 'object') {
        const hk = hRaw[k];
        const dst = cfg.hands[k];
        Object.assign(dst, hk);
        if (hk.centerline_preset === undefined) {
          dst.centerline_preset =
            dst.preset === 'wiggly_straight' ? 'wiggly_straight' : dst.preset === 'spiral' ? 'spiral' : 'straight';
        }
        if (hk.width_preset === undefined) {
          dst.width_preset =
            dst.preset === 'baton' ? 'baton' : dst.preset === 'swell_taper' ? 'swell_taper' : 'taper';
        }
        if (hk.centerline_formula_enabled === undefined) {
          dst.centerline_formula_enabled = Boolean(dst.advanced_mode);
        }
        if (hk.width_formula_enabled === undefined) {
          dst.width_formula_enabled = Boolean(dst.advanced_mode);
        }
        if (hk.tip_circle_enabled === undefined) {
          dst.tip_circle_enabled = dst.preset === 'tip_circle' || dst.tip_circle_diam_mm > 0.5;
        }
        if (hk.tip_preset === undefined) {
          dst.tip_preset = dst.tip_circle_enabled
            ? dst.tip_circle_hole_mm > 0.4
              ? 'hollow_ring'
              : 'solid_disc'
            : 'none';
        }
      }
    }
  }

  const ticksRaw = raw.ticks || raw.tick_configs || raw.tick_config;
  if (ticksRaw && typeof ticksRaw === 'object') {
    if ('mode' in ticksRaw || 'r_outer' in ticksRaw) {
      const mode = String(ticksRaw.mode ?? 'none');
      for (let h = 1; h <= 12; h++) {
        const isCard = h % 3 === 0;
        const tc = cfg.ticks[h];
        tc.visible = mode === 'all' || (mode === 'cardinals' && isCard);
        if (typeof ticksRaw.r_outer === 'number') tc.r_outer = ticksRaw.r_outer;
        if (typeof ticksRaw.thickness === 'number') tc.thickness = ticksRaw.thickness;
        if (typeof ticksRaw.z_offset === 'number') tc.z_offset = ticksRaw.z_offset;
        if (typeof ticksRaw.color_hex === 'string') tc.color_hex = ticksRaw.color_hex;
      }
    } else {
      for (let h = 1; h <= 12; h++) {
        const item = ticksRaw[String(h)];
        if (item && typeof item === 'object') {
          Object.assign(cfg.ticks[h], item);
          if (item.shape === undefined && typeof item.corner_round_mm === 'number' && item.corner_round_mm > 0) {
            cfg.ticks[h].shape = 'rounded';
          }
          cfg.ticks[h].hour = h;
        }
      }
    }
  }

  for (let h = 1; h <= 12; h++) {
    const item = raw.numbers?.[String(h)] ?? raw[String(h)];
    if (item && typeof item === 'object') {
      Object.assign(cfg.numbers[h], item);
      cfg.numbers[h].hour = h;
      if (item.plate_cut_mode === undefined && item.force_cut_quadrant === true) {
        cfg.numbers[h].plate_cut_mode = 'front';
      }
      if (item.roman_numeral === undefined && raw.roman_numerals === true) {
        cfg.numbers[h].roman_numeral = true;
      }
    } else if (raw.roman_numerals === true) {
      cfg.numbers[h].roman_numeral = true;
    }
  }
  return cfg;
}

export function shouldSplitPlate(plate: PlateConfig, bedMinMm = 260): boolean {
  if (plate.split_mode === 'single') return false;
  if (plate.split_mode === 'tri' || plate.split_mode === 'quad') return true;
  return plate.diameter_mm > bedMinMm - 10;
}
