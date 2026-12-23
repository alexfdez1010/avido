import { File } from 'expo-file-system';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { View } from 'react-native';

import { tx } from '@/i18n';
import type { Book } from '@/lib/types';
import { useDesktop } from '@/platform/desktop';
import type { ReaderTheme } from '@/theme/palette';

import { openPdf } from './pdf-engine.web';

const SPACING = 8;
const MAX_PAGE_WIDTH = 960;
const MAX_ZOOM = 4;
/** iOS refuses larger canvases. */
const MAX_PIXELS = 16_000_000;
/** Pages drawn before and after the visible ones. The rest free their canvas. */
const AHEAD = 1;

type Slot = { box: HTMLDivElement; ratio: number; canvas?: HTMLCanvasElement; task?: RenderTask; width?: number };

/** Scrolling PDF pages in plain DOM: React only mounts it and passes the page to show. */
class PdfPages {
  private slots: Slot[] = [];
  private column = document.createElement('div');
  private zoom = 1;
  private page = 1;
  private alive = true;
  private frame = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private resize: ResizeObserver;
  private width = 0;

  constructor(private host: HTMLDivElement, private pdf: PDFDocumentProxy, private onPage: (page: number) => void) {
    Object.assign(this.column.style, { position: 'relative', margin: '0 auto', minHeight: '100%' });
    host.replaceChildren(this.column);
    host.addEventListener('scroll', this.onScroll, { passive: true });
    this.resize = new ResizeObserver(() => {
      if (Math.abs(this.host.clientWidth - this.width) > 0.5) this.layout();
    });
  }

  async start(page: number) {
    // Later pages usually match the first. Each one is corrected when it is about to be drawn.
    const first = await this.pdf.getPage(1);
    if (!this.alive) return;
    const { width, height } = first.getViewport({ scale: 1 });
    for (let i = 0; i < this.pdf.numPages; i++) {
      const box = document.createElement('div');
      Object.assign(box.style, { position: 'relative', background: '#FFFFFF', marginBottom: `${SPACING}px`, overflow: 'hidden' });
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', `${tx('Página', 'Page')} ${i + 1}`);
      this.slots.push({ box, ratio: height / width });
    }
    this.column.append(...this.slots.map((s) => s.box));
    this.page = Math.min(Math.max(1, page), this.slots.length);
    this.layout();
    this.resize.observe(this.host);
  }

  private pageWidth() {
    return Math.min(this.host.clientWidth, MAX_PAGE_WIDTH) * this.zoom;
  }

  private layout() {
    if (!this.host.clientWidth) return;
    this.width = this.host.clientWidth;
    this.size();
    this.show(this.page);
    this.draw();
  }

  private size() {
    const width = this.pageWidth();
    this.column.style.width = `${width}px`;
    for (const slot of this.slots) slot.box.style.height = `${width * slot.ratio}px`;
  }

  private show(page: number) {
    const box = this.slots[page - 1]?.box;
    if (box) this.host.scrollTop = box.offsetTop;
  }

  goTo(page: number) {
    if (page === this.page || !this.slots.length) return;
    this.page = Math.min(Math.max(1, page), this.slots.length);
    this.show(this.page);
    this.draw();
  }

  turn(dir: 1 | -1) {
    const step = this.host.clientHeight * 0.9;
    this.host.scrollBy({ top: dir * step });
  }

