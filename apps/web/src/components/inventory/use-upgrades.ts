"use client";

// The upgrades of one of your copies: what the server allows (#298, #265), and
// the two buttons. The server checks everything again and rolls.
import type {
	CombineResult,
	EnchantResult,
	ItemUpgrades,
} from "@hype/contracts/item-upgrade-schema";
import { useMutation, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";
import { useCopyReads } from "./use-inspect";

const pathOf = (id: string) => `/api/inventory/items/${encodeURIComponent(id)}`;

/** Under the inventory key: every inventory change refreshes it too. */
export function useUpgrades(id: string, enabled: boolean) {
	const reads = useCopyReads(id);
	return useQuery({
		enabled: (query) => enabled && reads(query),
		queryFn: () => api.get<ItemUpgrades>(`${pathOf(id)}/upgrades`),
		queryKey: [...INVENTORY_KEY, "item", id, "upgrades"],
	});
}

/**
 * One upgrade. A retry after a network error sends the same key, so it is
 * never paid or rolled twice. A refusal loads the item again: what it was
 * refused for is shown then.
 */
function useUpgrade<Body extends object, Result>(
	id: string,
	action: "combine" | "enchant",
	onDone: (result: Result) => void
) {
	const invalidate = useInvalidateInventory();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (body: Body) =>
			api.post<Result>(`${pathOf(id)}/${action}`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
			invalidate();
		},
		onSuccess: (result) => {
			attempt.reset();
			onDone(result);
			invalidate();
		},
	});
}

export const useEnchant = (id: string) =>
	useUpgrade<{ cost: number }, EnchantResult>(
		id,
		"enchant",
		({ message, worked }) =>
			worked ? toast.success(message) : toast.warning(message)
	);

export const useCombine = (id: string, onDone: () => void) =>
	useUpgrade<{ copies: string[] }, CombineResult>(
		id,
		"combine",
		({ message }) => {
			toast.success(message);
			onDone();
		}
	);
