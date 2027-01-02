import type {
	InspectResult,
	InventoryRow,
	SellResult,
	UseResult,
} from "@hype/contracts/inventory";
import type { SellItemRequest } from "@hype/contracts/inventory-schemas";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";

import { siteUrl } from "@/lib/api";
import { mapListItems } from "@/lib/cache";
import { formatCredits } from "@/lib/format";
import { keys, paths } from "@/lib/query-keys";

import { rollback, snapshot } from "./optimistic";
import { useApiMutation } from "./use-api-mutation";

type Saved = Awaited<ReturnType<typeof snapshot>>;

/** Star / unstar one copy, optimistically in the grid and the inspect view. */
export function useFavouriteItem() {
	const queryClient = useQueryClient();
	return useApiMutation<
		{ favourite: boolean; id: string },
		{ favourite: boolean },
		Saved
	>({
		// The sell screen says which copies are favourites.
		invalidate: ({ id }) => [
			keys.inventory(),
			keys.inventoryItem(id),
			keys.marketInventory(),
		],
		onError: (_error, _vars, saved) => rollback(queryClient, saved),
		onMutate: async ({ favourite, id }) => {
			const saved = await snapshot(queryClient, [
				keys.inventory(),
				keys.inventoryItem(id),
			]);
			// The list screen pages (infinite), other readers use one page.
			queryClient.setQueriesData({ queryKey: keys.inventory() }, (data) =>
				mapListItems<InventoryRow>(data, (row) =>
					row.id === id ? { ...row, favourite } : row
				)
			);
			queryClient.setQueryData<InspectResult>(keys.inventoryItem(id), (data) =>
				data ? { ...data, item: { ...data.item, favourite } } : data
			);
			return saved;
		},
		request: ({ favourite, id }) => ({
			body: { favourite },
			method: "POST",
			path: paths.inventoryFavourite(id),
		}),
	});
}

/**
 * Sell back to the shop; removes the copy from the grid right away. Navigate
 * with `mutate(vars, { onSuccess })`, which only runs while the screen is open.
 * `expectedPayout` is what the player agreed to: never sold for less (#3885).
 */
export function useSellItem() {
	const queryClient = useQueryClient();
	return useApiMutation<
		{ expectedPayout: number; id: string },
		SellResult,
		Saved
	>({
		// Refused: the copy may be gone or its price changed, so its page asks again.
		invalidate: ({ id }, result) => [
			keys.inventory(),
			keys.me(),
			keys.marketInventory(),
			...(result ? [] : [keys.inventoryItem(id)]),
		],
		onError: (_error, _id, saved) => rollback(queryClient, saved),
		onMutate: async ({ id }) => {
			const saved = await snapshot(queryClient, [keys.inventory()]);
			queryClient.setQueriesData({ queryKey: keys.inventory() }, (data) =>
				mapListItems<InventoryRow>(data, (row) => (row.id === id ? null : row))
			);
			return saved;
		},
		once: true,
		request: ({ expectedPayout, id }) => ({
			body: { expectedPayout } satisfies SellItemRequest,
			method: "POST",
			path: paths.inventorySell(id),
		}),
		successMessage: (result) =>
			`Sold ${result.item.name} for ${formatCredits(result.payout)} credits`,
	});
}

/** Equip into a loadout slot of the active preset (PUT = explicit state). */
export function useEquipItem() {
	return useApiMutation<{ id: string; preset: number; slot: number }>({
		invalidate: () => [[...keys.all, paths.loadout]],
		request: ({ id, preset, slot }) => ({
			body: { inventoryId: id },
			method: "PUT",
			path: paths.loadoutSlot(preset, slot),
		}),
		successMessage: () => "Equipped",
	});
}

/**
 * Use a consumable. Leave its page with `mutate(id, { onSuccess })`: a used up
 * copy is not read again, so the page does not turn into "No longer here" first,
 * and it is gone from the grid the player comes back to.
 */
export function useUseItem() {
	const queryClient = useQueryClient();
	return useApiMutation<string, UseResult>({
		invalidate: (id, result) => [
			keys.inventory(),
			keys.me(),
			keys.marketInventory(),
			...(result?.consumed ? [] : [keys.inventoryItem(id)]),
		],
		once: true,
		onSuccess: ({ consumed }, id) => {
			if (consumed) {
				queryClient.setQueriesData({ queryKey: keys.inventory() }, (data) =>
					mapListItems<InventoryRow>(data, (row) =>
						row.id === id ? null : row
					)
				);
			}
		},
		request: (id) => ({
			method: "POST",
			path: `${paths.inventoryItem(id)}/use`,
		}),
		successMessage: (result) => result.message || "Done",
	});
}

/**
 * Open one copy's window on the website, for what the app cannot do with it
 * (open, hatch, unwrap). What was done there shows here on return.
 */
export function useItemOnSite() {
	const queryClient = useQueryClient();
	return async (id: string) => {
		const shown = await WebBrowser.openBrowserAsync(
			siteUrl(`/inventory/me?inspect=${encodeURIComponent(id)}`)
		).catch(() => null);
		// iOS answers when the page is closed: read again now. Android answers
		// at once: only mark it old, and the return to the app reads it again.
		const refetchType = shown?.type === "opened" ? "none" : "active";
		await Promise.all(
			[
				keys.inventory(),
				keys.inventoryItem(id),
				keys.marketInventory(),
				keys.me(),
			].map((queryKey) =>
				queryClient.invalidateQueries({ queryKey, refetchType })
			)
		);
	};
}
