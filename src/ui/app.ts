import pkg from '../../package.json';
import changelog from '../changelog.json';
import { analyzeClockPrintability } from '../geometry/analysisEngine';
import {
  export3mfBlob,
  exportCalibrationCoupon3mfBlob,
  exportStlZipBlob,
} from '../geometry/exporter';
import {
  availableLanguages,
  getLanguage,
  onLanguageChange,
  setLanguage,
  tr,
} from '../i18n/translator';
import {
  DEFAULT_FILAMENT_COLORS,
  defaultFaceDownTargets,
  ExportLayoutMode,
  FaceDownTargetKey,
  FilamentColor,
  getEffectiveSplitMode,
  HandKind,
  PRINTER_BEDS,
} from '../models/config';
import {
  deleteSavedClockFromLibrary,
  encodeProjectToUrlToken,
  loadSavedClocksLibrary,
  SavedClockEntry,
  upsertSavedClockInLibrary,
} from '../state/persistence';
import { AppStore } from '../state/store';
import {
  availableThemes,
  getThemeKey,
  onThemeChange,
  setTheme,
} from '../theme/themeManager';
import { renderIconSvg } from './icons';
import { PlateArrangementViewport } from './plateArrangementViewport';
import { mountAnalysisTab } from './tabs/analysisTab';
import { mountDecorTab } from './tabs/decorTab';
import { mountHandsTab } from './tabs/handsTab';
import { mountNumbersTab } from './tabs/numbersTab';
import { mountPlateTab } from './tabs/plateTab';
import { ClockViewport, EditorTabId } from './viewport';
import { makeModernColorPicker } from './widgets/colorPicker';
import { IconButton } from './widgets/iconButton';
import { makeCheckRow, makeSelectRow } from './widgets/selectRow';
import { makeSliderSpin } from './widgets/sliderSpin';
import { makeSplitter } from './widgets/subTabBar';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

const ROMAN_MINI: Record<number, string> = {
  1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI',
  7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X', 11: 'XI', 12: 'XII',
};

function renderClockMiniSvg(rawCfg: Record<string, any>): SVGSVGElement {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '-110 -110 220 220');
  svg.setAttribute('width', '120');
  svg.setAttribute('height', '120');
  svg.style.display = 'block';
  svg.style.margin = '0 auto 8px auto';

  const diam = Number(rawCfg?.plate?.diameter_mm || 340);
  const aspect = Math.max(0.6, Math.min(1.6, Number(rawCfg?.plate?.aspect_ratio || 1)));
  const rPlate = Math.max(50, diam * 0.5);
  const nums = rawCfg?.numbers || rawCfg;
  const ticks = rawCfg?.ticks || {};

  let maxExtent = rPlate * Math.max(1, aspect);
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
    const lobes = Math.max(4, Number(rawCfg?.plate?.scallop_lobes || 12));
    const steps = shape === 'hexagon' ? 6 : shape === 'octagon' ? 8 : shape === 'dodecagon' ? 12 : 96;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 - Math.PI / 2;
      let rr = rp;
      if (shape === 'scalloped') {
        rr = rp * (1 + 0.055 * Math.cos(lobes * a));
      } else if (shape === 'star' || shape === 'sunburst_frame') {
        rr = rp * (0.86 + 0.14 * Math.cos(lobes * a));
      } else if (shape === 'gear') {
        rr = rp * (Math.cos(lobes * a) >= 0 ? 1.0 : 0.89);
      } else if (shape === 'squircle' || shape === 'rect') {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const n = shape === 'rect' ? 10 : 4;
        rr = rp / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), 1 / n);
      }
      const px = rr * Math.cos(a);
      const py = rr * Math.sin(a) * aspect;
      pts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return pts.join(' ') + ' Z';
  };

  const plateEl = document.createElementNS(svgNS, shape === 'round' && Math.abs(aspect - 1) < 0.02 ? 'circle' : 'path');
  if (shape === 'round' && Math.abs(aspect - 1) < 0.02) {
    plateEl.setAttribute('cx', '0');
    plateEl.setAttribute('cy', '0');
    plateEl.setAttribute('r', rp.toFixed(1));
  } else {
    plateEl.setAttribute('d', makePlatePath());
  }
  plateEl.setAttribute('fill', qColor);
  plateEl.setAttribute('stroke', rawCfg?.plate?.bezel?.visible ? String(rawCfg.plate.bezel.color_hex) : 'rgba(0,0,0,0.22)');
  plateEl.setAttribute('stroke-width', rawCfg?.plate?.bezel?.visible ? String(Math.max(2.5, Number(rawCfg.plate.bezel.width_mm || 12) * scale)) : '1.8');
  svg.appendChild(plateEl);

  // Minute track preview
  if (rawCfg?.minute_track?.visible) {
    const trk = document.createElementNS(svgNS, 'circle');
    trk.setAttribute('cx', '0');
    trk.setAttribute('cy', '0');
    trk.setAttribute('r', ((Number(rawCfg.minute_track.r_outer || rPlate * 0.9) - 3) * scale).toFixed(1));
    trk.setAttribute('fill', 'none');
    trk.setAttribute('stroke', String(rawCfg.minute_track.color_hex || '#1A1A1A'));
    trk.setAttribute('stroke-width', '1.4');
    trk.setAttribute('stroke-dasharray', '1.6 3.2');
    svg.appendChild(trk);
  }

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
    const family = fname.includes('mono') ? 'monospace' : fname.includes('sans') ? 'sans-serif' : 'serif';
    const weight = fname.includes('bold') ? '700' : '400';
    const style = fname.includes('italic') || fname.includes('oblique') || Number(nc?.italic_deg || 0) !== 0 ? 'italic' : 'normal';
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
    txt.setAttribute(
      'transform',
      `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${ang.toFixed(1)}) scale(${sx.toFixed(2)},${sy.toFixed(2)})`
    );
    const useRoman = Boolean(nc?.roman_numeral || rawCfg?.roman_numerals);
    txt.textContent = useRoman
      ? h === 4 && nc?.watchmaker_four
        ? 'IIII'
        : ROMAN_MINI[h] || String(h)
      : nc?.zero_pad && h < 10
        ? `0${h}`
        : String(h);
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

  if (rawCfg?.hands?.hour?.visible !== false) {
    const hAng = 90 - ((pHour % 12) + (pMin % 60) / 60) * 30;
    addHand(
      hAng,
      Number(rawCfg?.hands?.hour?.length_mm || rPlate * 0.5),
      3.2,
      String(rawCfg?.hands?.hour?.color_hex || '#1A1A1A')
    );
  }
  if (rawCfg?.hands?.minute?.visible !== false) {
    const mAng = 90 - ((pMin % 60) + (pSec % 60) / 60) * 6;
    addHand(
      mAng,
      Number(rawCfg?.hands?.minute?.length_mm || rPlate * 0.72),
      2.3,
      String(rawCfg?.hands?.minute?.color_hex || '#1A1A1A')
    );
  }
  if (rawCfg?.hands?.second?.visible === true) {
    const sAng = 90 - (pSec % 60) * 6;
    addHand(
      sAng,
      Number(rawCfg?.hands?.second?.length_mm || rPlate * 0.76),
      1.2,
      String(rawCfg?.hands?.second?.color_hex || '#C85A32')
    );
  }

  const hub = document.createElementNS(svgNS, 'circle');
  hub.setAttribute('cx', '0');
  hub.setAttribute('cy', '0');
  hub.setAttribute('r', rawCfg?.plate?.center_cap?.visible ? '4.5' : '3.2');
  hub.setAttribute(
    'fill',
    rawCfg?.plate?.center_cap?.visible
      ? String(rawCfg.plate.center_cap.color_hex)
      : String(rawCfg?.hands?.minute?.color_hex || '#1A1A1A')
  );
  svg.appendChild(hub);

  return svg;
}

