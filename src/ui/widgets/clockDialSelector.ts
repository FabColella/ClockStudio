import { tr } from '../../i18n/translator';

export interface ClockDialHandle {
  el: HTMLElement;
  sync: () => void;
}

export function makeClockDialSelector(
  getSelectedSet: () => Set<number>,
  isVisible: (h: number) => boolean,
  onSelect: (h: number, multi: boolean) => void,
  mode: 'numbers' | 'ticks' = 'numbers',
  onStatusTip?: (msg: string) => void
): ClockDialHandle {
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
    const delta = ((((targetMod360 - prev) % 360) + 540) % 360) - 180;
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
    b.type = 'button';
    if (mode === 'ticks') {
      b.className = 'clock-dial-tick' + (h % 3 === 0 ? ' is-cardinal' : '');
      b.title = `#${h}`;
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

  if (onStatusTip) {
    dial.addEventListener('mouseenter', () => onStatusTip(tr('tips.editor.dial_selector')));
    dial.addEventListener('mouseleave', () => onStatusTip(tr('editor.ready')));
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
      hint.textContent = tr('editor.dial_none');
    } else if (selSet.size === 1) {
      hint.textContent = tr('editor.dial_single', { h: ordered[0] });
    } else {
      const list = ordered
        .slice()
        .sort((a, b) => a - b)
        .join(', ');
      hint.textContent = tr('editor.dial_multi', { count: selSet.size, list });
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
