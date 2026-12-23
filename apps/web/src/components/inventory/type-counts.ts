// How many items each type chip of the inventory would list (#1547). Pure
// (bun-tested).
import { ANY, COSMETICS } from "./category-url";
import type { InventoryFacets } from "./types";

/**
 * The categories with their counts, the types with nothing to list last so
 * the row folds them away. Cosmetics is a list of its own and has no count.
 * Without `facets` (still loading) the categories stay as they are.
 */
export function countedCategories(
	categories: readonly string[],
	facets: InventoryFacets | undefined
): { categories: readonly string[]; counts?: Record<string, number> } {
	if (!facets) {
		return { categories };
	}
	const found = new Map(facets.types.map(({ count, value }) => [value, count]));
	const counts: Record<string, number> = {};
	for (const name of categories) {
		if (name !== COSMETICS) {
			counts[name] = found.get(name) ?? 0;
		}
	}
	counts[ANY] = facets.types.reduce((sum, { count }) => sum + count, 0);
	const empty = (name: string) => name !== ANY && counts[name] === 0;
	return {
		categories: [
			...categories.filter((name) => !empty(name)),
			...categories.filter(empty),
		],
		counts,
	};
}
