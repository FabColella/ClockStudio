import { analyzeClockPrintability } from '../../geometry/analysisEngine';
import { exportCalibrationCoupon3mfBlob } from '../../geometry/exporter';
import { tr } from '../../i18n/translator';
import { AppStore } from '../../state/store';
import { renderIconSvg } from '../icons';
import { makeCheckRow, makeSelectRow } from '../widgets/selectRow';
import { makeSliderSpin } from '../widgets/sliderSpin';

export interface AnalysisTabHandle {
  sync: () => void;
  retranslate: () => void;
}

export function mountAnalysisTab(
  analysisPane: HTMLElement,
  store: AppStore,
  setStatusTip: (msg: string) => void,
  onThinToggle: () => void,
  downloadBlob: (blob: Blob, filename: string) => void
): AnalysisTabHandle {
  // Card 1: Live Printability & Engineering Report
  const statusCard = document.createElement('div');
  statusCard.className = 'card';
  const statusTitle = document.createElement('div');
  statusTitle.className = 'card-title';
  const overallBadge = document.createElement('div');
  overallBadge.style.fontWeight = '700';
  overallBadge.style.marginBottom = '8px';
  const metricsRow = document.createElement('div');
  metricsRow.className = 'analysis-metrics-grid';
  const issuesList = document.createElement('div');
  issuesList.style.display = 'flex';
  issuesList.style.flexDirection = 'column';
  issuesList.style.gap = '6px';
  issuesList.style.marginTop = '8px';

  const btnFixBridges = document.createElement('button');
  btnFixBridges.type = 'button';
  btnFixBridges.className = 'btn';
  btnFixBridges.style.width = '100%';
  btnFixBridges.style.justifyContent = 'center';
  btnFixBridges.style.marginTop = '6px';
  btnFixBridges.style.display = 'none';
  btnFixBridges.addEventListener('click', () => {
    store.pushUndo();
    for (let h = 1; h <= 12; h++) {
      if (store.config.numbers[h].plate_cut_mode === 'through') {
        store.config.numbers[h].stencil_bridges = true;
      }
    }
    store.emitConfigChanged();
    store.requestRebuild(true);
  });

  statusCard.append(statusTitle, overallBadge, metricsRow, issuesList, btnFixBridges);
  analysisPane.appendChild(statusCard);

  // Card 2: Thin-Wall 3D Overlay & Nozzle Width Settings
  const thinCard = document.createElement('div');
  thinCard.className = 'card';
  const thinTitle = document.createElement('div');
  thinTitle.className = 'card-title';

  const thinChk = makeCheckRow(
    'editor.thin_toggle',
    () => store.config.thin_wall.enabled,
    (v) => {
      store.config.thin_wall.enabled = v;
      store.emitConfigChanged();
      onThinToggle();
      sync();
    },
    undefined,
    setStatusTip
  );

  const thinSlider = makeSliderSpin(
    'editor.thin_threshold',
    0.8,
    4.0,
    0.1,
    () => store.config.thin_wall.threshold_mm,
    (v) => {
      store.config.thin_wall.threshold_mm = v;
      store.emitConfigChanged();
      onThinToggle();
      sync();
    },
    undefined,
    undefined,
    undefined,
    'mm',
    setStatusTip
  );

  const nozzleRow = makeSelectRow<'0.2' | '0.4' | '0.6' | '0.8'>(
    'analysis.nozzle_diam',
    [
      { value: '0.2', labelKey: 'analysis.noz_02' },
      { value: '0.4', labelKey: 'analysis.noz_04' },
      { value: '0.6', labelKey: 'analysis.noz_06' },
      { value: '0.8', labelKey: 'analysis.noz_08' },
    ],
    () => String(store.config.printer.nozzle_diam_mm || 0.4) as '0.2' | '0.4' | '0.6' | '0.8',
    (val) => {
      store.config.printer.nozzle_diam_mm = Number(val);
      store.emitConfigChanged();
      sync();
    },
    undefined,
    setStatusTip
  );

  thinCard.append(thinTitle, thinChk.el, thinSlider.el, nozzleRow.el);
  analysisPane.appendChild(thinCard);

  // Card 3: Bill of Materials (Filament Mass & Volume by Color)
  const bomCard = document.createElement('div');
  bomCard.className = 'card';
  const bomTitle = document.createElement('div');
  bomTitle.className = 'card-title';
  const bomBody = document.createElement('div');
  bomBody.style.display = 'flex';
  bomBody.style.flexDirection = 'column';
  bomBody.style.gap = '6px';
  bomCard.append(bomTitle, bomBody);
  analysisPane.appendChild(bomCard);

  // Card 4: 12-Minute Fit & Tolerance Calibration Coupon
  const couponCard = document.createElement('div');
  couponCard.className = 'card';
  const couponTitle = document.createElement('div');
  couponTitle.className = 'card-title';
  const couponDesc = document.createElement('div');
  couponDesc.style.fontSize = '12px';
  couponDesc.style.color = 'var(--text-secondary)';
  couponDesc.style.lineHeight = '1.45';
  couponDesc.style.marginBottom = '8px';
  const btnCoupon = document.createElement('button');
  btnCoupon.type = 'button';
  btnCoupon.className = 'btn btn-primary';
  btnCoupon.style.width = '100%';
  btnCoupon.style.justifyContent = 'center';
  btnCoupon.addEventListener('mouseenter', () => setStatusTip(tr('tips.analysis.export_coupon')));
  btnCoupon.addEventListener('mouseleave', () => setStatusTip(tr('editor.ready')));
  btnCoupon.addEventListener('click', async () => {
    const blob = await exportCalibrationCoupon3mfBlob(store.config);
    downloadBlob(blob, 'ClockStudio_Fit_Calibration_Coupon.3mf');
  });
  couponCard.append(couponTitle, couponDesc, btnCoupon);
  analysisPane.appendChild(couponCard);

  const sync = () => {
    thinChk.sync();
    thinSlider.sync();
    nozzleRow.sync();

    const rep = analyzeClockPrintability(store.config, store.lastGeometry);
    overallBadge.textContent =
      rep.overallStatus === 'ok'
        ? tr('analysis.overall_ok')
        : rep.overallStatus === 'warn'
          ? tr('analysis.overall_warn')
          : tr('analysis.overall_error');
    overallBadge.style.color =
      rep.overallStatus === 'ok'
        ? '#16a34a'
        : rep.overallStatus === 'warn'
          ? '#d97706'
          : '#dc2626';

    metricsRow.innerHTML = `
      <div class="analysis-metric-tile">
        <span class="analysis-metric-lbl">${tr('analysis.min_wall')}</span>
        <b class="analysis-metric-val">${rep.minWallMm.toFixed(2)} mm</b>
      </div>
      <div class="analysis-metric-tile">
        <span class="analysis-metric-lbl">${tr('analysis.hand_clearance')}</span>
        <b class="analysis-metric-val">${rep.handSweepClearanceMm >= 90 ? '∞' : rep.handSweepClearanceMm.toFixed(1) + ' mm'}</b>
      </div>
      <div class="analysis-metric-tile">
        <span class="analysis-metric-lbl">${tr('analysis.est_filament')}</span>
        <b class="analysis-metric-val">~${rep.totalMassG.toFixed(0)} g</b>
      </div>
    `;

    issuesList.innerHTML = '';
    let hasFloatingIslands = false;
    rep.issues.forEach((iss) => {
      if (iss.code === 'floating_islands') hasFloatingIslands = true;
      const row = document.createElement('div');
      row.className = `analysis-issue-row is-${iss.severity}`;
      const icon = iss.severity === 'ok' ? '✓' : iss.severity === 'warn' ? '⚠' : '✕';
      row.textContent = `${icon} ${tr(iss.messageKey, iss.params)}`;
      issuesList.appendChild(row);
    });
    btnFixBridges.style.display = hasFloatingIslands ? 'inline-flex' : 'none';

    bomBody.innerHTML = '';
    rep.bomByColor.forEach((b) => {
      const chip = document.createElement('div');
      chip.className = 'filament-chip';
      const dot = document.createElement('span');
      dot.className = 'color-dot';
      dot.style.backgroundColor = b.colorHex;
      const name = document.createElement('span');
      name.textContent = `${b.colorName} (${b.partCount})`;
      const sp = document.createElement('span');
      sp.className = 'spacer';
      const stats = document.createElement('b');
      stats.style.fontFamily = 'ui-monospace, monospace';
      stats.textContent = `${b.massG.toFixed(1)} g • ${b.volumeCm3.toFixed(1)} cm³`;
      chip.append(dot, name, sp, stats);
      bomBody.appendChild(chip);
    });
  };

  const retranslate = () => {
    statusTitle.textContent = tr('analysis.grp_status');
    thinTitle.textContent = tr('editor.grp_thin_wall');
    bomTitle.textContent = tr('analysis.grp_bom');
    couponTitle.textContent = tr('analysis.grp_coupon');
    couponDesc.textContent = tr('analysis.coupon_desc');
    btnCoupon.innerHTML = `${renderIconSvg('ruler', 15)}<span>${tr('analysis.btn_coupon')}</span>`;
    btnFixBridges.textContent = tr('analysis.btn_fix_bridges');
    thinChk.retranslate();
    thinSlider.retranslate();
    nozzleRow.retranslate();
    sync();
  };

  retranslate();
  return { sync, retranslate };
}
