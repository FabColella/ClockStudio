import {
  computeHandPhysics,
  handCenterlineToFormula,
  handWidthToFormula,
  solveBalancedTailLength,
} from '../../geometry/handsEngine';
import { tr } from '../../i18n/translator';
import {
  FILAMENT_MATERIALS,
  HandCenterlinePreset,
  HandKind,
  HandShaftType,
  HandTipPreset,
  HandWidthPreset,
  MovementTorqueType,
} from '../../models/config';
import { AppStore } from '../../state/store';
import { renderIconSvg } from '../icons';
import { makeModernColorPicker } from '../widgets/colorPicker';
import { makeFormulaCombobox } from '../widgets/formulaCombobox';
import { makeCheckRow, makeSelectRow } from '../widgets/selectRow';
import { makeSliderSpin } from '../widgets/sliderSpin';
import { makeCheckableSubTabBar } from '../widgets/subTabBar';

export interface HandsTabHandle {
  sync: () => void;
  retranslate: () => void;
  setHandKind: (kind: HandKind) => void;
}

export function mountHandsTab(
  handsPane: HTMLElement,
  store: AppStore,
  setStatusTip: (msg: string) => void,
  onHandKindChange: (kind: HandKind) => void
): HandsTabHandle {
  let activeHandKind: HandKind = 'minute';

  const commitHands = (fn: () => void, immediate = false) => {
    store.pushUndo();
    fn();
    store.emitConfigChanged();
    store.requestRebuild(immediate);
  };

  const captureSnap = () => JSON.stringify(store.config);
  const finishCommit = (beforeSnap: string) => {
    if (beforeSnap) store.pushUndoSnapshot(beforeSnap);
    store.emitConfigChanged();
    store.requestRebuild(true);
  };

  const handSubTabs = makeCheckableSubTabBar<HandKind>(
    (['hour', 'minute', 'second'] as HandKind[]).map((k) => ({
      id: k,
      labelKey: `hands.${k}`,
      tipKey: `tips.hands.sub_${k}`,
      checked: store.config.hands[k].visible,
      onToggle: (checked) => {
        commitHands(() => {
          store.config.hands[k].visible = checked;
        }, true);
        sync();
      },
    })),
    activeHandKind,
    (k) => {
      activeHandKind = k;
      handSubTabs.setActive(k);
      onHandKindChange(k);
      sync();
    },
    setStatusTip
  );
  handSubTabs.el.style.marginBottom = '10px';
  handsPane.appendChild(handSubTabs.el);

  // Card 1: Profile, Formulas & Ornament
  const profileCard = document.createElement('div');
  profileCard.className = 'card';
  const profileTitle = document.createElement('div');
  profileTitle.className = 'card-title';
  profileCard.appendChild(profileTitle);
  handsPane.appendChild(profileCard);

  const topColorRow = document.createElement('div');
  topColorRow.className = 'row';
  const colorLbl = document.createElement('label');
  const handColorPicker = makeModernColorPicker(
    () => store.config.hands[activeHandKind].color_hex,
    () => store.config.printer.available_colors,
    (hex) => {
      commitHands(() => {
        store.config.hands[activeHandKind].color_hex = hex;
      });
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  topColorRow.append(colorLbl, Object.assign(document.createElement('div'), { className: 'spacer' }), handColorPicker.el);

  const disabledLbl = document.createElement('div');
  disabledLbl.className = 'disabled-placeholder';

  const handCondWrap = document.createElement('div');
  handCondWrap.className = 'conditional-body';

  const hWaveAmp = makeSliderSpin('hands.wave_amp', 0, 22, 0.5, () => store.config.hands[activeHandKind].wave_amplitude_mm, (v) => {
    store.config.hands[activeHandKind].wave_amplitude_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hWaveFreq = makeSliderSpin('hands.wave_freq', 0.5, 8, 0.25, () => store.config.hands[activeHandKind].wave_frequency, (v) => {
    store.config.hands[activeHandKind].wave_frequency = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, '×', setStatusTip);
  const hWaveEnd = makeSliderSpin('hands.wave_end', 0.2, 0.95, 0.05, () => store.config.hands[activeHandKind].wave_end_t, (v) => {
    store.config.hands[activeHandKind].wave_end_t = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, '', setStatusTip);
  const hSpiralTurns = makeSliderSpin('hands.spiral_turns', -4, 4, 0.25, () => store.config.hands[activeHandKind].spiral_turns, (v) => {
    store.config.hands[activeHandKind].spiral_turns = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, '', setStatusTip);
  const hSwellPos = makeSliderSpin('hands.swell_pos', 0.15, 0.85, 0.05, () => store.config.hands[activeHandKind].swell_pos, (v) => {
    store.config.hands[activeHandKind].swell_pos = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, '', setStatusTip);
  const hSwellAmt = makeSliderSpin('hands.swell_amt', 0, 24, 0.5, () => store.config.hands[activeHandKind].swell_amount, (v) => {
    store.config.hands[activeHandKind].swell_amount = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const getActiveCenterPreset = (): HandCenterlinePreset => {
    const hc = store.config.hands[activeHandKind];
    return (
      hc.centerline_preset ??
      (hc.preset === 'wiggly_straight' ? 'wiggly_straight' : hc.preset === 'spiral' ? 'spiral' : 'straight')
    );
  };
  const getActiveWidthPreset = (): HandWidthPreset => {
    const hc = store.config.hands[activeHandKind];
    return (
      hc.width_preset ??
      (hc.preset === 'baton' ? 'baton' : hc.preset === 'swell_taper' ? 'swell_taper' : 'taper')
    );
  };

  const handCenterCombo = makeFormulaCombobox<HandCenterlinePreset>({
    labelKey: 'hands.centerline',
    tipKey: 'tips.hands.centerline',
    hintKey: 'hands.formula_hint',
    toggleTipKey: 'hands.advanced_mode',
    options: [
      { value: 'straight', labelKey: 'hands.centerline_straight' },
      { value: 'wiggly_straight', labelKey: 'hands.centerline_wiggly_straight' },
      { value: 'serpentine', labelKey: 'hands.centerline_serpentine' },
      { value: 'spiral', labelKey: 'hands.centerline_spiral' },
    ],
    presetControls: {
      wiggly_straight: [hWaveAmp.el, hWaveFreq.el, hWaveEnd.el],
      serpentine: [hWaveAmp.el, hWaveFreq.el],
      spiral: [hSpiralTurns.el],
    },
    getContextKey: () => activeHandKind,
    getPreset: getActiveCenterPreset,
    onPresetChange: (v) => {
      commitHands(() => (store.config.hands[activeHandKind].centerline_preset = v), true);
      sync();
    },
    isFormulaMode: () => {
      const hc = store.config.hands[activeHandKind];
      return Boolean(hc.centerline_formula_enabled ?? hc.advanced_mode);
    },
    onToggleFormula: (enabled) => {
      commitHands(() => (store.config.hands[activeHandKind].centerline_formula_enabled = enabled), true);
      sync();
    },
    getFormula: () => store.config.hands[activeHandKind].formula_centerline,
    onFormulaChange: (val) => {
      store.config.hands[activeHandKind].formula_centerline = val;
      store.requestRebuild(false);
      refreshAdvisor();
    },
    presetToFormula: () => handCenterlineToFormula(store.config.hands[activeHandKind]),
    onStatusTip: setStatusTip,
    tr,
  });

  const sep1 = document.createElement('hr');
  sep1.className = 'subframe-sep';

  const handWidthCombo = makeFormulaCombobox<HandWidthPreset>({
    labelKey: 'hands.width',
    tipKey: 'tips.hands.width',
    hintKey: 'hands.formula_hint',
    toggleTipKey: 'hands.advanced_mode',
    options: [
      { value: 'taper', labelKey: 'hands.width_taper' },
      { value: 'baton', labelKey: 'hands.width_baton' },
      { value: 'swell_taper', labelKey: 'hands.width_swell_taper' },
      { value: 'dauphine', labelKey: 'hands.width_dauphine' },
      { value: 'cathedral', labelKey: 'hands.width_cathedral' },
      { value: 'spade', labelKey: 'hands.width_spade' },
    ],
    presetControls: {
      swell_taper: [hSwellPos.el, hSwellAmt.el],
      cathedral: [hSwellAmt.el],
      spade: [hSwellAmt.el],
    },
    getContextKey: () => activeHandKind,
    getPreset: getActiveWidthPreset,
    onPresetChange: (v) => {
      commitHands(() => (store.config.hands[activeHandKind].width_preset = v), true);
      sync();
    },
    isFormulaMode: () => {
      const hc = store.config.hands[activeHandKind];
      return Boolean(hc.width_formula_enabled ?? hc.advanced_mode);
    },
    onToggleFormula: (enabled) => {
      commitHands(() => (store.config.hands[activeHandKind].width_formula_enabled = enabled), true);
      sync();
    },
    getFormula: () => store.config.hands[activeHandKind].formula_width,
    onFormulaChange: (val) => {
      store.config.hands[activeHandKind].formula_width = val;
      store.requestRebuild(false);
      refreshAdvisor();
    },
    presetToFormula: () => handWidthToFormula(store.config.hands[activeHandKind]),
    onStatusTip: setStatusTip,
    tr,
  });

  const sep2 = document.createElement('hr');
  sep2.className = 'subframe-sep';

  const getTipPreset = (): HandTipPreset => {
    const hc = store.config.hands[activeHandKind];
    const tipOn = Boolean(hc.tip_circle_enabled ?? (hc.preset === 'tip_circle' || hc.tip_circle_diam_mm > 0.5));
    return hc.tip_preset ?? (tipOn ? (hc.tip_circle_hole_mm > 0.4 ? 'hollow_ring' : 'solid_disc') : 'none');
  };

  const tipPresetRow = makeSelectRow<HandTipPreset>(
    'hands.tip_preset',
    [
      { value: 'none', labelKey: 'hands.tip_none' },
      { value: 'hollow_ring', labelKey: 'hands.tip_hollow_ring' },
      { value: 'solid_disc', labelKey: 'hands.tip_solid_disc' },
      { value: 'breguet_moon', labelKey: 'hands.tip_breguet_moon' },
      { value: 'arrow_tip', labelKey: 'hands.tip_arrow_tip' },
      { value: 'tail_ring', labelKey: 'hands.tip_tail_ring' },
      { value: 'tail_disc', labelKey: 'hands.tip_tail_disc' },
    ],
    getTipPreset,
    (val) => {
      commitHands(() => {
        const hc = store.config.hands[activeHandKind];
        hc.tip_preset = val;
        hc.tip_circle_enabled = val !== 'none';
        if (val !== 'none' && hc.tip_circle_diam_mm <= 0.5) {
          hc.tip_circle_diam_mm = Math.max(10, hc.base_width_mm * 1.8);
        }
        if ((val === 'hollow_ring' || val === 'tail_ring' || val === 'breguet_moon') && hc.tip_circle_hole_mm <= 0.5) {
          hc.tip_circle_hole_mm = hc.tip_circle_diam_mm * 0.52;
        }
      }, true);
      sync();
    },
    undefined,
    setStatusTip
  );

  const hTipDiam = makeSliderSpin('hands.tip_circle_diam', 2, 34, 0.5, () => store.config.hands[activeHandKind].tip_circle_diam_mm, (v) => {
    store.config.hands[activeHandKind].tip_circle_diam_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hTipHole = makeSliderSpin('hands.tip_circle_hole', 0, 26, 0.5, () => store.config.hands[activeHandKind].tip_circle_hole_mm, (v) => {
    store.config.hands[activeHandKind].tip_circle_hole_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hTipPos = makeSliderSpin('hands.tip_circle_pos', 0.2, 0.98, 0.02, () => store.config.hands[activeHandKind].tip_circle_pos, (v) => {
    store.config.hands[activeHandKind].tip_circle_pos = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, '', setStatusTip);

  const sep3 = document.createElement('hr');
  sep3.className = 'subframe-sep';

  const skeletonChk = makeCheckRow(
    'hands.skeleton_cutout',
    () => Boolean(store.config.hands[activeHandKind].skeleton_cutout),
    (v) => {
      commitHands(() => (store.config.hands[activeHandKind].skeleton_cutout = v), true);
      sync();
    },
    undefined,
    setStatusTip
  );
  const skeletonWallSlider = makeSliderSpin('hands.skeleton_wall', 0.8, 5.0, 0.2, () => store.config.hands[activeHandKind].skeleton_wall_mm ?? 1.6, (v) => {
    store.config.hands[activeHandKind].skeleton_wall_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const ridgeSlider = makeSliderSpin('hands.ridge_height', 0, 2.5, 0.1, () => store.config.hands[activeHandKind].ridge_height_mm ?? 0, (v) => {
    store.config.hands[activeHandKind].ridge_height_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  handCondWrap.append(
    handCenterCombo.el,
    sep1,
    handWidthCombo.el,
    sep2,
    tipPresetRow.el,
    hTipDiam.el,
    hTipHole.el,
    hTipPos.el,
    sep3,
    skeletonChk.el,
    skeletonWallSlider.el,
    ridgeSlider.el
  );
  profileCard.append(topColorRow, disabledLbl, handCondWrap);

  // Card 2: Dimensions
  const dimsCard = document.createElement('div');
  dimsCard.className = 'card';
  const dimsTitle = document.createElement('div');
  dimsTitle.className = 'card-title';
  dimsCard.appendChild(dimsTitle);

  const hLenSlider = makeSliderSpin('hands.length', 20, 320, 1, () => store.config.hands[activeHandKind].length_mm, (v) => {
    store.config.hands[activeHandKind].length_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hTailSlider = makeSliderSpin('hands.tail_length', 0, 95, 0.5, () => store.config.hands[activeHandKind].tail_length_mm, (v) => {
    store.config.hands[activeHandKind].tail_length_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hBaseWSlider = makeSliderSpin('hands.base_width', 1.5, 34, 0.5, () => store.config.hands[activeHandKind].base_width_mm, (v) => {
    store.config.hands[activeHandKind].base_width_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hTipWSlider = makeSliderSpin('hands.tip_width', 0.8, 22, 0.2, () => store.config.hands[activeHandKind].tip_width_mm, (v) => {
    store.config.hands[activeHandKind].tip_width_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hThickSlider = makeSliderSpin('hands.thickness', 0.8, 8, 0.1, () => store.config.hands[activeHandKind].thickness_mm, (v) => {
    store.config.hands[activeHandKind].thickness_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  dimsCard.append(hLenSlider.el, hTailSlider.el, hBaseWSlider.el, hTipWSlider.el, hThickSlider.el);
  handsPane.appendChild(dimsCard);

  // Card 3: Weight & Torque Advisor + Auto-Balance Button
  const advisorCard = document.createElement('div');
  advisorCard.className = 'card';
  const advisorTitle = document.createElement('div');
  advisorTitle.className = 'card-title';
  const advisorStatus = document.createElement('div');
  advisorStatus.style.fontWeight = '600';
  advisorStatus.style.marginBottom = '6px';
  const advisorStats = document.createElement('div');
  advisorStats.style.fontSize = '12px';
  advisorStats.style.lineHeight = '1.5';
  const advisorTips = document.createElement('div');
  advisorTips.style.fontSize = '12px';
  advisorTips.style.marginTop = '6px';
  advisorTips.style.opacity = '0.9';

  const matRow = makeSelectRow<string>(
    'hands.material',
    FILAMENT_MATERIALS.map((m) => ({ value: String(m.density), labelKey: m.labelKey })),
    () => {
      const cur = store.config.hands.filament_density_g_cm3;
      const best = FILAMENT_MATERIALS.reduce((a, b) =>
        Math.abs(b.density - cur) < Math.abs(a.density - cur) ? b : a
      );
      return String(best.density);
    },
    (val) => {
      commitHands(() => {
        store.config.hands.filament_density_g_cm3 = Number(val);
      });
      refreshAdvisor();
    },
    undefined,
    setStatusTip
  );
  matRow.el.style.marginTop = '8px';

  const btnAutoBalance = document.createElement('button');
  btnAutoBalance.type = 'button';
  btnAutoBalance.className = 'btn btn-primary';
  btnAutoBalance.style.width = '100%';
  btnAutoBalance.style.justifyContent = 'center';
  btnAutoBalance.style.marginTop = '8px';
  btnAutoBalance.addEventListener('mouseenter', () => setStatusTip(tr('tips.hands.auto_balance')));
  btnAutoBalance.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  btnAutoBalance.addEventListener('click', () => {
    commitHands(() => {
      const hc = store.config.hands[activeHandKind];
      const sol = solveBalancedTailLength(activeHandKind, hc, store.config.hands);
      hc.tail_length_mm = sol.tailLengthMm;
      if (sol.enableTailDisc) {
        hc.tip_preset = 'tail_disc';
        hc.tip_circle_enabled = true;
        hc.tip_circle_diam_mm = sol.tailDiscDiamMm;
      }
    }, true);
    sync();
  });

  advisorCard.append(advisorTitle, advisorStatus, advisorStats, advisorTips, matRow.el, btnAutoBalance);
  handsPane.appendChild(advisorCard);

  // Card 4: Mechanism & Shaft Attachment
  const attachCard = document.createElement('div');
  attachCard.className = 'card';
  const attachTitle = document.createElement('div');
  attachTitle.className = 'card-title';
  attachCard.appendChild(attachTitle);

  const torqueRow = makeSelectRow<MovementTorqueType>(
    'hands.movement_torque',
    [
      { value: 'standard', labelKey: 'hands.torque_standard' },
      { value: 'high_torque', labelKey: 'hands.torque_high' },
    ],
    () => store.config.hands.movement_torque,
    (val) => {
      commitHands(() => (store.config.hands.movement_torque = val));
      refreshAdvisor();
    },
    undefined,
    setStatusTip
  );

  const shaftRow = makeSelectRow<HandShaftType>(
    'hands.shaft_type',
    [
      { value: 'euroshaft', labelKey: 'hands.shaft_euroshaft' },
      { value: 'round', labelKey: 'hands.shaft_round' },
    ],
    () => store.config.hands.attachment.shaft_type,
    (st) => {
      commitHands(() => {
        store.config.hands.attachment.shaft_type = st;
        if (st === 'euroshaft') {
          store.config.hands.attachment.hour_hole_mm = 5.0;
          store.config.hands.attachment.minute_hole_w_mm = 3.5;
          store.config.hands.attachment.minute_hole_h_mm = 2.8;
          store.config.hands.attachment.second_hole_mm = 0.8;
        } else {
          store.config.hands.attachment.hour_hole_mm = 5.5;
          store.config.hands.attachment.minute_hole_w_mm = 3.6;
          store.config.hands.attachment.minute_hole_h_mm = 3.6;
          store.config.hands.attachment.second_hole_mm = 0.8;
        }
      }, true);
      sync();
    },
    undefined,
    setStatusTip
  );

  const secModeRow = makeSelectRow<'pin' | 'hole'>(
    'hands.second_mode',
    [
      { value: 'pin', labelKey: 'hands.second_mode_pin' },
      { value: 'hole', labelKey: 'hands.second_mode_hole' },
    ],
    () => store.config.hands.attachment.second_attachment_mode,
    (val) => {
      commitHands(() => (store.config.hands.attachment.second_attachment_mode = val), true);
      sync();
    },
    undefined,
    setStatusTip
  );

  const hHourHole = makeSliderSpin('hands.hour_hole', 3.0, 8.0, 0.05, () => store.config.hands.attachment.hour_hole_mm, (v) => {
    store.config.hands.attachment.hour_hole_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hMinHoleW = makeSliderSpin('hands.minute_hole_w', 2.0, 6.0, 0.05, () => store.config.hands.attachment.minute_hole_w_mm, (v) => {
    store.config.hands.attachment.minute_hole_w_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hMinHoleH = makeSliderSpin('hands.minute_hole_h', 1.8, 6.0, 0.05, () => store.config.hands.attachment.minute_hole_h_mm, (v) => {
    store.config.hands.attachment.minute_hole_h_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hSecHole = makeSliderSpin('hands.second_hole', 0.5, 2.0, 0.05, () => store.config.hands.attachment.second_hole_mm, (v) => {
    store.config.hands.attachment.second_hole_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hSecPinDiam = makeSliderSpin('hands.second_pin_diam', 0.4, 2.0, 0.05, () => store.config.hands.attachment.second_pin_diam_mm, (v) => {
    store.config.hands.attachment.second_pin_diam_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hSecPinLen = makeSliderSpin('hands.second_pin_length', 1.5, 12.0, 0.25, () => store.config.hands.attachment.second_pin_length_mm, (v) => {
    store.config.hands.attachment.second_pin_length_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hCollarD = makeSliderSpin('hands.collar_diam', 6.0, 24.0, 0.5, () => store.config.hands.attachment.collar_diameter_mm, (v) => {
    store.config.hands.attachment.collar_diameter_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hCollarH = makeSliderSpin('hands.collar_height', 0.0, 8.0, 0.25, () => store.config.hands.attachment.collar_height_mm, (v) => {
    store.config.hands.attachment.collar_height_mm = v;
    store.requestRebuild(false);
    refreshAdvisor();
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const hClearance = makeSliderSpin('hands.clearance', 0.0, 0.6, 0.02, () => store.config.hands.attachment.clearance_mm, (v) => {
    store.config.hands.attachment.clearance_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const btnResetAttach = document.createElement('button');
  btnResetAttach.type = 'button';
  btnResetAttach.className = 'btn';
  btnResetAttach.style.width = '100%';
  btnResetAttach.style.justifyContent = 'center';
  btnResetAttach.style.marginTop = '8px';
  btnResetAttach.addEventListener('click', () => {
    commitHands(() => {
      Object.assign(store.config.hands.attachment, {
        shaft_type: 'euroshaft',
        hour_hole_mm: 5.0,
        minute_hole_w_mm: 3.5,
        minute_hole_h_mm: 2.8,
        second_hole_mm: 0.8,
        collar_diameter_mm: 12.0,
        collar_height_mm: 2.5,
        clearance_mm: 0.15,
      });
    }, true);
    sync();
  });

  attachCard.append(
    torqueRow.el,
    shaftRow.el,
    secModeRow.el,
    hHourHole.el,
    hMinHoleW.el,
    hMinHoleH.el,
    hSecHole.el,
    hSecPinDiam.el,
    hSecPinLen.el,
    hCollarD.el,
    hCollarH.el,
    hClearance.el,
    btnResetAttach
  );
  handsPane.appendChild(attachCard);

  const allSliders = [
    hWaveAmp, hWaveFreq, hWaveEnd, hSpiralTurns, hSwellPos, hSwellAmt,
    hTipDiam, hTipHole, hTipPos, skeletonWallSlider, ridgeSlider,
    hLenSlider, hTailSlider, hBaseWSlider, hTipWSlider, hThickSlider,
    hHourHole, hMinHoleW, hMinHoleH, hSecHole, hSecPinDiam, hSecPinLen,
    hCollarD, hCollarH, hClearance,
  ];
  const allSelects = [tipPresetRow, matRow, torqueRow, shaftRow, secModeRow];

  const refreshAdvisor = () => {
    const hc = store.config.hands[activeHandKind];
    const phys = computeHandPhysics(activeHandKind, hc, store.config.hands);
    advisorStatus.textContent =
      phys.status === 'ok'
        ? tr('hands.status_ok')
        : phys.status === 'warn'
          ? tr('hands.status_warn')
          : tr('hands.status_overload');
    advisorStatus.style.color =
      phys.status === 'ok' ? '#16a34a' : phys.status === 'warn' ? '#d97706' : '#dc2626';
    advisorStats.innerHTML =
      `${tr('hands.mass_label')}: <b>${phys.massG.toFixed(2)} g</b> / ${phys.maxMassG.toFixed(1)} g<br/>` +
      `${tr('hands.unbalance_label')}: <b>${phys.unbalanceGCm.toFixed(2)} g·cm</b> / ${phys.maxUnbalanceGCm.toFixed(1)} g·cm<br/>` +
      `${tr('hands.length_label')}: <b>${phys.lengthMm.toFixed(0)} mm</b> / ${phys.maxLengthMm.toFixed(0)} mm`;
    advisorTips.textContent = phys.adviceKeys.map((k) => tr(k)).join(' ');
  };

  const sync = () => {
    const hc = store.config.hands[activeHandKind];
    const at = store.config.hands.attachment;
    (['hour', 'minute', 'second'] as HandKind[]).forEach((k) => {
      const cb = handSubTabs.checkboxes.get(k);
      if (cb) cb.checked = store.config.hands[k].visible;
    });
    handSubTabs.setActive(activeHandKind);

    const vis = hc.visible;
    topColorRow.style.display = vis ? 'flex' : 'none';
    disabledLbl.style.display = vis ? 'none' : 'block';
    handCondWrap.classList.toggle('is-hidden', !vis);
    dimsCard.style.display = vis ? 'block' : 'none';
    advisorCard.style.display = vis ? 'block' : 'none';

    handColorPicker.sync();
    handCenterCombo.sync();
    handWidthCombo.sync();
    allSliders.forEach((s) => s.sync());
    allSelects.forEach((s) => s.sync());
    skeletonChk.sync();

    const tipPreset = getTipPreset();
    hTipDiam.el.style.display = tipPreset !== 'none' ? '' : 'none';
    hTipHole.el.style.display =
      tipPreset === 'hollow_ring' || tipPreset === 'tail_ring' || tipPreset === 'breguet_moon' ? '' : 'none';
    hTipPos.el.style.display =
      tipPreset === 'hollow_ring' ||
      tipPreset === 'solid_disc' ||
      tipPreset === 'breguet_moon' ||
      tipPreset === 'arrow_tip'
        ? ''
        : 'none';

    skeletonWallSlider.el.style.display = hc.skeleton_cutout ? '' : 'none';
    hTipWSlider.el.style.display =
      !hc.width_formula_enabled && getActiveWidthPreset() === 'baton' ? 'none' : '';

    shaftRow.el.style.display = activeHandKind === 'minute' ? '' : 'none';
    hHourHole.el.style.display = activeHandKind === 'hour' ? '' : 'none';
    hMinHoleW.el.style.display = activeHandKind === 'minute' ? '' : 'none';
    hMinHoleH.el.style.display =
      activeHandKind === 'minute' && at.shaft_type === 'euroshaft' ? '' : 'none';
    secModeRow.el.style.display = activeHandKind === 'second' ? '' : 'none';
    hSecHole.el.style.display =
      activeHandKind === 'second' && at.second_attachment_mode === 'hole' ? '' : 'none';
    hSecPinDiam.el.style.display =
      activeHandKind === 'second' && at.second_attachment_mode === 'pin' ? '' : 'none';
    hSecPinLen.el.style.display =
      activeHandKind === 'second' && at.second_attachment_mode === 'pin' ? '' : 'none';

    refreshAdvisor();
  };

  const retranslate = () => {
    handSubTabs.retranslate();
    colorLbl.textContent = tr('editor.color1');
    disabledLbl.textContent = tr('editor.disabled');
    profileTitle.textContent = tr('hands.grp_style');
    dimsTitle.textContent = tr('hands.grp_dims');
    advisorTitle.textContent = tr('hands.grp_advisor');
    attachTitle.textContent = tr('hands.grp_attachment');
    btnAutoBalance.innerHTML = `${renderIconSvg('scale', 15)}<span>${tr('hands.auto_balance')}</span>`;
    btnResetAttach.textContent = tr('hands.reset_standard');
    allSliders.forEach((s) => s.retranslate());
    allSelects.forEach((s) => s.retranslate());
    skeletonChk.retranslate();
    sync();
  };

  retranslate();

  return {
    sync,
    retranslate,
    setHandKind: (k) => {
      activeHandKind = k;
      handSubTabs.setActive(k);
      onHandKindChange(k);
      sync();
    },
  };
}
