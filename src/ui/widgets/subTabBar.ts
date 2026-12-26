import { tr } from '../../i18n/translator';

export interface SubTabItem<T extends string> {
  id: T;
  labelKey: string;
  tipKey?: string;
  checkable?: boolean;
  checked?: boolean;
  onToggle?: (checked: boolean) => void;
}

export interface SubTabBarHandle<T extends string> {
  el: HTMLDivElement;
  buttons: Map<T, HTMLButtonElement>;
  checkboxes: Map<T, HTMLInputElement>;
  labels: Map<T, HTMLSpanElement>;
  setActive: (id: T) => void;
  retranslate: () => void;
}

export function makeCheckableSubTabBar<T extends string>(
  items: Array<SubTabItem<T>>,
  activeId: T,
  onSelect: (id: T) => void,
  onStatusTip?: (msg: string) => void
): SubTabBarHandle<T> {
  const el = document.createElement('div');
  el.className = 'sub-tab-bar';
  const buttons = new Map<T, HTMLButtonElement>();
  const checkboxes = new Map<T, HTMLInputElement>();
  const labels = new Map<T, HTMLSpanElement>();

  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sub-tab-btn' + (item.id === activeId ? ' active' : '');
    const sp = document.createElement('span');
    sp.textContent = tr(item.labelKey);

    if (item.checkable !== false) {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(item.checked);
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      if (item.onToggle) {
        cb.addEventListener('change', () => item.onToggle!(cb.checked));
      }
      btn.append(cb, sp);
      checkboxes.set(item.id, cb);
    } else {
      btn.append(sp);
    }

    btn.addEventListener('click', () => onSelect(item.id));
    if (onStatusTip && item.tipKey) {
      btn.addEventListener('mouseenter', () => onStatusTip(tr(item.tipKey!)));
      btn.addEventListener('mouseleave', () => onStatusTip(tr('editor.ready')));
    }
    buttons.set(item.id, btn);
    labels.set(item.id, sp);
    el.appendChild(btn);
  });

  const setActive = (id: T) => {
    buttons.forEach((b, k) => b.classList.toggle('active', k === id));
  };

  const retranslate = () => {
    items.forEach((item) => {
      const sp = labels.get(item.id);
      if (sp) sp.textContent = tr(item.labelKey);
    });
  };

  return { el, buttons, checkboxes, labels, setActive, retranslate };
}

export function makeSplitter(onDrag: (dx: number) => void): HTMLDivElement {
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
}
