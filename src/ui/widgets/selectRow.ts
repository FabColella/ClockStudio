import { tr } from '../../i18n/translator';

export interface SelectOptionDef<T extends string> {
  value: T;
  labelKey: string;
}

export interface SelectRowHandle<T extends string> {
  el: HTMLDivElement;
  select: HTMLSelectElement;
  sync: () => void;
  retranslate: () => void;
}

export function makeSelectRow<T extends string>(
  labelKey: string,
  options: Array<SelectOptionDef<T>>,
  getVal: () => T,
  setVal: (v: T) => void,
  isMixed?: () => boolean,
  onStatusTip?: (msg: string) => void,
  tipOverrideKey?: string
): SelectRowHandle<T> {
  const row = document.createElement('div');
  row.className = 'row';
  const lbl = document.createElement('label');
  const sel = document.createElement('select');

  options.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.value;
    sel.appendChild(opt);
  });

  // Block accidental scrollwheel changes and forward scroll to container
  sel.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      sel.blur();
      const scroller = row.closest('.tab-body, .inspector-scroll, .inspector, .screen') as HTMLElement | null;
      if (scroller) scroller.scrollTop += ev.deltaY;
    },
    { passive: false }
  );

  sel.addEventListener('change', () => {
    if (!sel.value) return;
    setVal(sel.value as T);
  });

  const retranslate = () => {
    lbl.textContent = tr(labelKey);
    Array.from(sel.options).forEach((optEl, idx) => {
      if (options[idx]) optEl.textContent = tr(options[idx].labelKey);
    });
  };

  const sync = () => {
    const mixed = isMixed ? isMixed() : false;
    sel.value = mixed ? '' : getVal();
  };

  row.addEventListener('mouseenter', () => {
    if (!onStatusTip) return;
    const tk = tipOverrideKey ?? `tips.${labelKey}`;
    const tip = tr(tk);
    onStatusTip(tip !== tk ? tip : tr(labelKey));
  });
  row.addEventListener('mouseleave', () => {
    if (onStatusTip) onStatusTip(tr('editor.ready'));
  });

  row.append(lbl, sel);
  retranslate();
  sync();
  return { el: row, select: sel, sync, retranslate };
}

export interface CheckRowHandle {
  el: HTMLLabelElement;
  checkbox: HTMLInputElement;
  sync: () => void;
  retranslate: () => void;
}

export function makeCheckRow(
  labelKey: string,
  getVal: () => boolean,
  setVal: (v: boolean) => void,
  isMixed?: () => boolean,
  onStatusTip?: (msg: string) => void,
  tipOverrideKey?: string
): CheckRowHandle {
  const row = document.createElement('label');
  row.className = 'row-check';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  const sp = document.createElement('span');

  cb.addEventListener('change', () => {
    cb.indeterminate = false;
    setVal(cb.checked);
  });

  const retranslate = () => {
    sp.textContent = tr(labelKey);
  };

  const sync = () => {
    const mixed = isMixed ? isMixed() : false;
    cb.indeterminate = mixed;
    cb.checked = getVal();
  };

  row.addEventListener('mouseenter', () => {
    if (!onStatusTip) return;
    const tk = tipOverrideKey ?? `tips.${labelKey}`;
    const tip = tr(tk);
    onStatusTip(tip !== tk ? tip : tr(labelKey));
  });
  row.addEventListener('mouseleave', () => {
    if (onStatusTip) onStatusTip(tr('editor.ready'));
  });

  row.append(cb, sp);
  retranslate();
  sync();
  return { el: row, checkbox: cb, sync, retranslate };
}
