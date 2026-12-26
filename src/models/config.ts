export const PRINTER_BEDS: Record<string, [number, number]> = {
  'Kobra X (260x260)': [260, 260],
  'Standard (256x256)': [256, 256],
  'Compatta (220x220)': [220, 220],
  'Mini (180x180)': [180, 180],
  'Grande (300x300)': [300, 300],
  'XL (350x350)': [350, 350],
};

export const MECH_SIZE_MM = 56.0;
export const RADIO_MECH_HEIGHT_MM = 70.0;
export const PENDULUM_MECH_HEIGHT_MM = 110.0;
export const SHAFT_HOLE_DIAM_MM = 8.5;
export const SHAFT_FRONT_WALL: Record<number, number> = { 13: 3.0, 18: 6.0, 22: 9.0, 28: 13.0 };

export const FILAMENT_MATERIALS: Array<{ key: string; labelKey: string; density: number }> = [
  { key: 'pla', labelKey: 'hands.mat_pla', density: 1.24 },
  { key: 'petg', labelKey: 'hands.mat_petg', density: 1.27 },
  { key: 'abs', labelKey: 'hands.mat_abs', density: 1.05 },
  { key: 'silk', labelKey: 'hands.mat_silk', density: 1.32 },
  { key: 'wood', labelKey: 'hands.mat_wood', density: 1.15 },
];

export interface FilamentColor {
  name: string;
  hex: string;
  finish?: 'matte' | 'satin' | 'silk' | 'metallic';
}

export const DEFAULT_FILAMENT_COLORS: FilamentColor[] = [
  { name: 'Cream White', hex: '#EDEBE4', finish: 'matte' },
  { name: 'Pure White', hex: '#FFFFFF', finish: 'satin' },
  { name: 'Matte Black', hex: '#1A1A1A', finish: 'matte' },
  { name: 'Titanium Gray', hex: '#8A9099', finish: 'satin' },
  { name: 'Terracotta', hex: '#C85A32', finish: 'matte' },
  { name: 'Satin Gold', hex: '#C9A24D', finish: 'silk' },
  { name: 'Midnight Blue', hex: '#1F3552', finish: 'satin' },
  { name: 'Forest Green', hex: '#2D4F3C', finish: 'matte' },
];

export type PlateCutMode = 'auto' | 'front' | 'back' | 'through' | 'none';
export type NumberOrientationMode = 'manual' | 'radial_out' | 'radial_in' | 'radial_readable' | 'upright';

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
  watchmaker_four?: boolean;
  zero_pad?: boolean;
  stencil_bridges?: boolean;
  bridge_width_mm?: number;
  crop_to_plate?: boolean;
  bevel_mm?: number;
}

export type TickShape = 'rect' | 'rounded' | 'diamond' | 'circle' | 'tapered' | 'triangle';

export interface SingleTickConfig {
  hour: number;
  visible: boolean;
  shape: TickShape;
  r_outer: number;
  length: number;
  width: number;
  thickness: number;
  z_offset: number;
  angle_offset_deg: number;
  color_hex: string;
  plate_cut_mode?: PlateCutMode;
  bevel_mm?: number;
}

export type MinuteTrackStyle = 'ticks' | 'dots' | 'railroad';

export interface MinuteTrackConfig {
  visible: boolean;
  style: MinuteTrackStyle;
  skip_hours: boolean;
  r_outer: number;
  length: number;
  width: number;
  thickness: number;
  z_offset: number;
  rail_ring_width: number;
  plate_cut_mode: PlateCutMode;
  color_hex: string;
}

export type PlateShapePreset =
  | 'round'
  | 'octagon'
  | 'dodecagon'
  | 'hexagon'
  | 'squircle'
  | 'scalloped'
  | 'star'
  | 'ring'
  | 'arch'
  | 'rect'
  | 'gear'
  | 'sunburst_frame';

export type PlateStylePreset =
  | 'flat'
  | 'rim'
  | 'recessed'
  | 'fluted'
  | 'linear_slats'
  | 'quad_slats'
  | 'asym_flow'
  | 'asym_geo'
  | 'tri_wave'
  | 'pleated'
  | 'turbine'
  | 'concentric'
  | 'sunburst'
  | 'spiral'
  | 'chevron'
  | 'honeycomb'
  | 'checkerboard'
  | 'bullseye'
  | 'radial_wave'
  | 'guilloche';

export type PlateSplitMode = 'auto' | 'single' | 'half' | 'tri' | 'quad' | 'hex' | 'hub_quad';
export type PlateJointMode = 'blind' | 'through' | 'bowtie';
export type MovementHousingType = 'standard_56' | 'radio_70' | 'pendulum';

