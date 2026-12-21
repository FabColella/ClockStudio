import pkg from '../../package.json';
import changelog from '../changelog.json';
import { export3mfBlob, exportStlZipBlob } from '../geometry/exporter';
import { applyHandPreset, compileMathExpr, computeHandPhysics, handCenterlineToFormula, handWidthToFormula, presetToFormulas } from '../geometry/handsEngine';
import { plateShapeToFormula, plateStyleToFormula } from '../geometry/manifoldEngine';
import { availableLanguages, getLanguage, onLanguageChange, setLanguage, tr } from '../i18n/translator';
import { DEFAULT_FILAMENT_COLORS, HandCenterlinePreset, HandKind, HandShaftType, HandStylePreset, HandTipPreset, HandWidthPreset, MovementTorqueType, PRINTER_BEDS, shouldSplitPlate } from '../models/config';
import { AppStore } from '../state/store';
import { availableThemes, getThemeKey, onThemeChange, setTheme } from '../theme/themeManager';
import { PlateArrangementViewport } from './plateArrangementViewport';
import { ClockViewport } from './viewport';
import { renderIconSvg } from './icons';
import { IconButton } from './widgets/iconButton';
import { makeFormulaCombobox } from './widgets/formulaCombobox';

let setStatusTip: (msg: string) => void = () => {};

function makeClockDialSelector(
  getSelectedSet: () => Set<number>,
  isVisible: (h: number) => boolean,
  onSelect: (h: number, multi: boolean) => void,
  mode: 'numbers' | 'ticks' = 'numbers'
): { el: HTMLElement; sync: () => void } {
  const wrap = document.createElement('div');
  const dial = document.createElement('div');
  dial.className = 'clock-dial-selector';
  const handShort = document.createElement('div');
  handShort.className = 'clock-dial-hand hand-short';
  const handLong = document.createElement('div');
  handLong.className = 'clock-dial-hand hand-long';
  const dashedHandsWrap = document.createElement('div');
  const center = document.createElement('div');
  center.className = 'clock-dial-center';
  dial.append(dashedHandsWrap, handShort, handLong, center);

  const hint = document.createElement('div');
  hint.className = 'dial-hint';
  wrap.append(dial, hint);

  let shortAngle: number | null = null;
  let longAngle: number | null = null;
  const shortestAngle = (prev: number | null, targetMod360: number): number => {
    if (prev === null) return targetMod360;
    const delta = (((targetMod360 - prev) % 360) + 540) % 360 - 180;
    return prev + delta;
  };

  const btns: HTMLButtonElement[] = [];
  const radius = mode === 'ticks' ? 68 : 66;
  const cx = 88;
  const cy = 88;
  for (let h = 1; h <= 12; h++) {
    const angle = ((90 - h * 30) * Math.PI) / 180;
    const x = cx + radius * Math.cos(angle);
    const y = cy - radius * Math.sin(angle);
    const b = document.createElement('button');
    if (mode === 'ticks') {
      b.className = 'clock-dial-tick' + (h % 3 === 0 ? ' is-cardinal' : '');
      b.title = `Tick #${h}`;
      b.style.transform = `translate(-50%, -50%) rotate(${h * 30}deg)`;
    } else {
      b.className = 'clock-dial-btn';
      b.textContent = String(h);
    }
    b.style.left = `${x}px`;
    b.style.top = `${y}px`;
    b.addEventListener('click', (ev) => onSelect(h, ev.ctrlKey || ev.metaKey));
    dial.appendChild(b);
    btns.push(b);
  }

  const sync = () => {
    const selSet = getSelectedSet();
    const ordered = Array.from(selSet);
    if (ordered.length >= 1) {
      shortAngle = shortestAngle(shortAngle, (ordered[0] % 12) * 30);
      handShort.style.display = 'block';
      handShort.style.transform = `rotate(${shortAngle}deg)`;
    } else {
      handShort.style.display = 'none';
      shortAngle = null;
    }
    if (ordered.length >= 2) {
      longAngle = shortestAngle(longAngle, (ordered[1] % 12) * 30);
      handLong.style.display = 'block';
      handLong.style.transform = `rotate(${longAngle}deg)`;
    } else {
      handLong.style.display = 'none';
      longAngle = null;
    }
    dashedHandsWrap.innerHTML = '';
    for (let i = 2; i < ordered.length; i++) {
      const dh = document.createElement('div');
      dh.className = 'clock-dial-hand hand-dashed';
      dh.style.transform = `rotate(${(ordered[i] % 12) * 30}deg)`;
      dashedHandsWrap.appendChild(dh);
    }

    if (selSet.size === 0) {
      hint.textContent = 'None selected • Click to select';
    } else if (selSet.size === 1) {
      const only = ordered[0];
      hint.textContent = `#${only} • Ctrl+Click to multi-select`;
    } else {
      hint.textContent = `${selSet.size} selected (${ordered.slice().sort((a, b) => a - b).join(', ')})`;
    }
    btns.forEach((b, i) => {
      const h = i + 1;
      b.classList.toggle('active', selSet.has(h));
      b.classList.toggle('hidden-item', !isVisible(h));
    });
  };
  sync();
  return { el: wrap, sync };
}

function makeModernColorPicker(
  getColor: () => string,
  getPalette: () => Array<{ name: string; hex: string }>,
  onChange: (hex: string) => void,
  isMixed?: () => boolean,
  allowCustom = false
): { el: HTMLElement; sync: () => void } {
  const wrap = document.createElement('div');
  wrap.className = 'color-picker-wrap';

  const pill = document.createElement('button');
  pill.className = 'color-pill';
  const dot = document.createElement('span');
  dot.className = 'color-dot';
  const hexLbl = document.createElement('span');
  const caret = document.createElement('span');
  caret.textContent = '▾';
  caret.style.opacity = '0.6';
  pill.append(dot, hexLbl, caret);

  const pop = document.createElement('div');
  pop.className = 'color-popover';
  const grid = document.createElement('div');
  grid.className = 'swatch-grid';

  const customRow = document.createElement('div');
  customRow.className = 'color-custom-row';
  const hexInp = document.createElement('input');
  hexInp.type = 'text';
  hexInp.style.width = '90px';
  hexInp.style.fontFamily = 'monospace';
  const nativeInp = document.createElement('input');
  nativeInp.type = 'color';
  nativeInp.style.width = '32px';
  nativeInp.style.height = '26px';
  nativeInp.style.border = 'none';
  nativeInp.style.padding = '0';
  nativeInp.style.background = 'transparent';
  nativeInp.style.cursor = 'pointer';

  customRow.append(hexInp, nativeInp);
  pop.append(grid);
  if (allowCustom) {
    pop.append(customRow);
  }
  wrap.append(pill, pop);

  const applyColor = (hx: string) => {
    const norm = hx.toUpperCase();
    onChange(norm);
    sync();
  };

  const sync = () => {
    const mixed = isMixed ? isMixed() : false;
    const cur = getColor().toUpperCase();
    dot.classList.toggle('mixed-dot', mixed);
    dot.style.backgroundColor = mixed ? '' : cur;
    hexLbl.textContent = mixed ? 'Mixed' : cur;
    hexInp.value = mixed ? '' : cur;
    hexInp.placeholder = mixed ? 'Mixed' : '';
    nativeInp.value = /^#[0-9A-F]{6}$/i.test(cur) ? cur : '#FFFFFF';
    grid.innerHTML = '';
    getPalette().forEach((c) => {
      const sb = document.createElement('button');
      sb.className = 'swatch-btn' + (!mixed && c.hex.toUpperCase() === cur ? ' active' : '');
      sb.style.backgroundColor = c.hex;
      sb.title = `${c.name} (${c.hex})`;
      sb.addEventListener('click', (e) => {
        e.stopPropagation();
        applyColor(c.hex);
        wrap.classList.remove('open');
      });
      grid.appendChild(sb);
    });
  };

  pill.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.color-picker-wrap.open').forEach((el) => {
      if (el !== wrap) el.classList.remove('open');
    });
    sync();
    wrap.classList.toggle('open');
  });

  pop.addEventListener('click', (e) => e.stopPropagation());
  hexInp.addEventListener('change', () => {
    if (/^#[0-9A-F]{6}$/i.test(hexInp.value.trim())) {
      applyColor(hexInp.value.trim());
    }
  });
  nativeInp.addEventListener('input', () => applyColor(nativeInp.value));
  document.addEventListener('click', () => wrap.classList.remove('open'));

  sync();
  return { el: wrap, sync };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function makeSliderSpin(
  labelKey: string,
  min: number,
  max: number,
  step: number,
  getVal: () => number,
  setVal: (v: number) => void,
  isMixed?: () => boolean,
  onRelease?: (beforeSnap: string) => void,
  captureSnap?: () => string,
  unit = ''
): { el: HTMLElement; sync: () => void; retranslate: () => void } {
  const row = document.createElement('div');
  row.className = 'slider-spin';
  const lbl = document.createElement('label');
  const range = document.createElement('input');
  range.type = 'range';
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  const num = document.createElement('input');
  num.type = 'number';
  num.step = String(step);
  const clampInput = (v: number) => (min >= 0 ? Math.max(0, v) : v);

  let pendingSnap = '';
  const grabSnap = () => {
    if (captureSnap) pendingSnap = captureSnap();
  };
  range.addEventListener('pointerdown', grabSnap);
  num.addEventListener('focus', grabSnap);
  // Prevent accidental value changes while scrolling the panel (forward wheel to scroll container)
  const blockWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).blur();
    const scroller = row.closest('.tab-body, .inspector-scroll, .inspector, .screen') as HTMLElement | null;
    if (scroller) scroller.scrollTop += ev.deltaY;
  };
  range.addEventListener('wheel', blockWheel, { passive: false });
  let numWheelTimer: number | null = null;
  let numWheelSnap = '';
  num.addEventListener(
    'wheel',
    (ev) => {
      if (document.activeElement !== num) {
        blockWheel(ev);
        return;
      }
      ev.preventDefault();
      if (numWheelTimer === null) {
        numWheelSnap = captureSnap ? captureSnap() : '';
      } else {
        window.clearTimeout(numWheelTimer);
      }
      const effStep = ev.altKey ? 0.1 : step;
      const dir = ev.deltaY < 0 ? 1 : -1;
      const next = clampInput(Number((getVal() + dir * effStep).toFixed(4)));
      row.classList.remove('is-mixed');
      num.placeholder = '';
      range.value = String(Math.max(min, Math.min(max, next)));
      num.value = String(next);
      setVal(next);
      numWheelTimer = window.setTimeout(() => {
        numWheelTimer = null;
        if (onRelease) onRelease(numWheelSnap);
      }, 250);
    },
    { passive: false }
  );

  const sync = () => {
    const mixed = isMixed ? isMixed() : false;
    row.classList.toggle('is-mixed', mixed);
    const v = getVal();
    range.value = String(Math.max(min, Math.min(max, v)));
    if (mixed) {
      num.value = '';
      num.placeholder = 'Mixed';
    } else {
      num.placeholder = '';
      num.value = String(v);
    }
  };
  const retranslate = () => {
    lbl.textContent = tr(labelKey);
  };

  range.addEventListener('input', () => {
    const v = Number(range.value);
    row.classList.remove('is-mixed');
    num.placeholder = '';
    num.value = String(v);
    setVal(v);
  });
  range.addEventListener('change', () => {
    if (onRelease) onRelease(pendingSnap);
  });
  num.addEventListener('change', () => {
    const parsed = Number(num.value);
    if (!Number.isFinite(parsed)) {
      sync();
      return;
    }
    const v = clampInput(parsed);
    row.classList.remove('is-mixed');
    num.placeholder = '';
    range.value = String(Math.max(min, Math.min(max, v)));
    num.value = String(v);
    setVal(v);
    if (onRelease) onRelease(pendingSnap);
  });

  const unitEl = document.createElement('span');
  unitEl.className = 'slider-unit';
  unitEl.textContent = unit;

  row.addEventListener('mouseenter', () => {
    const tipKey = `tips.${labelKey}`;
    const tip = tr(tipKey);
    setStatusTip(tip !== tipKey ? tip : tr(labelKey));
  });
  row.addEventListener('mouseleave', () => {
    setStatusTip(tr('editor.ready'));
  });

  row.append(lbl, range, num, unitEl);
  retranslate();
  sync();
  return { el: row, sync, retranslate };
}