export function mountApp(rootEl: HTMLElement): void {
  const store = new AppStore();
  setTheme(store.config.theme);
  if (store.config.language === 'it' || store.config.language === 'en') {
    setLanguage(store.config.language);
  }

  const shell = document.createElement('div');
  shell.className = 'app-shell';
  rootEl.innerHTML = '';
  rootEl.appendChild(shell);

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

  const setStatusTip = (msg: string) => store.emitStatus(msg);
  store.onStatus((msg) => {
    statusMsg.textContent = msg;
  });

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
    closeBtn.type = 'button';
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

  // Screens
  const screenHome = document.createElement('div');
  screenHome.className = 'screen';
  const screenEditor = document.createElement('div');
  screenEditor.className = 'screen editor-screen active';
  const screenPrinter = document.createElement('div');
  screenPrinter.className = 'screen printer-screen';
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
    if (id === 'printer') {
      plateViewport.resize();
      printerClockViewport.resize();
      renderPrinterPreview();
    }
    if (id === 'home') {
      void renderUserClocks();
    }
  };

  screens.forEach((s) => {
    screenHost.appendChild(s.el);
    const btn = document.createElement('button');
    btn.type = 'button';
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
    onHoverStatus: setStatusTip,
  });
  navRail.appendChild(btnUndo.el);

  const btnRedo = new IconButton({
    icon: 'arrow-forward-up',
    tooltip: tr('nav.redo_tip'),
    size: 20,
    className: 'nav-btn',
    onClick: () => store.redo(),
    onHoverStatus: setStatusTip,
  });
  navRail.appendChild(btnRedo.el);

  // Shareable URL helper
  const shareProjectLink = async () => {
    const token = await encodeProjectToUrlToken(store.config);
    const url = `${window.location.origin}${window.location.pathname}#clock=${token}`;
    window.history.replaceState(null, '', `#clock=${token}`);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // clipboard fallback
    }
    setStatusTip(tr('home.link_copied'));
  };

  // ==================== 3D EDITOR SCREEN ====================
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

  const camPresets: Array<{ key: string; preset: 'front' | 'back' | 'iso' | 'reset' }> = [
    { key: 'editor.cam_front', preset: 'front' },
    { key: 'editor.cam_back', preset: 'back' },
    { key: 'editor.cam_iso', preset: 'iso' },
    { key: 'editor.cam_reset', preset: 'reset' },
  ];
  const camBtns = camPresets.map((cp) => {
    const b = document.createElement('button');
    b.type = 'button';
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
      store.emitLiveTransform();
    },
    undefined,
    undefined,
    undefined,
    '',
    setStatusTip
  );
  explodeCtrl.el.style.width = '205px';
  vpToolbar.appendChild(explodeCtrl.el);

  // Live Time Simulator + Play/Pause + Sync Now
  const timeWrap = document.createElement('div');
  timeWrap.style.display = 'inline-flex';
  timeWrap.style.alignItems = 'center';
  timeWrap.style.gap = '5px';
  timeWrap.style.fontSize = '12px';
  const timeLbl = document.createElement('span');
  const timeRange = document.createElement('input');
  timeRange.type = 'range';
  timeRange.min = '0';
  timeRange.max = '43199';
  timeRange.step = '1';
  timeRange.style.width = '105px';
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
    const s = Math.floor(secs % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  const applyTimeSecs = (rawSecs: number) => {
    const secs = ((Math.floor(rawSecs) % 43200) + 43200) % 43200;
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

  let timeSimTimer: number | null = null;
  const btnPlayTime = document.createElement('button');
  btnPlayTime.type = 'button';
  btnPlayTime.className = 'btn icon-btn';
  btnPlayTime.innerHTML = renderIconSvg('player-play', 14);
  btnPlayTime.addEventListener('click', () => {
    if (timeSimTimer !== null) {
      window.clearInterval(timeSimTimer);
      timeSimTimer = null;
      btnPlayTime.classList.remove('active');
      btnPlayTime.innerHTML = renderIconSvg('player-play', 14);
    } else {
      btnPlayTime.classList.add('active');
      btnPlayTime.innerHTML = renderIconSvg('player-pause', 14);
      timeSimTimer = window.setInterval(() => {
        applyTimeSecs(Number(timeRange.value) + 15);
      }, 60);
    }
  });
  btnPlayTime.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.time_play')));
  btnPlayTime.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));

  const btnNowTime = document.createElement('button');
  btnNowTime.type = 'button';
  btnNowTime.className = 'btn icon-btn';
  btnNowTime.innerHTML = renderIconSvg('clock', 14);
  btnNowTime.addEventListener('click', () => {
    const now = new Date();
    applyTimeSecs((now.getHours() % 12) * 3600 + now.getMinutes() * 60 + now.getSeconds());
  });
  btnNowTime.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.time_now')));
  btnNowTime.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));

  timeWrap.append(timeLbl, timeRange, timeInput, btnPlayTime, btnNowTime);
  vpToolbar.appendChild(timeWrap);

  // Grid Toggle
  let gridVisible = true;
  const btnGrid = document.createElement('button');
  btnGrid.type = 'button';
  btnGrid.className = 'btn icon-btn active';
  btnGrid.innerHTML = renderIconSvg('grid-4x4', 16);
  btnGrid.addEventListener('click', () => {
    gridVisible = !gridVisible;
    viewport.setGridVisible(gridVisible);
    btnGrid.classList.toggle('active', gridVisible);
  });
  btnGrid.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.show_grid')));
  btnGrid.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnGrid);

  // Keep Opaque Toggle
  let keepOpaque = false;
  const btnKeepOpaque = document.createElement('button');
  btnKeepOpaque.type = 'button';
  btnKeepOpaque.className = 'btn icon-btn';
  btnKeepOpaque.innerHTML = renderIconSvg('eye', 16);
  btnKeepOpaque.addEventListener('click', () => {
    keepOpaque = !keepOpaque;
    viewport.setTabDimmingEnabled(!keepOpaque);
    btnKeepOpaque.classList.toggle('active', keepOpaque);
  });
  btnKeepOpaque.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.keep_opaque')));
  btnKeepOpaque.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnKeepOpaque);

  // Magnetic Polar Snap Toggle
  const btnSnap = document.createElement('button');
  btnSnap.type = 'button';
  btnSnap.className = 'btn icon-btn';
  btnSnap.innerHTML = renderIconSvg('magnet', 16);
  btnSnap.addEventListener('click', () => {
    store.snapEnabled = !store.snapEnabled;
    btnSnap.classList.toggle('active', store.snapEnabled);
  });
  btnSnap.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.snap_toggle')));
  btnSnap.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnSnap);

  // CAD Engineering Guides Overlay (Movement Pocket & Hand Sweep Circles)
  const btnGuides = document.createElement('button');
  btnGuides.type = 'button';
  btnGuides.className = 'btn icon-btn';
  btnGuides.innerHTML = renderIconSvg('ruler', 16);
  btnGuides.addEventListener('click', () => {
    store.guidesVisible = !store.guidesVisible;
    btnGuides.classList.toggle('active', store.guidesVisible);
    store.emitLiveTransform();
  });
  btnGuides.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.cad_guides')));
  btnGuides.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnGuides);

  // Wall Backdrop & Contact Shadow Selector
  const wallSel = document.createElement('select');
  wallSel.className = 'toolbar-pill-select';
  const wallModes: Array<{ val: 'off' | 'plaster' | 'slate' | 'oak' | 'sage'; key: string }> = [
    { val: 'off', key: 'editor.wall_off' },
    { val: 'plaster', key: 'editor.wall_plaster' },
    { val: 'slate', key: 'editor.wall_slate' },
    { val: 'oak', key: 'editor.wall_oak' },
    { val: 'sage', key: 'editor.wall_sage' },
  ];
  wallModes.forEach((wm) => {
    const o = document.createElement('option');
    o.value = wm.val;
    wallSel.appendChild(o);
  });
  wallSel.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  wallSel.addEventListener('change', () => {
    store.wallPreviewMode = wallSel.value as any;
    store.emitLiveTransform();
  });
  wallSel.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.wall_mode')));
  wallSel.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(wallSel);

  // 2x PNG Studio Render Snapshot Button
  const btnSnapshot = document.createElement('button');
  btnSnapshot.type = 'button';
  btnSnapshot.className = 'btn icon-btn';
  btnSnapshot.innerHTML = renderIconSvg('camera', 16);
  btnSnapshot.addEventListener('click', () => {
    downloadDataUrl(viewport.capturePngDataUrl(), 'ClockStudio_Render.png');
  });
  btnSnapshot.addEventListener('mouseenter', () => setStatusTip(tr('tips.editor.snapshot_png')));
  btnSnapshot.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  vpToolbar.appendChild(btnSnapshot);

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

  // Inspector Panel + 5 Symmetrical Tabs
  const inspector = document.createElement('div');
  inspector.className = 'inspector-col';
  inspector.style.width = 'clamp(330px, 34vw, 560px)';
  inspector.style.flexShrink = '0';
  const editorSplitter = makeSplitter((dx) => {
    const maxW = Math.max(640, Math.round(window.innerWidth * 0.55));
    const next = Math.max(280, Math.min(maxW, inspector.getBoundingClientRect().width - dx));
    inspector.style.width = `${Math.round(next)}px`;
  });
  editorLayout.append(editorSplitter, inspector);

  const tabBar = document.createElement('div');
  tabBar.className = 'tab-bar';
  inspector.appendChild(tabBar);

  const tabBody = document.createElement('div');
  tabBody.className = 'tab-body';
  inspector.appendChild(tabBody);

  const tabDefs: Array<{ id: EditorTabId; key: string }> = [
    { id: 'numbers', key: 'editor.tab_numbers' },
    { id: 'plate', key: 'editor.tab_plate' },
    { id: 'hands', key: 'editor.tab_hands' },
    { id: 'decor', key: 'editor.tab_decor' },
    { id: 'analysis', key: 'editor.tab_analysis' },
  ];
  const tabBtns = new Map<EditorTabId, HTMLButtonElement>();
  const tabPanes = new Map<EditorTabId, HTMLElement>();

  const switchEditorTab = (id: EditorTabId) => {
    tabDefs.forEach((t) => {
      tabBtns.get(t.id)?.classList.toggle('active', t.id === id);
      const p = tabPanes.get(t.id);
      if (p) p.style.display = t.id === id ? (t.id === 'numbers' ? 'flex' : 'block') : 'none';
    });
    viewport.setActiveEditorTab(id);
    if (id === 'analysis') analysisTab.sync();
  };

  tabDefs.forEach((t, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab-btn' + (idx === 0 ? ' active' : '');
    b.addEventListener('click', () => switchEditorTab(t.id));
    b.addEventListener('mouseenter', () => setStatusTip(tr(`tips.editor.${t.id}_tab`)));
    b.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
    tabBar.appendChild(b);
    tabBtns.set(t.id, b);

    const pane = document.createElement('div');
    pane.style.display = idx === 0 ? 'flex' : 'none';
    if (t.id === 'numbers') pane.style.height = '100%';
    tabBody.appendChild(pane);
    tabPanes.set(t.id, pane);
  });

  const numbersTab = mountNumbersTab(tabPanes.get('numbers')!, store, setStatusTip);
  const plateTab = mountPlateTab(tabPanes.get('plate')!, store, setStatusTip, (sub) =>
    viewport.setActivePlateSub(sub)
  );
  const handsTab = mountHandsTab(tabPanes.get('hands')!, store, setStatusTip, (kind) =>
    viewport.setActiveHandKind(kind)
  );
  const decorTab = mountDecorTab(tabPanes.get('decor')!, store, setStatusTip, (sub) =>
    viewport.setActiveDecorSub(sub)
  );
  const analysisTab = mountAnalysisTab(
    tabPanes.get('analysis')!,
    store,
    setStatusTip,
    () => viewport.refreshThinHighlights(),
    downloadBlob
  );

  // Direct 3D viewport click -> jump cleanly to clicked component's tab & sub-tab!
  viewport.onPartTabJump = (tab, sub) => {
    switchEditorTab(tab);
    if (tab === 'numbers' && (sub === 'num' || sub === 'tick' || sub === 'track')) {
      numbersTab.setSubTab(sub);
    } else if (tab === 'plate' && (sub === 'plate' || sub === 'bezel' || sub === 'cap')) {
      plateTab.setSubTab(sub);
    } else if (tab === 'hands' && (sub === 'hour' || sub === 'minute' || sub === 'second')) {
      handsTab.setHandKind(sub as HandKind);
    } else if (tab === 'decor' && (sub === 'text1' || sub === 'text2' || sub === 'svg')) {
      decorTab.setSubTab(sub);
    }
  };

  store.onGeometryReady((geo) => {
    viewport.updateGeometry(geo);
    analysisTab.sync();
    if (screenPrinter.classList.contains('active')) renderPrinterPreview();
  });

  // ==================== HOME / PROJECTS & SAMPLES SCREEN ====================
  const homeHeader = document.createElement('div');
  homeHeader.className = 'screen-header';
  homeHeader.style.flexWrap = 'wrap';
  const homeTitle = document.createElement('h1');
  homeTitle.className = 'screen-title';

  const btnNew = document.createElement('button');
  btnNew.type = 'button';
  btnNew.className = 'btn';
  btnNew.addEventListener('click', () => {
    store.resetDefaults();
    switchScreen('editor');
  });

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      store.loadRaw(raw, true);
      switchScreen('editor');
    } catch {
      // ignore invalid json
    }
  });

  const btnOpenJson = document.createElement('button');
  btnOpenJson.type = 'button';
  btnOpenJson.className = 'btn';
  btnOpenJson.addEventListener('click', () => fileInput.click());

  const btnSaveLib = document.createElement('button');
  btnSaveLib.type = 'button';
  btnSaveLib.className = 'btn';
  btnSaveLib.addEventListener('click', async () => {
    const defName = `Clock ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const name = window.prompt(tr('home.save_prompt'), defName);
    if (!name) return;
    await upsertSavedClockInLibrary({
      id: `clk_${Date.now()}`,
      name: name.trim(),
      updatedAt: Date.now(),
      raw: JSON.parse(store.exportProjectJson()),
    });
    await renderUserClocks();
  });

  const btnSaveJson = document.createElement('button');
  btnSaveJson.type = 'button';
  btnSaveJson.className = 'btn btn-primary';
  btnSaveJson.addEventListener('click', () => {
    const blob = new Blob([store.exportProjectJson()], { type: 'application/json' });
    downloadBlob(blob, 'clock_studio_config.json');
  });

  const btnShareHome = document.createElement('button');
  btnShareHome.type = 'button';
  btnShareHome.className = 'btn';
  btnShareHome.addEventListener('click', () => void shareProjectLink());

  homeHeader.append(
    homeTitle,
    Object.assign(document.createElement('div'), { className: 'spacer' }),
    btnNew,
    btnOpenJson,
    btnSaveLib,
    btnShareHome,
    btnSaveJson
  );
  screenHome.append(homeHeader, fileInput);

  // Quick Settings Bar on Home
  const homeSettingsCard = document.createElement('div');
  homeSettingsCard.className = 'card';
  homeSettingsCard.style.display = 'flex';
  homeSettingsCard.style.flexWrap = 'wrap';
  homeSettingsCard.style.gap = '10px';
  homeSettingsCard.style.alignItems = 'center';

  const langSel = document.createElement('select');
  availableLanguages().forEach((l) => {
    const o = document.createElement('option');
    o.value = l.code;
    o.textContent = l.name;
    langSel.appendChild(o);
  });
  langSel.value = getLanguage();
  langSel.addEventListener('change', () => {
    store.config.language = langSel.value;
    setLanguage(langSel.value);
    store.emitConfigChanged();
  });

  const themeSel = document.createElement('select');
  availableThemes().forEach((t) => {
    const o = document.createElement('option');
    o.value = t.key;
    o.textContent = t.name;
    themeSel.appendChild(o);
  });
  themeSel.value = getThemeKey();
  themeSel.addEventListener('change', () => {
    store.config.theme = themeSel.value;
    setTheme(themeSel.value);
    store.emitConfigChanged();
  });

  const bedSel = document.createElement('select');
  Object.keys(PRINTER_BEDS).forEach((b) => {
    const o = document.createElement('option');
    o.value = b;
    o.textContent = b;
    bedSel.appendChild(o);
  });
  bedSel.value = store.config.printer.name;
  bedSel.addEventListener('change', () => {
    const [bx, by] = PRINTER_BEDS[bedSel.value];
    store.config.printer.name = bedSel.value;
    store.config.printer.bed_x_mm = bx;
    store.config.printer.bed_y_mm = by;
    store.emitConfigChanged();
    store.requestRebuild(true);
  });

  homeSettingsCard.append(langSel, themeSel, bedSel);
  screenHome.appendChild(homeSettingsCard);

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.style.marginBottom = '12px';
  screenHome.appendChild(searchInput);

  const myClocksHeading = document.createElement('h3');
  myClocksHeading.style.margin = '6px 0';
  const myClocksGrid = document.createElement('div');
  myClocksGrid.className = 'presets-grid';
  myClocksGrid.style.marginBottom = '14px';
  screenHome.append(myClocksHeading, myClocksGrid);

  const renderUserClocks = async () => {
    const q = searchInput.value.trim().toLowerCase();
    const saved = (await loadSavedClocksLibrary()).filter(
      (it) => !q || it.name.toLowerCase().includes(q)
    );
    myClocksGrid.innerHTML = '';
    if (saved.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'card';
      empty.style.color = 'var(--text-secondary)';
      empty.textContent = tr('home.no_saved');
      myClocksGrid.appendChild(empty);
      return;
    }
    saved.forEach((item: SavedClockEntry) => {
      const card = document.createElement('div');
      card.className = 'card';
      card.style.textAlign = 'center';
      const title = document.createElement('div');
      title.style.fontWeight = '600';
      title.style.marginBottom = '6px';
      title.textContent = item.name;

      const btnRow = document.createElement('div');
      btnRow.style.display = 'flex';
      btnRow.style.gap = '4px';
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'btn btn-primary';
      loadBtn.style.flex = '1';
      loadBtn.style.justifyContent = 'center';
      loadBtn.textContent = tr('home.load_preset');
      loadBtn.addEventListener('click', () => {
        store.loadRaw(item.raw, true);
        switchScreen('editor');
      });

      const renBtn = document.createElement('button');
      renBtn.type = 'button';
      renBtn.className = 'btn';
      renBtn.title = tr('home.rename');
      renBtn.textContent = '✎';
      renBtn.addEventListener('click', async () => {
        const nextName = window.prompt(tr('home.rename'), item.name);
        if (!nextName || !nextName.trim()) return;
        await upsertSavedClockInLibrary({ ...item, name: nextName.trim(), updatedAt: Date.now() });
        await renderUserClocks();
      });

      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'btn';
      dupBtn.title = tr('home.duplicate');
      dupBtn.textContent = '⧉';
      dupBtn.addEventListener('click', async () => {
        await upsertSavedClockInLibrary({
          id: `clk_${Date.now()}`,
          name: `${item.name} (2)`,
          updatedAt: Date.now(),
          raw: JSON.parse(JSON.stringify(item.raw)),
        });
        await renderUserClocks();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn';
      delBtn.title = tr('home.delete');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', async () => {
        await deleteSavedClockFromLibrary(item.id);
        await renderUserClocks();
      });

      btnRow.append(loadBtn, renBtn, dupBtn, delBtn);
      card.append(renderClockMiniSvg(item.raw), title, btnRow);
      myClocksGrid.appendChild(card);
    });
  };

  const presetsHeading = document.createElement('h3');
  presetsHeading.style.margin = '8px 0';
  const presetsGrid = document.createElement('div');
  presetsGrid.className = 'presets-grid';
  screenHome.append(presetsHeading, presetsGrid);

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
        btn.type = 'button';
        btn.className = 'btn btn-primary';
        btn.style.width = '100%';
        btn.style.justifyContent = 'center';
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

  searchInput.addEventListener('input', () => {
    renderPresets();
    void renderUserClocks();
  });
  fetch('./samples/index.json')
    .then((r) => r.json())
    .then((list: string[]) => {
      presetNames = list;
      renderPresets();
    })
    .catch(() => {});
  void renderUserClocks();

  // ==================== PRINTER & EXPORT SCREEN ====================
  const printerLayout = document.createElement('div');
  printerLayout.className = 'printer-layout';
  screenPrinter.appendChild(printerLayout);

  const printerLeft = document.createElement('div');
  printerLeft.className = 'inspector-col';
  printerLeft.style.width = '305px';
  printerLeft.style.flexShrink = '0';
  printerLeft.style.overflowY = 'auto';
  printerLeft.style.padding = '10px';

  const printerRight = document.createElement('div');
  printerRight.className = 'viewport-col';
  printerRight.style.flex = '1 1 50%';
  printerRight.style.minWidth = '220px';
  printerRight.style.minHeight = '0';
  printerRight.style.overflow = 'hidden';

  const pClockCard = document.createElement('div');
  pClockCard.className = 'viewport-col';
  pClockCard.style.flex = '1 1 50%';
  pClockCard.style.minWidth = '220px';
  pClockCard.style.minHeight = '0';
  pClockCard.style.overflow = 'hidden';

  const pClockToolbar = document.createElement('div');
  pClockToolbar.className = 'viewport-toolbar';
  const pClock3dBox = document.createElement('div');
  pClock3dBox.className = 'gl-container';
  const printerClockViewport = new ClockViewport(pClock3dBox, store, false, false);

  const pCamBtns: Array<{ btn: HTMLButtonElement; key: string }> = [];
  (['front', 'back', 'iso', 'reset'] as const).forEach((preset) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.style.padding = '3px 7px';
    b.style.fontSize = '11px';
    b.addEventListener('click', () => printerClockViewport.setCameraPreset(preset));
    pClockToolbar.appendChild(b);
    pCamBtns.push({ btn: b, key: `editor.cam_${preset}` });
  });
  const pExplodeCtrl = makeSliderSpin(
    'editor.explode',
    0,
    2,
    0.05,
    () => store.explodeFactor,
    (v) => {
      store.explodeFactor = v;
      store.emitLiveTransform();
    },
    undefined,
    undefined,
    undefined,
    '',
    setStatusTip
  );
  pExplodeCtrl.el.style.width = '185px';
  pClockToolbar.appendChild(pExplodeCtrl.el);
  pClockCard.append(pClockToolbar, pClock3dBox);
  store.onGeometryReady((geo) => printerClockViewport.updateGeometry(geo));

  const printerSplit1 = makeSplitter((dx) => {
    const next = Math.max(240, Math.min(480, printerLeft.getBoundingClientRect().width + dx));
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

  // Printer Left Column Cards: 1) Build Plate & Tolerances, 2) Slicer & AMS Layout, 3) Filament Palette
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
  }, undefined, undefined, undefined, 'mm', setStatusTip);
  const pBedY = makeSliderSpin('settings.bed_y', 120, 500, 5, () => store.config.printer.bed_y_mm, (v) => {
    store.config.printer.bed_y_mm = v;
    renderPrinterPreview();
    store.requestRebuild(true);
  }, undefined, undefined, undefined, 'mm', setStatusTip);
  const pClearance = makeSliderSpin('settings.clearance', 0.05, 0.8, 0.05, () => store.config.clearance_mm, (v) => {
    store.config.clearance_mm = v;
    store.requestRebuild(true);
  }, undefined, undefined, undefined, 'mm', setStatusTip);
  const pGapSlider = makeSliderSpin('printer.part_gap', 2, 24, 1, () => store.config.printer.part_gap_mm, (v) => {
    store.config.printer.part_gap_mm = v;
    store.emitConfigChanged();
    renderPrinterPreview();
  }, undefined, undefined, undefined, 'mm', setStatusTip);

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
  pBedCard.append(pBedTitle, pBedSel, pBedX.el, pBedY.el, pClearance.el, pGapSlider.el);
  printerLeft.appendChild(pBedCard);

  // Card 2: Export Layout Mode & Face-Down Textured PEI
  const pExportOptsCard = document.createElement('div');
  pExportOptsCard.className = 'card';
  const pExportOptsTitle = document.createElement('div');
  pExportOptsTitle.className = 'card-title';
  const pExportModeRow = makeSelectRow<ExportLayoutMode>(
    'printer.export_mode',
    [
      { value: 'by_color', labelKey: 'printer.mode_by_color' },
      { value: 'combined_plates', labelKey: 'printer.mode_combined' },
      { value: 'ams_inplace', labelKey: 'printer.mode_ams_inplace' },
    ],
    () => store.config.printer.export_mode || 'by_color',
    (val) => {
      store.config.printer.export_mode = val;
      store.emitConfigChanged();
      syncFaceDownTargets();
      renderPrinterPreview();
    },
    undefined,
    setStatusTip
  );
  const pFaceDownChk = makeCheckRow(
    'printer.face_down_pei',
    () => Boolean(store.config.printer.face_down_pei),
    (v) => {
      store.config.printer.face_down_pei = v;
      store.emitConfigChanged();
      syncFaceDownTargets();
      renderPrinterPreview();
    },
    undefined,
    setStatusTip
  );

  const pFaceDownTargetsWrap = document.createElement('div');
  pFaceDownTargetsWrap.className = 'face-down-targets-wrap';
  const pFaceDownTargetsTitle = document.createElement('div');
  pFaceDownTargetsTitle.className = 'face-down-targets-title';
  const pFaceDownTargetsGrid = document.createElement('div');
  pFaceDownTargetsGrid.className = 'face-down-targets-grid';

  const fdTargetKeys: FaceDownTargetKey[] = [
    'plate',
    'numbers',
    'ticks',
    'track',
    'bezel',
    'cap',
    'decor',
    'hands',
  ];
  const fdEmbeddedInAms = new Set<FaceDownTargetKey>([
    'numbers',
    'ticks',
    'track',
    'bezel',
    'decor',
  ]);
  const fdTargetControls = fdTargetKeys.map((key) => {
    const label = document.createElement('label');
    label.className = 'face-down-target-chip';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const span = document.createElement('span');
    cb.addEventListener('change', () => {
      if (!store.config.printer.face_down_targets) {
        store.config.printer.face_down_targets = defaultFaceDownTargets();
      }
      store.config.printer.face_down_targets[key] = cb.checked;
      store.emitConfigChanged();
      renderPrinterPreview();
    });
    label.addEventListener('mouseenter', () => setStatusTip(tr(`tips.printer.fd_${key}`)));
    label.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
    label.append(cb, span);
    pFaceDownTargetsGrid.appendChild(label);
    return { key, label, cb, span };
  });

  const syncFaceDownTargets = () => {
    const enabled = Boolean(store.config.printer.face_down_pei);
    const isAms = store.config.printer.export_mode === 'ams_inplace';
    pFaceDownTargetsWrap.style.display = enabled ? 'block' : 'none';
    const targets = store.config.printer.face_down_targets ?? defaultFaceDownTargets();
    fdTargetControls.forEach(({ key, label, cb }) => {
      cb.checked = Boolean(targets[key]);
      label.style.display = isAms && fdEmbeddedInAms.has(key) ? 'none' : 'flex';
    });
  };

  pFaceDownTargetsWrap.append(pFaceDownTargetsTitle, pFaceDownTargetsGrid);
  pExportOptsCard.append(pExportOptsTitle, pExportModeRow.el, pFaceDownChk.el, pFaceDownTargetsWrap);
  printerLeft.appendChild(pExportOptsCard);

  // Card 3: Filament Colors & Surface Finishes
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
      lbl.style.overflow = 'hidden';
      lbl.style.textOverflow = 'ellipsis';
      lbl.style.whiteSpace = 'nowrap';
      lbl.textContent = c.name;

      const sp = document.createElement('span');
      sp.className = 'spacer';

      const finSel = document.createElement('select');
      finSel.style.fontSize = '10.5px';
      finSel.style.padding = '1px 4px';
      (['matte', 'satin', 'silk', 'metallic'] as const).forEach((fk) => {
        const o = document.createElement('option');
        o.value = fk;
        o.textContent = tr(`printer.finish_${fk}`);
        finSel.appendChild(o);
      });
      finSel.value = c.finish || 'matte';
      finSel.addEventListener('change', () => {
        c.finish = finSel.value as FilamentColor['finish'];
        store.emitConfigChanged();
        if (store.lastGeometry) {
          viewport.updateGeometry(store.lastGeometry);
          printerClockViewport.updateGeometry(store.lastGeometry);
        }
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '×';
      del.addEventListener('click', () => {
        if (store.config.printer.available_colors.length <= 1) return;
        store.config.printer.available_colors.splice(idx, 1);
        store.emitConfigChanged();
        renderFilamentChips();
      });
      chip.append(dot, lbl, sp, finSel, del);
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
  pColAddBtn.type = 'button';
  pColAddBtn.className = 'btn btn-primary';
  pColAddBtn.style.flex = '1';
  pColAddBtn.style.justifyContent = 'center';
  pColAddBtn.addEventListener('click', () => {
    const nm = pColName.value.trim() || newFilamentHex;
    store.config.printer.available_colors.push({ name: nm, hex: newFilamentHex, finish: 'matte' });
    pColName.value = '';
    store.emitConfigChanged();
    renderFilamentChips();
  });
  const pColResetBtn = document.createElement('button');
  pColResetBtn.type = 'button';
  pColResetBtn.className = 'btn';
  pColResetBtn.style.flex = '1';
  pColResetBtn.style.justifyContent = 'center';
  pColResetBtn.addEventListener('click', () => {
    store.config.printer.available_colors = DEFAULT_FILAMENT_COLORS.map((c) => ({ ...c }));
    store.emitConfigChanged();
    renderFilamentChips();
  });
  pAddRow2.append(pColAddBtn, pColResetBtn);
  pColCard.append(pColTitle, pChips, pAddRow1, pAddRow2);
  printerLeft.appendChild(pColCard);

  // Build Plate 3D Arrangement Preview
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
  pPrev3D.className = 'gl-container';
  printerRight.append(pPrevToolbar, pPrev3D);

  const plateViewport = new PlateArrangementViewport(pPrev3D);

  // Frozen Bottom Export Bar
  const printerExportBar = document.createElement('div');
  printerExportBar.className = 'printer-export-bar';
  const fitLabel = document.createElement('div');
  fitLabel.style.flex = '1';
  fitLabel.style.fontSize = '12px';

  const doExportCoupon = async () => {
    const blob = await exportCalibrationCoupon3mfBlob(store.config);
    downloadBlob(blob, 'ClockStudio_Fit_Calibration_Coupon.3mf');
  };
  const doExportStl = async () => {
    if (!store.lastGeometry) return;
    const blob = await exportStlZipBlob(
      store.lastGeometry.quads,
      store.lastGeometry.numbers,
      store.lastGeometry.ticks,
      store.lastGeometry.hands,
      store.lastGeometry,
      store.config.printer
    );
    downloadBlob(blob, 'clock_studio_stls.zip');
  };
  const doExport3mf = async () => {
    if (!store.lastGeometry) return;
    const blob = await export3mfBlob(
      store.lastGeometry.quads,
      store.lastGeometry.numbers,
      store.lastGeometry.ticks,
      store.config,
      store.lastGeometry.hands,
      store.lastGeometry
    );
    downloadBlob(blob, 'Orologio_Parete.3mf');
  };

  const btnCouponBar = document.createElement('button');
  btnCouponBar.type = 'button';
  btnCouponBar.className = 'btn';
  btnCouponBar.addEventListener('click', () => void doExportCoupon());
  btnCouponBar.addEventListener('mouseenter', () => setStatusTip(tr('tips.analysis.export_coupon')));
  btnCouponBar.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));

  const btnStl = document.createElement('button');
  btnStl.type = 'button';
  btnStl.className = 'btn';
  btnStl.addEventListener('click', () => void doExportStl());

  const btn3mf = document.createElement('button');
  btn3mf.type = 'button';
  btn3mf.className = 'btn btn-primary';
  btn3mf.addEventListener('click', () => void doExport3mf());

  printerExportBar.append(fitLabel, btnCouponBar, btnStl, btn3mf);
  screenPrinter.style.flexDirection = 'column';
  screenPrinter.style.overflow = 'hidden';
  screenPrinter.appendChild(printerExportBar);

  const renderPrinterPreview = () => {
    const res = plateViewport.update(store);
    const fits = res.unplaced.length === 0;
    const statusStr = fits
      ? tr('printer.fits')
      : `${tr('printer.exceeds')} (${res.unplaced.join(', ')})`;
    pPrevStatus.textContent = tr('printer.plates_summary', {
      plates: res.plateCount,
      status: statusStr,
    });
    pPrevStatus.style.color = fits ? '#16A34A' : '#DC2626';

    const rep = analyzeClockPrintability(store.config, store.lastGeometry);
    const effSplit = getEffectiveSplitMode(
      store.config.plate,
      Math.min(store.config.printer.bed_x_mm, store.config.printer.bed_y_mm)
    );
    fitLabel.textContent = tr('printer.bar_summary', {
      diam: store.config.plate.diameter_mm,
      split: tr(`plate.split_${effSplit}`),
      bx: store.config.printer.bed_x_mm,
      by: store.config.printer.bed_y_mm,
      mass: rep.totalMassG.toFixed(0),
    });
  };

  // ==================== DOCUMENTATION SCREEN ====================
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
      {
        icon: 'shield-check',
        title: tr('docs.sec_horology'),
        demo: `${renderIconSvg('sparkles', 26)} ${renderIconSvg('ruler', 26)} ${renderIconSvg('share', 26)}`,
        items: [tr('docs.c5_1'), tr('docs.c5_2'), tr('docs.c5_3'), tr('docs.c5_4')],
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

  // ==================== TOP MENUBAR ====================
  const buildMenus = () => {
    menubar.innerHTML = '';
    const addMenu = (titleKey: string, items: Array<{ label: string; icon: string; onClick: () => void }>) => {
      const wrap = document.createElement('div');
      wrap.className = 'menu-item';
      const trig = document.createElement('button');
      trig.type = 'button';
      trig.className = 'menu-trigger';
      trig.textContent = tr(titleKey).replace('&', '');
      const drop = document.createElement('div');
      drop.className = 'menu-dropdown';
      items.forEach((it) => {
        const act = document.createElement('button');
        act.type = 'button';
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
      { label: tr('menu.share_link'), icon: 'share', onClick: () => void shareProjectLink() },
      { label: tr('menu.export_png'), icon: 'camera', onClick: () => btnSnapshot.click() },
      { label: tr('menu.export_coupon'), icon: 'ruler', onClick: () => void doExportCoupon() },
      { label: tr('menu.export_stl'), icon: 'box', onClick: () => void doExportStl() },
      { label: tr('menu.export_3mf'), icon: 'file-export', onClick: () => void doExport3mf() },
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
        onClick: () => {
          store.config.language = l.code;
          setLanguage(l.code);
          store.emitConfigChanged();
        },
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
          store.emitConfigChanged();
        },
      }))
    );
    const openAboutModal = () => {
      const backdrop = document.createElement('div');
      backdrop.className = 'changelog-backdrop';
      const modal = document.createElement('div');
      modal.className = 'changelog-modal';
      modal.style.width = 'min(420px, 100%)';
      const header = document.createElement('div');
      header.className = 'changelog-header';
      const title = document.createElement('span');
      title.textContent = `${tr('menu.about').replace('&', '')} — v${pkg.version}`;
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn';
      closeBtn.textContent = tr('changelog.close');
      const close = () => backdrop.remove();
      closeBtn.addEventListener('click', close);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
      header.append(title, closeBtn);
      const body = document.createElement('div');
      body.className = 'changelog-body';
      body.style.whiteSpace = 'pre-line';
      body.style.lineHeight = '1.6';
      body.textContent = tr('menu.about_text');
      modal.append(header, body);
      backdrop.appendChild(modal);
      document.body.appendChild(backdrop);
    };

    addMenu('menu.help', [
      { label: tr('changelog.title'), icon: 'sparkles', onClick: openChangelog },
      { label: tr('menu.about'), icon: 'book', onClick: openAboutModal },
    ]);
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
    langSel.value = getLanguage();
    screens.forEach((s) => {
      const span = navButtons.get(s.id)?.querySelector('span');
      if (span) span.textContent = tr(s.key);
    });
    camBtns.forEach((c) => (c.btn.textContent = tr(c.key)));
    pCamBtns.forEach((c) => (c.btn.textContent = tr(c.key)));
    explodeCtrl.retranslate();
    pExplodeCtrl.retranslate();
    timeLbl.textContent = tr('editor.time_sim');
    btnPlayTime.title = tr('editor.time_play');
    btnNowTime.title = tr('editor.time_now');
    btnGrid.title = tr('editor.show_grid');
    btnKeepOpaque.title = tr('editor.keep_opaque');
    btnSnap.title = tr('editor.snap_toggle');
    btnGuides.title = tr('editor.cad_guides');
    btnSnapshot.title = tr('editor.snapshot_png');
    Array.from(wallSel.options).forEach((o, i) => {
      if (wallModes[i]) o.textContent = tr(wallModes[i].key);
    });

    tabDefs.forEach((t) => {
      const b = tabBtns.get(t.id);
      if (b) b.textContent = tr(t.key);
    });

    numbersTab.retranslate();
    plateTab.retranslate();
    handsTab.retranslate();
    decorTab.retranslate();
    analysisTab.retranslate();

    btnUndo.setTooltip(tr('nav.undo_tip'));
    btnRedo.setTooltip(tr('nav.redo_tip'));

    homeTitle.textContent = tr('home.title');
    btnNew.textContent = tr('home.new_project');
    btnOpenJson.textContent = tr('home.open_json');
    btnSaveLib.textContent = tr('home.save_to_library');
    btnShareHome.innerHTML = `${renderIconSvg('share', 15)}<span>${tr('home.share_link')}</span>`;
    btnSaveJson.textContent = tr('home.save_json');
    myClocksHeading.textContent = tr('home.my_clocks');
    presetsHeading.textContent = tr('home.presets_title');
    searchInput.placeholder = tr('home.search_placeholder');

    pBedTitle.textContent = tr('printer.grp_bed');
    pExportOptsTitle.textContent = tr('printer.grp_export_opts');
    pColTitle.textContent = tr('printer.grp_colors');
    pPrevTitle.textContent = tr('printer.grp_preview');
    pColName.placeholder = tr('settings.color_name_placeholder');
    pColAddBtn.textContent = tr('printer.add_color');
    pColResetBtn.textContent = tr('printer.reset_colors');
    pBedX.retranslate();
    pBedY.retranslate();
    pClearance.retranslate();
    pGapSlider.retranslate();
    pExportModeRow.retranslate();
    pFaceDownChk.retranslate();
    pFaceDownTargetsTitle.textContent = tr('printer.face_down_targets');
    fdTargetControls.forEach(({ key, span }) => {
      span.textContent = tr(`printer.fd_${key}`);
    });
    syncFaceDownTargets();
    renderFilamentChips();

    btnCouponBar.innerHTML = `${renderIconSvg('ruler', 15)}<span>${tr('analysis.btn_coupon')}</span>`;
    btnStl.textContent = tr('export.btn_stl');
    btn3mf.textContent = tr('export.btn_3mf');

    renderPrinterPreview();
    renderDocs();
    renderPresets();
    void renderUserClocks();
    buildMenus();
  };

  onLanguageChange(retranslateAll);
  onThemeChange(() => {
    themeSel.value = getThemeKey();
  });
  store.onConfigChange(() => {
    pBedSel.value = store.config.printer.name;
    bedSel.value = store.config.printer.name;
    pBedX.sync();
    pBedY.sync();
    pClearance.sync();
    pGapSlider.sync();
    pExportModeRow.sync();
    pFaceDownChk.sync();
    syncFaceDownTargets();
    renderFilamentChips();
    numbersTab.sync();
    plateTab.sync();
    handsTab.sync();
    decorTab.sync();
    analysisTab.sync();
  });

  retranslateAll();
  store.requestRebuild(true);
}
