import { tr } from '../../i18n/translator';
import { DecorSvgPreset, PlateCutMode } from '../../models/config';
import { AppStore } from '../../state/store';
import { makeModernColorPicker } from '../widgets/colorPicker';
import { IconButton } from '../widgets/iconButton';
import { makeCheckRow, makeSelectRow } from '../widgets/selectRow';
import { makeSliderSpin } from '../widgets/sliderSpin';
import { makeCheckableSubTabBar } from '../widgets/subTabBar';

export interface DecorTabHandle {
  sync: () => void;
  retranslate: () => void;
  setSubTab: (sub: 'text1' | 'text2' | 'svg') => void;
}

const PLATE_CUT_OPTIONS: Array<{ value: PlateCutMode; labelKey: string }> = [
  { value: 'auto', labelKey: 'editor.plate_cut_auto' },
  { value: 'front', labelKey: 'editor.plate_cut_front' },
  { value: 'back', labelKey: 'editor.plate_cut_back' },
  { value: 'through', labelKey: 'editor.plate_cut_through' },
  { value: 'none', labelKey: 'editor.plate_cut_none' },
];

export function mountDecorTab(
  decorPane: HTMLElement,
  store: AppStore,
  setStatusTip: (msg: string) => void,
  onSubChange: (sub: 'text1' | 'text2' | 'svg') => void
): DecorTabHandle {
  let activeSub: 'text1' | 'text2' | 'svg' = 'text1';

  const subTabs = makeCheckableSubTabBar<'text1' | 'text2' | 'svg'>(
    [
      {
        id: 'text1',
        labelKey: 'decor.sub_text1',
        tipKey: 'tips.decor.sub_text1',
        checked: store.config.decor.text1.visible,
        onToggle: (checked) => {
          store.pushUndo();
          store.config.decor.text1.visible = checked;
          sync();
          store.requestRebuild(true);
        },
      },
      {
        id: 'text2',
        labelKey: 'decor.sub_text2',
        tipKey: 'tips.decor.sub_text2',
        checked: store.config.decor.text2.visible,
        onToggle: (checked) => {
          store.pushUndo();
          store.config.decor.text2.visible = checked;
          sync();
          store.requestRebuild(true);
        },
      },
      {
        id: 'svg',
        labelKey: 'decor.sub_svg',
        tipKey: 'tips.decor.sub_svg',
        checked: store.config.decor.svg.visible,
        onToggle: (checked) => {
          store.pushUndo();
          store.config.decor.svg.visible = checked;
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
  decorPane.appendChild(subTabs.el);

  const captureSnap = () => JSON.stringify(store.config);
  const finishCommit = (beforeSnap: string) => {
    if (beforeSnap) store.pushUndoSnapshot(beforeSnap);
    store.emitConfigChanged();
    store.requestRebuild(true);
  };

  // ==================== DIAL TEXT CARD (Shared for text1 & text2) ====================
  const getActiveText = () =>
    activeSub === 'text2' ? store.config.decor.text2 : store.config.decor.text1;

  const textCard = document.createElement('div');
  textCard.className = 'card';
  const txtCardTitle = document.createElement('div');
  txtCardTitle.className = 'card-title';
  textCard.appendChild(txtCardTitle);
  decorPane.appendChild(textCard);

  const txtTopRow = document.createElement('div');
  txtTopRow.className = 'row';
  const txtColLbl = document.createElement('label');
  const txtColorPicker = makeModernColorPicker(
    () => getActiveText().color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      getActiveText().color_hex = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  txtTopRow.append(txtColLbl, Object.assign(document.createElement('div'), { className: 'spacer' }), txtColorPicker.el);

  const txtDisabled = document.createElement('div');
  txtDisabled.className = 'disabled-placeholder';

  const txtCond = document.createElement('div');
  txtCond.className = 'conditional-body';

  const strRow = document.createElement('div');
  strRow.className = 'row';
  const strLbl = document.createElement('label');
  const strInp = document.createElement('input');
  strInp.type = 'text';
  strInp.addEventListener('change', () => {
    store.pushUndo();
    getActiveText().text = strInp.value;
    store.requestRebuild(true);
  });
  strInp.addEventListener('input', () => {
    getActiveText().text = strInp.value;
    store.requestRebuild(false);
  });
  strRow.addEventListener('mouseenter', () => setStatusTip(tr('tips.decor.text_content')));
  strRow.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  strRow.append(strLbl, strInp);

  const txtFontRow = document.createElement('div');
  txtFontRow.style.display = 'flex';
  txtFontRow.style.gap = '6px';
  txtFontRow.style.alignItems = 'center';
  txtFontRow.style.marginBottom = '8px';
  const txtFontSel = document.createElement('select');
  txtFontSel.style.flex = '1';
  txtFontSel.style.minWidth = '0';
  txtFontSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  const populateDecorFonts = () => {
    txtFontSel.innerHTML = '';
    store.availableFonts.forEach((f) => {
      const o = document.createElement('option');
      o.value = f;
      o.textContent = f.replace(/\.(ttf|otf)$/i, '');
      txtFontSel.appendChild(o);
    });
    txtFontSel.value = store.availableFonts.includes(getActiveText().font_name)
      ? getActiveText().font_name
      : store.availableFonts[0] ?? '';
  };
  store.onFontsLoaded(populateDecorFonts);
  populateDecorFonts();

  txtFontSel.addEventListener('change', async () => {
    const fname = txtFontSel.value;
    if (!fname) return;
    store.pushUndo();
    await store.ensureFontLoaded(fname);
    getActiveText().font_name = fname;
    store.requestRebuild(true);
  });
  const txtFontInp = document.createElement('input');
  txtFontInp.type = 'file';
  txtFontInp.accept = '.ttf,.otf';
  txtFontInp.style.display = 'none';
  txtFontInp.addEventListener('change', async () => {
    const f = txtFontInp.files?.[0];
    if (!f) return;
    store.pushUndo();
    const buf = await f.arrayBuffer();
    getActiveText().font_name = f.name;
    store.setFontBuffer(buf, f.name, false);
  });
  const btnUploadDecorFont = new IconButton({
    icon: 'folder-open',
    tooltip: tr('editor.upload_font'),
    onClick: () => txtFontInp.click(),
    onHoverStatus: setStatusTip,
  });
  txtFontRow.append(txtFontSel, txtFontInp, btnUploadDecorFont.el);

  const curvedChk = makeCheckRow(
    'decor.curved_arc',
    () => getActiveText().curved,
    (v) => {
      store.pushUndo();
      getActiveText().curved = v;
      sync();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const arcDirRow = makeSelectRow<'top' | 'bottom'>(
    'decor.arc_dir',
    [
      { value: 'top', labelKey: 'decor.arc_top' },
      { value: 'bottom', labelKey: 'decor.arc_bottom' },
    ],
    () => getActiveText().arc_dir,
    (val) => {
      store.pushUndo();
      getActiveText().arc_dir = val;
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const arcRadiusSlider = makeSliderSpin('decor.arc_radius', 22, 240, 1, () => getActiveText().radius_mm, (v) => {
    getActiveText().radius_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const arcAngleSlider = makeSliderSpin('editor.angle_offset', -90, 90, 1, () => getActiveText().angle_offset_deg, (v) => {
    getActiveText().angle_offset_deg = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, '°', setStatusTip);

  const txtXSlider = makeSliderSpin('editor.pos_x', -220, 220, 1, () => getActiveText().x_mm, (v) => {
    getActiveText().x_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const txtYSlider = makeSliderSpin('editor.pos_y', -220, 220, 1, () => getActiveText().y_mm, (v) => {
    getActiveText().y_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const txtHeightSlider = makeSliderSpin('editor.height', 4, 48, 0.5, () => getActiveText().height_mm, (v) => {
    getActiveText().height_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const txtSpacingSlider = makeSliderSpin('editor.spacing', -4, 18, 0.2, () => getActiveText().letter_spacing_mm, (v) => {
    getActiveText().letter_spacing_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const txtBoldSlider = makeSliderSpin('editor.boldness', -1.5, 3, 0.1, () => getActiveText().boldness_mm, (v) => {
    getActiveText().boldness_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const txtThickSlider = makeSliderSpin('editor.thickness', 0.8, 14, 0.2, () => getActiveText().thickness_mm, (v) => {
    getActiveText().thickness_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const txtZSlider = makeSliderSpin('editor.z_offset', -8, 14, 0.2, () => getActiveText().z_offset_mm, (v) => {
    getActiveText().z_offset_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const txtCutRow = makeSelectRow<PlateCutMode>(
    'editor.plate_cut_mode',
    PLATE_CUT_OPTIONS,
    () => getActiveText().plate_cut_mode,
    (val) => {
      store.pushUndo();
      getActiveText().plate_cut_mode = val;
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  txtCond.append(
    strRow,
    txtFontRow,
    curvedChk.el,
    arcDirRow.el,
    arcRadiusSlider.el,
    arcAngleSlider.el,
    txtXSlider.el,
    txtYSlider.el,
    txtHeightSlider.el,
    txtSpacingSlider.el,
    txtBoldSlider.el,
    txtThickSlider.el,
    txtZSlider.el,
    txtCutRow.el
  );
  textCard.append(txtTopRow, txtDisabled, txtCond);

  // ==================== SVG EMBLEM CARD ====================
  const svgCard = document.createElement('div');
  svgCard.className = 'card';
  svgCard.style.display = 'none';
  const svgCardTitle = document.createElement('div');
  svgCardTitle.className = 'card-title';
  svgCard.appendChild(svgCardTitle);
  decorPane.appendChild(svgCard);

  const svgTopRow = document.createElement('div');
  svgTopRow.className = 'row';
  const svgColLbl = document.createElement('label');
  const svgColorPicker = makeModernColorPicker(
    () => store.config.decor.svg.color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.config.decor.svg.color_hex = hx;
      store.emitConfigChanged();
      store.requestRebuild(false);
    },
    undefined,
    false,
    'tips.editor.color1',
    setStatusTip
  );
  svgTopRow.append(svgColLbl, Object.assign(document.createElement('div'), { className: 'spacer' }), svgColorPicker.el);

  const svgDisabled = document.createElement('div');
  svgDisabled.className = 'disabled-placeholder';

  const svgCond = document.createElement('div');
  svgCond.className = 'conditional-body';

  const svgPresetRow = makeSelectRow<DecorSvgPreset>(
    'decor.svg_preset',
    [
      { value: 'compass', labelKey: 'decor.svg_compass' },
      { value: 'sunburst', labelKey: 'decor.svg_sunburst' },
      { value: 'gear', labelKey: 'decor.svg_gear' },
      { value: 'botanical', labelKey: 'decor.svg_botanical' },
      { value: 'minimal_crest', labelKey: 'decor.svg_crest' },
      { value: 'custom', labelKey: 'decor.svg_custom' },
    ],
    () => store.config.decor.svg.preset,
    (val) => {
      store.pushUndo();
      store.config.decor.svg.preset = val;
      sync();
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  const svgUploadRow = document.createElement('div');
  svgUploadRow.style.display = 'flex';
  svgUploadRow.style.gap = '6px';
  svgUploadRow.style.alignItems = 'center';
  svgUploadRow.style.marginBottom = '8px';
  const svgFileName = document.createElement('span');
  svgFileName.style.fontSize = '11px';
  svgFileName.style.opacity = '0.8';
  svgFileName.style.flex = '1';
  svgFileName.style.overflow = 'hidden';
  svgFileName.style.textOverflow = 'ellipsis';
  const svgFileInput = document.createElement('input');
  svgFileInput.type = 'file';
  svgFileInput.accept = '.svg,image/svg+xml';
  svgFileInput.style.display = 'none';
  svgFileInput.addEventListener('change', async () => {
    const f = svgFileInput.files?.[0];
    if (!f) return;
    const content = await f.text();
    store.pushUndo();
    store.config.decor.svg.custom_svg = content;
    store.config.decor.svg.custom_name = f.name;
    store.config.decor.svg.preset = 'custom';
    sync();
    store.requestRebuild(true);
  });
  const btnUploadSvg = document.createElement('button');
  btnUploadSvg.type = 'button';
  btnUploadSvg.className = 'btn';
  btnUploadSvg.addEventListener('click', () => svgFileInput.click());
  btnUploadSvg.addEventListener('mouseenter', () => setStatusTip(tr('tips.decor.upload_svg')));
  btnUploadSvg.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  svgUploadRow.append(svgFileName, svgFileInput, btnUploadSvg);

  const svgSizeSlider = makeSliderSpin('decor.svg_size', 12, 260, 1, () => store.config.decor.svg.size_mm, (v) => {
    store.config.decor.svg.size_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const svgXSlider = makeSliderSpin('editor.pos_x', -200, 200, 1, () => store.config.decor.svg.x_mm, (v) => {
    store.config.decor.svg.x_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const svgYSlider = makeSliderSpin('editor.pos_y', -200, 200, 1, () => store.config.decor.svg.y_mm, (v) => {
    store.config.decor.svg.y_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const svgRotSlider = makeSliderSpin('editor.rotation', -180, 180, 1, () => store.config.decor.svg.rotation_deg, (v) => {
    store.config.decor.svg.rotation_deg = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, '°', setStatusTip);
  const svgThickSlider = makeSliderSpin('editor.thickness', 0.8, 14, 0.2, () => store.config.decor.svg.thickness_mm, (v) => {
    store.config.decor.svg.thickness_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);
  const svgZSlider = makeSliderSpin('editor.z_offset', -8, 14, 0.2, () => store.config.decor.svg.z_offset_mm, (v) => {
    store.config.decor.svg.z_offset_mm = v;
    store.requestRebuild(false);
  }, undefined, finishCommit, captureSnap, 'mm', setStatusTip);

  const svgCutRow = makeSelectRow<PlateCutMode>(
    'editor.plate_cut_mode',
    PLATE_CUT_OPTIONS,
    () => store.config.decor.svg.plate_cut_mode,
    (val) => {
      store.pushUndo();
      store.config.decor.svg.plate_cut_mode = val;
      store.requestRebuild(true);
    },
    undefined,
    setStatusTip
  );

  svgCond.append(
    svgPresetRow.el,
    svgUploadRow,
    svgSizeSlider.el,
    svgXSlider.el,
    svgYSlider.el,
    svgRotSlider.el,
    svgThickSlider.el,
    svgZSlider.el,
    svgCutRow.el
  );
  svgCard.append(svgTopRow, svgDisabled, svgCond);

  const allSliders = [
    arcRadiusSlider, arcAngleSlider, txtXSlider, txtYSlider,
    txtHeightSlider, txtSpacingSlider, txtBoldSlider, txtThickSlider, txtZSlider,
    svgSizeSlider, svgXSlider, svgYSlider, svgRotSlider, svgThickSlider, svgZSlider,
  ];
  const allSelects = [arcDirRow, txtCutRow, svgPresetRow, svgCutRow];

  const sync = () => {
    subTabs.checkboxes.get('text1')!.checked = store.config.decor.text1.visible;
    subTabs.checkboxes.get('text2')!.checked = store.config.decor.text2.visible;
    subTabs.checkboxes.get('svg')!.checked = store.config.decor.svg.visible;

    const isSvg = activeSub === 'svg';
    textCard.style.display = !isSvg ? 'block' : 'none';
    svgCard.style.display = isSvg ? 'block' : 'none';

    if (!isSvg) {
      const dt = getActiveText();
      txtCond.classList.toggle('is-hidden', !dt.visible);
      txtTopRow.style.display = dt.visible ? 'flex' : 'none';
      txtDisabled.style.display = dt.visible ? 'none' : 'block';
      txtColorPicker.sync();
      strInp.value = dt.text;
      if (store.availableFonts.includes(dt.font_name)) txtFontSel.value = dt.font_name;
      curvedChk.sync();
      arcDirRow.el.style.display = dt.curved ? '' : 'none';
      arcRadiusSlider.el.style.display = dt.curved ? '' : 'none';
      arcAngleSlider.el.style.display = dt.curved ? '' : 'none';
      txtXSlider.el.style.display = !dt.curved ? '' : 'none';
      txtYSlider.el.style.display = !dt.curved ? '' : 'none';
    } else {
      const ds = store.config.decor.svg;
      svgCond.classList.toggle('is-hidden', !ds.visible);
      svgTopRow.style.display = ds.visible ? 'flex' : 'none';
      svgDisabled.style.display = ds.visible ? 'none' : 'block';
      svgColorPicker.sync();
      svgFileName.textContent = ds.custom_name || tr('decor.no_svg_loaded');
    }

    allSliders.forEach((s) => s.sync());
    allSelects.forEach((s) => s.sync());
  };

  const retranslate = () => {
    subTabs.retranslate();
    txtCardTitle.textContent = tr('decor.grp_text');
    svgCardTitle.textContent = tr('decor.grp_svg');
    txtColLbl.textContent = tr('editor.color1');
    svgColLbl.textContent = tr('editor.color1');
    txtDisabled.textContent = tr('editor.disabled');
    svgDisabled.textContent = tr('editor.disabled');
    strLbl.textContent = tr('decor.text_label');
    btnUploadDecorFont.setTooltip(tr('editor.upload_font'));
    btnUploadSvg.textContent = tr('decor.upload_svg');
    curvedChk.retranslate();
    allSliders.forEach((s) => s.retranslate());
    allSelects.forEach((s) => s.retranslate());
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
