"use client";

// The calls of the Blueprints pages (#1658): what the player can craft with,
// the craft itself, and taking the heart or the loadout off an item.
import { type FreeableLock, freed } from "@hype/contracts/blueprint-rules";
import {
	CRAFT_FEE_CHANGED,
	type CraftingState,
	type CraftRequest,
	type CraftResponse,
	type OwnedItem,
} from "@hype/contracts/blueprints";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import {
	INVENTORY_KEY,
	toastError,
	useInvalidateInventory,
} from "@/components/inventory/hooks";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { FREE_TEXT } from "./labels";

/** Under the inventory key: every inventory change refreshes the page too. */
export const CRAFTING_KEY = [...INVENTORY_KEY, "blueprints"] as const;

export const useCrafting = (signedIn: boolean) =>
	useQuery({
		enabled: signedIn,
		queryFn: () => api.get<CraftingState>("/api/blueprints/me"),
		queryKey: CRAFTING_KEY,
	});

/**
 * One craft. A retry of the same picks after a network error sends the same
 * key, so the server answers with the first craft instead of making another.
 * A refused craft loads the inventory again: the sheet then marks what is gone.
 */
export function useCraft(onDone: (result: CraftResponse) => void) {
	const invalidate = useInvalidateInventory();
	const attempt = useAttemptKey();
	const router = useRouter();
	return useMutation({
		mutationFn: (request: CraftRequest) => {
			const { blueprintId, ...body } = request;
			return api.post<CraftResponse>(
				`/api/blueprints/${encodeURIComponent(blueprintId)}/craft`,
				body,
				{ idempotencyKey: attempt.keyFor(request) }
			);
		},
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
			invalidate();
			if (error instanceof ApiError && error.code === CRAFT_FEE_CHANGED) {
				// The recipe itself, with its average, comes with the page.
				router.refresh();
			}
		},
		onSuccess: (result) => {
			attempt.reset();
			onDone(result);
			invalidate();
		},
	});
}

interface Freeing {
	item: OwnedItem;
	lock: FreeableLock;
}

/**
 * Takes one lock off, in one request: the server takes the item off in every
 * preset and class or in none, also when the page is closed right after.
 */
export const freeItem = ({ item, lock }: Freeing): Promise<unknown> => {
	const id = encodeURIComponent(item.id);
	return lock === "favourite"
		? api.post(`/api/inventory/items/${id}/favourite`, { favourite: false })
		: api.delete(`/api/inventory/loadout/items/${id}`);
};

const FREE_VIEWS = [
	instantView<CraftingState, Freeing>({
		queryKey: CRAFTING_KEY,
		show: (state, { item, lock }) => ({
			...state,
			inventory: state.inventory.map((row) =>
				row.id === item.id ? freed(row, lock) : row
			),
		}),
	}),
];

/** Takes the heart or the loadout off an item; the page shows it at once. */
export function useFreeItem() {
	const invalidate = useInvalidateInventory();
	return useInstantSave<Freeing, unknown>({
		failed: () => "The item was not changed",
		onSaved: (_result, { lock }) => toast.success(FREE_TEXT[lock].done),
		refresh: invalidate,
		save: freeItem,
		scope: CRAFTING_KEY,
		views: FREE_VIEWS,
	});
}