export interface BezelConfig {
  visible: boolean;
  width_mm: number;
  height_mm: number;
  z_offset_mm: number;
  profile: 'flat' | 'beveled' | 'stepped' | 'grooved';
  bevel_mm: number;
  color_hex: string;
}

export interface CenterCapConfig {
  visible: boolean;
  diameter_mm: number;
  height_mm: number;
  profile: 'flat' | 'domed' | 'beveled';
  inner_diam_mm: number;
  stem_depth_mm: number;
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
  seam_angle_deg: number;
  aspect_ratio: number;
  bevel_mm: number;
  movement_type: MovementHousingType;
  led_channel: boolean;
  led_channel_radius_mm: number;
  led_channel_width_mm: number;
  led_channel_depth_mm: number;
  wall_standoffs: boolean;
  standoff_height_mm: number;
  bezel: BezelConfig;
  center_cap: CenterCapConfig;
}

export type ExportLayoutMode = 'by_color' | 'combined_plates' | 'ams_inplace';

export type FaceDownTargetKey =
  | 'plate'
  | 'numbers'
  | 'ticks'
  | 'track'
  | 'bezel'
  | 'cap'
  | 'decor'
  | 'hands';

export type FaceDownTargetsConfig = Record<FaceDownTargetKey, boolean>;

export function defaultFaceDownTargets(): FaceDownTargetsConfig {
  return {
    plate: true,
    numbers: true,
    ticks: true,
    track: true,
    bezel: true,
    cap: true,
    decor: true,
    hands: false,
  };
}

export interface PrinterConfig {
  name: string;
  bed_x_mm: number;
  bed_y_mm: number;
  available_colors: FilamentColor[];
  nozzle_diam_mm: number;
  export_mode: ExportLayoutMode;
  face_down_pei: boolean;
  face_down_targets: FaceDownTargetsConfig;
  part_gap_mm: number;
}

export function shouldFlipItemFaceDown(printer: PrinterConfig, kind: string): boolean {
  if (!printer.face_down_pei) return false;
  const targets = printer.face_down_targets ?? defaultFaceDownTargets();
  switch (kind) {
    case 'plate':
    case 'plate_accent':
      return targets.plate;
    case 'number':
      return targets.numbers;
    case 'tick':
      return targets.ticks;
    case 'track':
      return targets.track;
    case 'bezel':
      return targets.bezel;
    case 'cap':
      return targets.cap;
    case 'decor':
      return targets.decor;
    case 'hand':
      return targets.hands;
    case 'bowtie':
    default:
      return false;
  }
}

export interface ThinWallConfig {
  enabled: boolean;
  threshold_mm: number;
}

export type HandKind = 'hour' | 'minute' | 'second';
export type HandShaftType = 'euroshaft' | 'round';
export type HandCenterlinePreset = 'straight' | 'wiggly_straight' | 'spiral' | 'serpentine';
export type HandWidthPreset = 'taper' | 'baton' | 'swell_taper' | 'dauphine' | 'cathedral' | 'spade';
export type HandTipPreset =
  | 'none'
  | 'hollow_ring'
  | 'solid_disc'
  | 'breguet_moon'
  | 'arrow_tip'
  | 'tail_ring'
  | 'tail_disc';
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
  skeleton_cutout?: boolean;
  skeleton_wall_mm?: number;
  ridge_height_mm?: number;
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

export type DecorSvgPreset = 'compass' | 'sunburst' | 'gear' | 'botanical' | 'minimal_crest' | 'custom';

export interface DecorTextConfig {
  visible: boolean;
  text: string;
  font_name: string;
  curved: boolean;
  arc_dir: 'top' | 'bottom';
  radius_mm: number;
  angle_offset_deg: number;
  x_mm: number;
  y_mm: number;
  height_mm: number;
  letter_spacing_mm: number;
  boldness_mm: number;
  thickness_mm: number;
  z_offset_mm: number;
  plate_cut_mode: PlateCutMode;
  color_hex: string;
}

export interface DecorSvgConfig {
  visible: boolean;
  preset: DecorSvgPreset;
  custom_svg: string;
  custom_name: string;
  size_mm: number;
  x_mm: number;
  y_mm: number;
  rotation_deg: number;
  thickness_mm: number;
  z_offset_mm: number;
  plate_cut_mode: PlateCutMode;
  color_hex: string;
}

export interface DecorConfig {
  text1: DecorTextConfig;
  text2: DecorTextConfig;
  svg: DecorSvgConfig;
}

