/**
 * `ids` with the one at `fromIndex` moved to `toIndex`, as when an item is dragged to a new place in a list. A destination past
 * either end puts the item at that end.
 */
export function moveItem<T>(ids: readonly T[], fromIndex: number, toIndex: number): T[] {
  const moved = [...ids];
  const [item] = moved.splice(fromIndex, 1);
  moved.splice(Math.max(0, Math.min(toIndex, moved.length)), 0, item);
  return moved;
}
