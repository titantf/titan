import type {
	InspectResult,
	InventoryRow,
	SellResult,
	UseResult,
} from "@hype/contracts/inventory";
import { useQueryClient } from "@tanstack/react-query";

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
		invalidate: ({ id }) => [keys.inventory(), keys.inventoryItem(id)],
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
 * with `mutate(id, { onSuccess })`, which only runs while the screen is open.
 */
export function useSellItem() {
	const queryClient = useQueryClient();
	return useApiMutation<string, SellResult, Saved>({
		invalidate: () => [keys.inventory(), keys.me(), keys.marketInventory()],
		onError: (_error, _id, saved) => rollback(queryClient, saved),
		onMutate: async (id) => {
			const saved = await snapshot(queryClient, [keys.inventory()]);
			queryClient.setQueriesData({ queryKey: keys.inventory() }, (data) =>
				mapListItems<InventoryRow>(data, (row) => (row.id === id ? null : row))
			);
			return saved;
		},
		once: true,
		request: (id) => ({ method: "POST", path: paths.inventorySell(id) }),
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

/** Use a consumable. */
export function useUseItem() {
	return useApiMutation<string, UseResult>({
		invalidate: (id) => [keys.inventory(), keys.inventoryItem(id), keys.me()],
		once: true,
		request: (id) => ({
			method: "POST",
			path: `${paths.inventoryItem(id)}/use`,
		}),
		successMessage: (result) => result.message || "Done",
	});
}
