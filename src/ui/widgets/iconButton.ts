import { renderIconSvg } from '../icons';

export interface IconButtonOptions {
  icon: string;
  tooltip: string;
  label?: string;
  size?: number;
  className?: string;
  onClick: () => void;
  onHoverStatus?: (msg: string) => void;
}

export class IconButton {
  readonly el: HTMLButtonElement;
  private tooltipText: string;

  constructor(opts: IconButtonOptions) {
    this.tooltipText = opts.tooltip;
    this.el = document.createElement('button');
    this.el.className = opts.className ?? 'btn icon-btn';
    this.el.title = this.tooltipText;

    const size = opts.size ?? 17;
    const labelHtml = opts.label ? `<span>${opts.label}</span>` : '';
    this.el.innerHTML = `${renderIconSvg(opts.icon, size)}${labelHtml}`;

    this.el.addEventListener('click', opts.onClick);
    if (opts.onHoverStatus) {
      this.el.addEventListener('mouseenter', () => opts.onHoverStatus!(this.tooltipText));
      this.el.addEventListener('mouseleave', () => opts.onHoverStatus!('Ready'));
    }
  }

  setTooltip(text: string): void {
    this.tooltipText = text;
    this.el.title = text;
  }
}