  private onScroll = () => {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      const middle = this.host.scrollTop + this.host.clientHeight / 2;
      const atEnd = this.host.scrollTop + this.host.clientHeight >= this.host.scrollHeight - 2;
      const found = this.slots.findIndex((s) => s.box.offsetTop + s.box.offsetHeight + SPACING > middle);
      const page = atEnd || found < 0 ? this.slots.length : found + 1;
      if (page !== this.page) {
        this.page = page;
        this.onPage(page);
      }
      this.draw();
    });
  };

  private visible(): [number, number] {
    const top = this.host.scrollTop;
    const bottom = top + this.host.clientHeight;
    let first = this.slots.findIndex((s) => s.box.offsetTop + s.box.offsetHeight > top);
    if (first < 0) first = this.slots.length - 1;
    let last = first;
    while (last + 1 < this.slots.length && this.slots[last + 1].box.offsetTop < bottom) last++;
    return [first, last];
  }

  private draw() {
    const [first, last] = this.visible();
    this.slots.forEach((slot, i) => {
      if (i < first - AHEAD || i > last + AHEAD) this.clear(slot);
    });
    for (let i = first; i <= last; i++) void this.drawPage(i);
    for (let n = 1; n <= AHEAD; n++) {
      void this.drawPage(last + n);
      void this.drawPage(first - n);
    }
  }

  private clear(slot: Slot) {
    slot.task?.cancel();
    slot.task = undefined;
    slot.width = undefined;
    if (slot.canvas) {
      // Zero size returns the memory at once, which matters on iOS.
      slot.canvas.width = slot.canvas.height = 0;
      slot.canvas.remove();
      slot.canvas = undefined;
    }
  }

  private async drawPage(index: number) {
    const slot = this.slots[index];
    const width = this.pageWidth();
    if (!slot || slot.width === width) return;
    slot.width = width;
    slot.task?.cancel();
    try {
      const page = await this.pdf.getPage(index + 1);
      if (!this.alive || slot.width !== width) return;
      const base = page.getViewport({ scale: 1 });
      const ratio = base.height / base.width;
      if (Math.abs(ratio - slot.ratio) > 0.001) {
        const before = slot.box.offsetHeight;
        const above = slot.box.offsetTop + before <= this.host.scrollTop;
        slot.ratio = ratio;
        slot.box.style.height = `${width * ratio}px`;
        // Keep the text still when a page above it changes size.
        if (above) this.host.scrollTop += slot.box.offsetHeight - before;
      }
      let scale = (width / base.width) * window.devicePixelRatio;
      scale *= Math.min(1, Math.sqrt(MAX_PIXELS / (base.width * base.height * scale * scale)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });
      const task = page.render({ canvas, viewport });
      slot.task = task;
      await task.promise;
      if (!this.alive || slot.width !== width) return;
      if (slot.canvas) slot.canvas.width = slot.canvas.height = 0;
      // The old drawing, scaled, stays until the sharp one is complete.
      slot.box.replaceChildren(canvas);
      slot.canvas = canvas;
    } catch (error) {
      if ((error as Error)?.name === 'RenderingCancelledException' || !this.alive) return;
      if (slot.width === width) slot.width = undefined;
      console.warn('PDF page could not be drawn', error);
    }
  }

  getZoom() {
    return this.zoom;
  }

  /** Zooms around a point of the screen. */
  setZoom(next: number, x: number, y: number) {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, next));
    if (zoom === this.zoom || !this.slots.length) return;
    const rect = this.host.getBoundingClientRect();
    const px = x - rect.left;
    const py = y - rect.top;
    const box = this.column.getBoundingClientRect();
    const relX = (x - box.left) / box.width;
    const relY = (y - box.top) / box.height;
    this.zoom = zoom;
    this.size();
    this.host.scrollLeft = relX * this.column.offsetWidth - px;
    this.host.scrollTop = relY * this.column.offsetHeight - py;
    clearTimeout(this.settle);
    this.settle = setTimeout(() => this.alive && this.draw(), 160);
  }

  destroy() {
    this.alive = false;
    clearTimeout(this.settle);
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.host.removeEventListener('scroll', this.onScroll);
    this.slots.forEach((slot) => this.clear(slot));
    this.host.replaceChildren();
  }
}

