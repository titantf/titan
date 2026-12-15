/**
 * Where a dragged row lands: `others` are the middles of the other rows, top
 * to bottom, and `at` is the middle of the dragged one. The answer is its
 * index in the new order.
 */
export const dropIndex = (others: readonly number[], at: number): number =>
	others.filter((middle) => middle < at).length;
