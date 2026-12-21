import { compileMathExpr } from '../../geometry/handsEngine';

export interface FormulaComboboxOption<T extends string> {
  value: T;
  labelKey: string;
}

export interface FormulaComboboxOptions<T extends string> {
  labelKey: string;
  tipKey?: string;
  hintKey?: string;
  toggleTipKey?: string;
  options: FormulaComboboxOption<T>[];
  presetControls?: Partial<Record<T, HTMLElement[]>>;
  getContextKey?: () => string;
  getPreset: () => T;
  onPresetChange: (val: T) => void;
  isFormulaMode: () => boolean;
  onToggleFormula: (enabled: boolean) => void;
  getFormula: () => string;
  onFormulaChange: (val: string) => void;
  presetToFormula: () => string;
  onStatusTip?: (msg: string) => void;
  tr: (key: string) => string;
}

export interface FormulaComboboxHandle {
  el: HTMLElement;
  sync: () => void;
}

export function makeFormulaCombobox<T extends string>(
  opts: FormulaComboboxOptions<T>
): FormulaComboboxHandle {
  const el = document.createElement('div');
  el.className = 'formula-combobox';

  const row = document.createElement('div');
  row.className = 'row';

  const label = document.createElement('label');
  const select = document.createElement('select');
  opts.options.forEach((o) => {
    const optEl = document.createElement('option');
    optEl.value = o.value;
    select.appendChild(optEl);
  });
  select.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'formula-input';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'formula-toggle-btn';
  btn.textContent = 'f(x)';

  row.append(label, select, input, btn);

  const meta = document.createElement('div');
  meta.className = 'formula-meta formula-collapse';
  const metaInner = document.createElement('div');
  metaInner.className = 'formula-collapse-inner';

  const hint = document.createElement('div');
  hint.style.fontSize = '11px';
  hint.style.opacity = '0.75';

  const err = document.createElement('div');
  err.style.fontSize = '11px';
  err.style.color = '#dc2626';

  if (opts.hintKey) metaInner.appendChild(hint);
  metaInner.appendChild(err);
  meta.appendChild(metaInner);

  const presetOptionsWrap = document.createElement('div');
  presetOptionsWrap.className = 'formula-preset-options formula-collapse';
  const presetOptionsInner = document.createElement('div');
  presetOptionsInner.className = 'formula-collapse-inner';
  presetOptionsWrap.appendChild(presetOptionsInner);

  const uniqueControls: HTMLElement[] = [];
  if (opts.presetControls) {
    for (const list of Object.values(opts.presetControls) as Array<HTMLElement[] | undefined>) {
      if (!list) continue;
      for (const ctrl of list) {
        if (!uniqueControls.includes(ctrl)) {
          uniqueControls.push(ctrl);
          presetOptionsInner.appendChild(ctrl);
        }
      }
    }
  }

  el.append(row, meta);
  if (uniqueControls.length > 0) {
    el.appendChild(presetOptionsWrap);
  }

  const dirtyMap = new Map<string, boolean>();
  const ctxKey = () => (opts.getContextKey ? opts.getContextKey() : 'default');

  const validate = (val: string, formulaOn: boolean) => {
    if (!formulaOn) {
      err.textContent = '';
      return;
    }
    const res = compileMathExpr(val);
    err.textContent = res.error ? res.error : '';
  };

  if (opts.tipKey && opts.onStatusTip) {
    row.addEventListener('mouseenter', () => opts.onStatusTip!(opts.tr(opts.tipKey!)));
    row.addEventListener('mouseleave', () => opts.onStatusTip!(opts.tr('editor.ready')));
  }

  select.addEventListener('change', () => {
    dirtyMap.set(ctxKey(), false);
    opts.onPresetChange(select.value as T);
    sync();
  });

  input.addEventListener('input', () => {
    dirtyMap.set(ctxKey(), input.value.trim().length > 0);
    const res = compileMathExpr(input.value);
    err.textContent = res.error ? res.error : '';
    meta.classList.toggle('is-collapsed', !opts.hintKey && !err.textContent);
    if (!res.error) {
      opts.onFormulaChange(input.value);
    }
  });

  btn.addEventListener('click', () => {
    const next = !opts.isFormulaMode();
    if (next && !dirtyMap.get(ctxKey())) {
      opts.onFormulaChange(opts.presetToFormula());
    }
    opts.onToggleFormula(next);
    sync();
  });

  const sync = () => {
    label.textContent = opts.tr(opts.labelKey);
    if (opts.toggleTipKey) btn.title = opts.tr(opts.toggleTipKey);
    if (opts.hintKey) hint.textContent = opts.tr(opts.hintKey);

    Array.from(select.options).forEach((optEl, i) => {
      if (opts.options[i]) optEl.textContent = opts.tr(opts.options[i].labelKey);
    });

    const preset = opts.getPreset();
    const formulaOn = opts.isFormulaMode();
    const formulaVal = opts.getFormula();

    select.value = preset;
    select.style.display = formulaOn ? 'none' : '';
    input.value = formulaVal;
    input.style.display = formulaOn ? '' : 'none';
    btn.classList.toggle('active', formulaOn);
    validate(formulaVal, formulaOn);
    meta.classList.toggle('is-collapsed', !formulaOn || (!opts.hintKey && !err.textContent));

    if (uniqueControls.length > 0) {
      const activeSet = new Set<HTMLElement>(!formulaOn && opts.presetControls ? opts.presetControls[preset] ?? [] : []);
      presetOptionsWrap.classList.toggle('is-collapsed', formulaOn || activeSet.size === 0);
      if (!formulaOn && activeSet.size > 0) {
        for (const ctrl of uniqueControls) {
          ctrl.style.display = activeSet.has(ctrl) ? '' : 'none';
        }
      }
    }
  };

  return { el, sync };
}
