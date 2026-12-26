import { plateShapeToFormula, plateStyleToFormula } from '../../geometry/manifoldEngine';
import { tr } from '../../i18n/translator';
import {
  MovementHousingType,
  PlateJointMode,
  PlateShapePreset,
  PlateSplitMode,
  PlateStylePreset,
} from '../../models/config';
import { AppStore } from '../../state/store';
import { makeModernColorPicker } from '../widgets/colorPicker';
import { makeFormulaCombobox } from '../widgets/formulaCombobox';
import { makeCheckRow, makeSelectRow } from '../widgets/selectRow';
import { makeSliderSpin } from '../widgets/sliderSpin';
import { makeCheckableSubTabBar } from '../widgets/subTabBar';

export interface PlateTabHandle {
  sync: () => void;
  retranslate: () => void;
  setSubTab: (sub: 'plate' | 'bezel' | 'cap') => void;
}

export function mountPlateTab(
  platePane: HTMLElement,
  store: AppStore,
  setStatusTip: (msg: string) => void,
  onSubChange: (sub: 'plate' | 'bezel' | 'cap') => void
): PlateTabHandle {
  let activeSub: 'plate' | 'bezel' | 'cap' = 'plate';

  const subTabs = makeCheckableSubTabBar<'plate' | 'bezel' | 'cap'>(
    [
      {
        id: 'plate',
        labelKey: 'editor.tab_plate',
        tipKey: 'tips.plate.sub_plate',
        checkable: false,
      },
      {
        id: 'bezel',
        labelKey: 'plate.sub_bezel',
        tipKey: 'tips.plate.sub_bezel',
        checked: store.config.plate.bezel.visible,
        onToggle: (checked) => {
          store.pushUndo();
          store.config.plate.bezel.visible = checked;
          sync();
          store.requestRebuild(true);
        },
      },
      {
        id: 'cap',
        labelKey: 'plate.sub_cap',
        tipKey: 'tips.plate.sub_cap',
        checked: store.config.plate.center_cap.visible,
        onToggle: (checked) => {
          store.pushUndo();
          store.config.plate.center_cap.visible = checked;
          sync();
          store.requestRebuild(true);
        },
      },
    ],
    activeSub,
    (id) => {
      activeSub = id;
      subTabs.setActive(id);
      onSubChange(id);
      sync();
    },
    setStatusTip
  );
  subTabs.el.style.marginBottom = '10px';
  platePane.appendChild(subTabs.el);

  const captureSnap = () => JSON.stringify(store.config);
  const finishCommit = (beforeSnap: string) => {
    if (beforeSnap) store.pushUndoSnapshot(beforeSnap);
    store.requestRebuild(true);
  };

  // ==================== 1. MAIN PLATE SECTION ====================
  const mainWrap = document.createElement('div');
  platePane.appendChild(mainWrap);

  // Card A: Dimensions & Filament Colors
  const dimsCard = document.createElement('div');
  dimsCard.className = 'card';
  const dimsTitle = document.createElement('div');
  dimsTitle.className = 'card-title';
  dimsCard.appendChild(dimsTitle);

  const color1Row = document.createElement('div');
  color1Row.className = 'row';
  const color1Lbl = document.createElement('label');
  const color1Picker = makeModernColorPicker(
    () => store.config.quadrant_color,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.config.quadrant_color = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  color1Row.append(color1Lbl, Object.assign(document.createElement('div'), { className: 'spacer' }), color1Picker.el);

  const color2Row = document.createElement('div');
  color2Row.className = 'row';
  const color2Lbl = document.createElement('label');
  const color2Picker = makeModernColorPicker(
    () => store.config.plate.secondary_color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.config.plate.secondary_color_hex = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color2',
    setStatusTip
  );
  color2Row.append(color2Lbl, Object.assign(document.createElement('div'), { className: 'spacer' }), color2Picker.el);

  const diamSlider = makeSliderSpin('editor.diameter', 160, 680, 2, () => store.config.plate.diameter_mm, (v) => {
    store.config.plate.diameter_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const aspectSlider = makeSliderSpin('plate.aspect_ratio', 0.65, 1.55, 0.05, () => store.config.plate.aspect_ratio, (v) => {
    store.config.plate.aspect_ratio = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, '×', setStatusTip);
  const thickSlider = makeSliderSpin('editor.thickness', 6, 26, 0.5, () => store.config.plate.thickness_mm, (v) => {
    store.config.plate.thickness_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const bevelSlider = makeSliderSpin('editor.bevel', 0, 4, 0.2, () => store.config.plate.bevel_mm, (v) => {
    store.config.plate.bevel_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const colorSplitZSlider = makeSliderSpin('editor.color_split_z', 0, 12, 0.2, () => store.config.plate.color_split_depth_mm, (v) => {
    store.config.plate.color_split_depth_mm = v;
    sync();
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  dimsCard.append(
    color1Row,
    diamSlider.el,
    aspectSlider.el,
    thickSlider.el,
    bevelSlider.el,
    colorSplitZSlider.el,
    color2Row
  );
  mainWrap.appendChild(dimsCard);

  // Card B: Shape & Surface Relief (Symmetrical FormulaComboboxes)
  const shapeStyleCard = document.createElement('div');
  shapeStyleCard.className = 'card';
  const shapeStyleTitle = document.createElement('div');
  shapeStyleTitle.className = 'card-title';
  shapeStyleCard.appendChild(shapeStyleTitle);

  const shapeRimSlider = makeSliderSpin('editor.rim_width', 8, 70, 1, () => store.config.plate.rim_width_mm, (v) => {
    store.config.plate.rim_width_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const shapeLobesSlider = makeSliderSpin('editor.lobes', 5, 36, 1, () => store.config.plate.scallop_lobes, (v) => {
    store.config.plate.scallop_lobes = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, '', setStatusTip);

  const shapeCombo = makeFormulaCombobox<PlateShapePreset>({
    labelKey: 'editor.shape',
    tipKey: 'tips.editor.shape',
    hintKey: 'hands.plate_formula_hint',
    toggleTipKey: 'hands.plate_formula_toggle',
    options: [
      { value: 'round', labelKey: 'plate.shape_round' },
      { value: 'octagon', labelKey: 'plate.shape_octagon' },
      { value: 'dodecagon', labelKey: 'plate.shape_dodecagon' },
      { value: 'hexagon', labelKey: 'plate.shape_hexagon' },
      { value: 'squircle', labelKey: 'plate.shape_squircle' },
      { value: 'rect', labelKey: 'plate.shape_rect' },
      { value: 'arch', labelKey: 'plate.shape_arch' },
      { value: 'scalloped', labelKey: 'plate.shape_scalloped' },
      { value: 'star', labelKey: 'plate.shape_star' },
      { value: 'gear', labelKey: 'plate.shape_gear' },
      { value: 'sunburst_frame', labelKey: 'plate.shape_sunburst_frame' },
      { value: 'ring', labelKey: 'plate.shape_ring' },
    ],
    presetControls: {
      ring: [shapeRimSlider.el],
      scalloped: [shapeLobesSlider.el],
      star: [shapeLobesSlider.el],
      gear: [shapeLobesSlider.el],
      sunburst_frame: [shapeLobesSlider.el],
    },
    getPreset: () => store.config.plate.shape as PlateShapePreset,
    onPresetChange: (val) => {
      store.pushUndo();
      store.config.plate.shape = val;
      store.requestRebuild(true);
    },
    isFormulaMode: () => store.config.plate.custom_shape_formula_enabled,
    onToggleFormula: (enabled) => {
      store.pushUndo();
      store.config.plate.custom_shape_formula_enabled = enabled;
      store.requestRebuild(true);
    },
    getFormula: () => store.config.plate.shape_formula_r,
    onFormulaChange: (val) => {
      store.config.plate.shape_formula_r = val;
      store.requestRebuild(false);
    },
    presetToFormula: () => plateShapeToFormula(store.config.plate),
    onStatusTip: setStatusTip,
    tr,
  });

  const styleSep = document.createElement('hr');
  styleSep.className = 'subframe-sep';

  const styleDepthSlider = makeSliderSpin('editor.style_depth', 0.5, 10, 0.5, () => store.config.plate.style_depth_mm, (v) => {
    store.config.plate.style_depth_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const styleRimSlider = makeSliderSpin('editor.rim_width', 8, 70, 1, () => store.config.plate.rim_width_mm, (v) => {
    store.config.plate.rim_width_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const styleLobesSlider = makeSliderSpin('editor.lobes', 4, 48, 1, () => store.config.plate.style_lobes, (v) => {
    store.config.plate.style_lobes = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, '', setStatusTip);

  const depthAndLobes = [styleDepthSlider.el, styleLobesSlider.el];
  const depthAndRim = [styleDepthSlider.el, styleRimSlider.el];

  const styleCombo = makeFormulaCombobox<PlateStylePreset>({
    labelKey: 'editor.style',
    tipKey: 'tips.editor.style',
    hintKey: 'hands.bump_formula_hint',
    toggleTipKey: 'hands.bump_formula_toggle',
    options: [
      { value: 'flat', labelKey: 'plate.style_flat' },
      { value: 'rim', labelKey: 'plate.style_rim' },
      { value: 'recessed', labelKey: 'plate.style_recessed' },
      { value: 'fluted', labelKey: 'plate.style_fluted' },
      { value: 'guilloche', labelKey: 'plate.style_guilloche' },
      { value: 'linear_slats', labelKey: 'plate.style_linear_slats' },
      { value: 'quad_slats', labelKey: 'plate.style_quad_slats' },
      { value: 'asym_flow', labelKey: 'plate.style_asym_flow' },
      { value: 'asym_geo', labelKey: 'plate.style_asym_geo' },
      { value: 'tri_wave', labelKey: 'plate.style_tri_wave' },
      { value: 'pleated', labelKey: 'plate.style_pleated' },
      { value: 'turbine', labelKey: 'plate.style_turbine' },
      { value: 'concentric', labelKey: 'plate.style_concentric' },
      { value: 'sunburst', labelKey: 'plate.style_sunburst' },
      { value: 'spiral', labelKey: 'plate.style_spiral' },
      { value: 'chevron', labelKey: 'plate.style_chevron' },
      { value: 'honeycomb', labelKey: 'plate.style_honeycomb' },
      { value: 'checkerboard', labelKey: 'plate.style_checkerboard' },
      { value: 'bullseye', labelKey: 'plate.style_bullseye' },
      { value: 'radial_wave', labelKey: 'plate.style_radial_wave' },
    ],
    presetControls: {
      rim: depthAndRim,
      recessed: depthAndRim,
      turbine: depthAndRim,
      fluted: depthAndLobes,
      guilloche: depthAndLobes,
      linear_slats: depthAndLobes,
      quad_slats: depthAndLobes,
      asym_flow: depthAndLobes,
      asym_geo: depthAndLobes,
      tri_wave: depthAndLobes,
      pleated: depthAndLobes,
      concentric: depthAndLobes,
      sunburst: depthAndLobes,
      spiral: depthAndLobes,
      chevron: depthAndLobes,
      honeycomb: depthAndLobes,
      checkerboard: depthAndLobes,
      bullseye: depthAndLobes,
      radial_wave: depthAndLobes,
    },
    getPreset: () => store.config.plate.style as PlateStylePreset,
    onPresetChange: (val) => {
      store.pushUndo();
      store.config.plate.style = val;
      store.requestRebuild(true);
    },
    isFormulaMode: () => store.config.plate.custom_bump_formula_enabled,
    onToggleFormula: (enabled) => {
      store.pushUndo();
      store.config.plate.custom_bump_formula_enabled = enabled;
      store.requestRebuild(true);
    },
    getFormula: () => store.config.plate.bump_formula_z,
    onFormulaChange: (val) => {
      store.config.plate.bump_formula_z = val;
      store.requestRebuild(false);
    },
    presetToFormula: () => plateStyleToFormula(store.config.plate),
    onStatusTip: setStatusTip,
    tr,
  });

  shapeStyleCard.append(shapeCombo.el, styleSep, styleCombo.el);
  mainWrap.appendChild(shapeStyleCard);

  // Card C: Plate Split & Interlocking Joints
  const splitCard = document.createElement('div');
  splitCard.className = 'card';
  const splitTitle = document.createElement('div');
  splitTitle.className = 'card-title';
  splitCard.appendChild(splitTitle);

  const splitRow = makeSelectRow<PlateSplitMode>(
    'editor.split_mode',
    [
      { value: 'auto', labelKey: 'plate.split_auto' },
      { value: 'single', labelKey: 'plate.split_single' },
      { value: 'half', labelKey: 'plate.split_half' },
      { value: 'tri', labelKey: 'plate.split_tri' },
      { value: 'quad', labelKey: 'plate.split_quad' },
      { value: 'hex', labelKey: 'plate.split_hex' },
      { value: 'hub_quad', labelKey: 'plate.split_hub_quad' },
    ],
    () => store.config.plate.split_mode as PlateSplitMode,
    (val) => {
      store.pushUndo();
      store.config.plate.split_mode = val;
      sync();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const jointModeRow = makeSelectRow<PlateJointMode>(
    'editor.dovetail',
    [
      { value: 'blind', labelKey: 'plate.joint_blind' },
      { value: 'through', labelKey: 'plate.joint_through' },
      { value: 'bowtie', labelKey: 'plate.joint_bowtie' },
    ],
    () => (store.config.plate.dovetail_mode || 'blind') as PlateJointMode,
    (val) => {
      store.pushUndo();
      store.config.plate.dovetail_mode = val;
      sync();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const jointDepthSlider = makeSliderSpin('editor.joint_depth', 2, 20, 0.5, () => store.config.plate.dovetail_depth_mm, (v) => {
    store.config.plate.dovetail_depth_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const seamAngleSlider = makeSliderSpin('plate.seam_angle', -90, 90, 1, () => store.config.plate.seam_angle_deg, (v) => {
    store.config.plate.seam_angle_deg = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, '°', setStatusTip);

  splitCard.append(splitRow.el, jointModeRow.el, jointDepthSlider.el, seamAngleSlider.el);
  mainWrap.appendChild(splitCard);

  // Card D: Rear Movement Housing, LED Halo & Wall Mount Hardware
  const hwCard = document.createElement('div');
  hwCard.className = 'card';
  const hwTitle = document.createElement('div');
  hwTitle.className = 'card-title';
  hwCard.appendChild(hwTitle);

  const movementRow = makeSelectRow<MovementHousingType>(
    'plate.movement_housing',
    [
      { value: 'standard_56', labelKey: 'plate.mov_standard' },
      { value: 'radio_70', labelKey: 'plate.mov_radio' },
      { value: 'pendulum', labelKey: 'plate.mov_pendulum' },
    ],
    () => store.config.plate.movement_type || 'standard_56',
    (val) => {
      store.pushUndo();
      store.config.plate.movement_type = val;
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const shaftLenRow = makeSelectRow<'13' | '18' | '22' | '28'>(
    'plate.shaft_length',
    [
      { value: '13', labelKey: 'plate.shaft_13' },
      { value: '18', labelKey: 'plate.shaft_18' },
      { value: '22', labelKey: 'plate.shaft_22' },
      { value: '28', labelKey: 'plate.shaft_28' },
    ],
    () => String(Math.round(store.config.plate.shaft_length_mm || 18)) as '13' | '18' | '22' | '28',
    (val) => {
      store.pushUndo();
      store.config.plate.shaft_length_mm = Number(val);
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const keyholeChk = makeCheckRow(
    'editor.keyhole',
    () => store.config.plate.keyhole_mount,
    (v) => {
      store.pushUndo();
      store.config.plate.keyhole_mount = v;
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const ledChk = makeCheckRow(
    'plate.led_channel',
    () => store.config.plate.led_channel,
    (v) => {
      store.pushUndo();
      store.config.plate.led_channel = v;
      sync();
      store.emitLiveTransform();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );
  const ledRadiusSlider = makeSliderSpin('plate.led_radius', 55, 280, 1, () => store.config.plate.led_channel_radius_mm, (v) => {
    store.config.plate.led_channel_radius_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const ledWidthSlider = makeSliderSpin('plate.led_width', 6, 18, 0.5, () => store.config.plate.led_channel_width_mm, (v) => {
    store.config.plate.led_channel_width_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const ledDepthSlider = makeSliderSpin('plate.led_depth', 2, 10, 0.5, () => store.config.plate.led_channel_depth_mm, (v) => {
    store.config.plate.led_channel_depth_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const standoffsChk = makeCheckRow(
    'plate.wall_standoffs',
    () => store.config.plate.wall_standoffs,
    (v) => {
      store.pushUndo();
      store.config.plate.wall_standoffs = v;
      sync();
      store.emitLiveTransform();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );
  const standoffHeightSlider = makeSliderSpin('plate.standoff_height', 1.5, 14, 0.5, () => store.config.plate.standoff_height_mm, (v) => {
    store.config.plate.standoff_height_mm = v;
    store.emitLiveTransform();
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  hwCard.append(
    movementRow.el,
    shaftLenRow.el,
    keyholeChk.el,
    ledChk.el,
    ledRadiusSlider.el,
    ledWidthSlider.el,
    ledDepthSlider.el,
    standoffsChk.el,
    standoffHeightSlider.el
  );
  mainWrap.appendChild(hwCard);

  // ==================== 2. BEZEL SECTION ====================
  const bezelCard = document.createElement('div');
  bezelCard.className = 'card';
  bezelCard.style.display = 'none';
  const bzCardTitle = document.createElement('div');
  bzCardTitle.className = 'card-title';
  bezelCard.appendChild(bzCardTitle);
  platePane.appendChild(bezelCard);

  const bzTopRow = document.createElement('div');
  bzTopRow.className = 'row';
  const bzColLbl = document.createElement('label');
  const bzColorPicker = makeModernColorPicker(
    () => store.config.plate.bezel.color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.config.plate.bezel.color_hex = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  bzTopRow.append(bzColLbl, Object.assign(document.createElement('div'), { className: 'spacer' }), bzColorPicker.el);

  const bzDisabled = document.createElement('div');
  bzDisabled.className = 'disabled-placeholder';

  const bzCond = document.createElement('div');
  bzCond.className = 'conditional-body';
  const bzProfileRow = makeSelectRow<'beveled' | 'flat' | 'stepped' | 'grooved'>(
    'plate.bezel_profile',
    [
      { value: 'beveled', labelKey: 'plate.bz_beveled' },
      { value: 'flat', labelKey: 'plate.bz_flat' },
      { value: 'stepped', labelKey: 'plate.bz_stepped' },
      { value: 'grooved', labelKey: 'plate.bz_grooved' },
    ],
    () => store.config.plate.bezel.profile,
    (val) => {
      store.pushUndo();
      store.config.plate.bezel.profile = val;
      sync();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );
  const bzWidthSlider = makeSliderSpin('editor.rim_width', 4, 55, 0.5, () => store.config.plate.bezel.width_mm, (v) => {
    store.config.plate.bezel.width_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const bzHeightSlider = makeSliderSpin('editor.height', 1, 16, 0.5, () => store.config.plate.bezel.height_mm, (v) => {
    store.config.plate.bezel.height_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const bzZSlider = makeSliderSpin('editor.z_offset', -6, 10, 0.5, () => store.config.plate.bezel.z_offset_mm, (v) => {
    store.config.plate.bezel.z_offset_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const bzBevelSlider = makeSliderSpin('editor.bevel', 0.2, 6, 0.2, () => store.config.plate.bezel.bevel_mm, (v) => {
    store.config.plate.bezel.bevel_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  bzCond.append(bzProfileRow.el, bzWidthSlider.el, bzHeightSlider.el, bzZSlider.el, bzBevelSlider.el);
  bezelCard.append(bzTopRow, bzDisabled, bzCond);

  // ==================== 3. CENTER CAP SECTION ====================
  const capCard = document.createElement('div');
  capCard.className = 'card';
  capCard.style.display = 'none';
  const capCardTitle = document.createElement('div');
  capCardTitle.className = 'card-title';
  capCard.appendChild(capCardTitle);
  platePane.appendChild(capCard);

  const capTopRow = document.createElement('div');
  capTopRow.className = 'row';
  const capColLbl = document.createElement('label');
  const capColorPicker = makeModernColorPicker(
    () => store.config.plate.center_cap.color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.config.plate.center_cap.color_hex = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  capTopRow.append(capColLbl, Object.assign(document.createElement('div'), { className: 'spacer' }), capColorPicker.el);

  const capDisabled = document.createElement('div');
  capDisabled.className = 'disabled-placeholder';

  const capCond = document.createElement('div');
  capCond.className = 'conditional-body';
  const capProfileRow = makeSelectRow<'domed' | 'beveled' | 'flat'>(
    'plate.cap_profile',
    [
      { value: 'domed', labelKey: 'plate.cap_domed' },
      { value: 'beveled', labelKey: 'plate.cap_beveled' },
      { value: 'flat', labelKey: 'plate.bz_flat' },
    ],
    () => store.config.plate.center_cap.profile,
    (val) => {
      store.pushUndo();
      store.config.plate.center_cap.profile = val;
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );
  const capDiamSlider = makeSliderSpin('editor.diameter', 10, 44, 0.5, () => store.config.plate.center_cap.diameter_mm, (v) => {
    store.config.plate.center_cap.diameter_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const capHeightSlider = makeSliderSpin('editor.height', 1.2, 10, 0.2, () => store.config.plate.center_cap.height_mm, (v) => {
    store.config.plate.center_cap.height_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const capInnerSlider = makeSliderSpin('plate.cap_inner_diam', 5.0, 26.0, 0.2, () => store.config.plate.center_cap.inner_diam_mm, (v) => {
    store.config.plate.center_cap.inner_diam_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const capStemSlider = makeSliderSpin('plate.cap_stem_depth', 0.8, 8.0, 0.2, () => store.config.plate.center_cap.stem_depth_mm, (v) => {
    store.config.plate.center_cap.stem_depth_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  capCond.append(capProfileRow.el, capDiamSlider.el, capHeightSlider.el, capInnerSlider.el, capStemSlider.el);
  capCard.append(capTopRow, capDisabled, capCond);

  const allSliders = [
    diamSlider, aspectSlider, thickSlider, bevelSlider, colorSplitZSlider,
    shapeRimSlider, shapeLobesSlider, styleDepthSlider, styleRimSlider, styleLobesSlider,
    jointDepthSlider, seamAngleSlider,
    ledRadiusSlider, ledWidthSlider, ledDepthSlider, standoffHeightSlider,
    bzWidthSlider, bzHeightSlider, bzZSlider, bzBevelSlider,
    capDiamSlider, capHeightSlider, capInnerSlider, capStemSlider,
  ];
  const allSelects = [splitRow, jointModeRow, movementRow, shaftLenRow, bzProfileRow, capProfileRow];
  const allChecks = [keyholeChk, ledChk, standoffsChk];

  const sync = () => {
    const pc = store.config.plate;
    mainWrap.style.display = activeSub === 'plate' ? 'block' : 'none';
    bezelCard.style.display = activeSub === 'bezel' ? 'block' : 'none';
    capCard.style.display = activeSub === 'cap' ? 'block' : 'none';

    const bzCb = subTabs.checkboxes.get('bezel');
    if (bzCb) bzCb.checked = pc.bezel.visible;
    const capCb = subTabs.checkboxes.get('cap');
    if (capCb) capCb.checked = pc.center_cap.visible;

    color1Picker.sync();
    color2Picker.sync();
    color2Row.style.display = pc.color_split_depth_mm > 0.05 ? 'flex' : 'none';

    shapeCombo.sync();
    styleCombo.sync();
    allSliders.forEach((s) => s.sync());
    allSelects.forEach((s) => s.sync());
    allChecks.forEach((c) => c.sync());

    const isSplit = pc.split_mode !== 'single';
    jointModeRow.el.style.display = isSplit ? '' : 'none';
    jointDepthSlider.el.style.display = isSplit && pc.dovetail_mode !== 'through' ? '' : 'none';
    seamAngleSlider.el.style.display = isSplit ? '' : 'none';

    ledRadiusSlider.el.style.display = pc.led_channel ? '' : 'none';
    ledWidthSlider.el.style.display = pc.led_channel ? '' : 'none';
    ledDepthSlider.el.style.display = pc.led_channel ? '' : 'none';
    standoffHeightSlider.el.style.display = pc.wall_standoffs ? '' : 'none';

    // Bezel visibility
    const bzOn = pc.bezel.visible;
    bzCond.classList.toggle('is-hidden', !bzOn);
    bzTopRow.style.display = bzOn ? 'flex' : 'none';
    bzDisabled.style.display = bzOn ? 'none' : 'block';
    bzColorPicker.sync();
    bzBevelSlider.el.style.display = pc.bezel.profile === 'beveled' ? '' : 'none';

    // Center cap visibility
    const capOn = pc.center_cap.visible;
    capCond.classList.toggle('is-hidden', !capOn);
    capTopRow.style.display = capOn ? 'flex' : 'none';
    capDisabled.style.display = capOn ? 'none' : 'block';
    capColorPicker.sync();
  };

  const retranslate = () => {
    subTabs.retranslate();
    dimsTitle.textContent = tr('plate.grp_dims_colors');
    shapeStyleTitle.textContent = tr('editor.grp_shape_style');
    splitTitle.textContent = tr('editor.grp_split_colors');
    hwTitle.textContent = tr('plate.grp_back_hardware');
    bzCardTitle.textContent = tr('plate.grp_bezel');
    capCardTitle.textContent = tr('plate.grp_cap');
    color1Lbl.textContent = tr('editor.color1');
    color2Lbl.textContent = tr('editor.color2');
    bzColLbl.textContent = tr('editor.color1');
    capColLbl.textContent = tr('editor.color1');
    bzDisabled.textContent = tr('editor.disabled');
    capDisabled.textContent = tr('editor.disabled');
    allSliders.forEach((s) => s.retranslate());
    allSelects.forEach((s) => s.retranslate());
    allChecks.forEach((c) => c.retranslate());
    sync();
  };

  retranslate();

  return {
    sync,
    retranslate,
    setSubTab: (sub) => {
      activeSub = sub;
      subTabs.setActive(sub);
      onSubChange(sub);
      sync();
    },
  };
}
