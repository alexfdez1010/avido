const watched = new Map<Element, { scale: number; width: number }>();
/** Inline value that React wrote and the one that replaced it, to be able to undo it. */
const replaced = new WeakMap<HTMLElement, Map<string, { original: string; applied: string }>>();
let observer: ResizeObserver | null = null;

function restore(node: HTMLElement, property: string) {
  const value = replaced.get(node)?.get(property);
  // React may have written a newer value in the meantime. That one stays.
  if (value && node.style.getPropertyValue(property) === value.applied) node.style.setProperty(property, value.original);
  replaced.get(node)?.delete(property);
}

function replace(node: HTMLElement, property: string, next: string) {
  const original = node.style.getPropertyValue(property);
  node.style.setProperty(property, next, 'important');
  if (!replaced.has(node)) replaced.set(node, new Map());
  replaced.get(node)!.set(property, { original, applied: node.style.getPropertyValue(property) });
}

/** Shrinks a single line down to `minScale` so it fits, and unclips text that is shown whole. */
export function fitText(node: HTMLElement, minScale: number) {
  const parts = minScale < 1 ? [node, ...node.querySelectorAll<HTMLElement>('*')] : [];
  for (const part of parts) restore(part, 'font-size');
  restore(node, 'overflow');
  if (!node.clientWidth) return;
  if (minScale < 1 && node.scrollWidth > node.clientWidth) {
    const scale = Math.max(minScale, (node.clientWidth - 1) / node.scrollWidth);
    const sizes = parts.map((part) => parseFloat(getComputedStyle(part).fontSize));
    parts.forEach((part, i) => replace(part, 'font-size', `${sizes[i] * scale}px`));
  }
  // Glyphs may be taller than their line. A hidden second line is much taller than that.
  const line = parseFloat(getComputedStyle(node).lineHeight) || 16;
  if (node.scrollWidth <= node.clientWidth && node.scrollHeight < node.clientHeight + line * 0.6) replace(node, 'overflow', 'visible');
}

/** Fits again when the width changes or a font arrives. */
export function watchText(node: HTMLElement, scale: number): () => void {
  observer ??= new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      const item = watched.get(target);
      if (!item || Math.abs(item.width - contentRect.width) < 0.5) continue;
      item.width = contentRect.width;
      fitText(target as HTMLElement, item.scale);
    }
  });
  watched.set(node, { scale, width: node.clientWidth });
  observer.observe(node);
  return () => {
    watched.delete(node);
    observer?.unobserve(node);
  };
}

if (typeof document !== 'undefined') {
  document.fonts?.addEventListener('loadingdone', () => watched.forEach((item, node) => fitText(node as HTMLElement, item.scale)));
}
