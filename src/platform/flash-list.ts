import { FlashList } from '@shopify/flash-list';
import { RecyclerViewManager } from '@shopify/flash-list/dist/recyclerview/RecyclerViewManager';

/**
 * FlashList 2.0.2 places the items after `initialScrollIndex` with sizes that it estimates again
 * later, so opening a book mid-chapter showed paragraphs overlapping or far apart. Every position is
 * computed here before it uses them.
 */
type Manager = {
  layoutManager?: { recomputeLayouts(start: number, end: number): void; getLayoutCount(): number };
  getInitialScrollIndex(): number | undefined;
  applyInitialScrollAdjustment(): void;
};

const manager = RecyclerViewManager.prototype as unknown as Manager;
const adjust = manager.applyInitialScrollAdjustment;
manager.applyInitialScrollAdjustment = function (this: Manager) {
  const last = (this.layoutManager?.getLayoutCount() ?? 0) - 1;
  if (last >= 0 && this.getInitialScrollIndex() !== undefined) this.layoutManager!.recomputeLayouts(0, last);
  adjust.call(this);
};

export { FlashList };
export type { FlashListRef } from '@shopify/flash-list';
