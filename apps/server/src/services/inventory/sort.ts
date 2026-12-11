export type SortDir = 1 | -1;

/**
 * Ordered sort spec. Built from pairs so formatters that sort object keys
 * (biome useSortedKeys) cannot change the sort precedence.
 */
export const sortSpec = (...pairs: [string, SortDir][]) =>
	Object.fromEntries(pairs) as Record<string, SortDir>;