export interface ProjectConfig {
  language: string;
  theme: string;
  quadrant_color: string;
  clearance_mm: number;
  plate: PlateConfig;
  numbers: Record<number, NumberConfig>;
  ticks: Record<number, SingleTickConfig>;
  minute_track: MinuteTrackConfig;
  hands: HandsConfig;
  decor: DecorConfig;
  printer: PrinterConfig;
  thin_wall: ThinWallConfig;
}

export function defaultBezelConfig(): BezelConfig {
  return {
    visible: false,
    width_mm: 14.0,
    height_mm: 4.5,
    z_offset_mm: 0.0,
    profile: 'beveled',
    bevel_mm: 1.5,
    color_hex: '#1A1A1A',
  };
}

export function defaultCenterCapConfig(): CenterCapConfig {
  return {
    visible: false,
    diameter_mm: 18.0,
    height_mm: 3.5,
    profile: 'domed',
    inner_diam_mm: 10.2,
    stem_depth_mm: 2.2,
    color_hex: '#1A1A1A',
  };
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
    seam_angle_deg: 0.0,
    aspect_ratio: 1.0,
    bevel_mm: 0.0,
    movement_type: 'standard_56',
    led_channel: false,
    led_channel_radius_mm: 115.0,
    led_channel_width_mm: 10.0,
    led_channel_depth_mm: 4.0,
    wall_standoffs: false,
    standoff_height_mm: 4.0,
    bezel: defaultBezelConfig(),
    center_cap: defaultCenterCapConfig(),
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
      watchmaker_four: false,
      zero_pad: false,
      stencil_bridges: false,
      bridge_width_mm: 2.2,
      crop_to_plate: false,
      bevel_mm: 0.0,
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
      plate_cut_mode: 'front',
      bevel_mm: 0.0,
    };
  }
  return out;
}

export function defaultMinuteTrackConfig(): MinuteTrackConfig {
  return {
    visible: false,
    style: 'ticks',
    skip_hours: true,
    r_outer: 156.0,
    length: 8.0,
    width: 2.2,
    thickness: 3.0,
    z_offset: 1.0,
    rail_ring_width: 1.8,
    plate_cut_mode: 'front',
    color_hex: '#1A1A1A',
  };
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
      skeleton_cutout: false,
      skeleton_wall_mm: 1.8,
      ridge_height_mm: 0.0,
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
      skeleton_cutout: false,
      skeleton_wall_mm: 1.6,
      ridge_height_mm: 0.0,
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
      skeleton_cutout: false,
      skeleton_wall_mm: 1.2,
      ridge_height_mm: 0.0,
    },
  };
}

