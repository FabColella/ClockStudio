import { tr } from '../../i18n/translator';
import { MinuteTrackStyle, PlateConfig, PlateCutMode, TickShape } from '../../models/config';
import { AppStore } from '../../state/store';
import { makeClockDialSelector } from '../widgets/clockDialSelector';
import { makeModernColorPicker } from '../widgets/colorPicker';
import { IconButton } from '../widgets/iconButton';
import { makeCheckRow, makeSelectRow } from '../widgets/selectRow';
import { makeSliderSpin } from '../widgets/sliderSpin';
import { makeCheckableSubTabBar } from '../widgets/subTabBar';

export interface NumbersTabHandle {
  sync: () => void;
  retranslate: () => void;
  setSubTab: (which: 'num' | 'tick' | 'track') => void;
}

const PLATE_CUT_OPTIONS: Array<{ value: PlateCutMode; labelKey: string }> = [
  { value: 'auto', labelKey: 'editor.plate_cut_auto' },
  { value: 'front', labelKey: 'editor.plate_cut_front' },
  { value: 'back', labelKey: 'editor.plate_cut_back' },
  { value: 'through', labelKey: 'editor.plate_cut_through' },
  { value: 'none', labelKey: 'editor.plate_cut_none' },
];

function computePlatePerimeterRadius(plate: PlateConfig, thetaRad: number): number {
  const R = plate.diameter_mm * 0.5;
  const c = Math.cos(thetaRad);
  const s = Math.sin(thetaRad);
  const lobes = Math.max(5, Math.round(plate.scallop_lobes || 12));
  let rr = R;
  if (plate.shape === 'rect') {
    const n = 10;
    rr = R / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), 1 / n);
  } else if (plate.shape === 'squircle') {
    const n = 4;
    rr = R / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), 1 / n);
  } else if (plate.shape === 'arch') {
    if (s >= 0) {
      rr = R * 0.92;
    } else {
      const n = 10;
      rr = (R * 0.92) / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), 1 / n);
    }
  } else if (plate.shape === 'hexagon' || plate.shape === 'octagon' || plate.shape === 'dodecagon') {
    const sides = plate.shape === 'hexagon' ? 6 : plate.shape === 'octagon' ? 8 : 12;
    const sector = (2 * Math.PI) / sides;
    const half = sector * 0.5;
    const local = ((((thetaRad % sector) + sector) % sector) - half);
    rr = (R * Math.cos(half)) / Math.max(0.5, Math.cos(local));
  } else if (plate.shape === 'scalloped') {
    rr = R * (1 - 0.055 + 0.055 * Math.cos(lobes * thetaRad));
  } else if (plate.shape === 'star' || plate.shape === 'sunburst_frame') {
    rr = R * (0.85 + 0.08 * Math.cos(lobes * thetaRad));
  } else if (plate.shape === 'gear') {
    rr = R * 0.88;
  }
  return rr;
}

