import type { InventoryPage, InventoryRow } from "@hype/contracts/inventory";
import { useQuery } from "@tanstack/react-query";

import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";

/** The most copies the server puts on one page. */
const PAGE = 500;

/**
 * Every copy of yours that `query` finds, one row per copy, however many pages
 * that is (#4639). One after another: a full backpack is not asked for at once.
 */
export async function readOwnCopies(
	query: Record<string, string>
): Promise<InventoryRow[]> {
	// By id: an item that arrives between two pages moves the rest down by one.
	const rows = new Map<string, InventoryRow>();
	let pages = 1;
	for (let page = 1; page <= pages; page += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one page at a time, the first says how many there are
		const { items, pages: total } = await api.get<InventoryPage>(
			"/api/inventory/users/me/items",
			{ ...query, limit: PAGE, mode: "inspect", page }
		);
		for (const row of items) {
			rows.set(row.id, row);
		}
		pages = total;
	}
	return [...rows.values()];
}

/** Your own copies a tool item can be used on, one row per copy (#1358). */
export const useOwnedCopies = (
	enabled: boolean,
	search: string,
	/** Which copies: a tag's, or those of the tools of Strange items. */
	tool: "strange" | "tag"
) =>
	useQuery({
		enabled,
		queryFn: () => readOwnCopies({ tool, ...(search ? { search } : {}) }),
		queryKey: [...INVENTORY_KEY, "tool-targets", tool, search],
		select: (rows) => rows.filter((row) => !row.wrap),
	});