export function mountApp(rootEl: HTMLElement): void {
  const store = new AppStore();
  setTheme(store.config.theme);

  const shell = document.createElement('div');
  shell.className = 'app-shell';
  rootEl.innerHTML = '';
  rootEl.appendChild(shell);

  // --- Top MenuBar ---
  const menubar = document.createElement('div');
  menubar.className = 'menubar';
  shell.appendChild(menubar);

  const mainBody = document.createElement('div');
  mainBody.className = 'main-body';
  shell.appendChild(mainBody);

  const navRail = document.createElement('div');
  navRail.className = 'nav-rail';
  mainBody.appendChild(navRail);

  const screenHost = document.createElement('div');
  screenHost.className = 'screen-host';
  mainBody.appendChild(screenHost);

  const statusBar = document.createElement('div');
  statusBar.className = 'status-bar';
  const statusMsg = document.createElement('span');
  statusMsg.className = 'status-msg';
  statusMsg.textContent = tr('editor.ready');
  const statusVer = document.createElement('button');
  statusVer.type = 'button';
  statusVer.className = 'status-version';
  statusVer.textContent = `v${pkg.version}`;
  statusVer.addEventListener('mouseenter', () => setStatusTip(tr('tips.changelog.open')));
  statusVer.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  const openChangelog = () => {
    const backdrop = document.createElement('div');
    backdrop.className = 'changelog-backdrop';
    const modal = document.createElement('div');
    modal.className = 'changelog-modal';
    const header = document.createElement('div');
    header.className = 'changelog-header';
    const title = document.createElement('span');
    title.textContent = `${tr('changelog.title')} — v${pkg.version}`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn';
    closeBtn.textContent = tr('changelog.close');
    const close = () => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    document.addEventListener('keydown', onKey);
    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'changelog-body';
    const lang = getLanguage() === 'it' ? 'it' : 'en';
    changelog.forEach((entry) => {
      const sec = document.createElement('div');
      sec.className = 'changelog-entry';
      const h = document.createElement('h4');
      h.textContent = entry.version === 'Upcoming' ? tr('changelog.upcoming') : entry.version;
      if (entry.date) {
        const d = document.createElement('span');
        d.className = 'changelog-date';
        d.textContent = entry.date;
        h.appendChild(d);
      }
      const ul = document.createElement('ul');
      const items = entry.notes[lang] ?? entry.notes.en;
      items.forEach((line) => {
        const li = document.createElement('li');
        li.textContent = line;
        ul.appendChild(li);
      });
      sec.append(h, ul);
      body.appendChild(sec);
    });

    modal.append(header, body);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  };
  statusVer.addEventListener('click', openChangelog);
  statusBar.append(statusMsg, statusVer);
  shell.appendChild(statusBar);
  store.onStatus((msg) => {
    statusMsg.textContent = msg;
  });
  setStatusTip = (msg: string) => store.emitStatus(msg);

  // Screens
  const screenHome = document.createElement('div');
  screenHome.className = 'screen';
  const screenEditor = document.createElement('div');
  screenEditor.className = 'screen editor-screen active';
  const screenExport = document.createElement('div');
  screenExport.className = 'screen';
  const screenPrinter = document.createElement('div');
  screenPrinter.className = 'screen printer-screen';
  const screenFaceplate = document.createElement('div');
  screenFaceplate.className = 'screen';
  const screenSettings = document.createElement('div');
  screenSettings.className = 'screen';
  const screenDocs = document.createElement('div');
  screenDocs.className = 'screen';

  const screens = [
    { id: 'home', key: 'nav.home', icon: 'home', el: screenHome },
    { id: 'editor', key: 'nav.editor', icon: 'cube', el: screenEditor },
    { id: 'printer', key: 'nav.printer', icon: 'printer', el: screenPrinter },
    { id: 'docs', key: 'nav.docs', icon: 'book', el: screenDocs },
  ];

  const navButtons = new Map<string, HTMLButtonElement>();
  const switchScreen = (id: string) => {
    screens.forEach((s) => {
      s.el.classList.toggle('active', s.id === id);
      navButtons.get(s.id)?.classList.toggle('active', s.id === id);
    });
    if (id === 'editor') viewport.resize();
    if (id === 'export') refreshExportSummary();
    if (id === 'printer') {
      plateViewport.resize();
      renderPrinterPreview();
    }
  };

  screens.forEach((s) => {
    screenHost.appendChild(s.el);
    const btn = document.createElement('button');
    btn.className = 'nav-btn' + (s.id === 'editor' ? ' active' : '');
    btn.innerHTML = `${renderIconSvg(s.icon, 22)}<span>${tr(s.key)}</span>`;
    btn.addEventListener('click', () => switchScreen(s.id));
    navRail.appendChild(btn);
    navButtons.set(s.id, btn);
  });

  const navSpacer = document.createElement('div');
  navSpacer.className = 'nav-spacer';
  navRail.appendChild(navSpacer);

  const btnUndo = new IconButton({
    icon: 'arrow-back-up',
    tooltip: tr('nav.undo_tip'),
    size: 20,
    className: 'nav-btn',
    onClick: () => store.undo(),
    onHoverStatus: (m) => store.emitStatus(m),
  });
  navRail.appendChild(btnUndo.el);

  const btnRedo = new IconButton({
    icon: 'arrow-forward-up',
    tooltip: tr('nav.redo_tip'),
    size: 20,
    className: 'nav-btn',
    onClick: () => store.redo(),
    onHoverStatus: (m) => store.emitStatus(m),
  });
  navRail.appendChild(btnRedo.el);

  // --- Editor Screen ---
  const editorLayout = document.createElement('div');
  editorLayout.className = 'editor-layout';
  screenEditor.appendChild(editorLayout);

  const vpCol = document.createElement('div');
  vpCol.className = 'viewport-col';
  editorLayout.appendChild(vpCol);

  const vpToolbar = document.createElement('div');
  vpToolbar.className = 'viewport-toolbar';
  vpCol.appendChild(vpToolbar);

  const glContainer = document.createElement('div');
  glContainer.className = 'gl-container';
  vpCol.appendChild(glContainer);

  const viewport = new ClockViewport(glContainer, store);
  store.onGeometryReady((geo) => {
    viewport.updateGeometry(geo);
    if (screenPrinter.classList.contains('active')) renderPrinterPreview();
  });

  const camPresets: Array<{ key: string; preset: 'front' | 'back' | 'iso' | 'reset' }> = [
    { key: 'editor.cam_front', preset: 'front' },
    { key: 'editor.cam_back', preset: 'back' },
    { key: 'editor.cam_iso', preset: 'iso' },
    { key: 'editor.cam_reset', preset: 'reset' },
  ];
  const camBtns = camPresets.map((cp) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.addEventListener('click', () => viewport.setCameraPreset(cp.preset));
    vpToolbar.appendChild(b);
    return { key: cp.key, btn: b };
  });

  const explodeCtrl = makeSliderSpin(
    'editor.explode',
    0,
    2,
    0.1,
    () => store.explodeFactor,
    (v) => {
      store.explodeFactor = v;
      viewport.applyExplode();
    }
  );
  explodeCtrl.el.style.width = '230px';
  explodeCtrl.el.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const step = ev.altKey ? 0.01 : 0.05;
      const dir = ev.deltaY < 0 ? 1 : -1;
      const next = Math.max(0, Math.min(2, Number((store.explodeFactor + dir * step).toFixed(3))));
      store.explodeFactor = next;
      explodeCtrl.sync();
      store.emitLiveTransform();
    },
    { passive: false }
  );
  vpToolbar.appendChild(explodeCtrl.el);

  // Live Time Simulator slider in top bar (0..43199 seconds = 12h cycle)
  const timeWrap = document.createElement('div');
  timeWrap.style.display = 'inline-flex';
  timeWrap.style.alignItems = 'center';
  timeWrap.style.gap = '6px';
  timeWrap.style.fontSize = '12px';
  const timeLbl = document.createElement('span');
  timeLbl.textContent = tr('editor.time_sim');
  const timeRange = document.createElement('input');
  timeRange.type = 'range';
  timeRange.min = '0';
  timeRange.max = '43199';
  timeRange.step = '1';
  timeRange.style.width = '125px';
  timeRange.value = String(
    (store.config.hands.preview_hour % 12) * 3600 +
      (store.config.hands.preview_minute % 60) * 60 +
      (store.config.hands.preview_second % 60)
  );
  const timeInput = document.createElement('input');
  timeInput.type = 'text';
  timeInput.style.fontFamily = 'monospace';
  timeInput.style.width = '68px';
  timeInput.style.textAlign = 'center';
  timeInput.style.padding = '2px 4px';
  timeInput.style.fontSize = '12px';
  const fmtTime = (secs: number) => {
    const h = Math.floor(secs / 3600) % 12 || 12;
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  const applyTimeSecs = (rawSecs: number) => {
    const secs = ((rawSecs % 43200) + 43200) % 43200;
    store.config.hands.preview_hour = Math.floor(secs / 3600);
    store.config.hands.preview_minute = Math.floor((secs % 3600) / 60);
    store.config.hands.preview_second = secs % 60;
    timeRange.value = String(secs);
    timeInput.value = fmtTime(secs);
    store.emitLiveTransform();
  };
  timeInput.value = fmtTime(Number(timeRange.value));
  timeRange.addEventListener('input', () => applyTimeSecs(Number(timeRange.value)));
  timeInput.addEventListener('change', () => {
    const parts = timeInput.value.trim().split(':').map((p) => Number(p));
    if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
      const h = Math.max(0, Math.min(23, Math.floor(parts[0]))) % 12;
      const m = Math.max(0, Math.min(59, Math.floor(parts[1])));
      const s = parts.length >= 3 ? Math.max(0, Math.min(59, Math.floor(parts[2]))) : 0;
      applyTimeSecs(h * 3600 + m * 60 + s);
    } else {
      timeInput.value = fmtTime(Number(timeRange.value));
    }
  });
  timeWrap.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const step = ev.altKey ? 1 : 60;
      const dir = ev.deltaY < 0 ? 1 : -1;
      applyTimeSecs(Number(timeRange.value) + dir * step);
    },
    { passive: false }
  );
  onLanguageChange(() => { timeLbl.textContent = tr('editor.time_sim'); });
  timeWrap.append(timeLbl, timeRange, timeInput);
  vpToolbar.appendChild(timeWrap);

  let gridVisible = true;
  const btnGrid = document.createElement('button');
  btnGrid.type = 'button';
  btnGrid.className = 'btn icon-btn active';
  btnGrid.innerHTML = renderIconSvg('grid-4x4', 16);
  btnGrid.title = tr('editor.show_grid');
  btnGrid.setAttribute('aria-pressed', 'true');
  btnGrid.addEventListener('click', () => {
    gridVisible = !gridVisible;
    viewport.setGridVisible(gridVisible);
    btnGrid.classList.toggle('active', gridVisible);
    btnGrid.setAttribute('aria-pressed', String(gridVisible));
  });
  btnGrid.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.show_grid')));
  btnGrid.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnGrid);

  let keepOpaque = false;
  const btnKeepOpaque = document.createElement('button');
  btnKeepOpaque.type = 'button';
  btnKeepOpaque.className = 'btn icon-btn';
  btnKeepOpaque.innerHTML = renderIconSvg('eye', 16);
  btnKeepOpaque.title = tr('editor.keep_opaque');
  btnKeepOpaque.setAttribute('aria-pressed', 'false');
  btnKeepOpaque.addEventListener('click', () => {
    keepOpaque = !keepOpaque;
    viewport.setTabDimmingEnabled(!keepOpaque);
    btnKeepOpaque.classList.toggle('active', keepOpaque);
    btnKeepOpaque.setAttribute('aria-pressed', String(keepOpaque));
  });
  btnKeepOpaque.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.keep_opaque')));
  btnKeepOpaque.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnKeepOpaque);

  const tbSpacer = document.createElement('div');
  tbSpacer.className = 'spacer';
  vpToolbar.appendChild(tbSpacer);

  const busyBadge = document.createElement('span');
  busyBadge.className = 'busy-badge';
  busyBadge.textContent = tr('editor.ready');
  vpToolbar.appendChild(busyBadge);
  store.onBusyChange((_busy, msg) => {
    busyBadge.textContent = msg;
  });

  // Inspector
  const makeSplitter = (onDrag: (dx: number) => void): HTMLDivElement => {
    const sp = document.createElement('div');
    sp.className = 'pane-splitter';
    let lastX = 0;
    sp.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      lastX = ev.clientX;
      sp.classList.add('dragging');
      sp.setPointerCapture(ev.pointerId);
    });
    sp.addEventListener('pointermove', (ev) => {
      if (!sp.classList.contains('dragging')) return;
      const dx = ev.clientX - lastX;
      lastX = ev.clientX;
      onDrag(dx);
    });
    const stop = () => sp.classList.remove('dragging');
    sp.addEventListener('pointerup', stop);
    sp.addEventListener('pointercancel', stop);
    return sp;
  };

  const inspector = document.createElement('div');
  inspector.className = 'inspector-col';
  inspector.style.width = 'clamp(320px, 33vw, 560px)';
  inspector.style.flexShrink = '0';
  const editorSplitter = makeSplitter((dx) => {
    const maxW = Math.max(640, Math.round(window.innerWidth * 0.55));
    const next = Math.max(260, Math.min(maxW, inspector.getBoundingClientRect().width - dx));
    inspector.style.width = `${Math.round(next)}px`;
  });
  editorLayout.append(editorSplitter, inspector);

  const tabBar = document.createElement('div');
  tabBar.className = 'tab-bar';
  inspector.appendChild(tabBar);

  const tabBody = document.createElement('div');
  tabBody.className = 'tab-body';
  inspector.appendChild(tabBody);

  const tabDefs = [
    { id: 'numbers', key: 'editor.tab_numbers' },
    { id: 'plate', key: 'editor.tab_plate' },
    { id: 'hands', key: 'editor.tab_hands' },
  ];
  const tabBtns = new Map<string, HTMLButtonElement>();
  const tabPanes = new Map<string, HTMLElement>();

  const switchTab = (id: string) => {
    tabDefs.forEach((t) => {
      tabBtns.get(t.id)?.classList.toggle('active', t.id === id);
      const p = tabPanes.get(t.id);
      if (p) p.style.display = t.id === id ? 'block' : 'none';
    });
  };

  tabDefs.forEach((t, idx) => {
    const b = document.createElement('button');
    b.className = 'tab-btn' + (idx === 0 ? ' active' : '');
    b.addEventListener('click', () => switchTab(t.id));
    tabBar.appendChild(b);
    tabBtns.set(t.id, b);

    const pane = document.createElement('div');
    pane.style.display = idx === 0 ? (t.id === 'numbers' ? 'flex' : 'block') : 'none';
    if (t.id === 'numbers') {
      pane.style.height = '100%';
    }
    tabBody.appendChild(pane);
    tabPanes.set(t.id, pane);
  });

  // Shared checkable sub-tab bar (used by both Numbers/Ticks and Hour/Minute/Second)
  function makeCheckableSubTabBar<T extends string>(
    items: Array<{ id: T; label: string; checked: boolean; onToggle?: (checked: boolean) => void }>,
    activeId: T,
    onSelect: (id: T) => void
  ) {
    const el = document.createElement('div');
    el.className = 'sub-tab-bar';
    const buttons = new Map<T, HTMLButtonElement>();
    const checkboxes = new Map<T, HTMLInputElement>();
    const labels = new Map<T, HTMLSpanElement>();
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sub-tab-btn' + (item.id === activeId ? ' active' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = item.checked;
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      if (item.onToggle) {
        cb.addEventListener('change', () => item.onToggle!(cb.checked));
      }
      const sp = document.createElement('span');
      sp.textContent = item.label;
      btn.append(cb, sp);
      btn.addEventListener('click', () => onSelect(item.id));
      buttons.set(item.id, btn);
      checkboxes.set(item.id, cb);
      labels.set(item.id, sp);
      el.appendChild(btn);
    });
    const setActive = (id: T) => {
      buttons.forEach((b, k) => b.classList.toggle('active', k === id));
    };
    return { el, buttons, checkboxes, labels, setActive };
  }

  // Hands / Lancette Tab
  const handsPane = tabPanes.get('hands')!;
  let activeHandKind: HandKind = 'minute';
  const commitHands = (fn: () => void) => {
    store.pushUndo();
    fn();
    store.emitConfigChanged();
    store.requestRebuild();
  };

  const handSubTabs = makeCheckableSubTabBar<HandKind>(
    (['hour', 'minute', 'second'] as HandKind[]).map((k) => ({
      id: k,
      label: tr(`hands.${k}`),
      checked: store.config.hands[k].visible,
      onToggle: (checked) => {
        commitHands(() => {
          store.config.hands[k].visible = checked;
        });
        refreshHandsUI();
      },
    })),
    activeHandKind,
    (k) => {
      activeHandKind = k;
      viewport.setActiveHandKind(k);
      refreshHandsUI();
    }
  );
  handSubTabs.el.style.marginBottom = '10px';
  const kindBtns = handSubTabs.buttons;
  const kindCbs = handSubTabs.checkboxes;
  const kindSpans = handSubTabs.labels;
  handsPane.appendChild(handSubTabs.el);

  const handsCard = document.createElement('div');
  handsCard.className = 'card';
  handsPane.appendChild(handsCard);

  const handsKindTitle = document.createElement('h4');
  handsKindTitle.style.display = 'none';

  const centerFormulaDirty = new Map<HandKind, boolean>();
  const widthFormulaDirty = new Map<HandKind, boolean>();
  let shapeFormulaDirty = false;
  let bumpFormulaDirty = false;

  const handCenterRow = document.createElement('div');
  handCenterRow.className = 'row';
  const handCenterLbl = document.createElement('label');
  const handCenterSel = document.createElement('select');
  const centerKeys: HandCenterlinePreset[] = ['straight', 'wiggly_straight', 'spiral'];
  centerKeys.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p;
    handCenterSel.appendChild(opt);
  });
  handCenterSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  handCenterSel.addEventListener('change', () => {
    commitHands(() => {
      store.config.hands[activeHandKind].centerline_preset = handCenterSel.value as HandCenterlinePreset;
    });
    refreshHandsUI();
  });
  const handCenterInput = document.createElement('input');
  handCenterInput.type = 'text';
  handCenterInput.className = 'formula-input';
  const handCenterErr = document.createElement('div');
  handCenterErr.style.fontSize = '11px';
  handCenterErr.style.color = '#dc2626';
  handCenterInput.addEventListener('input', () => {
    centerFormulaDirty.set(activeHandKind, handCenterInput.value.trim().length > 0);
    const res = compileMathExpr(handCenterInput.value);
    handCenterErr.textContent = res.error ? res.error : '';
    if (!res.error) {
      commitHands(() => {
        store.config.hands[activeHandKind].formula_centerline = handCenterInput.value;
      });
    }
  });
  const handCenterBtn = document.createElement('button');
  handCenterBtn.type = 'button';
  handCenterBtn.className = 'formula-toggle-btn';
  handCenterBtn.textContent = 'f(x)';
  handCenterBtn.addEventListener('click', () => {
    commitHands(() => {
      const hc = store.config.hands[activeHandKind];
      const next = !(hc.centerline_formula_enabled ?? hc.advanced_mode);
      hc.centerline_formula_enabled = next;
      if (next && !centerFormulaDirty.get(activeHandKind)) {
        hc.formula_centerline = handCenterlineToFormula(hc);
      }
    });
    refreshHandsUI();
  });
  handCenterRow.append(handCenterLbl, handCenterSel, handCenterInput, handCenterBtn);
  handCenterRow.addEventListener('mouseenter', () => setStatusTip(tr('tips.hands.centerline')));
  handCenterRow.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  handsCard.append(handCenterRow, handCenterErr);

  const handWidthRow = document.createElement('div');
  handWidthRow.className = 'row';
  const handWidthLbl = document.createElement('label');
  const handWidthSel = document.createElement('select');
  const widthKeys: HandWidthPreset[] = ['taper', 'baton', 'swell_taper'];
  widthKeys.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p;
    handWidthSel.appendChild(opt);
  });
  handWidthSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  handWidthSel.addEventListener('change', () => {
    commitHands(() => {
      store.config.hands[activeHandKind].width_preset = handWidthSel.value as HandWidthPreset;
    });
    refreshHandsUI();
  });
  const handWidthInput = document.createElement('input');
  handWidthInput.type = 'text';
  handWidthInput.className = 'formula-input';
  const handWidthErr = document.createElement('div');
  handWidthErr.style.fontSize = '11px';
  handWidthErr.style.color = '#dc2626';
  handWidthInput.addEventListener('input', () => {
    widthFormulaDirty.set(activeHandKind, handWidthInput.value.trim().length > 0);
    const res = compileMathExpr(handWidthInput.value);
    handWidthErr.textContent = res.error ? res.error : '';
    if (!res.error) {
      commitHands(() => {
        store.config.hands[activeHandKind].formula_width = handWidthInput.value;
      });
    }
  });
  const handWidthBtn = document.createElement('button');
  handWidthBtn.type = 'button';
  handWidthBtn.className = 'formula-toggle-btn';
  handWidthBtn.textContent = 'f(x)';
  handWidthBtn.addEventListener('click', () => {
    commitHands(() => {
      const hc = store.config.hands[activeHandKind];
      const next = !(hc.width_formula_enabled ?? hc.advanced_mode);
      hc.width_formula_enabled = next;
      if (next && !widthFormulaDirty.get(activeHandKind)) {
        hc.formula_width = handWidthToFormula(hc);
      }
    });
    refreshHandsUI();
  });
  handWidthRow.append(handWidthLbl, handWidthSel, handWidthInput, handWidthBtn);
  handWidthRow.addEventListener('mouseenter', () => setStatusTip(tr('tips.hands.width')));
  handWidthRow.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  handsCard.append(handWidthRow, handWidthErr);

  const tipCircleToggleRow = document.createElement('div');
  tipCircleToggleRow.className = 'row';
  tipCircleToggleRow.style.marginTop = '6px';
  const tipCircleLbl = document.createElement('label');
  const tipPresetSel = document.createElement('select');
  const tipPresetKeys: HandTipPreset[] = ['none', 'hollow_ring', 'solid_disc', 'tail_ring', 'tail_disc'];
  tipPresetKeys.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p;
    tipPresetSel.appendChild(opt);
  });
  tipPresetSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  tipPresetSel.addEventListener('change', () => {
    const val = tipPresetSel.value as HandTipPreset;
    commitHands(() => {
      const hc = store.config.hands[activeHandKind];
      hc.tip_preset = val;
      hc.tip_circle_enabled = val !== 'none';
      if (val !== 'none' && hc.tip_circle_diam_mm <= 0.5) {
        hc.tip_circle_diam_mm = Math.max(10, hc.base_width_mm * 1.8);
      }
      if ((val === 'hollow_ring' || val === 'tail_ring') && hc.tip_circle_hole_mm <= 0.5) {
        hc.tip_circle_hole_mm = hc.tip_circle_diam_mm * 0.5;
      }
    });
    refreshHandsUI();
  });
  tipCircleToggleRow.append(tipCircleLbl, tipPresetSel);
  tipCircleToggleRow.addEventListener('mouseenter', () => setStatusTip(tr('tips.hands.tip_preset')));
  tipCircleToggleRow.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  handsCard.appendChild(tipCircleToggleRow);

  void presetToFormulas;
  void applyHandPreset;
  const handPresetRow = document.createElement('div');
  handPresetRow.style.display = 'none';
  const handPresetLbl = document.createElement('label');
  const handPresetSel = document.createElement('select');
  const handFormulaBtn = document.createElement('button');
  handFormulaBtn.type = 'button';
  handPresetRow.append(handPresetLbl, handPresetSel, handFormulaBtn);

  const handColorRow = document.createElement('div');
  handColorRow.className = 'row';
  const handColorLbl = document.createElement('label');
  const handColorPicker = makeModernColorPicker(
    () => store.config.hands[activeHandKind].color_hex,
    () => store.config.printer.available_colors,
    (hex) => {
      commitHands(() => {
        store.config.hands[activeHandKind].color_hex = hex;
      });
    },
    undefined,
    false
  );
  handColorRow.append(handColorLbl, handColorPicker.el);
  handsCard.appendChild(handColorRow);

  // Dimensions card
  const handDimsCard = document.createElement('div');
  handDimsCard.className = 'card';
  handsPane.appendChild(handDimsCard);
  const handDimsTitle = document.createElement('h4');
  handDimsTitle.style.margin = '0 0 8px 0';
  handDimsCard.appendChild(handDimsTitle);

  const hLenSlider = makeSliderSpin('hands.length', 20, 250, 1,
    () => store.config.hands[activeHandKind].length_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].length_mm = v; }); refreshHandsAdvisor(); });
  const hTailSlider = makeSliderSpin('hands.tail_length', 0, 80, 1,
    () => store.config.hands[activeHandKind].tail_length_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].tail_length_mm = v; }); refreshHandsAdvisor(); });
  const hBaseWSlider = makeSliderSpin('hands.base_width', 1.5, 30, 0.5,
    () => store.config.hands[activeHandKind].base_width_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].base_width_mm = v; }); refreshHandsAdvisor(); });
  const hTipWSlider = makeSliderSpin('hands.tip_width', 0.8, 20, 0.2,
    () => store.config.hands[activeHandKind].tip_width_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].tip_width_mm = v; }); refreshHandsAdvisor(); });
  const hThickSlider = makeSliderSpin('hands.thickness', 0.8, 8, 0.1,
    () => store.config.hands[activeHandKind].thickness_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].thickness_mm = v; }); refreshHandsAdvisor(); });
  handDimsCard.append(hLenSlider.el, hTailSlider.el, hBaseWSlider.el, hTipWSlider.el, hThickSlider.el);

  // Style modifiers card
  const handStyleCard = document.createElement('div');
  handStyleCard.className = 'card';
  handsPane.appendChild(handStyleCard);
  const handStyleTitle = document.createElement('h4');
  handStyleTitle.style.margin = '0 0 8px 0';
  handStyleCard.appendChild(handStyleTitle);

  const hWaveAmp = makeSliderSpin('hands.wave_amp', 0, 20, 0.5,
    () => store.config.hands[activeHandKind].wave_amplitude_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].wave_amplitude_mm = v; }); refreshHandsAdvisor(); });
  const hWaveFreq = makeSliderSpin('hands.wave_freq', 0.5, 8, 0.25,
    () => store.config.hands[activeHandKind].wave_frequency,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].wave_frequency = v; }); refreshHandsAdvisor(); });
  const hWaveEnd = makeSliderSpin('hands.wave_end', 0.2, 0.95, 0.05,
    () => store.config.hands[activeHandKind].wave_end_t,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].wave_end_t = v; }); refreshHandsAdvisor(); });
  const hSpiralTurns = makeSliderSpin('hands.spiral_turns', -4, 4, 0.25,
    () => store.config.hands[activeHandKind].spiral_turns,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].spiral_turns = v; }); refreshHandsAdvisor(); });
  const hSwellPos = makeSliderSpin('hands.swell_pos', 0.15, 0.85, 0.05,
    () => store.config.hands[activeHandKind].swell_pos,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].swell_pos = v; }); refreshHandsAdvisor(); });
  const hSwellAmt = makeSliderSpin('hands.swell_amt', 0, 20, 0.5,
    () => store.config.hands[activeHandKind].swell_amount,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].swell_amount = v; }); refreshHandsAdvisor(); });
  const hTipDiam = makeSliderSpin('hands.tip_circle_diam', 0, 30, 0.5,
    () => store.config.hands[activeHandKind].tip_circle_diam_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].tip_circle_diam_mm = v; }); refreshHandsAdvisor(); });
  const hTipHole = makeSliderSpin('hands.tip_circle_hole', 0, 24, 0.5,
    () => store.config.hands[activeHandKind].tip_circle_hole_mm,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].tip_circle_hole_mm = v; }); refreshHandsAdvisor(); });
  const hTipPos = makeSliderSpin('hands.tip_circle_pos', 0.2, 0.98, 0.02,
    () => store.config.hands[activeHandKind].tip_circle_pos,
    (v) => { commitHands(() => { store.config.hands[activeHandKind].tip_circle_pos = v; }); refreshHandsAdvisor(); });
  handStyleCard.append(
    hWaveAmp.el, hWaveFreq.el, hWaveEnd.el,
    hSpiralTurns.el, hSwellPos.el, hSwellAmt.el,
    hTipDiam.el, hTipHole.el, hTipPos.el
  );
  // Place preset-dependent modifiers directly below their respective combobox/toggle via shared FormulaCombobox
  const handCenterSep = document.createElement('hr');
  handCenterSep.className = 'subframe-sep';
  const handWidthSep = document.createElement('hr');
  handWidthSep.className = 'subframe-sep';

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
    toggleTipKey: 'hands.advanced_mode',
    options: [
      { value: 'straight', labelKey: 'hands.centerline_straight' },
      { value: 'wiggly_straight', labelKey: 'hands.centerline_wiggly_straight' },
      { value: 'spiral', labelKey: 'hands.centerline_spiral' },
    ],
    presetControls: {
      wiggly_straight: [hWaveAmp.el, hWaveFreq.el, hWaveEnd.el],
      spiral: [hSpiralTurns.el],
    },
    getContextKey: () => activeHandKind,
    getPreset: getActiveCenterPreset,
    onPresetChange: (v) => {
      commitHands(() => {
        store.config.hands[activeHandKind].centerline_preset = v;
      });
      refreshHandsUI();
    },
    isFormulaMode: () => {
      const hc = store.config.hands[activeHandKind];
      return Boolean(hc.centerline_formula_enabled ?? hc.advanced_mode);
    },
    onToggleFormula: (enabled) => {
      commitHands(() => {
        store.config.hands[activeHandKind].centerline_formula_enabled = enabled;
      });
      refreshHandsUI();
    },
    getFormula: () => store.config.hands[activeHandKind].formula_centerline,
    onFormulaChange: (val) => {
      commitHands(() => {
        store.config.hands[activeHandKind].formula_centerline = val;
      });
    },
    presetToFormula: () => handCenterlineToFormula(store.config.hands[activeHandKind]),
    onStatusTip: (msg) => setStatusTip(msg),
    tr,
  });

  const handWidthCombo = makeFormulaCombobox<HandWidthPreset>({
    labelKey: 'hands.width',
    tipKey: 'tips.hands.width',
    toggleTipKey: 'hands.advanced_mode',
    options: [
      { value: 'taper', labelKey: 'hands.width_taper' },
      { value: 'baton', labelKey: 'hands.width_baton' },
      { value: 'swell_taper', labelKey: 'hands.width_swell_taper' },
    ],
    presetControls: {
      swell_taper: [hSwellPos.el, hSwellAmt.el],
    },
    getContextKey: () => activeHandKind,
    getPreset: getActiveWidthPreset,
    onPresetChange: (v) => {
      commitHands(() => {
        store.config.hands[activeHandKind].width_preset = v;
      });
      refreshHandsUI();
    },
    isFormulaMode: () => {
      const hc = store.config.hands[activeHandKind];
      return Boolean(hc.width_formula_enabled ?? hc.advanced_mode);
    },
    onToggleFormula: (enabled) => {
      commitHands(() => {
        store.config.hands[activeHandKind].width_formula_enabled = enabled;
      });
      refreshHandsUI();
    },
    getFormula: () => store.config.hands[activeHandKind].formula_width,
    onFormulaChange: (val) => {
      commitHands(() => {
        store.config.hands[activeHandKind].formula_width = val;
      });
    },
    presetToFormula: () => handWidthToFormula(store.config.hands[activeHandKind]),
    onStatusTip: (msg) => setStatusTip(msg),
    tr,
  });

  handCenterRow.style.display = 'none';
  handCenterErr.style.display = 'none';
  handWidthRow.style.display = 'none';
  handWidthErr.style.display = 'none';
  handCenterRow.before(handCenterCombo.el, handCenterSep);
  handWidthRow.before(handWidthCombo.el, handWidthSep);
  tipCircleToggleRow.after(hTipDiam.el, hTipHole.el, hTipPos.el);
  handStyleCard.style.display = 'none';

  // Advanced Formula Card
  const handFormulaCard = document.createElement('div');
  handFormulaCard.className = 'card';
  handsPane.appendChild(handFormulaCard);
  const handFormulaTitle = document.createElement('h4');
  handFormulaTitle.style.margin = '0 0 8px 0';
  handFormulaCard.appendChild(handFormulaTitle);

  const advWrap = document.createElement('label');
  advWrap.style.display = 'flex';
  advWrap.style.alignItems = 'center';
  advWrap.style.gap = '8px';
  advWrap.style.marginBottom = '8px';
  const advCb = document.createElement('input');
  advCb.type = 'checkbox';
  advCb.addEventListener('change', () => {
    commitHands(() => {
      store.config.hands[activeHandKind].advanced_mode = advCb.checked;
      if (advCb.checked) store.config.hands[activeHandKind].preset = 'custom_formula';
    });
    refreshHandsUI();
  });
  const advLbl = document.createElement('span');
  advWrap.append(advCb, advLbl);
  handFormulaCard.appendChild(advWrap);

  const fyLbl = document.createElement('div');
  fyLbl.style.fontSize = '12px';
  fyLbl.style.marginBottom = '2px';
  const fyInput = document.createElement('input');
  fyInput.type = 'text';
  fyInput.style.width = '100%';
  fyInput.style.marginBottom = '6px';
  fyInput.style.fontFamily = 'monospace';
  fyInput.addEventListener('input', () => {
    const res = compileMathExpr(fyInput.value);
    fErrEl.textContent = res.error ? `y(t): ${res.error}` : '';
    if (!res.error) {
      commitHands(() => { store.config.hands[activeHandKind].formula_centerline = fyInput.value; });
      refreshHandsAdvisor();
    }
  });

  const fwLbl = document.createElement('div');
  fwLbl.style.fontSize = '12px';
  fwLbl.style.marginBottom = '2px';
  const fwInput = document.createElement('input');
  fwInput.type = 'text';
  fwInput.style.width = '100%';
  fwInput.style.marginBottom = '6px';
  fwInput.style.fontFamily = 'monospace';
  fwInput.addEventListener('input', () => {
    const res = compileMathExpr(fwInput.value);
    fErrEl.textContent = res.error ? `w(t): ${res.error}` : '';
    if (!res.error) {
      commitHands(() => { store.config.hands[activeHandKind].formula_width = fwInput.value; });
      refreshHandsAdvisor();
    }
  });

  const fHintEl = document.createElement('div');
  fHintEl.style.fontSize = '11px';
  fHintEl.style.opacity = '0.75';
  const fErrEl = document.createElement('div');
  fErrEl.style.fontSize = '11px';
  fErrEl.style.color = '#dc2626';
  fErrEl.style.marginTop = '4px';
  handFormulaCard.append(fyLbl, fyInput, fwLbl, fwInput, fHintEl, fErrEl);

  // Mechanism & Attachment Card
  const handAttachCard = document.createElement('div');
  handAttachCard.className = 'card';
  handsPane.appendChild(handAttachCard);
  const handAttachTitle = document.createElement('h4');
  handAttachTitle.style.margin = '0 0 8px 0';
  handAttachCard.appendChild(handAttachTitle);

  const torqueRow = document.createElement('div');
  torqueRow.className = 'row';
  const torqueLbl = document.createElement('label');
  const torqueSel = document.createElement('select');
  const optStd = document.createElement('option');
  optStd.value = 'standard';
  const optHi = document.createElement('option');
  optHi.value = 'high_torque';
  torqueSel.append(optStd, optHi);
  torqueSel.addEventListener('change', () => {
    commitHands(() => { store.config.hands.movement_torque = torqueSel.value as MovementTorqueType; });
    refreshHandsAdvisor();
  });
  torqueRow.append(torqueLbl, torqueSel);

  const shaftRow = document.createElement('div');
  shaftRow.className = 'row';
  const shaftLbl = document.createElement('label');
  const shaftSel = document.createElement('select');
  const optEuro = document.createElement('option');
  optEuro.value = 'euroshaft';
  const optRound = document.createElement('option');
  optRound.value = 'round';
  shaftSel.append(optEuro, optRound);
  shaftSel.addEventListener('change', () => {
    commitHands(() => {
      const st = shaftSel.value as HandShaftType;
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
    });
    refreshHandsUI();
  });
  shaftRow.append(shaftLbl, shaftSel);

  const hHourHole = makeSliderSpin('hands.hour_hole', 3.0, 8.0, 0.05,
    () => store.config.hands.attachment.hour_hole_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.hour_hole_mm = v; }); });
  const hMinHoleW = makeSliderSpin('hands.minute_hole_w', 2.0, 6.0, 0.05,
    () => store.config.hands.attachment.minute_hole_w_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.minute_hole_w_mm = v; }); });
  const hMinHoleH = makeSliderSpin('hands.minute_hole_h', 1.8, 6.0, 0.05,
    () => store.config.hands.attachment.minute_hole_h_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.minute_hole_h_mm = v; }); });
  const hSecHole = makeSliderSpin('hands.second_hole', 0.5, 2.0, 0.05,
    () => store.config.hands.attachment.second_hole_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.second_hole_mm = v; }); });
  const hCollarD = makeSliderSpin('hands.collar_diam', 6.0, 24.0, 0.5,
    () => store.config.hands.attachment.collar_diameter_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.collar_diameter_mm = v; }); refreshHandsAdvisor(); });
  const hCollarH = makeSliderSpin('hands.collar_height', 0.0, 8.0, 0.25,
    () => store.config.hands.attachment.collar_height_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.collar_height_mm = v; }); refreshHandsAdvisor(); });
  const hClearance = makeSliderSpin('hands.clearance', 0.0, 0.6, 0.02,
    () => store.config.hands.attachment.clearance_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.clearance_mm = v; }); });

  const btnResetAttach = document.createElement('button');
  btnResetAttach.className = 'btn';
  btnResetAttach.style.width = '100%';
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
    });
    refreshHandsUI();
  });

  const secModeRow = document.createElement('div');
  secModeRow.className = 'row';
  const secModeLbl = document.createElement('label');
  const secModeSel = document.createElement('select');
  const optSecPin = document.createElement('option');
  optSecPin.value = 'pin';
  const optSecHole = document.createElement('option');
  optSecHole.value = 'hole';
  secModeSel.append(optSecPin, optSecHole);
  secModeSel.addEventListener('change', () => {
    commitHands(() => {
      store.config.hands.attachment.second_attachment_mode = secModeSel.value as 'pin' | 'hole';
    });
    refreshHandsUI();
  });
  secModeRow.append(secModeLbl, secModeSel);

  const hSecPinDiam = makeSliderSpin('hands.second_pin_diam', 0.4, 2.0, 0.05,
    () => store.config.hands.attachment.second_pin_diam_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.second_pin_diam_mm = v; }); });
  const hSecPinLen = makeSliderSpin('hands.second_pin_length', 1.5, 12.0, 0.25,
    () => store.config.hands.attachment.second_pin_length_mm,
    (v) => { commitHands(() => { store.config.hands.attachment.second_pin_length_mm = v; }); });

  handAttachCard.append(
    torqueRow, shaftRow, secModeRow,
    hHourHole.el, hMinHoleW.el, hMinHoleH.el, hSecHole.el,
    hSecPinDiam.el, hSecPinLen.el,
    hCollarD.el, hCollarH.el, hClearance.el,
    btnResetAttach
  );

  // Advisor Card
  const advisorCard = document.createElement('div');
  advisorCard.className = 'card';
  handsPane.appendChild(advisorCard);
  const advisorTitle = document.createElement('h4');
  advisorTitle.style.margin = '0 0 8px 0';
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
  advisorCard.append(advisorTitle, advisorStatus, advisorStats, advisorTips);

  const handSliders = [
    hLenSlider, hTailSlider, hBaseWSlider, hTipWSlider, hThickSlider,
    hWaveAmp, hWaveFreq, hWaveEnd, hSpiralTurns, hSwellPos, hSwellAmt,
    hTipDiam, hTipHole, hTipPos,
    hHourHole, hMinHoleW, hMinHoleH, hSecHole, hSecPinDiam, hSecPinLen,
    hCollarD, hCollarH, hClearance,
  ];

  const refreshHandsAdvisor = () => {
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

  const refreshHandsUI = () => {
    const hc = store.config.hands[activeHandKind];
    const at = store.config.hands.attachment;
    handsKindTitle.textContent = tr('hands.grp_select');
    (['hour', 'minute', 'second'] as HandKind[]).forEach((k) => {
      kindSpans.get(k)!.textContent = tr(`hands.${k}`);
      kindCbs.get(k)!.checked = store.config.hands[k].visible;
    });
    handSubTabs.setActive(activeHandKind);
    void kindBtns;
    const tipOn = Boolean(hc.tip_circle_enabled ?? (hc.preset === 'tip_circle' || hc.tip_circle_diam_mm > 0.5));
    const tipPreset: HandTipPreset =
      hc.tip_preset ??
      (tipOn ? (hc.tip_circle_hole_mm > 0.4 ? 'hollow_ring' : 'solid_disc') : 'none');
    handCenterCombo.sync();
    handWidthCombo.sync();
    handCenterRow.style.display = 'none';
    handCenterErr.style.display = 'none';
    handWidthRow.style.display = 'none';
    handWidthErr.style.display = 'none';

    tipCircleLbl.textContent = tr('hands.tip_preset');
    Array.from(tipPresetSel.options).forEach((o) => {
      o.textContent = tr(`hands.tip_${o.value}`);
    });
    tipPresetSel.value = tipPreset;
    hTipDiam.el.style.display = tipPreset !== 'none' ? '' : 'none';
    hTipHole.el.style.display = tipPreset === 'hollow_ring' || tipPreset === 'tail_ring' ? '' : 'none';
    hTipPos.el.style.display = tipPreset === 'hollow_ring' || tipPreset === 'solid_disc' ? '' : 'none';
    handStyleCard.style.display = 'none';

    handColorLbl.textContent = tr('editor.color1');
    handColorPicker.sync();

    handDimsTitle.textContent = tr('hands.grp_dims');
    handStyleTitle.textContent = tr('hands.grp_style');
    handFormulaCard.style.display = 'none';
    advWrap.style.display = 'none';
    advLbl.textContent = tr('hands.advanced_mode');
    advCb.checked = hc.advanced_mode;
    fyLbl.textContent = tr('hands.formula_y');
    fyInput.value = hc.formula_centerline;
    fwLbl.textContent = tr('hands.formula_w');
    fwInput.value = hc.formula_width;
    fHintEl.textContent = tr('hands.formula_hint');

    handAttachTitle.textContent = tr('hands.grp_attachment');
    torqueLbl.textContent = tr('hands.movement_torque');
    optStd.textContent = tr('hands.torque_standard');
    optHi.textContent = tr('hands.torque_high');
    torqueSel.value = store.config.hands.movement_torque;
    shaftLbl.textContent = tr('hands.shaft_type');
    optEuro.textContent = tr('hands.shaft_euroshaft');
    optRound.textContent = tr('hands.shaft_round');
    shaftSel.value = at.shaft_type;
    btnResetAttach.textContent = tr('hands.reset_standard');

    handSliders.forEach((s) => {
      s.retranslate();
      s.sync();
    });

    // Contextual visibility: hide overridden formula / preset / style controls
    const isAdv = hc.advanced_mode;
    handFormulaBtn.title = tr('hands.advanced_mode');
    handFormulaBtn.classList.toggle('active', isAdv);
    handPresetRow.style.display = '';
    handPresetSel.style.display = isAdv ? 'none' : '';
    handFormulaCard.style.display = isAdv ? '' : 'none';
    advWrap.style.display = 'none';
    handStyleCard.style.display = isAdv ? 'none' : '';
    fyLbl.style.display = isAdv ? '' : 'none';
    fyInput.style.display = isAdv ? '' : 'none';
    fwLbl.style.display = isAdv ? '' : 'none';
    fwInput.style.display = isAdv ? '' : 'none';
    fHintEl.style.display = isAdv ? '' : 'none';
    fErrEl.style.display = isAdv ? '' : 'none';
    handStyleCard.style.display = 'none';

    // Per-hand independent shaft attachment controls
    shaftRow.style.display = activeHandKind === 'minute' ? '' : 'none';
    hHourHole.el.style.display = activeHandKind === 'hour' ? '' : 'none';
    hMinHoleW.el.style.display = activeHandKind === 'minute' ? '' : 'none';
    hMinHoleH.el.style.display =
      activeHandKind === 'minute' && at.shaft_type === 'euroshaft' ? '' : 'none';
    secModeLbl.textContent = tr('hands.second_mode');
    optSecPin.textContent = tr('hands.second_mode_pin');
    optSecHole.textContent = tr('hands.second_mode_hole');
    secModeSel.value = at.second_attachment_mode;
    secModeRow.style.display = activeHandKind === 'second' ? '' : 'none';
    hSecHole.el.style.display =
      activeHandKind === 'second' && at.second_attachment_mode === 'hole' ? '' : 'none';
    hSecPinDiam.el.style.display =
      activeHandKind === 'second' && at.second_attachment_mode === 'pin' ? '' : 'none';
    hSecPinLen.el.style.display =
      activeHandKind === 'second' && at.second_attachment_mode === 'pin' ? '' : 'none';

    advisorTitle.textContent = tr('hands.grp_advisor');
    refreshHandsAdvisor();
  };

  onLanguageChange(() => refreshHandsUI());
  refreshHandsUI();

  // Plate Tab (symmetrical to Hands: formulas + contextual visibility)
  const platePane = tabPanes.get('plate')!;
  const plateShapeCard = document.createElement('div');
  plateShapeCard.className = 'card';
  const plateDimsCard = document.createElement('div');
  plateDimsCard.className = 'card';
  platePane.append(plateDimsCard, plateShapeCard);

  const plateShapeTitle = document.createElement('h4');
  plateShapeTitle.style.margin = '0 0 8px 0';
  plateShapeCard.appendChild(plateShapeTitle);

  const shapeRow = document.createElement('div');
  shapeRow.className = 'row';
  const shapeLbl = document.createElement('label');
  const shapeSel = document.createElement('select');
  ['round', 'octagon', 'dodecagon', 'squircle', 'scalloped', 'ring'].forEach((s) => {
    const o = document.createElement('option');
    o.value = s;
    o.textContent = s;
    shapeSel.appendChild(o);
  });
  shapeSel.addEventListener('change', () => {
    store.pushUndo();
    store.config.plate.shape = shapeSel.value;
    store.requestRebuild(true);
    refreshPlateUI();
  });

  const shapeFormulaInput = document.createElement('input');
  shapeFormulaInput.type = 'text';
  shapeFormulaInput.className = 'formula-input';

  const shapeFormulaBtn = document.createElement('button');
  shapeFormulaBtn.type = 'button';
  shapeFormulaBtn.className = 'formula-toggle-btn';
  shapeFormulaBtn.textContent = 'f(x)';
  shapeFormulaBtn.addEventListener('click', () => {
    store.pushUndo();
    const next = !store.config.plate.custom_shape_formula_enabled;
    store.config.plate.custom_shape_formula_enabled = next;
    if (next && !shapeFormulaDirty) {
      store.config.plate.shape_formula_r = plateShapeToFormula(store.config.plate);
    }
    store.requestRebuild(true);
    refreshPlateUI();
  });
  shapeRow.append(shapeLbl, shapeSel, shapeFormulaInput, shapeFormulaBtn);

  const shapeFormulaMeta = document.createElement('div');
  shapeFormulaMeta.style.marginTop = '-4px';
  shapeFormulaMeta.style.marginBottom = '6px';
  const shapeFormulaHint = document.createElement('div');
  shapeFormulaHint.style.fontSize = '11px';
  shapeFormulaHint.style.opacity = '0.75';
  const shapeFormulaErr = document.createElement('div');
  shapeFormulaErr.style.fontSize = '11px';
  shapeFormulaErr.style.color = '#dc2626';
  shapeFormulaInput.addEventListener('input', () => {
    shapeFormulaDirty = shapeFormulaInput.value.trim().length > 0;
    const res = compileMathExpr(shapeFormulaInput.value);
    shapeFormulaErr.textContent = res.error ? res.error : '';
    if (!res.error) {
      store.config.plate.shape_formula_r = shapeFormulaInput.value;
      store.requestRebuild(false);
    }
  });
  shapeFormulaMeta.append(shapeFormulaHint, shapeFormulaErr);

  const plateSubSep = document.createElement('hr');
  plateSubSep.className = 'subframe-sep';

  const styleRow = document.createElement('div');
  styleRow.className = 'row';
  const styleLbl = document.createElement('label');
  const styleSel = document.createElement('select');
  ['flat', 'rim', 'recessed', 'fluted', 'linear_slats', 'quad_slats', 'asym_flow', 'asym_geo', 'tri_wave', 'pleated', 'turbine', 'concentric', 'sunburst', 'spiral', 'chevron', 'honeycomb', 'checkerboard', 'bullseye', 'radial_wave'].forEach((s) => {
    const o = document.createElement('option');
    o.value = s;
    o.textContent = s;
    styleSel.appendChild(o);
  });
  styleSel.addEventListener('change', () => {
    store.pushUndo();
    store.config.plate.style = styleSel.value;
    store.requestRebuild(true);
    refreshPlateUI();
  });

  const bumpFormulaInput = document.createElement('input');
  bumpFormulaInput.type = 'text';
  bumpFormulaInput.className = 'formula-input';

  const bumpFormulaBtn = document.createElement('button');
  bumpFormulaBtn.type = 'button';
  bumpFormulaBtn.className = 'formula-toggle-btn';
  bumpFormulaBtn.textContent = 'f(x)';
  bumpFormulaBtn.addEventListener('click', () => {
    store.pushUndo();
    const next = !store.config.plate.custom_bump_formula_enabled;
    store.config.plate.custom_bump_formula_enabled = next;
    if (next && !bumpFormulaDirty) {
      store.config.plate.bump_formula_z = plateStyleToFormula(store.config.plate);
    }
    store.requestRebuild(true);
    refreshPlateUI();
  });
  styleRow.append(styleLbl, styleSel, bumpFormulaInput, bumpFormulaBtn);

  const bumpFormulaMeta = document.createElement('div');
  bumpFormulaMeta.style.marginTop = '-4px';
  bumpFormulaMeta.style.marginBottom = '6px';
  const bumpFormulaHint = document.createElement('div');
  bumpFormulaHint.style.fontSize = '11px';
  bumpFormulaHint.style.opacity = '0.75';
  const bumpFormulaErr = document.createElement('div');
  bumpFormulaErr.style.fontSize = '11px';
  bumpFormulaErr.style.color = '#dc2626';
  bumpFormulaInput.addEventListener('input', () => {
    bumpFormulaDirty = bumpFormulaInput.value.trim().length > 0;
    const res = compileMathExpr(bumpFormulaInput.value);
    bumpFormulaErr.textContent = res.error ? res.error : '';
    if (!res.error) {
      store.config.plate.bump_formula_z = bumpFormulaInput.value;
      store.requestRebuild(false);
    }
  });
  bumpFormulaMeta.append(bumpFormulaHint, bumpFormulaErr);

  const rimWidthSlider = makeSliderSpin('editor.rim_width', 8, 60, 1, () => store.config.plate.rim_width_mm, (v) => {
    store.config.plate.rim_width_mm = v;
    store.requestRebuild(false);
  }, undefined, undefined, undefined, 'mm');
  const shapeLobesSlider = makeSliderSpin('editor.lobes', 6, 36, 1, () => store.config.plate.scallop_lobes, (v) => {
    store.config.plate.scallop_lobes = v;
    store.requestRebuild(false);
  });
  const styleRimWidthSlider = makeSliderSpin('editor.rim_width', 8, 60, 1, () => store.config.plate.rim_width_mm, (v) => {
    store.config.plate.rim_width_mm = v;
    store.requestRebuild(false);
  }, undefined, undefined, undefined, 'mm');
  const styleLobesSlider = makeSliderSpin('editor.lobes', 6, 36, 1, () => store.config.plate.style_lobes, (v) => {
    store.config.plate.style_lobes = v;
    store.requestRebuild(false);
  });
  const styleDepthSlider = makeSliderSpin('editor.style_depth', 1, 8, 0.5, () => store.config.plate.style_depth_mm, (v) => {
    store.config.plate.style_depth_mm = v;
    store.requestRebuild(false);
  }, undefined, undefined, undefined, 'mm');

  // Keep Shape options strictly above the separator and Style options strictly below
  plateShapeCard.append(
    shapeRow, shapeFormulaMeta, rimWidthSlider.el, shapeLobesSlider.el,
    plateSubSep,
    styleRow, bumpFormulaMeta, styleDepthSlider.el, styleRimWidthSlider.el, styleLobesSlider.el
  );

  const plateDimsTitle = document.createElement('h4');
  plateDimsTitle.style.margin = '0 0 8px 0';
  const splitRow = document.createElement('div');
  splitRow.className = 'row';
  const splitLbl = document.createElement('label');
  const splitSel = document.createElement('select');
  ['auto', 'single', 'tri', 'quad'].forEach((s) => {
    const o = document.createElement('option');
    o.value = s;
    o.textContent = s;
    splitSel.appendChild(o);
  });
  splitSel.addEventListener('change', () => {
    store.pushUndo();
    store.config.plate.split_mode = splitSel.value;
    store.requestRebuild(true);
    refreshPlateUI();
  });
  splitRow.append(splitLbl, splitSel);

  const diamSlider = makeSliderSpin('editor.diameter', 180, 520, 2, () => store.config.plate.diameter_mm, (v) => {
    store.config.plate.diameter_mm = v;
    store.requestRebuild(false);
  }, undefined, undefined, undefined, 'mm');
  const thickSlider = makeSliderSpin('editor.thickness', 6, 24, 0.5, () => store.config.plate.thickness_mm, (v) => {
    store.config.plate.thickness_mm = v;
    store.requestRebuild(false);
  }, undefined, undefined, undefined, 'mm');
  const jointDepthSlider = makeSliderSpin('editor.joint_depth', 2, 18, 0.5, () => store.config.plate.dovetail_depth_mm, (v) => {
    store.config.plate.dovetail_depth_mm = v;
    store.requestRebuild(false);
  }, undefined, undefined, undefined, 'mm');

  plateDimsCard.append(plateDimsTitle, diamSlider.el, thickSlider.el, splitRow, jointDepthSlider.el);

  const plateSliders = [rimWidthSlider, shapeLobesSlider, styleRimWidthSlider, styleLobesSlider, styleDepthSlider, diamSlider, thickSlider, jointDepthSlider];
  const refreshPlateUI = () => {
    const pc = store.config.plate;
    plateShapeTitle.textContent = tr('editor.grp_shape_style');
    plateDimsTitle.textContent = tr('editor.grp_split_colors');
    shapeLbl.textContent = tr('editor.shape');
    styleLbl.textContent = tr('editor.style');
    splitLbl.textContent = tr('editor.split_mode');
    shapeSel.value = pc.shape;
    styleSel.value = pc.style;
    splitSel.value = pc.split_mode;

    shapeFormulaBtn.title = tr('hands.plate_formula_toggle');
    shapeFormulaBtn.classList.toggle('active', pc.custom_shape_formula_enabled);
    shapeFormulaHint.textContent = tr('hands.plate_formula_hint');
    shapeFormulaInput.value = pc.shape_formula_r;

    bumpFormulaBtn.title = tr('hands.bump_formula_toggle');
    bumpFormulaBtn.classList.toggle('active', pc.custom_bump_formula_enabled);
    bumpFormulaHint.textContent = tr('hands.bump_formula_hint');
    bumpFormulaInput.value = pc.bump_formula_z;

    // Inline swap: combobox <-> formula textbox inside each subframe
    shapeSel.style.display = pc.custom_shape_formula_enabled ? 'none' : '';
    shapeFormulaInput.style.display = pc.custom_shape_formula_enabled ? '' : 'none';
    shapeFormulaMeta.style.display = pc.custom_shape_formula_enabled ? '' : 'none';
    rimWidthSlider.el.style.display =
      !pc.custom_shape_formula_enabled && pc.shape === 'ring' ? '' : 'none';
    shapeLobesSlider.el.style.display =
      !pc.custom_shape_formula_enabled && pc.shape === 'scalloped' ? '' : 'none';

    styleSel.style.display = pc.custom_bump_formula_enabled ? 'none' : '';
    bumpFormulaInput.style.display = pc.custom_bump_formula_enabled ? '' : 'none';
    bumpFormulaMeta.style.display = pc.custom_bump_formula_enabled ? '' : 'none';
    styleDepthSlider.el.style.display =
      pc.custom_bump_formula_enabled || pc.style !== 'flat' ? '' : 'none';
    styleRimWidthSlider.el.style.display =
      !pc.custom_bump_formula_enabled && (pc.style === 'rim' || pc.style === 'recessed' || pc.style === 'turbine') ? '' : 'none';
    styleLobesSlider.el.style.display =
      !pc.custom_bump_formula_enabled &&
      pc.style !== 'flat' &&
      pc.style !== 'rim' &&
      pc.style !== 'recessed' &&
      pc.style !== 'turbine'
        ? ''
        : 'none';
    // Hide Style Depth in bump formula mode since users can multiply by a constant
    styleDepthSlider.el.style.display =
      !pc.custom_bump_formula_enabled && pc.style !== 'flat' ? '' : 'none';
    jointDepthSlider.el.style.display = pc.split_mode === 'single' ? 'none' : '';

    plateSliders.forEach((s) => {
      s.retranslate();
      s.sync();
    });
  };
  onLanguageChange(() => refreshPlateUI());
  refreshPlateUI();

  // Numbers & Ticks Tab (Frozen Dial + Checkable Sub-Tabs + Conditional Options)
  const numPane = tabPanes.get('numbers')!;
  numPane.style.display = 'flex';
  numPane.style.flexDirection = 'column';
  numPane.style.overflow = 'hidden';

  const origSwitchTab = switchTab;
  tabDefs.forEach((t) => {
    const btn = tabBtns.get(t.id)!;
    btn.onclick = () => {
      tabDefs.forEach((x) => {
        tabBtns.get(x.id)?.classList.toggle('active', x.id === t.id);
        const p = tabPanes.get(x.id);
        if (p) p.style.display = x.id === t.id ? (x.id === 'numbers' ? 'flex' : 'block') : 'none';
      });
      viewport.setActiveEditorTab(t.id as 'numbers' | 'plate' | 'hands');
    };
  });
  void origSwitchTab;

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

  const frozenHeader = document.createElement('div');
  frozenHeader.className = 'dial-frozen-header';
  const numDial = makeClockDialSelector(
    () => store.selectedHours,
    (h) => store.config.numbers[h].visible || store.config.ticks[h].visible,
    (h, multi) => {
      store.selectHour(h, multi);
      store.selectTickHour(h, multi);
    }
  );
  const dialRow = document.createElement('div');
  dialRow.className = 'dial-row';
  const quickCol = document.createElement('div');
  quickCol.className = 'dial-quick-col';
  const quickBtns: Array<{ btn: HTMLButtonElement; key: string }> = [];
  const makeQuickBtn = (key: string, hours: number[]) => {
    const b = document.createElement('button');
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

  const numSubTabs = makeCheckableSubTabBar<'num' | 'tick'>(
    [
      { id: 'num', label: 'Number', checked: store.config.numbers[store.selectedHour].visible },
      { id: 'tick', label: 'Tick', checked: store.config.ticks[store.selectedHour].visible },
    ],
    'num',
    (which) => switchSubTab(which)
  );
  const subTabBar = numSubTabs.el;
  const subTabNum = numSubTabs.buttons.get('num')!;
  const subTabTick = numSubTabs.buttons.get('tick')!;
  const numVisChk = numSubTabs.checkboxes.get('num')!;
  const numVisLbl = numSubTabs.labels.get('num')!;
  const tickVisChk = numSubTabs.checkboxes.get('tick')!;
  const tickVisLbl = numSubTabs.labels.get('tick')!;
  void subTabNum;
  void subTabTick;
  numPane.appendChild(subTabBar);

  const numScroll = document.createElement('div');
  numScroll.className = 'inspector-scroll';
  numPane.appendChild(numScroll);

  // --- Number Card ---
  const numCard = document.createElement('div');
  numCard.className = 'card';
  const numTopRow = document.createElement('div');
  numTopRow.style.display = 'flex';
  numTopRow.style.alignItems = 'center';
  numTopRow.style.gap = '10px';
  const numColorPicker = makeModernColorPicker(
    () => store.config.numbers[store.selectedHour].color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => {
        store.config.numbers[h].color_hex = hx;
      });
      store.requestRebuild(false);
    },
    () => isNumMixed('color_hex')
  );
  numTopRow.append(Object.assign(document.createElement('div'), { className: 'spacer' }), numColorPicker.el);

  const numCondBody = document.createElement('div');
  numCondBody.className = 'conditional-body';
  numCondBody.style.marginTop = '8px';

  const numDisabledLbl = document.createElement('div');
  numDisabledLbl.style.fontSize = '12px';
  numDisabledLbl.style.color = 'var(--text-muted)';
  numDisabledLbl.style.textAlign = 'center';
  numDisabledLbl.style.padding = '8px 0';
  numDisabledLbl.textContent = tr('editor.disabled');

  const syncNumCond = () => {
    const anyVis = Array.from(store.selectedHours).some((h) => store.config.numbers[h].visible);
    numCondBody.classList.toggle('is-hidden', !anyVis);
    numTopRow.style.display = anyVis ? 'flex' : 'none';
    numDisabledLbl.style.display = anyVis ? 'none' : 'block';
  };
  numVisChk.addEventListener('change', () => {
    store.pushUndo();
    store.selectedHours.forEach((h) => {
      store.config.numbers[h].visible = numVisChk.checked;
    });
    numDial.sync();
    syncNumCond();
    store.requestRebuild(false);
  });

  const fontRow = document.createElement('div');
  fontRow.style.display = 'flex';
  fontRow.style.gap = '6px';
  fontRow.style.alignItems = 'center';
  fontRow.style.marginBottom = '6px';
  const fontSel = document.createElement('select');
  fontSel.style.flex = '1';
  fontSel.style.minWidth = '0';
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
  fontSel.addEventListener('change', async () => {
    const fname = fontSel.value;
    if (!fname) return;
    store.pushUndo();
    await store.ensureFontLoaded(fname);
    store.selectedHours.forEach((h) => {
      store.config.numbers[h].font_name = fname;
    });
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
    onHoverStatus: (m) => store.emitStatus(m),
  });
  fontRow.append(fontSel, fontInput, btnUploadFont.el);
  numCondBody.appendChild(fontRow);

  const romanRow = document.createElement('label');
  romanRow.style.display = 'flex';
  romanRow.style.alignItems = 'center';
  romanRow.style.gap = '6px';
  romanRow.style.fontSize = '12px';
  romanRow.style.margin = '2px 0 6px';
  romanRow.style.cursor = 'pointer';
  const romanChk = document.createElement('input');
  romanChk.type = 'checkbox';
  romanChk.checked = Boolean(store.config.numbers[store.selectedHour].roman_numeral);
  romanChk.addEventListener('change', () => {
    store.pushUndo();
    store.selectedHours.forEach((h) => {
      store.config.numbers[h].roman_numeral = romanChk.checked;
    });
    store.requestRebuild(false);
  });
  const romanLbl = document.createElement('span');
  romanLbl.textContent = tr('editor.roman_numerals');
  romanRow.append(romanChk, romanLbl);
  numCondBody.appendChild(romanRow);

  const captureSnap = () => JSON.stringify(store.config);
  const finishBoolean = (beforeSnap: string) => {
    if (beforeSnap) store.pushUndoSnapshot(beforeSnap);
    store.requestRebuild(true, false);
  };
  const numSliders = [
    makeSliderSpin('editor.pos_x', -260, 260, 0.5, () => store.config.numbers[store.selectedHour].x, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].x = v));
      store.emitLiveTransform();
    }, () => isNumMixed('x'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.pos_y', -260, 260, 0.5, () => store.config.numbers[store.selectedHour].y, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].y = v));
      store.emitLiveTransform();
    }, () => isNumMixed('y'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.z_offset', -20, 30, 0.5, () => store.config.numbers[store.selectedHour].z_offset, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].z_offset = v));
      store.emitLiveTransform();
    }, () => isNumMixed('z_offset'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.thickness', 1, 30, 0.5, () => store.config.numbers[store.selectedHour].thickness, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].thickness = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('thickness'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.height', 20, 220, 1, () => store.config.numbers[store.selectedHour].height_mm, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].height_mm = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('height_mm'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.rotation', -180, 180, 1, () => store.config.numbers[store.selectedHour].angle_deg, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].angle_deg = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('angle_deg'), finishBoolean, captureSnap, '°'),
    makeSliderSpin('editor.scale_x', 0.3, 2.5, 0.05, () => store.config.numbers[store.selectedHour].scale_x, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].scale_x = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('scale_x'), finishBoolean, captureSnap, '×'),
    makeSliderSpin('editor.scale_y', 0.3, 2.5, 0.05, () => store.config.numbers[store.selectedHour].scale_y, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].scale_y = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('scale_y'), finishBoolean, captureSnap, '×'),
    makeSliderSpin('editor.boldness', -3, 6, 0.2, () => store.config.numbers[store.selectedHour].boldness_mm, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].boldness_mm = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('boldness_mm'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.spacing', -30, 30, 0.5, () => store.config.numbers[store.selectedHour].char_spacing_mm, (v) => {
      store.selectedHours.forEach((h) => (store.config.numbers[h].char_spacing_mm = v));
      store.requestRebuild(false, true);
    }, () => isNumMixed('char_spacing_mm'), finishBoolean, captureSnap, 'mm'),
  ];
  numSliders.forEach((s) => numCondBody.appendChild(s.el));

  const plateCutRow = document.createElement('div');
  plateCutRow.className = 'row';
  const plateCutLbl = document.createElement('label');
  const plateCutSel = document.createElement('select');
  const plateCutOptions: Array<{ value: 'auto' | 'front' | 'back' | 'through' | 'none'; key: string }> = [
    { value: 'auto', key: 'editor.plate_cut_auto' },
    { value: 'front', key: 'editor.plate_cut_front' },
    { value: 'back', key: 'editor.plate_cut_back' },
    { value: 'through', key: 'editor.plate_cut_through' },
    { value: 'none', key: 'editor.plate_cut_none' },
  ];
  plateCutOptions.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = tr(o.key);
    plateCutSel.appendChild(opt);
  });
  plateCutSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  plateCutSel.addEventListener('change', () => {
    store.pushUndo();
    const val = plateCutSel.value as 'auto' | 'front' | 'back' | 'through' | 'none';
    store.selectedHours.forEach((h) => {
      store.config.numbers[h].plate_cut_mode = val;
      store.config.numbers[h].force_cut_quadrant = val === 'front';
    });
    store.emitConfigChanged();
    store.requestRebuild(true, false);
  });
  plateCutLbl.textContent = tr('editor.plate_cut_mode');
  plateCutRow.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.plate_cut_mode')));
  plateCutRow.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  plateCutRow.append(plateCutLbl, plateCutSel);
  numCondBody.appendChild(plateCutRow);

  const forceNumRow = document.createElement('label');
  forceNumRow.className = 'row-check';
  const forceNumChk = document.createElement('input');
  forceNumChk.type = 'checkbox';
  const forceNumLbl = document.createElement('span');
  forceNumLbl.textContent = tr('editor.force_cut_num');
  forceNumChk.addEventListener('change', () => {
    store.pushUndo();
    store.selectedHours.forEach((h) => {
      store.config.numbers[h].force_cut_numbers = forceNumChk.checked;
    });
    store.emitConfigChanged();
    store.requestRebuild(true, false);
  });
  forceNumRow.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.force_cut_num')));
  forceNumRow.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  forceNumRow.append(forceNumChk, forceNumLbl);
  numCondBody.appendChild(forceNumRow);

  numCard.append(numTopRow, numDisabledLbl, numCondBody);
  numScroll.appendChild(numCard);

  // --- Tick Card (inside Numbers Tab) ---
  const tickCard = document.createElement('div');
  tickCard.className = 'card';
  tickCard.style.display = 'none';
  const tickTopRow = document.createElement('div');
  tickTopRow.style.display = 'flex';
  tickTopRow.style.alignItems = 'center';
  tickTopRow.style.gap = '8px';
  const tickColorPicker = makeModernColorPicker(
    () => store.config.ticks[store.selectedHour].color_hex,
    () => store.config.printer.available_colors,
    (hx) => {
      store.pushUndo();
      store.selectedHours.forEach((h) => {
        store.config.ticks[h].color_hex = hx;
      });
      store.requestRebuild(false);
    },
    () => isTickMixed('color_hex')
  );
  tickTopRow.append(Object.assign(document.createElement('div'), { className: 'spacer' }), tickColorPicker.el);

  let activeSubTab: 'num' | 'tick' = 'num';
  const switchSubTab = (which: 'num' | 'tick', syncStore = true) => {
    activeSubTab = which;
    numSubTabs.setActive(which);
    numCard.style.display = which === 'num' ? 'block' : 'none';
    tickCard.style.display = which === 'tick' ? 'block' : 'none';
    if (syncStore) {
      store.setActiveFocus(which === 'num' ? 'number' : 'tick');
    }
  };
  store.onFocusChange((mode) => switchSubTab(mode === 'number' ? 'num' : 'tick', false));
  void activeSubTab;

  const tickCondBody = document.createElement('div');
  tickCondBody.className = 'conditional-body';
  tickCondBody.style.marginTop = '8px';

  const tickDisabledLbl = document.createElement('div');
  tickDisabledLbl.style.fontSize = '12px';
  tickDisabledLbl.style.color = 'var(--text-muted)';
  tickDisabledLbl.style.textAlign = 'center';
  tickDisabledLbl.style.padding = '8px 0';
  tickDisabledLbl.textContent = tr('editor.disabled');

  const syncTickCond = () => {
    const anyVis = Array.from(store.selectedHours).some((h) => store.config.ticks[h].visible);
    tickCondBody.classList.toggle('is-hidden', !anyVis);
    tickTopRow.style.display = anyVis ? 'flex' : 'none';
    tickDisabledLbl.style.display = anyVis ? 'none' : 'block';
  };
  tickVisChk.addEventListener('change', () => {
    store.pushUndo();
    store.selectedHours.forEach((h) => {
      store.config.ticks[h].visible = tickVisChk.checked;
    });
    numDial.sync();
    syncTickCond();
    store.requestRebuild(false);
  });

  const tickShapeSel = document.createElement('select');
  tickShapeSel.style.width = '100%';
  tickShapeSel.style.marginBottom = '6px';
  ['rect', 'rounded', 'diamond', 'circle', 'tapered'].forEach((sh) => {
    const o = document.createElement('option');
    o.value = sh;
    o.textContent = sh;
    tickShapeSel.appendChild(o);
  });
  tickShapeSel.addEventListener('change', () => {
    if (!tickShapeSel.value) return;
    store.pushUndo();
    store.selectedHours.forEach((h) => {
      store.config.ticks[h].shape = tickShapeSel.value as any;
    });
    store.requestRebuild(false);
  });
  tickCondBody.appendChild(tickShapeSel);

  const tickSliders = [
    makeSliderSpin('editor.outer_radius', 40, 250, 1, () => store.config.ticks[store.selectedHour].r_outer, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].r_outer = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('r_outer'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.length', 4, 80, 1, () => store.config.ticks[store.selectedHour].length, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].length = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('length'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.width', 1.5, 25, 0.5, () => store.config.ticks[store.selectedHour].width, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].width = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('width'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.thickness', 1, 20, 0.5, () => store.config.ticks[store.selectedHour].thickness, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].thickness = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('thickness'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.z_offset', -10, 20, 0.5, () => store.config.ticks[store.selectedHour].z_offset, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].z_offset = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('z_offset'), finishBoolean, captureSnap, 'mm'),
    makeSliderSpin('editor.angle_offset', -15, 15, 0.5, () => store.config.ticks[store.selectedHour].angle_offset_deg, (v) => {
      store.selectedHours.forEach((h) => (store.config.ticks[h].angle_offset_deg = v));
      store.requestRebuild(false, true);
    }, () => isTickMixed('angle_offset_deg'), finishBoolean, captureSnap, '°'),
  ];
  tickSliders.forEach((s) => tickCondBody.appendChild(s.el));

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
    store.requestRebuild(false);
  };
  [
    { key: 'editor.copy_all', scope: 'all' as const },
    { key: 'editor.copy_cardinals', scope: 'cardinals' as const },
    { key: 'editor.copy_non_cardinals', scope: 'non_cardinals' as const },
  ].forEach((it) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.style.flex = '1';
    b.style.fontSize = '11px';
    b.textContent = tr(it.key);
    b.addEventListener('click', () => copyTickScope(it.scope));
    tickCopyRow.appendChild(b);
  });
  tickCondBody.appendChild(tickCopyRow);
  tickCard.append(tickTopRow, tickDisabledLbl, tickCondBody);
  numScroll.appendChild(tickCard);

  syncNumCond();
  syncTickCond();

  store.onSelectionChange((h) => {
    numDial.sync();
    const hasSel = store.selectedHours.size > 0;
    subTabBar.style.display = hasSel ? 'flex' : 'none';
    numScroll.style.display = hasSel ? 'block' : 'none';
    if (!hasSel) return;

    numVisChk.indeterminate = isNumMixed('visible');
    numVisChk.checked = store.config.numbers[h].visible;
    romanChk.indeterminate = isNumMixed('roman_numeral');
    romanChk.checked = Boolean(store.config.numbers[h].roman_numeral);
    numColorPicker.sync();
    syncFontSelect();
    numSliders.forEach((s) => s.sync());
    const selNum = store.config.numbers[store.selectedHour];
    plateCutSel.value = selNum.plate_cut_mode ?? (selNum.force_cut_quadrant ? 'front' : 'auto');
    forceNumChk.indeterminate = isNumMixed('force_cut_numbers');
    forceNumChk.checked = Boolean(selNum.force_cut_numbers);
    syncNumCond();

    tickVisChk.indeterminate = isTickMixed('visible');
    tickVisChk.checked = store.config.ticks[h].visible;
    tickShapeSel.value = isTickMixed('shape') ? '' : store.config.ticks[h].shape;
    tickColorPicker.sync();
    tickSliders.forEach((s) => s.sync());
    syncTickCond();
  });

  // --- Home / Presets Screen ---
  const homeHeader = document.createElement('div');
  homeHeader.className = 'screen-header';
  const homeTitle = document.createElement('h1');
  homeTitle.className = 'screen-title';
  const btnNew = document.createElement('button');
  btnNew.className = 'btn';
  btnNew.addEventListener('click', () => {
    store.resetDefaults();
    switchScreen('editor');
  });
  const btnSaveJson = document.createElement('button');
  btnSaveJson.className = 'btn btn-primary';
  btnSaveJson.addEventListener('click', () => {
    const blob = new Blob([store.exportProjectJson()], { type: 'application/json' });
    downloadBlob(blob, 'clock_studio_config.json');
  });
  // Hidden file input to load a JSON project
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.style.display = 'none';
  screenHome.appendChild(fileInput);

  const USER_CLOCKS_KEY = 'clock_studio_user_clocks';
  type SavedClock = { id: string; name: string; raw: Record<string, any> };
  const loadUserClocks = (): SavedClock[] => {
    try {
      const s = localStorage.getItem(USER_CLOCKS_KEY);
      return s ? JSON.parse(s) : [];
    } catch {
      return [];
    }
  };
  const saveUserClocks = (list: SavedClock[]) => {
    try {
      localStorage.setItem(USER_CLOCKS_KEY, JSON.stringify(list));
    } catch {
      // ignore storage quota errors
    }
  };

  const ROMAN_MINI: Record<number, string> = {
    1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI',
    7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X', 11: 'XI', 12: 'XII',
  };

  const renderClockMiniSvg = (rawCfg: Record<string, any>): SVGSVGElement => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '-110 -110 220 220');
    svg.setAttribute('width', '120');
    svg.setAttribute('height', '120');
    svg.style.display = 'block';
    svg.style.margin = '0 auto 8px auto';

    const diam = Number(rawCfg?.plate?.diameter_mm || 340);
    const rPlate = Math.max(50, diam * 0.5);
    const nums = rawCfg?.numbers || rawCfg;
    const ticks = rawCfg?.ticks || {};

    // Fit both the plate and any overhanging numbers cleanly into viewBox
    let maxExtent = rPlate;
    for (let h = 1; h <= 12; h++) {
      const nc = nums?.[String(h)];
      if (!nc || nc.visible === false) continue;
      const th = ((90 - h * 30) * Math.PI) / 180;
      const nx = typeof nc.x === 'number' ? nc.x : rPlate * 0.78 * Math.cos(th);
      const ny = typeof nc.y === 'number' ? nc.y : rPlate * 0.78 * Math.sin(th);
      const nh = Number(nc.height_mm || 40) * Number(nc.scale_y || 1);
      maxExtent = Math.max(maxExtent, Math.abs(nx) + nh * 0.55, Math.abs(ny) + nh * 0.55);
    }
    const scale = 96 / maxExtent;

    const qColor = String(rawCfg?.quadrant_color || '#EDEBE4');
    const shape = String(rawCfg?.plate?.shape || 'round');
    const rp = rPlate * scale;
    const makePlatePath = (): string => {
      const pts: string[] = [];
      const steps = shape === 'hexagon' ? 6 : shape === 'octagon' ? 8 : 72;
      const lobes = Math.max(4, Number(rawCfg?.plate?.scallop_lobes || 12));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2 - Math.PI / 2;
        let rr = rp;
        if (shape === 'scalloped') {
          rr = rp * (1 + 0.055 * Math.cos(lobes * a));
        } else if (shape === 'star') {
          rr = rp * (i % 2 === 0 ? 1.0 : 0.86);
        } else if (shape === 'squircle') {
          const c = Math.cos(a);
          const s = Math.sin(a);
          const n = 4;
          rr = rp / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), 1 / n);
        }
        pts.push(`${i === 0 ? 'M' : 'L'}${(rr * Math.cos(a)).toFixed(1)},${(rr * Math.sin(a)).toFixed(1)}`);
      }
      return pts.join(' ') + ' Z';
    };

    const plateEl = document.createElementNS(svgNS, shape === 'round' ? 'circle' : 'path');
    if (shape === 'round') {
      plateEl.setAttribute('cx', '0');
      plateEl.setAttribute('cy', '0');
      plateEl.setAttribute('r', rp.toFixed(1));
    } else {
      plateEl.setAttribute('d', makePlatePath());
    }
    plateEl.setAttribute('fill', qColor);
    plateEl.setAttribute('stroke', 'rgba(0,0,0,0.22)');
    plateEl.setAttribute('stroke-width', '1.8');
    svg.appendChild(plateEl);

    // Ticks
    for (let h = 1; h <= 12; h++) {
      const tc = ticks?.[String(h)];
      if (!tc || !tc.visible) continue;
      const thDeg = 90 - h * 30 + Number(tc.angle_offset_deg || 0);
      const th = (thDeg * Math.PI) / 180;
      const rOut = Number(tc.r_outer || rPlate * 0.92) * scale;
      const len = Number(tc.length || 18) * scale;
      const w = Math.max(1.2, Number(tc.width || 4) * scale);
      const color = String(tc.color_hex || '#1A1A1A');
      if (tc.shape === 'circle') {
        const c = document.createElementNS(svgNS, 'circle');
        const rm = rOut - len * 0.5;
        c.setAttribute('cx', (rm * Math.cos(th)).toFixed(1));
        c.setAttribute('cy', (-rm * Math.sin(th)).toFixed(1));
        c.setAttribute('r', Math.max(1.5, w * 0.5).toFixed(1));
        c.setAttribute('fill', color);
        svg.appendChild(c);
      } else {
        const rIn = Math.max(2, rOut - len);
        const line = document.createElementNS(svgNS, 'line');
        line.setAttribute('x1', (rIn * Math.cos(th)).toFixed(1));
        line.setAttribute('y1', (-rIn * Math.sin(th)).toFixed(1));
        line.setAttribute('x2', (rOut * Math.cos(th)).toFixed(1));
        line.setAttribute('y2', (-rOut * Math.sin(th)).toFixed(1));
        line.setAttribute('stroke', color);
        line.setAttribute('stroke-width', w.toFixed(1));
        if (tc.shape === 'rounded') line.setAttribute('stroke-linecap', 'round');
        svg.appendChild(line);
      }
    }

    // Numbers
    for (let h = 1; h <= 12; h++) {
      const nc = nums?.[String(h)];
      if (nc && nc.visible === false) continue;
      const th = ((90 - h * 30) * Math.PI) / 180;
      const x = nc && typeof nc.x === 'number' ? nc.x * scale : rPlate * 0.78 * scale * Math.cos(th);
      const y = nc && typeof nc.y === 'number' ? -nc.y * scale : -rPlate * 0.78 * scale * Math.sin(th);
      const heightPx = Math.max(6, Number(nc?.height_mm || 40) * scale * 1.32);
      const sx = Number(nc?.scale_x ?? 1);
      const sy = Number(nc?.scale_y ?? 1);
      const ang = -Number(nc?.angle_deg ?? 0);
      const fname = String(nc?.font_name || '').toLowerCase();
      const family = fname.includes('mono')
        ? 'monospace'
        : fname.includes('sans')
          ? 'sans-serif'
          : 'serif';
      const weight = fname.includes('bold') ? '700' : '400';
      const style = fname.includes('italic') || fname.includes('oblique') ? 'italic' : 'normal';
      const txt = document.createElementNS(svgNS, 'text');
      txt.setAttribute('x', '0');
      txt.setAttribute('y', '0');
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('dominant-baseline', 'central');
      txt.setAttribute('font-size', heightPx.toFixed(1));
      txt.setAttribute('font-family', family);
      txt.setAttribute('font-weight', weight);
      txt.setAttribute('font-style', style);
      txt.setAttribute('fill', String(nc?.color_hex || '#1A1A1A'));
      if (String(nc?.color_hex || '').toLowerCase() === qColor.toLowerCase()) {
        txt.setAttribute('stroke', 'rgba(0,0,0,0.22)');
        txt.setAttribute('stroke-width', '0.6');
      }
      txt.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${ang.toFixed(1)}) scale(${sx.toFixed(2)},${sy.toFixed(2)})`);
      const useRoman = Boolean(nc?.roman_numeral || rawCfg?.roman_numerals);
      txt.textContent = useRoman ? (ROMAN_MINI[h] || String(h)) : String(h);
      svg.appendChild(txt);
    }

    // Hands
    const pHour = Number(rawCfg?.hands?.preview_hour ?? 10);
    const pMin = Number(rawCfg?.hands?.preview_minute ?? 10);
    const pSec = Number(rawCfg?.hands?.preview_second ?? 30);
    const addHand = (angleDeg: number, lenMm: number, wPx: number, color: string) => {
      const rad = (angleDeg * Math.PI) / 180;
      const len = lenMm * scale;
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', '0');
      line.setAttribute('y1', '0');
      line.setAttribute('x2', (len * Math.cos(rad)).toFixed(1));
      line.setAttribute('y2', (-len * Math.sin(rad)).toFixed(1));
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', wPx.toFixed(1));
      line.setAttribute('stroke-linecap', 'round');
      svg.appendChild(line);
    };
    const hCfg = rawCfg?.hands?.hour;
    const mCfg = rawCfg?.hands?.minute;
    const sCfg = rawCfg?.hands?.second;
    if (!hCfg || hCfg.visible !== false) {
      addHand(90 - ((pHour % 12) + pMin / 60) * 30, Number(hCfg?.length_mm || 85), 3.4, String(hCfg?.color_hex || '#1A1A1A'));
    }
    if (!mCfg || mCfg.visible !== false) {
      addHand(90 - (pMin + pSec / 60) * 6, Number(mCfg?.length_mm || 125), 2.4, String(mCfg?.color_hex || '#1A1A1A'));
    }
    if (sCfg?.visible) {
      addHand(90 - pSec * 6, Number(sCfg?.length_mm || 130), 1.2, String(sCfg?.color_hex || '#C85A32'));
    }
    const pin = document.createElementNS(svgNS, 'circle');
    pin.setAttribute('r', '3.2');
    pin.setAttribute('fill', String(hCfg?.color_hex || '#1A1A1A'));
    svg.appendChild(pin);
    return svg;
  };

  const btnOpenJson = document.createElement('button');
  btnOpenJson.className = 'btn';
  btnOpenJson.textContent = tr('home.open_json');
  btnOpenJson.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      store.loadRaw(raw, true);
      const list = loadUserClocks();
      list.unshift({ id: String(Date.now()), name: f.name.replace(/\.json$/i, ''), raw });
      saveUserClocks(list.slice(0, 20));
      renderUserClocks();
      store.emitStatus(tr('home.preset_loaded', { name: f.name }));
      switchScreen('editor');
    } catch {
      store.emitStatus('Invalid JSON file');
    }
    fileInput.value = '';
  });

  const btnSaveLib = document.createElement('button');
  btnSaveLib.className = 'btn';
  btnSaveLib.textContent = tr('home.save_to_library');
  btnSaveLib.addEventListener('click', () => {
    const name = window.prompt(tr('home.save_to_library'), `Clock ${new Date().toLocaleTimeString()}`);
    if (!name) return;
    const raw = JSON.parse(store.exportProjectJson());
    const list = loadUserClocks();
    list.unshift({ id: String(Date.now()), name, raw });
    saveUserClocks(list.slice(0, 20));
    renderUserClocks();
  });

  homeHeader.append(
    homeTitle,
    Object.assign(document.createElement('div'), { className: 'spacer' }),
    btnNew,
    btnOpenJson,
    btnSaveLib,
    btnSaveJson
  );
  screenHome.appendChild(homeHeader);

  // Settings bar inside Home tab
  const homeSettingsSlot = document.createElement('div');
  homeSettingsSlot.style.marginBottom = '12px';
  screenHome.appendChild(homeSettingsSlot);

  // User-defined saved clocks section
  const myClocksTitle = document.createElement('h3');
  myClocksTitle.style.margin = '8px 0';
  myClocksTitle.textContent = tr('home.my_clocks');
  const myClocksGrid = document.createElement('div');
  myClocksGrid.className = 'presets-grid';
  myClocksGrid.style.marginBottom = '16px';
  screenHome.append(myClocksTitle, myClocksGrid);

  const renderUserClocks = () => {
    const list = loadUserClocks();
    myClocksGrid.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.style.fontSize = '12px';
      empty.style.opacity = '0.7';
      empty.textContent = tr('home.no_saved');
      myClocksGrid.appendChild(empty);
      return;
    }
    list.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'card';
      card.style.textAlign = 'center';
      const title = document.createElement('div');
      title.style.fontWeight = '600';
      title.style.marginBottom = '6px';
      title.textContent = item.name;
      const btnRow = document.createElement('div');
      btnRow.style.display = 'flex';
      btnRow.style.gap = '6px';
      const loadBtn = document.createElement('button');
      loadBtn.className = 'btn btn-primary';
      loadBtn.style.flex = '1';
      loadBtn.textContent = tr('home.load_preset');
      loadBtn.addEventListener('click', () => {
        store.loadRaw(item.raw, true);
        switchScreen('editor');
      });
      const delBtn = document.createElement('button');
      delBtn.className = 'btn';
      delBtn.textContent = tr('home.delete');
      delBtn.addEventListener('click', () => {
        saveUserClocks(loadUserClocks().filter((c) => c.id !== item.id));
        renderUserClocks();
      });
      btnRow.append(loadBtn, delBtn);
      card.append(renderClockMiniSvg(item.raw), title, btnRow);
      myClocksGrid.appendChild(card);
    });
  };
  renderUserClocks();

  const presetsHeading = document.createElement('h3');
  presetsHeading.style.margin = '8px 0';
  presetsHeading.textContent = tr('home.presets_title');
  screenHome.appendChild(presetsHeading);

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.style.marginBottom = '12px';
  screenHome.appendChild(searchInput);

  const presetsGrid = document.createElement('div');
  presetsGrid.className = 'presets-grid';
  screenHome.appendChild(presetsGrid);

  let presetNames: string[] = [];
  const presetCache = new Map<string, Record<string, any>>();
  const renderPresets = () => {
    const q = searchInput.value.trim().toLowerCase();
    presetsGrid.innerHTML = '';
    presetNames
      .filter((n) => n.toLowerCase().includes(q))
      .forEach((name) => {
        const card = document.createElement('div');
        card.className = 'card';
        card.style.textAlign = 'center';
        const previewSlot = document.createElement('div');
        previewSlot.style.minHeight = '104px';
        const cached = presetCache.get(name);
        if (cached) {
          previewSlot.appendChild(renderClockMiniSvg(cached));
        } else {
          fetch(`./samples/${name}`)
            .then((r) => r.json())
            .then((raw) => {
              presetCache.set(name, raw);
              previewSlot.innerHTML = '';
              previewSlot.appendChild(renderClockMiniSvg(raw));
            })
            .catch(() => {});
        }
        const title = document.createElement('div');
        title.style.fontWeight = '600';
        title.style.marginBottom = '8px';
        title.textContent = name.replace(/^\d+_/, '').replace('.json', '').replace(/_/g, ' ');
        const btn = document.createElement('button');
        btn.className = 'btn btn-primary';
        btn.style.width = '100%';
        btn.textContent = tr('home.load_preset');
        btn.addEventListener('click', async () => {
          const raw = presetCache.get(name) ?? (await (await fetch(`./samples/${name}`)).json());
          store.loadRaw(raw, true);
          store.emitStatus(tr('home.preset_loaded', { name }));
          switchScreen('editor');
        });
        card.append(previewSlot, title, btn);
        presetsGrid.appendChild(card);
      });
  };
  searchInput.addEventListener('input', renderPresets);
  fetch('./samples/index.json')
    .then((r) => r.json())
    .then((list: string[]) => {
      presetNames = list;
      renderPresets();
    })
    .catch(() => {});

  // --- Export Screen ---
  const exportTitle = document.createElement('h1');
  exportTitle.className = 'screen-title';
  const fitCard = document.createElement('div');
  fitCard.className = 'card';
  const fitLabel = document.createElement('div');
  fitCard.appendChild(fitLabel);

  const expCard = document.createElement('div');
  expCard.className = 'card';
  const btnStl = document.createElement('button');
  btnStl.className = 'btn';
  btnStl.addEventListener('click', async () => {
    if (!store.lastGeometry) return;
    const blob = await exportStlZipBlob(
      store.lastGeometry.quads,
      store.lastGeometry.numbers,
      store.lastGeometry.ticks,
      store.lastGeometry.hands
    );
    downloadBlob(blob, 'clock_studio_stls.zip');
  });
  const btn3mf = document.createElement('button');
  btn3mf.className = 'btn btn-primary';
  btn3mf.style.marginLeft = '8px';
  btn3mf.addEventListener('click', async () => {
    if (!store.lastGeometry) return;
    const blob = await export3mfBlob(
      store.lastGeometry.quads,
      store.lastGeometry.numbers,
      store.lastGeometry.ticks,
      store.config,
      store.lastGeometry.hands
    );
    downloadBlob(blob, 'Orologio_Parete.3mf');
  });
  expCard.append(btnStl, btn3mf);
  screenExport.append(exportTitle, fitCard, expCard);

  const refreshExportSummary = () => {
    const p = store.config.printer;
    const split = shouldSplitPlate(store.config.plate, Math.min(p.bed_x_mm, p.bed_y_mm));
    fitLabel.textContent = `Diameter: ${store.config.plate.diameter_mm} mm | Split: ${split ? 'Yes' : 'Single'} | Printer: ${p.bed_x_mm}×${p.bed_y_mm} mm`;
  };

  // --- Printer Setup Screen ---
  const printerTitle = document.createElement('h1');
  printerTitle.className = 'screen-title';
  const printerLayout = document.createElement('div');
  printerLayout.className = 'printer-layout';
  screenPrinter.appendChild(printerLayout);

  const printerLeft = document.createElement('div');
  const printerRight = document.createElement('div');
  const printerExportCol = document.createElement('div');
  printerExportCol.style.display = 'flex';
  printerExportCol.style.flexDirection = 'column';
  printerExportCol.style.gap = '10px';

  // Column 3 Top: Frameless 3D Clock Preview matching 3D Editor viewport-col
  const pClockCard = document.createElement('div');
  pClockCard.className = 'viewport-col';
  pClockCard.style.minHeight = '0';
  pClockCard.style.overflow = 'hidden';
  const pClockToolbar = document.createElement('div');
  pClockToolbar.className = 'viewport-toolbar';
  pClockToolbar.style.flexWrap = 'wrap';
  const pClock3dBox = document.createElement('div');
  pClock3dBox.className = 'viewport-canvas';
  pClock3dBox.style.flex = '1';
  pClock3dBox.style.minHeight = '0';
  const printerClockViewport = new ClockViewport(pClock3dBox, store, false, false);
  (['front', 'back', 'iso', 'reset'] as const).forEach((preset) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.style.padding = '3px 7px';
    b.style.fontSize = '11px';
    b.textContent = tr(`editor.cam_${preset}`);
    b.addEventListener('click', () => printerClockViewport.setCameraPreset(preset));
    onLanguageChange(() => { b.textContent = tr(`editor.cam_${preset}`); });
    pClockToolbar.appendChild(b);
  });
  const pExplodeCtrl = makeSliderSpin(
    'editor.explode', 0, 1, 0.05,
    () => store.explodeFactor,
    (v) => {
      store.explodeFactor = v;
      store.emitLiveTransform();
    }
  );
  pExplodeCtrl.el.style.width = '190px';
  pClockToolbar.appendChild(pExplodeCtrl.el);
  pClockCard.append(pClockToolbar, pClock3dBox);
  store.onGeometryReady((geo) => printerClockViewport.updateGeometry(geo));

  printerLeft.className = 'inspector-col';
  printerLeft.style.width = '280px';
  printerLeft.style.flexShrink = '0';
  printerLeft.style.overflowY = 'auto';
  printerLeft.style.padding = '10px';
  printerRight.className = 'viewport-col';
  printerRight.style.flex = '1 1 50%';
  printerRight.style.minWidth = '220px';
  printerRight.style.minHeight = '0';
  printerRight.style.overflow = 'hidden';
  pClockCard.style.flex = '1 1 50%';
  pClockCard.style.minWidth = '220px';

  const printerSplit1 = makeSplitter((dx) => {
    const next = Math.max(200, Math.min(480, printerLeft.getBoundingClientRect().width + dx));
    printerLeft.style.width = `${Math.round(next)}px`;
  });
  const printerSplit2 = makeSplitter((dx) => {
    const total =
      printerRight.getBoundingClientRect().width + pClockCard.getBoundingClientRect().width;
    if (total < 10) return;
    const nextRight = Math.max(
      200,
      Math.min(total - 200, printerRight.getBoundingClientRect().width + dx)
    );
    const pct = (nextRight / total) * 100;
    printerRight.style.flex = `1 1 ${pct.toFixed(2)}%`;
    pClockCard.style.flex = `1 1 ${(100 - pct).toFixed(2)}%`;
  });
  printerLayout.append(printerLeft, printerSplit1, printerRight, printerSplit2, pClockCard);

  // Frozen horizontal bottom export bar on Printer screen
  const printerExportBar = document.createElement('div');
  printerExportBar.className = 'printer-export-bar';
  fitLabel.style.flex = '1';
  fitLabel.style.fontSize = '12px';
  btnStl.style.width = 'auto';
  btn3mf.style.width = 'auto';
  btn3mf.style.marginLeft = '0';
  btn3mf.style.marginTop = '0';
  printerExportBar.append(fitLabel, btnStl, btn3mf);
  screenPrinter.style.flexDirection = 'column';
  screenPrinter.style.overflow = 'hidden';
  screenPrinter.appendChild(printerExportBar);

  const pBedCard = document.createElement('div');
  pBedCard.className = 'card';
  const pBedTitle = document.createElement('div');
  pBedTitle.className = 'card-title';
  const pBedSel = document.createElement('select');
  pBedSel.style.width = '100%';
  pBedSel.style.marginBottom = '8px';
  Object.keys(PRINTER_BEDS).forEach((b) => {
    const o = document.createElement('option');
    o.value = b;
    o.textContent = b;
    pBedSel.appendChild(o);
  });
  const pBedX = makeSliderSpin('settings.bed_x', 120, 500, 5, () => store.config.printer.bed_x_mm, (v) => {
    store.config.printer.bed_x_mm = v;
    renderPrinterPreview();
    store.requestRebuild(true);
  });
  const pBedY = makeSliderSpin('settings.bed_y', 120, 500, 5, () => store.config.printer.bed_y_mm, (v) => {
    store.config.printer.bed_y_mm = v;
    renderPrinterPreview();
    store.requestRebuild(true);
  });
  const pClearance = makeSliderSpin('settings.clearance', 0.05, 0.8, 0.05, () => store.config.clearance_mm, (v) => {
    store.config.clearance_mm = v;
    store.requestRebuild(true);
  });
  pBedSel.addEventListener('change', () => {
    const [bx, by] = PRINTER_BEDS[pBedSel.value];
    store.config.printer.name = pBedSel.value;
    store.config.printer.bed_x_mm = bx;
    store.config.printer.bed_y_mm = by;
    pBedX.sync();
    pBedY.sync();
    renderPrinterPreview();
    store.requestRebuild(true);
  });
  pBedCard.append(pBedTitle, pBedSel, pBedX.el, pBedY.el, pClearance.el);
  printerLeft.appendChild(pBedCard);

  const pColCard = document.createElement('div');
  pColCard.className = 'card';
  const pColTitle = document.createElement('div');
  pColTitle.className = 'card-title';
  const pChips = document.createElement('div');
  pChips.className = 'filament-chips';
  const renderFilamentChips = () => {
    pChips.innerHTML = '';
    store.config.printer.available_colors.forEach((c, idx) => {
      const chip = document.createElement('span');
      chip.className = 'filament-chip';
      const dot = document.createElement('span');
      dot.className = 'color-dot';
      dot.style.backgroundColor = c.hex;
      const lbl = document.createElement('span');
      lbl.textContent = `${c.name} (${c.hex})`;
      const sp = document.createElement('span');
      sp.className = 'spacer';
      const del = document.createElement('button');
      del.textContent = '×';
      del.addEventListener('click', () => {
        store.config.printer.available_colors.splice(idx, 1);
        renderFilamentChips();
      });
      chip.append(dot, lbl, sp, del);
      pChips.appendChild(chip);
    });
  };
  const pAddRow1 = document.createElement('div');
  pAddRow1.style.display = 'flex';
  pAddRow1.style.gap = '6px';
  pAddRow1.style.alignItems = 'center';
  pAddRow1.style.marginBottom = '6px';
  const pColName = document.createElement('input');
  pColName.type = 'text';
  pColName.placeholder = 'Color name...';
  pColName.style.flex = '1';
  pColName.style.minWidth = '0';
  let newFilamentHex = '#3B82F6';
  const pColPicker = makeModernColorPicker(
    () => newFilamentHex,
    () => store.config.printer.available_colors,
    (hx) => {
      newFilamentHex = hx;
    },
    undefined,
    true
  );
  pAddRow1.append(pColName, pColPicker.el);

  const pAddRow2 = document.createElement('div');
  pAddRow2.style.display = 'flex';
  pAddRow2.style.gap = '6px';
  const pColAddBtn = document.createElement('button');
  pColAddBtn.className = 'btn btn-primary';
  pColAddBtn.style.flex = '1';
  pColAddBtn.style.justifyContent = 'center';
  pColAddBtn.addEventListener('click', () => {
    const nm = pColName.value.trim() || newFilamentHex;
    store.config.printer.available_colors.push({ name: nm, hex: newFilamentHex });
    pColName.value = '';
    renderFilamentChips();
  });
  const pColResetBtn = document.createElement('button');
  pColResetBtn.className = 'btn';
  pColResetBtn.style.flex = '1';
  pColResetBtn.style.justifyContent = 'center';
  pColResetBtn.addEventListener('click', () => {
    store.config.printer.available_colors = DEFAULT_FILAMENT_COLORS.map((c) => ({ ...c }));
    renderFilamentChips();
  });
  pAddRow2.append(pColAddBtn, pColResetBtn);
  pColCard.append(pColTitle, pChips, pAddRow1, pAddRow2);
  printerLeft.appendChild(pColCard);
  renderFilamentChips();

  const pPrevToolbar = document.createElement('div');
  pPrevToolbar.className = 'viewport-toolbar';
  const pPrevTitle = document.createElement('span');
  pPrevTitle.style.fontWeight = '700';
  pPrevTitle.style.fontSize = '12px';
  const pPrevSpacer = document.createElement('div');
  pPrevSpacer.className = 'spacer';
  const pPrevStatus = document.createElement('span');
  pPrevStatus.style.fontWeight = '600';
  pPrevStatus.style.fontSize = '12px';
  pPrevToolbar.append(pPrevTitle, pPrevSpacer, pPrevStatus);
  const pPrev3D = document.createElement('div');
  pPrev3D.className = 'viewport-canvas';
  pPrev3D.style.flex = '1';
  pPrev3D.style.minHeight = '0';
  printerRight.append(pPrevToolbar, pPrev3D);

  const plateViewport = new PlateArrangementViewport(pPrev3D);

  const renderPrinterPreview = () => {
    const res = plateViewport.update(store);
    const fits = res.unplaced.length === 0;
    pPrevStatus.textContent = `${res.plateCount} build plate(s) • ${
      fits ? tr('printer.fits') : `${tr('printer.exceeds')} (${res.unplaced.join(', ')})`
    }`;
    pPrevStatus.style.color = fits ? '#16A34A' : '#DC2626';
  };
  renderPrinterPreview();

  // --- Faceplate v2 Stub ---
  const fpTitle = document.createElement('h1');
  fpTitle.className = 'screen-title';
  const fpCard = document.createElement('div');
  fpCard.className = 'card';
  const fpDesc = document.createElement('div');
  fpCard.appendChild(fpDesc);
  screenFaceplate.append(fpTitle, fpCard);

  // --- Settings Screen ---
  const setTitle = document.createElement('h1');
  setTitle.className = 'screen-title';
  const setCard = document.createElement('div');
  setCard.className = 'card';

  const langSel = document.createElement('select');
  availableLanguages().forEach((l) => {
    const o = document.createElement('option');
    o.value = l.code;
    o.textContent = l.name;
    langSel.appendChild(o);
  });
  langSel.addEventListener('change', () => setLanguage(langSel.value));

  const themeSel = document.createElement('select');
  availableThemes().forEach((t) => {
    const o = document.createElement('option');
    o.value = t.key;
    o.textContent = t.name;
    themeSel.appendChild(o);
  });
  themeSel.addEventListener('change', () => {
    store.config.theme = themeSel.value;
    setTheme(themeSel.value);
  });

  const bedSel = document.createElement('select');
  Object.keys(PRINTER_BEDS).forEach((b) => {
    const o = document.createElement('option');
    o.value = b;
    o.textContent = b;
    bedSel.appendChild(o);
  });
  bedSel.addEventListener('change', () => {
    const [bx, by] = PRINTER_BEDS[bedSel.value];
    store.config.printer.name = bedSel.value;
    store.config.printer.bed_x_mm = bx;
    store.config.printer.bed_y_mm = by;
    store.requestRebuild(true);
  });

  setCard.style.display = 'flex';
  setCard.style.flexWrap = 'wrap';
  setCard.style.gap = '10px';
  setCard.style.alignItems = 'center';
  setCard.append(langSel, themeSel, bedSel);
  homeSettingsSlot.appendChild(setCard);

  // --- Documentation Screen ---
  const docsTitle = document.createElement('h1');
  docsTitle.className = 'screen-title';
  docsTitle.style.marginBottom = '14px';
  const docsGrid = document.createElement('div');
  docsGrid.className = 'doc-grid';
  screenDocs.append(docsTitle, docsGrid);

  const renderDocs = () => {
    docsTitle.textContent = tr('docs.title');
    docsGrid.innerHTML = '';
    const cards = [
      {
        icon: 'cube',
        title: tr('docs.sec_3d'),
        demo: '<div class="doc-box doc-anim-move">12</div>',
        items: [tr('docs.c1_1'), tr('docs.c1_2'), tr('docs.c1_3'), tr('docs.c1_4')],
      },
      {
        icon: 'refresh',
        title: tr('docs.sec_mod'),
        demo: '<div class="doc-box doc-anim-rot">3</div><div class="doc-box doc-anim-thick">6</div><div class="doc-box doc-anim-z">9</div>',
        items: [tr('docs.c2_1'), tr('docs.c2_2'), tr('docs.c2_3'), tr('docs.c2_4')],
      },
      {
        icon: 'copy-check',
        title: tr('docs.sec_multi'),
        demo: '<div class="doc-box">12</div><div class="doc-box">3</div><div class="doc-box">6</div>',
        items: [tr('docs.c3_1'), tr('docs.c3_2'), tr('docs.c3_3')],
      },
      {
        icon: 'printer',
        title: tr('docs.sec_printer'),
        demo: `${renderIconSvg('printer', 28)} ${renderIconSvg('file-export', 28)}`,
        items: [tr('docs.c4_1'), tr('docs.c4_2'), tr('docs.c4_3')],
      },
    ];
    cards.forEach((c) => {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
        <div class="doc-card-head">${renderIconSvg(c.icon, 18)}<span>${c.title}</span></div>
        <div class="doc-demo">${c.demo}</div>
        <ul class="doc-list">${c.items.map((i) => `<li>${i}</li>`).join('')}</ul>
      `;
      docsGrid.appendChild(card);
    });
  };
  renderDocs();

  // --- MenuBar Builder ---
  const buildMenus = () => {
    menubar.innerHTML = '';
    const addMenu = (titleKey: string, items: Array<{ label: string; icon: string; onClick: () => void }>) => {
      const wrap = document.createElement('div');
      wrap.className = 'menu-item';
      const trig = document.createElement('button');
      trig.className = 'menu-trigger';
      trig.textContent = tr(titleKey).replace('&', '');
      const drop = document.createElement('div');
      drop.className = 'menu-dropdown';
      items.forEach((it) => {
        const act = document.createElement('button');
        act.className = 'menu-action';
        act.innerHTML = `${renderIconSvg(it.icon, 15)}<span>${it.label.replace('&', '')}</span>`;
        act.addEventListener('click', () => {
          wrap.classList.remove('open');
          it.onClick();
        });
        drop.appendChild(act);
      });
      trig.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.menu-item.open').forEach((el) => {
          if (el !== wrap) el.classList.remove('open');
        });
        wrap.classList.toggle('open');
      });
      wrap.append(trig, drop);
      menubar.appendChild(wrap);
    };

    addMenu('menu.file', [
      { label: tr('menu.new_project'), icon: 'file-plus', onClick: () => store.resetDefaults() },
      { label: tr('menu.open_json'), icon: 'folder-open', onClick: () => fileInput.click() },
      { label: tr('menu.save_json'), icon: 'device-floppy', onClick: () => btnSaveJson.click() },
      { label: tr('menu.export_stl'), icon: 'box', onClick: () => btnStl.click() },
      { label: tr('menu.export_3mf'), icon: 'file-export', onClick: () => btn3mf.click() },
    ]);
    addMenu('menu.edit', [
      { label: tr('menu.undo'), icon: 'arrow-back-up', onClick: () => store.undo() },
      { label: tr('menu.redo'), icon: 'arrow-forward-up', onClick: () => store.redo() },
    ]);
    addMenu('menu.view', [
      { label: tr('menu.camera_front'), icon: 'camera', onClick: () => viewport.setCameraPreset('front') },
      { label: tr('menu.camera_back'), icon: 'camera', onClick: () => viewport.setCameraPreset('back') },
      { label: tr('menu.camera_iso'), icon: 'camera', onClick: () => viewport.setCameraPreset('iso') },
      { label: tr('menu.camera_reset'), icon: 'refresh', onClick: () => viewport.setCameraPreset('reset') },
    ]);
    addMenu(
      'menu.language',
      availableLanguages().map((l) => ({
        label: l.name,
        icon: 'language',
        onClick: () => setLanguage(l.code),
      }))
    );
    addMenu(
      'menu.theme',
      availableThemes().map((t) => ({
        label: t.name,
        icon: 'palette',
        onClick: () => {
          store.config.theme = t.key;
          setTheme(t.key);
        },
      }))
    );
  };

  document.addEventListener('click', () => {
    document.querySelectorAll('.menu-item.open').forEach((el) => el.classList.remove('open'));
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      store.clearSelection();
      store.clearTickSelection();
      return;
    }
    if (!(ev.ctrlKey || ev.metaKey)) return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' && (ev.target as HTMLInputElement).type !== 'range') return;
    if (tag === 'TEXTAREA') return;
    const key = ev.key.toLowerCase();
    if (key === 'z' && !ev.shiftKey) {
      ev.preventDefault();
      store.undo();
    } else if (key === 'y' || (key === 'z' && ev.shiftKey)) {
      ev.preventDefault();
      store.redo();
    }
  });

  const retranslateAll = () => {
    screens.forEach((s) => {
      const span = navButtons.get(s.id)?.querySelector('span');
      if (span) span.textContent = tr(s.key);
    });
    camBtns.forEach((c) => (c.btn.textContent = tr(c.key)));
    explodeCtrl.retranslate();
    btnGrid.title = tr('editor.show_grid');
    btnKeepOpaque.title = tr('editor.keep_opaque');
    tabDefs.forEach((t) => {
      const b = tabBtns.get(t.id);
      if (b) b.textContent = tr(t.key);
    });
    plateSliders.forEach((s) => s.retranslate());
    numSliders.forEach((s) => s.retranslate());
    tickSliders.forEach((s) => s.retranslate());
    plateCutLbl.textContent = tr('editor.plate_cut_mode');
    Array.from(plateCutSel.options).forEach((o, i) => {
      if (plateCutOptions[i]) o.textContent = tr(plateCutOptions[i].key);
    });
    forceNumLbl.textContent = tr('editor.force_cut_num');
    numDisabledLbl.textContent = tr('editor.disabled');
    tickDisabledLbl.textContent = tr('editor.disabled');
    romanLbl.textContent = tr('editor.roman_numerals');
    btnUploadFont.setTooltip(tr('editor.upload_font'));
    quickBtns.forEach((q) => (q.btn.textContent = tr(q.key)));
    btnUndo.setTooltip(tr('nav.undo_tip'));
    btnRedo.setTooltip(tr('nav.redo_tip'));
    homeTitle.textContent = tr('home.title');
    btnNew.textContent = tr('home.new_project');
    btnOpenJson.textContent = tr('home.open_json');
    btnSaveLib.textContent = tr('home.save_to_library');
    btnSaveJson.textContent = tr('home.save_json');
    searchInput.placeholder = tr('home.search_placeholder');
    exportTitle.textContent = tr('export.title');
    btnStl.textContent = tr('export.btn_stl');
    btn3mf.textContent = tr('export.btn_3mf');
    fpTitle.textContent = tr('faceplate.title');
    fpDesc.textContent = tr('faceplate.desc');
    printerTitle.textContent = tr('printer.title');
    pBedTitle.textContent = tr('printer.grp_bed');
    pColTitle.textContent = tr('printer.grp_colors');
    pPrevTitle.textContent = tr('printer.grp_preview');
    pColAddBtn.textContent = tr('printer.add_color');
    pColResetBtn.textContent = tr('printer.reset_colors');
    pBedX.retranslate();
    pBedY.retranslate();
    pClearance.retranslate();
    renderPrinterPreview();
    setTitle.textContent = tr('settings.title');
    renderDocs();
    renderPresets();
    buildMenus();
  };

  onLanguageChange(retranslateAll);
  onThemeChange(() => {
    themeSel.value = getThemeKey();
  });
  store.onConfigChange(() => {
    shapeSel.value = store.config.plate.shape;
    styleSel.value = store.config.plate.style;
    splitSel.value = store.config.plate.split_mode;
    plateSliders.forEach((s) => s.sync());
    numSliders.forEach((s) => s.sync());
    tickSliders.forEach((s) => s.sync());
    romanChk.indeterminate = isNumMixed('roman_numeral');
    romanChk.checked = Boolean(store.config.numbers[store.selectedHour]?.roman_numeral);
    syncFontSelect();
    numDial.sync();
    syncNumCond();
    syncTickCond();
  });

  retranslateAll();
  store.requestRebuild(true);
}
