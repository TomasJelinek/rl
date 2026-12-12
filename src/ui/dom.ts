/** Small helpers for building the HTML overlays. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function button(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', '', label);
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

/** Sets a node's text, touching the page only when it changed. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** A colour number as CSS: 0x3f6f9f becomes "#3f6f9f". */
export function css(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