export function defaultDecorConfig(): DecorConfig {
  return {
    text1: {
      visible: false,
      text: 'CLOCK STUDIO',
      font_name: 'DejaVuSerif-Bold.ttf',
      curved: true,
      arc_dir: 'top',
      radius_mm: 76.0,
      angle_offset_deg: 0.0,
      x_mm: 0.0,
      y_mm: 56.0,
      height_mm: 11.0,
      letter_spacing_mm: 2.0,
      boldness_mm: 0.0,
      thickness_mm: 3.0,
      z_offset_mm: 0.8,
      plate_cut_mode: 'front',
      color_hex: '#1A1A1A',
    },
    text2: {
      visible: false,
      text: 'QUARTZ',
      font_name: 'DejaVuSerif-Bold.ttf',
      curved: true,
      arc_dir: 'bottom',
      radius_mm: 76.0,
      angle_offset_deg: 0.0,
      x_mm: 0.0,
      y_mm: -56.0,
      height_mm: 9.0,
      letter_spacing_mm: 2.5,
      boldness_mm: 0.0,
      thickness_mm: 3.0,
      z_offset_mm: 0.8,
      plate_cut_mode: 'front',
      color_hex: '#1A1A1A',
    },
    svg: {
      visible: false,
      preset: 'compass',
      custom_svg: '',
      custom_name: '',
      size_mm: 74.0,
      x_mm: 0.0,
      y_mm: 0.0,
      rotation_deg: 0.0,
      thickness_mm: 3.0,
      z_offset_mm: 0.8,
      plate_cut_mode: 'front',
      color_hex: '#C9A24D',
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
    minute_track: defaultMinuteTrackConfig(),
    hands: defaultHandsConfig(),
    decor: defaultDecorConfig(),
    printer: {
      name: 'Kobra X (260x260)',
      bed_x_mm: 260.0,
      bed_y_mm: 260.0,
      available_colors: DEFAULT_FILAMENT_COLORS.map((c) => ({ ...c })),
      nozzle_diam_mm: 0.4,
      export_mode: 'by_color',
      face_down_pei: false,
      face_down_targets: defaultFaceDownTargets(),
      part_gap_mm: 8.0,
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
    const { bezel, center_cap, ...plateRest } = raw.plate;
    Object.assign(cfg.plate, plateRest);
    if (bezel && typeof bezel === 'object') {
      Object.assign(cfg.plate.bezel, bezel);
    }
    if (center_cap && typeof center_cap === 'object') {
      Object.assign(cfg.plate.center_cap, center_cap);
    }
  }
  if (raw.printer && typeof raw.printer === 'object') {
    const { face_down_targets, ...printerRest } = raw.printer;
    Object.assign(cfg.printer, printerRest);
    if (face_down_targets && typeof face_down_targets === 'object') {
      Object.assign(cfg.printer.face_down_targets, face_down_targets);
    }
    if (Array.isArray(raw.printer.available_colors)) {
      cfg.printer.available_colors = raw.printer.available_colors.map((c: any) => ({
        name: String(c.name || c.hex || '#FFFFFF'),
        hex: String(c.hex || '#FFFFFF'),
        finish: c.finish || 'matte',
      }));
    }
  }
  if (raw.thin_wall && typeof raw.thin_wall === 'object') {
    Object.assign(cfg.thin_wall, raw.thin_wall);
  }
  if (raw.minute_track && typeof raw.minute_track === 'object') {
    Object.assign(cfg.minute_track, raw.minute_track);
  }
  if (raw.decor && typeof raw.decor === 'object') {
    if (raw.decor.text1 && typeof raw.decor.text1 === 'object') {
      Object.assign(cfg.decor.text1, raw.decor.text1);
    }
    if (raw.decor.text2 && typeof raw.decor.text2 === 'object') {
      Object.assign(cfg.decor.text2, raw.decor.text2);
    }
    if (raw.decor.svg && typeof raw.decor.svg === 'object') {
      Object.assign(cfg.decor.svg, raw.decor.svg);
    }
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

  // Ensure every filament color referenced by the project is present in printer.available_colors
  const knownHexes = new Set(cfg.printer.available_colors.map((c) => c.hex.trim().toUpperCase()));
  const ensurePaletteHex = (hex?: string) => {
    if (!hex || typeof hex !== 'string') return;
    const norm = hex.trim().toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(norm) || knownHexes.has(norm)) return;
    knownHexes.add(norm);
    cfg.printer.available_colors.push({ name: norm, hex: norm, finish: 'satin' });
  };
  ensurePaletteHex(cfg.quadrant_color);
  ensurePaletteHex(cfg.plate.secondary_color_hex);
  if (cfg.plate.bezel.visible) ensurePaletteHex(cfg.plate.bezel.color_hex);
  if (cfg.plate.center_cap.visible) ensurePaletteHex(cfg.plate.center_cap.color_hex);
  if (cfg.minute_track.visible) ensurePaletteHex(cfg.minute_track.color_hex);
  for (let h = 1; h <= 12; h++) {
    if (cfg.numbers[h].visible) ensurePaletteHex(cfg.numbers[h].color_hex);
    if (cfg.ticks[h].visible) ensurePaletteHex(cfg.ticks[h].color_hex);
  }
  for (const k of ['hour', 'minute', 'second'] as HandKind[]) {
    if (cfg.hands[k].visible) ensurePaletteHex(cfg.hands[k].color_hex);
  }
  for (const dk of ['text1', 'text2', 'svg'] as const) {
    if (cfg.decor[dk].visible) ensurePaletteHex(cfg.decor[dk].color_hex);
  }

  return cfg;
}

export function getEffectiveSplitMode(plate: PlateConfig, bedMinMm = 260): 'single' | 'half' | 'tri' | 'quad' | 'hex' | 'hub_quad' {
  const mode = plate.split_mode;
  if (mode === 'single') return 'single';
  if (mode === 'half' || mode === 'tri' || mode === 'quad' || mode === 'hex' || mode === 'hub_quad') {
    return mode;
  }
  // 'auto': check max extent taking aspect_ratio into account
  const maxDim = plate.diameter_mm * Math.max(1.0, plate.aspect_ratio || 1.0);
  if (maxDim <= bedMinMm - 10) return 'single';
  if (plate.style === 'tri_wave') return 'tri';
  if (maxDim > (bedMinMm - 15) * 1.82) return 'hex';
  return 'quad';
}

export function shouldSplitPlate(plate: PlateConfig, bedMinMm = 260): boolean {
  return getEffectiveSplitMode(plate, bedMinMm) !== 'single';
}