export function PdfReader({
  book,
  theme,
  onPage,
  onLoad,
  onTap,
  onError,
  zoomRef,
}: {
  book: Book;
  theme: ReaderTheme;
  onPage: (page: number, total: number) => void;
  onLoad: (total: number) => void;
  onTap: () => void;
  onError: (e: string) => void;
  zoomRef?: React.RefObject<((dir: 1 | -1) => void) | null>;
}) {
  const desktop = useDesktop();
  const host = useRef<HTMLDivElement>(null);
  const pages = useRef<PdfPages | null>(null);
  const page = book.pdfPage ?? 1;
  const latest = useRef({ page, onPage, onLoad, onTap, onError });
  useLayoutEffect(() => {
    latest.current = { page, onPage, onLoad, onTap, onError };
  });

  useEffect(() => {
    let alive = true;
    let task: PDFDocumentLoadingTask | undefined;
    (async () => {
      const data = await new File(book.uri).bytes();
      if (!alive) return;
      task = await openPdf(data);
      if (!alive) return void task.destroy();
      const pdf = await task.promise;
      if (!alive || !host.current) return;
      const view = new PdfPages(host.current, pdf, (n) => latest.current.onPage(n, pdf.numPages));
      pages.current = view;
      const start = Math.min(latest.current.page, pdf.numPages);
      await view.start(start);
      if (!alive) return;
      latest.current.onLoad(pdf.numPages);
      latest.current.onPage(start, pdf.numPages);
    })().catch((error) => {
      if (!alive) return;
      latest.current.onError(
        error?.name === 'PasswordException'
          ? tx('El PDF está protegido con contraseña.', 'The PDF is password protected.')
          : tx('El archivo está dañado o no es un PDF.', 'The file is damaged or is not a PDF.')
      );
    });
    return () => {
      alive = false;
      pages.current?.destroy();
      pages.current = null;
      void task?.destroy();
    };
  }, [book.uri]);

  // Bookmarks, the scrubber and the arrows change the page from outside.
  useEffect(() => {
    pages.current?.goTo(page);
  }, [page]);

  useEffect(() => {
    if (!zoomRef) return;
    zoomRef.current = (dir) => {
      const rect = host.current?.getBoundingClientRect();
      if (rect) pages.current?.setZoom(pages.current.getZoom() * (dir > 0 ? 1.25 : 0.8), rect.left + rect.width / 2, rect.top + rect.height / 2);
    };
    return () => {
      zoomRef.current = null;
    };
  }, [zoomRef]);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let pinch: { distance: number; zoom: number } | null = null;
    let press: { x: number; y: number; at: number } | null = null;
    let lastTap: { x: number; y: number; at: number } | null = null;
    let tapTimer: ReturnType<typeof setTimeout> | undefined;
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const touchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      press = null;
      pinch = { distance: gap(e.touches), zoom: pages.current?.getZoom() ?? 1 };
    };
    const touchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const [a, b] = [e.touches[0], e.touches[1]];
      pages.current?.setZoom(pinch.zoom * (gap(e.touches) / pinch.distance), (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
    };
    const touchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      pages.current?.setZoom(pages.current.getZoom() * Math.exp(-e.deltaY / 200), e.clientX, e.clientY);
    };
    const pointerDown = (e: PointerEvent) => {
      press = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
    };
    const pointerUp = (e: PointerEvent) => {
      const start = press;
      press = null;
      if (!start || pinch || e.timeStamp - start.at > 300 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
      const { clientX: x, clientY: y } = e;
      if (lastTap && e.timeStamp - lastTap.at < 280 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
        clearTimeout(tapTimer);
        lastTap = null;
        const view = pages.current;
        view?.setZoom(view.getZoom() > 1 ? 1 : 2, x, y);
        return;
      }
      lastTap = { x, y, at: e.timeStamp };
      // A second tap zooms instead of toggling the controls.
      tapTimer = setTimeout(() => latest.current.onTap(), 280);
    };
    const pointerCancel = () => { press = null; };
    const keyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, dialog, [role="dialog"], [role="slider"], button, [role="button"]')) return;
      const dir = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key) ? (e.key === ' ' && e.shiftKey ? -1 : 1) : ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key) ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      pages.current?.turn(dir);
    };

    node.addEventListener('touchstart', touchStart, { passive: true });
    node.addEventListener('touchmove', touchMove, { passive: false });
    node.addEventListener('touchend', touchEnd);
    node.addEventListener('touchcancel', touchEnd);
    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('pointerdown', pointerDown);
    node.addEventListener('pointerup', pointerUp);
    node.addEventListener('pointercancel', pointerCancel);
    window.addEventListener('keydown', keyDown);
    return () => {
      clearTimeout(tapTimer);
      node.removeEventListener('touchstart', touchStart);
      node.removeEventListener('touchmove', touchMove);
      node.removeEventListener('touchend', touchEnd);
      node.removeEventListener('touchcancel', touchEnd);
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('pointerdown', pointerDown);
      node.removeEventListener('pointerup', pointerUp);
      node.removeEventListener('pointercancel', pointerCancel);
      window.removeEventListener('keydown', keyDown);
    };
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <div ref={host} data-testid="reader-pdf" style={{ position: 'absolute', inset: 0, overflow: 'auto', background: theme.bg, touchAction: 'pan-x pan-y', scrollbarWidth: desktop ? 'thin' : 'none' }} />
    </View>
  );
}
