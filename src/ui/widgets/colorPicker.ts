import { tr } from '../../i18n/translator';

export interface ColorPickerHandle {
  el: HTMLElement;
  sync: () => void;
}

let docClickBound = false;
function ensureGlobalClose(): void {
  if (docClickBound || typeof document === 'undefined') return;
  docClickBound = true;
  document.addEventListener('click', () => {
    document.querySelectorAll('.color-picker-wrap.open').forEach((el) => el.classList.remove('open'));
  });
}

export function makeModernColorPicker(
  getColor: () => string,
  getPalette: () => Array<{ name: string; hex: string }>,
  onChange: (hex: string) => void,
  isMixed?: () => boolean,
  allowCustom = false,
  tipKey?: string,
  onStatusTip?: (msg: string) => void
): ColorPickerHandle {
  ensureGlobalClose();
  const wrap = document.createElement('div');
  wrap.className = 'color-picker-wrap';

  const pill = document.createElement('button');
  pill.type = 'button';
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
    const palette = getPalette();
    const match = palette.find((c) => c.hex.toUpperCase() === cur);
    dot.classList.toggle('mixed-dot', mixed);
    dot.style.backgroundColor = mixed ? '' : cur;
    hexLbl.textContent = mixed ? tr('editor.mixed') : match ? match.name : cur;
    pill.title = mixed ? tr('editor.mixed') : `${match ? match.name + ' ' : ''}(${cur})`;
    hexInp.value = mixed ? '' : cur;
    hexInp.placeholder = mixed ? tr('editor.mixed') : '';
    nativeInp.value = /^#[0-9A-F]{6}$/i.test(cur) ? cur : '#FFFFFF';
    grid.innerHTML = '';
    palette.forEach((c) => {
      const sb = document.createElement('button');
      sb.type = 'button';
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

  if (tipKey && onStatusTip) {
    wrap.addEventListener('mouseenter', () => {
      const tip = tr(tipKey);
      onStatusTip(tip !== tipKey ? tip : '');
    });
    wrap.addEventListener('mouseleave', () => onStatusTip(tr('editor.ready')));
  }

  pop.addEventListener('click', (e) => e.stopPropagation());
  hexInp.addEventListener('change', () => {
    if (/^#[0-9A-F]{6}$/i.test(hexInp.value.trim())) {
      applyColor(hexInp.value.trim());
    }
  });
  nativeInp.addEventListener('input', () => applyColor(nativeInp.value));

  sync();
  return { el: wrap, sync };
}
