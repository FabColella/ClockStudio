import { tr } from '../../i18n/translator';

export interface SliderSpinHandle {
  el: HTMLElement;
  sync: () => void;
  retranslate: () => void;
}

export function makeSliderSpin(
  labelKey: string,
  min: number,
  max: number,
  step: number,
  getVal: () => number,
  setVal: (v: number) => void,
  isMixed?: () => boolean,
  onRelease?: (beforeSnap: string) => void,
  captureSnap?: () => string,
  unit = '',
  onStatusTip?: (msg: string) => void
): SliderSpinHandle {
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

  // Prevent accidental value changes while scrolling the panel
  const blockWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).blur();
    const scroller = row.closest('.tab-body, .inspector-scroll, .inspector, .screen') as HTMLElement | null;
    if (scroller) scroller.scrollTop += ev.deltaY;
  };
  range.addEventListener('wheel', blockWheel, { passive: false });
  num.addEventListener('wheel', blockWheel, { passive: false });

  const sync = () => {
    const mixed = isMixed ? isMixed() : false;
    row.classList.toggle('is-mixed', mixed);
    const v = getVal();
    range.value = String(Math.max(min, Math.min(max, v)));
    if (mixed) {
      num.value = '';
      num.placeholder = tr('editor.mixed');
    } else {
      num.placeholder = '';
      num.value = String(Number(v.toFixed(4)));
    }
  };

  const retranslate = () => {
    lbl.textContent = tr(labelKey);
    if (isMixed && isMixed()) {
      num.placeholder = tr('editor.mixed');
    }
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
    if (!onStatusTip) return;
    const tipKey = `tips.${labelKey}`;
    const tip = tr(tipKey);
    onStatusTip(tip !== tipKey ? tip : tr(labelKey));
  });
  row.addEventListener('mouseleave', () => {
    if (onStatusTip) onStatusTip(tr('editor.ready'));
  });

  row.append(lbl, range, num, unitEl);
  retranslate();
  sync();
  return { el: row, sync, retranslate };
}