export function mountNumbersTab(
  numPane: HTMLElement,
  store: AppStore,
  setStatusTip: (msg: string) => void
): NumbersTabHandle {
  numPane.style.display = 'flex';
  numPane.style.flexDirection = 'column';
  numPane.style.overflow = 'hidden';

  let usePolarCoords = false;

  const isNumMixed = <K extends keyof (typeof store.config.numbers)[1]>(field: K): boolean => {
    const hrs = Array.from(store.selectedHours);
    if (hrs.length <= 1) return false;
    const first = store.config.numbers[hrs[0]][field];
    return hrs.some((h) => store.config.numbers[h][field] !== first);
  };
  const isTickMixed = <K extends keyof (typeof store.config.ticks)[1]>(field: K): boolean => {
    const hrs = Array.from(store.selectedHours);
    if (hrs.length <= 1) return false;
    const first = store.config.ticks[hrs[0]][field];
    return hrs.some((h) => store.config.ticks[h][field] !== first);
  };

  // Frozen top Watch-Face Dial Header
  const frozenHeader = document.createElement('div');
  frozenHeader.className = 'dial-frozen-header';
  const numDial = makeClockDialSelector(
    () => store.selectedHours,
    (h) => store.config.numbers[h].visible || store.config.ticks[h].visible,
    (h, multi) => {
      store.selectHour(h, multi);
      store.selectTickHour(h, multi);
    },
    'numbers',
    setStatusTip
  );
  const dialRow = document.createElement('div');
  dialRow.className = 'dial-row';
  const quickCol = document.createElement('div');
  quickCol.className = 'dial-quick-col';
  const quickBtns: Array<{ btn: HTMLButtonElement; key: string }> = [];

  const makeQuickBtn = (key: string, hours: number[]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = tr(key);
    b.addEventListener('click', () => {
      store.setSelectedHours(hours);
      store.setSelectedTickHours(hours);
    });
    b.addEventListener('mouseenter', () => {
      const tipKey = `tips.${key}`;
      const tip = tr(tipKey);
      setStatusTip(tip !== tipKey ? tip : tr(key));
    });
    b.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
    quickCol.appendChild(b);
    quickBtns.push({ btn: b, key });
  };
  makeQuickBtn('editor.sel_all', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  makeQuickBtn('editor.sel_none', []);
  makeQuickBtn('editor.sel_cardinals', [3, 6, 9, 12]);
  makeQuickBtn('editor.sel_non_cardinals', [1, 2, 4, 5, 7, 8, 10, 11]);
  dialRow.append(numDial.el, quickCol);
  frozenHeader.appendChild(dialRow);
  numPane.appendChild(frozenHeader);

  // Checkable Sub-Tabs: Number | Tick | Minute Track
  const numSubTabs = makeCheckableSubTabBar<'num' | 'tick' | 'track'>(
    [
      {
        id: 'num',
        labelKey: 'editor.sub_number',
        tipKey: 'tips.editor.sub_number',
        checked: store.config.numbers[store.selectedHour].visible,
        onToggle: (checked) => {
          store.pushUndo();
          const targets =
            store.selectedHours.size > 0
              ? Array.from(store.selectedHours)
              : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
          targets.forEach((h) => (store.config.numbers[h].visible = checked));
          numDial.sync();
          sync();
          store.requestRebuild(false);
        },
      },
      {
        id: 'tick',
        labelKey: 'editor.sub_tick',
        tipKey: 'tips.editor.sub_tick',
        checked: store.config.ticks[store.selectedHour].visible,
        onToggle: (checked) => {
          store.pushUndo();
          const targets =
            store.selectedHours.size > 0
              ? Array.from(store.selectedHours)
              : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
          targets.forEach((h) => (store.config.ticks[h].visible = checked));
          numDial.sync();
          sync();
          store.requestRebuild(false);
        },
      },
      {
        id: 'track',
        labelKey: 'editor.sub_track',
        tipKey: 'tips.editor.sub_track',
        checked: store.config.minute_track.visible,
        onToggle: (checked) => {
          store.pushUndo();
          store.config.minute_track.visible = checked;
          sync();
          store.requestRebuild(false);
        },
      },
    ],
    'num',
    (which) => switchSubTab(which),
    setStatusTip
  );
  numPane.appendChild(numSubTabs.el);

  const numScroll = document.createElement('div');
  numScroll.className = 'inspector-scroll';
  numPane.appendChild(numScroll);

  const noSelCard = document.createElement('div');
  noSelCard.className = 'card';
  noSelCard.style.textAlign = 'center';
  noSelCard.style.color = 'var(--text-secondary)';
  noSelCard.style.display = 'none';
  numScroll.appendChild(noSelCard);

  const captureSnap = () => JSON.stringify(store.config);
  const finishBoolean = (beforeSnap: string) => {
    if (beforeSnap) store.pushUndoSnapshot(beforeSnap);
    store.requestRebuild(true, false);
  };

  // ==================== 1. NUMBER SECTION (3 Symmetrical Cards) ====================
  const numSection = document.createElement('div');
  numScroll.appendChild(numSection);

  // Card 1A: Color & Typography
  const typoCard = document.createElement('div');
  typoCard.className = 'card';
  const typoTitle = document.createElement('div');
  typoTitle.className = 'card-title';
  typoCard.appendChild(typoTitle);

  const numTopRow = document.createElement('div');
  numTopRow.className = 'row';
  const numColLbl = document.createElement('label');
  const numColorPicker = makeModernColorPicker(
    () => store.config.numbers[store.selectedHour].color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.numbers[h].color_hex = hx));
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    () => isNumMixed('color_hex'),
    false,
    'tips.editor.color1',
    setStatusTip
  );
  numTopRow.append(
    numColLbl,
    Object.assign(document.createElement('div'), { className: 'spacer' }),
    numColorPicker.el
  );

  const numDisabledLbl = document.createElement('div');
  numDisabledLbl.className = 'disabled-placeholder';

  const typoCond = document.createElement('div');
  typoCond.className = 'conditional-body';

  const fontRow = document.createElement('div');
  fontRow.style.display = 'flex';
  fontRow.style.gap = '6px';
  fontRow.style.alignItems = 'center';
  fontRow.style.marginBottom = '8px';
  const fontSel = document.createElement('select');
  fontSel.style.flex = '1';
  fontSel.style.minWidth = '0';
  fontSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  fontSel.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.font')));
  fontSel.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));

  const syncFontSelect = () => {
    if (isNumMixed('font_name')) {
      fontSel.value = '';
      return;
    }
    const curFont = store.config.numbers[store.selectedHour]?.font_name ?? '';
    const fallback = store.availableFonts.includes('DejaVuSerif-Bold.ttf')
      ? 'DejaVuSerif-Bold.ttf'
      : store.availableFonts[0] ?? '';
    fontSel.value = store.availableFonts.includes(curFont) ? curFont : fallback;
  };
  const populateFonts = () => {
    fontSel.innerHTML = '';
    store.availableFonts.forEach((f) => {
      const o = document.createElement('option');
      o.value = f;
      o.textContent = f.replace(/\.(ttf|otf)$/i, '');
      fontSel.appendChild(o);
    });
    syncFontSelect();
  };
  store.onFontsLoaded(populateFonts);
  populateFonts();

  fontSel.addEventListener('change', async () => {
    const fname = fontSel.value;
    if (!fname) return;
    store.pushUndo();
    await store.ensureFontLoaded(fname);
    store.selectedHours.forEach((h) => (store.config.numbers[h].font_name = fname));
    store.requestRebuild(false);
  });

  const fontInput = document.createElement('input');
  fontInput.type = 'file';
  fontInput.accept = '.ttf,.otf';
  fontInput.style.display = 'none';
  fontInput.addEventListener('change', async () => {
    const f = fontInput.files?.[0];
    if (!f) return;
    store.pushUndo();
    const buf = await f.arrayBuffer();
    store.setFontBuffer(buf, f.name);
  });

  const btnUploadFont = new IconButton({
    icon: 'folder-open',
    tooltip: tr('editor.upload_font'),
    onClick: () => fontInput.click(),
    onHoverStatus: setStatusTip,
  });
  const btnApplyFontAll = new IconButton({
    icon: 'copy-check',
    tooltip: tr('editor.apply_font_all'),
    onClick: async () => {
      const fname = fontSel.value || store.config.numbers[store.selectedHour].font_name;
      if (!fname) return;
      store.pushUndo();
      await store.ensureFontLoaded(fname);
      for (let h = 1; h <= 12; h++) store.config.numbers[h].font_name = fname;
      store.requestRebuild(false);
    },
    onHoverStatus: setStatusTip,
  });
  fontRow.append(fontSel, fontInput, btnUploadFont.el, btnApplyFontAll.el);

  const romanChk = makeCheckRow(
    'editor.roman_numerals',
    () => Boolean(store.config.numbers[store.selectedHour].roman_numeral),
    (v) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.numbers[h].roman_numeral = v));
      sync();
      store.requestRebuild(false);
    },
    () => isNumMixed('roman_numeral'),
    setStatusTip
  );
  const watchmakerFourChk = makeCheckRow(
    'editor.watchmaker_four',
    () => Boolean(store.config.numbers[4]?.watchmaker_four),
    (v) => {
      store.pushUndo();
      for (let h = 1; h <= 12; h++) store.config.numbers[h].watchmaker_four = v;
      store.requestRebuild(false);
    },
    undefined,
    setStatusTip
  );
  const zeroPadChk = makeCheckRow(
    'editor.zero_pad',
    () => Boolean(store.config.numbers[store.selectedHour].zero_pad),
    (v) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.numbers[h].zero_pad = v));
      sync();
      store.requestRebuild(false);
    },
    () => isNumMixed('zero_pad'),
    setStatusTip
  );

  const boldSlider = makeSliderSpin('editor.boldness', -3, 6, 0.2, () => store.config.numbers[store.selectedHour].boldness_mm, (v) => {
    store.selectedHours.forEach((h) => (store.config.numbers[h].boldness_mm = v));
    store.requestRebuild(false, true);
  }, () => isNumMixed('boldness_mm'), finishBoolean, captureSnap, 'mm', setStatusTip);
  const italicSlider = makeSliderSpin('editor.italic', -25, 25, 1, () => store.config.numbers[store.selectedHour].italic_deg, (v) => {
    store.selectedHours.forEach((h) => (store.config.numbers[h].italic_deg = v));
    store.requestRebuild(false, true);
  }, () => isNumMixed('italic_deg'), finishBoolean, captureSnap, '°', setStatusTip);
  const roundingSlider = makeSliderSpin('editor.rounding', 0, 5, 0.2, () => store.config.numbers[store.selectedHour].corner_round_mm, (v) => {
    store.selectedHours.forEach((h) => (store.config.numbers[h].corner_round_mm = v));
    store.requestRebuild(false, true);
  }, () => isNumMixed('corner_round_mm'), finishBoolean, captureSnap, 'mm', setStatusTip);
  const spacingSlider = makeSliderSpin('editor.spacing', -30, 30, 0.5, () => store.config.numbers[store.selectedHour].char_spacing_mm, (v) => {
    store.selectedHours.forEach((h) => (store.config.numbers[h].char_spacing_mm = v));
    store.requestRebuild(false, true);
  }, () => isNumMixed('char_spacing_mm'), finishBoolean, captureSnap, 'mm', setStatusTip);

  typoCond.append(
    fontRow,
    romanChk.el,
    watchmakerFourChk.el,
    zeroPadChk.el,
    boldSlider.el,
    italicSlider.el,
    roundingSlider.el,
    spacingSlider.el
  );
  typoCard.append(numTopRow, numDisabledLbl, typoCond);
  numSection.appendChild(typoCard);

  // Card 1B: Position & Dimensions
  const posCard = document.createElement('div');
  posCard.className = 'card';
  const posTitle = document.createElement('div');
  posTitle.className = 'card-title';
  posCard.appendChild(posTitle);

  const layoutBtnRow = document.createElement('div');
  layoutBtnRow.style.display = 'flex';
  layoutBtnRow.style.gap = '5px';
  layoutBtnRow.style.marginBottom = '8px';

  const btnSnapCircle = document.createElement('button');
  btnSnapCircle.type = 'button';
  btnSnapCircle.className = 'btn';
  btnSnapCircle.style.flex = '1';
  btnSnapCircle.style.justifyContent = 'center';
  btnSnapCircle.style.fontSize = '11px';
  btnSnapCircle.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.snap_circle')));
  btnSnapCircle.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  btnSnapCircle.addEventListener('click', () => {
    store.pushUndo();
    const cur = store.config.numbers[store.selectedHour];
    const targetR = Math.max(20, Math.round(Math.hypot(cur.x, cur.y)));
    store.selectedHours.forEach((h) => {
      const th = ((90 - h * 30) * Math.PI) / 180;
      store.config.numbers[h].x = Math.round(targetR * Math.cos(th) * 10) / 10;
      store.config.numbers[h].y = Math.round(targetR * Math.sin(th) * 10) / 10;
    });
    sync();
    store.requestRebuild(true);
  });

  const btnFollowShape = document.createElement('button');
  btnFollowShape.type = 'button';
  btnFollowShape.className = 'btn';
  btnFollowShape.style.flex = '1';
  btnFollowShape.style.justifyContent = 'center';
  btnFollowShape.style.fontSize = '11px';
  btnFollowShape.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.follow_shape')));
  btnFollowShape.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  btnFollowShape.addEventListener('click', () => {
    store.pushUndo();
    const pc = store.config.plate;
    const aspect = pc.aspect_ratio || 1;
    store.selectedHours.forEach((h) => {
      const th = ((90 - h * 30) * Math.PI) / 180;
      const perimR = computePlatePerimeterRadius(pc, th);
      const rEff = Math.max(24, perimR - store.config.numbers[h].height_mm * 0.34);
      store.config.numbers[h].x = Math.round(rEff * Math.cos(th) * 10) / 10;
      store.config.numbers[h].y = Math.round(rEff * Math.sin(th) * aspect * 10) / 10;
    });
    sync();
    store.requestRebuild(true);
  });

  const btnOrientRadial = document.createElement('button');
  btnOrientRadial.type = 'button';
  btnOrientRadial.className = 'btn';
  btnOrientRadial.style.flex = '1';
  btnOrientRadial.style.justifyContent = 'center';
  btnOrientRadial.style.fontSize = '11px';
  btnOrientRadial.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.orient_radial')));
  btnOrientRadial.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  btnOrientRadial.addEventListener('click', () => {
    store.pushUndo();
    const allAlreadyRadial = Array.from(store.selectedHours).every((h) => {
      const target = (((12 - h) * -30 + 540) % 360) - 180;
      return Math.abs(store.config.numbers[h].angle_deg - target) < 1;
    });
    store.selectedHours.forEach((h) => {
      if (allAlreadyRadial) {
        store.config.numbers[h].angle_deg = 0;
      } else {
        let deg = -h * 30;
        if (deg <= -180) deg += 360;
        if (deg > 180) deg -= 360;
        store.config.numbers[h].angle_deg = deg;
      }
    });
    sync();
    store.requestRebuild(true);
  });
  layoutBtnRow.append(btnSnapCircle, btnFollowShape, btnOrientRadial);

  const polarChk = makeCheckRow(
    'editor.polar_coords',
    () => usePolarCoords,
    (v) => {
      usePolarCoords = v;
      sync();
    },
    undefined,
    setStatusTip
  );

  const getNumPolarR = (h: number) => {
    const nc = store.config.numbers[h];
    return Number(Math.hypot(nc.x, nc.y).toFixed(1));
  };
  const getNumPolarAngleOff = (h: number) => {
    const nc = store.config.numbers[h];
    const actualDeg = (Math.atan2(nc.y, nc.x) * 180) / Math.PI;
    const nomDeg = 90 - h * 30;
    const diff = ((((actualDeg - nomDeg) % 360) + 540) % 360) - 180;
    return Number(diff.toFixed(1));
  };
  const isPolarRMixed = () => {
    const hrs = Array.from(store.selectedHours);
    if (hrs.length <= 1) return false;
    const r0 = getNumPolarR(hrs[0]);
    return hrs.some((h) => Math.abs(getNumPolarR(h) - r0) > 0.25);
  };
  const isPolarAngMixed = () => {
    const hrs = Array.from(store.selectedHours);
    if (hrs.length <= 1) return false;
    const a0 = getNumPolarAngleOff(hrs[0]);
    return hrs.some((h) => Math.abs(getNumPolarAngleOff(h) - a0) > 0.25);
  };

  const posXSlider = makeSliderSpin('editor.pos_x', -260, 260, 0.5, () => store.config.numbers[store.selectedHour].x, (v) => {
    store.selectedHours.forEach((h) => (store.config.numbers[h].x = v));
    store.emitLiveTransform();
  }, () => isNumMixed('x'), finishBoolean, captureSnap, 'mm', setStatusTip);
  const posYSlider = makeSliderSpin('editor.pos_y', -260, 260, 0.5, () => store.config.numbers[store.selectedHour].y, (v) => {
    store.selectedHours.forEach((h) => (store.config.numbers[h].y = v));
    store.emitLiveTransform();
  }, () => isNumMixed('y'), finishBoolean, captureSnap, 'mm', setStatusTip);

  const polarRSlider = makeSliderSpin('editor.polar_radius', 10, 320, 0.5, () => getNumPolarR(store.selectedHour), (v) => {
    store.selectedHours.forEach((h) => {
      const angOff = getNumPolarAngleOff(h);
      const rad = ((90 - h * 30 + angOff) * Math.PI) / 180;
      store.config.numbers[h].x = Math.round(v * Math.cos(rad) * 10) / 10;
      store.config.numbers[h].y = Math.round(v * Math.sin(rad) * 10) / 10;
    });
    store.emitLiveTransform();
  }, isPolarRMixed, finishBoolean, captureSnap, 'mm', setStatusTip);

  const polarAngSlider = makeSliderSpin('editor.angle_offset', -45, 45, 0.5, () => getNumPolarAngleOff(store.selectedHour), (v) => {
    store.selectedHours.forEach((h) => {
      const r = getNumPolarR(h);
      const rad = ((90 - h * 30 + v) * Math.PI) / 180;
      store.config.numbers[h].x = Math.round(r * Math.cos(rad) * 10) / 10;
      store.config.numbers[h].y = Math.round(r * Math.sin(rad) * 10) / 10;
    });
    store.emitLiveTransform();
  }, isPolarAngMixed, finishBoolean, captureSnap, '°', setStatusTip);

  const dimSliders = [
    makeSliderSpin('editor.z_offset', -20, 30, 0.5, () => store.config.numbers[store.selectedHour].z_offset, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].z_offset = v));
      store.emitLiveTransform();
    }, () => isNumMixed('z_offset'), finishBoolean, captureSnap, 'mm', setStatusTip),
    makeSliderSpin('editor.thickness', 1, 30, 0.5, () => store.config.numbers[store.selectedHour].thickness, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].thickness = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('thickness'), finishBoolean, captureSnap, 'mm', setStatusTip),
    makeSliderSpin('editor.height', 15, 220, 1, () => store.config.numbers[store.selectedHour].height_mm, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].height_mm = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('height_mm'), finishBoolean, captureSnap, 'mm', setStatusTip),
    makeSliderSpin('editor.rotation', -180, 180, 1, () => store.config.numbers[store.selectedHour].angle_deg, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].angle_deg = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('angle_deg'), finishBoolean, captureSnap, '°', setStatusTip),
    makeSliderSpin('editor.scale_x', 0.3, 2.5, 0.05, () => store.config.numbers[store.selectedHour].scale_x, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].scale_x = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('scale_x'), finishBoolean, captureSnap, '×', setStatusTip),
    makeSliderSpin('editor.scale_y', 0.3, 2.5, 0.05, () => store.config.numbers[store.selectedHour].scale_y, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].scale_y = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('scale_y'), finishBoolean, captureSnap, '×', setStatusTip),
    makeSliderSpin('editor.bevel', 0, 3, 0.2, () => store.config.numbers[store.selectedHour].bevel_mm ?? 0, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].bevel_mm = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('bevel_mm'), finishBoolean, captureSnap, 'mm', setStatusTip),
  ];

  posCard.append(
    layoutBtnRow,
    polarChk.el,
    posXSlider.el,
    posYSlider.el,
    polarRSlider.el,
    polarAngSlider.el,
    ...dimSliders.map((s) => s.el)
  );
  numSection.appendChild(posCard);

  // Card 1C: Plate Cut & Copy
  const cutCard = document.createElement('div');
  cutCard.className = 'card';
  const cutTitle = document.createElement('div');
  cutTitle.className = 'card-title';
  cutCard.appendChild(cutTitle);

  const cropToPlateChk = makeCheckRow(
    'editor.crop_to_plate',
    () => Boolean(store.config.numbers[store.selectedHour].crop_to_plate),
    (v) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.numbers[h].crop_to_plate = v));
      store.requestRebuild(false);
    },
    () => isNumMixed('crop_to_plate'),
    setStatusTip
  );
  const numCutRow = makeSelectRow<PlateCutMode>(
    'editor.plate_cut_mode',
    PLATE_CUT_OPTIONS,
    () => store.config.numbers[store.selectedHour].plate_cut_mode ?? 'auto',
    (val) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => {
        store.config.numbers[h].plate_cut_mode = val;
        store.config.numbers[h].force_cut_quadrant = val === 'front';
      });
      sync();
      store.emitConfigChanged();
      store.requestRebuild(true, false);
    },
    () => isNumMixed('plate_cut_mode'),
    setStatusTip
  );
  const stencilChk = makeCheckRow(
    'editor.stencil_bridges',
    () => Boolean(store.config.numbers[store.selectedHour].stencil_bridges),
    (v) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.numbers[h].stencil_bridges = v));
      sync();
      store.requestRebuild(false);
    },
    () => isNumMixed('stencil_bridges'),
    setStatusTip
  );
  const bridgeWidthSlider = makeSliderSpin(
    'editor.bridge_width',
    1.2,
    6.0,
    0.2,
    () => store.config.numbers[store.selectedHour].bridge_width_mm ?? 2.2,
    (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].bridge_width_mm = v));
      store.requestRebuild(false, true);
    },
    () => isNumMixed('bridge_width_mm'),
    finishBoolean,
    captureSnap,
    'mm',
    setStatusTip
  );
  const forceNumChk = makeCheckRow(
    'editor.force_cut_num',
    () => Boolean(store.config.numbers[store.selectedHour].force_cut_numbers),
    (v) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.numbers[h].force_cut_numbers = v));
      store.emitConfigChanged();
      store.requestRebuild(true, false);
    },
    () => isNumMixed('force_cut_numbers'),
    setStatusTip
  );

  const numCopyRow = document.createElement('div');
  numCopyRow.style.display = 'flex';
  numCopyRow.style.gap = '6px';
  numCopyRow.style.marginTop = '8px';
  const copyNumScope = (scope: 'all' | 'cardinals' | 'non_cardinals') => {
    store.pushUndo();
    const src = store.config.numbers[store.selectedHour];
    const rSrc = Math.hypot(src.x, src.y);
    for (let h = 1; h <= 12; h++) {
      if (scope === 'cardinals' && h % 3 !== 0) continue;
      if (scope === 'non_cardinals' && h % 3 === 0) continue;
      const th = ((90 - h * 30) * Math.PI) / 180;
      const dst = store.config.numbers[h];
      Object.assign(dst, {
        ...src,
        hour: h,
        x: Math.round(rSrc * Math.cos(th) * 10) / 10,
        y: Math.round(rSrc * Math.sin(th) * 10) / 10,
      });
    }
    numDial.sync();
    sync();
    store.requestRebuild(true);
  };
  const numCopyBtns: Array<{ btn: HTMLButtonElement; key: string }> = [];
  (
    [
      { key: 'editor.copy_all', scope: 'all' },
      { key: 'editor.copy_cardinals', scope: 'cardinals' },
      { key: 'editor.copy_non_cardinals', scope: 'non_cardinals' },
    ] as const
  ).forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.style.flex = '1';
    b.style.justifyContent = 'center';
    b.style.fontSize = '11px';
    b.addEventListener('click', () => copyNumScope(it.scope));
    b.addEventListener('mouseenter', () => setStatusTip(tr(`tips.${it.key}`)));
    b.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
    numCopyRow.appendChild(b);
    numCopyBtns.push({ btn: b, key: it.key });
  });

  cutCard.append(
    numCutRow.el,
    cropToPlateChk.el,
    stencilChk.el,
    bridgeWidthSlider.el,
    forceNumChk.el,
    numCopyRow
  );
  numSection.appendChild(cutCard);

  const numSliders = [
    boldSlider,
    italicSlider,
    roundingSlider,
    spacingSlider,
    posXSlider,
    posYSlider,
    polarRSlider,
    polarAngSlider,
    ...dimSliders,
    bridgeWidthSlider,
  ];

  // ==================== 2. TICK CARD ====================
  const tickCard = document.createElement('div');
  tickCard.className = 'card';
  tickCard.style.display = 'none';
  const tickCardTitle = document.createElement('div');
  tickCardTitle.className = 'card-title';
  tickCard.appendChild(tickCardTitle);

  const tickTopRow = document.createElement('div');
  tickTopRow.className = 'row';
  const tickColLbl = document.createElement('label');
  const tickColorPicker = makeModernColorPicker(
    () => store.config.ticks[store.selectedHour].color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.ticks[h].color_hex = hx));
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    () => isTickMixed('color_hex'),
    false,
    'tips.editor.color1',
    setStatusTip
  );
  tickTopRow.append(
    tickColLbl,
    Object.assign(document.createElement('div'), { className: 'spacer' }),
    tickColorPicker.el
  );

  const tickDisabledLbl = document.createElement('div');
  tickDisabledLbl.className = 'disabled-placeholder';

  const tickCondBody = document.createElement('div');
  tickCondBody.className = 'conditional-body';

  const tickShapeRow = makeSelectRow<TickShape>(
    'editor.tick_shape',
    [
      { value: 'rect', labelKey: 'editor.tshape_rect' },
      { value: 'rounded', labelKey: 'editor.tshape_rounded' },
      { value: 'diamond', labelKey: 'editor.tshape_diamond' },
      { value: 'circle', labelKey: 'editor.tshape_circle' },
      { value: 'tapered', labelKey: 'editor.tshape_tapered' },
      { value: 'triangle', labelKey: 'editor.tshape_triangle' },
    ],
    () => store.config.ticks[store.selectedHour].shape,
    (val) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.ticks[h].shape = val));
      sync();
      store.requestRebuild(false);
    },
    () => isTickMixed('shape'),
    setStatusTip
  );
  tickCondBody.appendChild(tickShapeRow.el);

  const tickLengthSlider = makeSliderSpin('editor.length', 4, 80, 1, () => store.config.ticks[store.selectedHour].length, (v) => {
    store.selectedHours.forEach((h) => (store.config.ticks[h].length = v));
    store.requestRebuild(false, true);
  }, () => isTickMixed('length'), finishBoolean, captureSnap, 'mm', setStatusTip);

  const tickSliders = [
    makeSliderSpin('editor.outer_radius', 40, 260, 1, () => store.config.ticks[store.selectedHour].r_outer, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].r_outer = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('r_outer'), finishBoolean, captureSnap, 'mm', setStatusTip),
    tickLengthSlider,
    makeSliderSpin('editor.width', 1.5, 25, 0.5, () => store.config.ticks[store.selectedHour].width, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].width = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('width'), finishBoolean, captureSnap, 'mm', setStatusTip),
    makeSliderSpin('editor.thickness', 1, 20, 0.5, () => store.config.ticks[store.selectedHour].thickness, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].thickness = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('thickness'), finishBoolean, captureSnap, 'mm', setStatusTip),
    makeSliderSpin('editor.z_offset', -10, 20, 0.5, () => store.config.ticks[store.selectedHour].z_offset, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].z_offset = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('z_offset'), finishBoolean, captureSnap, 'mm', setStatusTip),
    makeSliderSpin('editor.angle_offset', -15, 15, 0.5, () => store.config.ticks[store.selectedHour].angle_offset_deg, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].angle_offset_deg = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('angle_offset_deg'), finishBoolean, captureSnap, '°', setStatusTip),
    makeSliderSpin('editor.bevel', 0, 3, 0.2, () => store.config.ticks[store.selectedHour].bevel_mm ?? 0, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].bevel_mm = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('bevel_mm'), finishBoolean, captureSnap, 'mm', setStatusTip),
  ];
  tickSliders.forEach((s) => tickCondBody.appendChild(s.el));

  const tickCutRow = makeSelectRow<PlateCutMode>(
    'editor.plate_cut_mode',
    PLATE_CUT_OPTIONS,
    () => store.config.ticks[store.selectedHour].plate_cut_mode ?? 'front',
    (val) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => (store.config.ticks[h].plate_cut_mode = val));
      store.requestRebuild(true, false);
    },
    () => isTickMixed('plate_cut_mode'),
    setStatusTip
  );
  tickCondBody.appendChild(tickCutRow.el);

  const tickCopyRow = document.createElement('div');
  tickCopyRow.style.display = 'flex';
  tickCopyRow.style.gap = '6px';
  tickCopyRow.style.marginTop = '8px';
  const copyTickScope = (scope: 'all' | 'cardinals' | 'non_cardinals') => {
    store.pushUndo();
    const src = store.config.ticks[store.selectedHour];
    for (let h = 1; h <= 12; h++) {
      if (scope === 'cardinals' && h % 3 !== 0) continue;
      if (scope === 'non_cardinals' && h % 3 === 0) continue;
      Object.assign(store.config.ticks[h], { ...src, hour: h });
    }
    numDial.sync();
    sync();
    store.requestRebuild(false);
  };
  const tickCopyBtns: Array<{ btn: HTMLButtonElement; key: string }> = [];
  (
    [
      { key: 'editor.copy_all', scope: 'all' },
      { key: 'editor.copy_cardinals', scope: 'cardinals' },
      { key: 'editor.copy_non_cardinals', scope: 'non_cardinals' },
    ] as const
  ).forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.style.flex = '1';
    b.style.justifyContent = 'center';
    b.style.fontSize = '11px';
    b.addEventListener('click', () => copyTickScope(it.scope));
    b.addEventListener('mouseenter', () => setStatusTip(tr(`tips.${it.key}`)));
    b.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
    tickCopyRow.appendChild(b);
    tickCopyBtns.push({ btn: b, key: it.key });
  });
  tickCondBody.appendChild(tickCopyRow);
  tickCard.append(tickTopRow, tickDisabledLbl, tickCondBody);
  numScroll.appendChild(tickCard);

  // ==================== 3. 60-MINUTE TRACK CARD ====================
  const trackCard = document.createElement('div');
  trackCard.className = 'card';
  trackCard.style.display = 'none';
  const trackCardTitle = document.createElement('div');
  trackCardTitle.className = 'card-title';
  trackCard.appendChild(trackCardTitle);

  const trackTopRow = document.createElement('div');
  trackTopRow.className = 'row';
  const trackColLbl = document.createElement('label');
  const trackColorPicker = makeModernColorPicker(
    () => store.config.minute_track.color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.config.minute_track.color_hex = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  trackTopRow.append(
    trackColLbl,
    Object.assign(document.createElement('div'), { className: 'spacer' }),
    trackColorPicker.el
  );

  const trackDisabledLbl = document.createElement('div');
  trackDisabledLbl.className = 'disabled-placeholder';

  const trackCondBody = document.createElement('div');
  trackCondBody.className = 'conditional-body';

  const trackStyleRow = makeSelectRow<MinuteTrackStyle>(
    'editor.track_style',
    [
      { value: 'ticks', labelKey: 'editor.track_ticks' },
      { value: 'dots', labelKey: 'editor.track_dots' },
      { value: 'railroad', labelKey: 'editor.track_railroad' },
    ],
    () => store.config.minute_track.style,
    (val) => {
      store.pushUndo();
      store.config.minute_track.style = val;
      sync();
      store.requestRebuild(false);
    },
    undefined,
    setStatusTip
  );
  const trackSkipChk = makeCheckRow(
    'editor.track_skip_hours',
    () => store.config.minute_track.skip_hours,
    (v) => {
      store.pushUndo();
      store.config.minute_track.skip_hours = v;
      store.requestRebuild(false);
    },
    undefined,
    setStatusTip
  );
  const trackRadiusSlider = makeSliderSpin('editor.outer_radius', 35, 260, 1, () => store.config.minute_track.r_outer, (v) => {
    store.config.minute_track.r_outer = v;
    store.requestRebuild(false, true);
  }, undefined, finishBoolean, captureSnap, 'mm', setStatusTip);
  const trackLenSlider = makeSliderSpin('editor.length', 2, 30, 0.5, () => store.config.minute_track.length, (v) => {
    store.config.minute_track.length = v;
    store.requestRebuild(false, true);
  }, undefined, finishBoolean, captureSnap, 'mm', setStatusTip);
  const trackWidthSlider = makeSliderSpin('editor.width', 0.8, 10, 0.2, () => store.config.minute_track.width, (v) => {
    store.config.minute_track.width = v;
    store.requestRebuild(false, true);
  }, undefined, finishBoolean, captureSnap, 'mm', setStatusTip);
  const trackRailSlider = makeSliderSpin('editor.track_rail_width', 0.8, 6, 0.2, () => store.config.minute_track.rail_ring_width, (v) => {
    store.config.minute_track.rail_ring_width = v;
    store.requestRebuild(false, true);
  }, undefined, finishBoolean, captureSnap, 'mm', setStatusTip);
  const trackThickSlider = makeSliderSpin('editor.thickness', 0.8, 12, 0.2, () => store.config.minute_track.thickness, (v) => {
    store.config.minute_track.thickness = v;
    store.requestRebuild(false, true);
  }, undefined, finishBoolean, captureSnap, 'mm', setStatusTip);
  const trackZSlider = makeSliderSpin('editor.z_offset', -8, 12, 0.2, () => store.config.minute_track.z_offset, (v) => {
    store.config.minute_track.z_offset = v;
    store.requestRebuild(false, true);
  }, undefined, finishBoolean, captureSnap, 'mm', setStatusTip);
  const trackCutRow = makeSelectRow<PlateCutMode>(
    'editor.plate_cut_mode',
    PLATE_CUT_OPTIONS,
    () => store.config.minute_track.plate_cut_mode,
    (val) => {
      store.pushUndo();
      store.config.minute_track.plate_cut_mode = val;
      store.requestRebuild(true, false);
    },
    undefined,
    setStatusTip
  );

  const trackSliders = [trackRadiusSlider, trackLenSlider, trackWidthSlider, trackRailSlider, trackThickSlider, trackZSlider];
  trackCondBody.append(
    trackStyleRow.el,
    trackSkipChk.el,
    ...trackSliders.map((s) => s.el),
    trackCutRow.el
  );
  trackCard.append(trackTopRow, trackDisabledLbl, trackCondBody);
  numScroll.appendChild(trackCard);

  let activeSubTab: 'num' | 'tick' | 'track' = 'num';
  const switchSubTab = (which: 'num' | 'tick' | 'track', syncStore = true) => {
    activeSubTab = which;
    numSubTabs.setActive(which);
    sync();
    if (syncStore) {
      store.setActiveFocus(which === 'num' ? 'number' : which === 'tick' ? 'tick' : 'track');
    }
  };
  store.onFocusChange((mode) => switchSubTab(mode === 'number' ? 'num' : mode, false));

  const sync = () => {
    numDial.sync();
    const hasSel = store.selectedHours.size > 0;
    const isTrack = activeSubTab === 'track';

    noSelCard.style.display = !hasSel && !isTrack ? 'block' : 'none';
    numSection.style.display = activeSubTab === 'num' && hasSel ? 'block' : 'none';
    tickCard.style.display = activeSubTab === 'tick' && hasSel ? 'block' : 'none';
    trackCard.style.display = isTrack ? 'block' : 'none';

    const numCb = numSubTabs.checkboxes.get('num')!;
    const tickCb = numSubTabs.checkboxes.get('tick')!;
    const trackCb = numSubTabs.checkboxes.get('track')!;
    trackCb.checked = store.config.minute_track.visible;

    if (hasSel) {
      const h = store.selectedHour;
      numCb.indeterminate = isNumMixed('visible');
      numCb.checked = store.config.numbers[h].visible;
      tickCb.indeterminate = isTickMixed('visible');
      tickCb.checked = store.config.ticks[h].visible;

      const anyNumVis = Array.from(store.selectedHours).some((hr) => store.config.numbers[hr].visible);
      typoCond.classList.toggle('is-hidden', !anyNumVis);
      numTopRow.style.display = anyNumVis ? 'flex' : 'none';
      numDisabledLbl.style.display = anyNumVis ? 'none' : 'block';
      posCard.style.display = anyNumVis ? 'block' : 'none';
      cutCard.style.display = anyNumVis ? 'block' : 'none';

      numColorPicker.sync();
      syncFontSelect();
      romanChk.sync();
      watchmakerFourChk.sync();
      zeroPadChk.sync();
      cropToPlateChk.sync();
      polarChk.sync();

      const anyRoman = Array.from(store.selectedHours).some((hr) => store.config.numbers[hr].roman_numeral);
      watchmakerFourChk.el.style.display = anyRoman ? '' : 'none';
      zeroPadChk.el.style.display = !anyRoman ? '' : 'none';

      posXSlider.el.style.display = usePolarCoords ? 'none' : '';
      posYSlider.el.style.display = usePolarCoords ? 'none' : '';
      polarRSlider.el.style.display = usePolarCoords ? '' : 'none';
      polarAngSlider.el.style.display = usePolarCoords ? '' : 'none';

      numSliders.forEach((s) => s.sync());
      const showSpacing =
        anyRoman ||
        Array.from(store.selectedHours).some((hr) => hr >= 10 || store.config.numbers[hr].zero_pad);
      spacingSlider.el.style.display = showSpacing ? '' : 'none';

      numCutRow.sync();
      stencilChk.sync();
      const showStencil = Array.from(store.selectedHours).some(
        (hr) =>
          store.config.numbers[hr].plate_cut_mode === 'through' ||
          store.config.numbers[hr].stencil_bridges
      );
      stencilChk.el.style.display = showStencil ? '' : 'none';
      bridgeWidthSlider.el.style.display =
        showStencil && Array.from(store.selectedHours).some((hr) => store.config.numbers[hr].stencil_bridges)
          ? ''
          : 'none';
      forceNumChk.sync();

      // Tick card sync
      const anyTickVis = Array.from(store.selectedHours).some((hr) => store.config.ticks[hr].visible);
      tickCondBody.classList.toggle('is-hidden', !anyTickVis);
      tickTopRow.style.display = anyTickVis ? 'flex' : 'none';
      tickDisabledLbl.style.display = anyTickVis ? 'none' : 'block';
      tickColorPicker.sync();
      tickShapeRow.sync();
      tickSliders.forEach((s) => s.sync());
      tickLengthSlider.el.style.display =
        !isTickMixed('shape') && store.config.ticks[h].shape === 'circle' ? 'none' : '';
      tickCutRow.sync();
    }

    // Minute Track sync
    const mtVis = store.config.minute_track.visible;
    trackCondBody.classList.toggle('is-hidden', !mtVis);
    trackTopRow.style.display = mtVis ? 'flex' : 'none';
    trackDisabledLbl.style.display = mtVis ? 'none' : 'block';
    trackColorPicker.sync();
    trackStyleRow.sync();
    trackSkipChk.sync();
    trackSliders.forEach((s) => s.sync());
    trackLenSlider.el.style.display = store.config.minute_track.style === 'dots' ? 'none' : '';
    trackRailSlider.el.style.display = store.config.minute_track.style === 'railroad' ? '' : 'none';
    trackCutRow.sync();
  };

  const retranslate = () => {
    numDial.sync();
    quickBtns.forEach((q) => (q.btn.textContent = tr(q.key)));
    numSubTabs.retranslate();
    noSelCard.textContent = tr('editor.dial_none');
    typoTitle.textContent = tr('editor.grp_typography');
    posTitle.textContent = tr('editor.grp_pos_dims');
    cutTitle.textContent = tr('editor.grp_cut_copy');
    tickCardTitle.textContent = tr('editor.grp_tick_props');
    trackCardTitle.textContent = tr('editor.grp_track_props');

    numColLbl.textContent = tr('editor.color1');
    tickColLbl.textContent = tr('editor.color1');
    trackColLbl.textContent = tr('editor.color1');
    numDisabledLbl.textContent = tr('editor.disabled');
    tickDisabledLbl.textContent = tr('editor.disabled');
    trackDisabledLbl.textContent = tr('editor.disabled');
    btnUploadFont.setTooltip(tr('editor.upload_font'));
    btnApplyFontAll.setTooltip(tr('editor.apply_font_all'));
    btnSnapCircle.textContent = tr('editor.snap_circle');
    btnFollowShape.textContent = tr('editor.follow_shape');
    btnOrientRadial.textContent = tr('editor.orient_radial');
    romanChk.retranslate();
    watchmakerFourChk.retranslate();
    zeroPadChk.retranslate();
    cropToPlateChk.retranslate();
    polarChk.retranslate();
    numSliders.forEach((s) => s.retranslate());
    numCutRow.retranslate();
    stencilChk.retranslate();
    forceNumChk.retranslate();
    numCopyBtns.forEach((b) => (b.btn.textContent = tr(b.key)));

    tickShapeRow.retranslate();
    tickSliders.forEach((s) => s.retranslate());
    tickCutRow.retranslate();
    tickCopyBtns.forEach((b) => (b.btn.textContent = tr(b.key)));

    trackStyleRow.retranslate();
    trackSkipChk.retranslate();
    trackSliders.forEach((s) => s.retranslate());
    trackCutRow.retranslate();
    sync();
  };

  store.onSelectionChange(() => sync());
  store.onLiveTransform(() => {
    posXSlider.sync();
    posYSlider.sync();
    polarRSlider.sync();
    polarAngSlider.sync();
  });
  retranslate();

  return {
    sync,
    retranslate,
    setSubTab: (w) => switchSubTab(w),
  };
}
