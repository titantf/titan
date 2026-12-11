"use client";

import type {
	ChemistryAddResult,
	ChemistryCompleteResult,
	ChemistryOverview,
	ChemistryProgressView,
	ChemistryPurchaseResult,
} from "@hype/contracts/chemistry";
import { useMutation, useQuery } from "@tanstack/react-query";

import {
	INVENTORY_KEY,
	toastError,
	useAttemptKey,
	useInvalidateInventory,
} from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";

/** Under the inventory key: every inventory mutation refreshes the bench too. */
export const CHEMISTRY_KEY = [...INVENTORY_KEY, "chemistry"] as const;

export function useChemistry() {
	return useQuery({
		queryFn: () => api.get<ChemistryOverview>("/api/chemistry"),
		queryKey: CHEMISTRY_KEY,
	});
}

/**
 * A bench mutation: one idempotency key per attempt (a retry after a network
 * error replays the server's answer instead of moving items twice), then a
 * refresh of the inventory, the bench and the balances.
 */
function useBenchMutation<TVars, TResult>(
	run: (vars: TVars, key: string) => Promise<TResult>,
	onDone?: (result: TResult) => void
) {
	const invalidate = useInvalidateInventory();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (vars: TVars) => run(vars, attempt.current()),
		onError: toastError,
		onSuccess: async (result) => {
			attempt.reset();
			onDone?.(result);
			await invalidate();
		},
	});
}

export const useStartSet = (onDone?: (run: ChemistryProgressView) => void) =>
	useBenchMutation(
		(inventoryId: string, key) =>
			api.post<ChemistryProgressView>(
				"/api/chemistry/sets",
				{ inventoryId },
				{ idempotencyKey: key }
			),
		onDone
	);

export const useAddCopies = (onDone?: (res: ChemistryAddResult) => void) =>
	useBenchMutation(
		(vars: { count: number; id: string; includeProtected: boolean }, key) =>
			api.post<ChemistryAddResult>(
				`/api/chemistry/sets/${vars.id}/copies`,
				{ count: vars.count, includeProtected: vars.includeProtected },
				{ idempotencyKey: key }
			),
		onDone
	);

export const useCompleteSet = (
	onDone?: (res: ChemistryCompleteResult) => void
) =>
	useBenchMutation(
		(id: string, key) =>
			api.post<ChemistryCompleteResult>(
				`/api/chemistry/sets/${id}/complete`,
				{},
				{ idempotencyKey: key }
			),
		onDone
	);

export const useAbandonSet = () =>
	useBenchMutation((id: string, key) =>
		api.post<{ abandoned: true }>(
			`/api/chemistry/sets/${id}/abandon`,
			{},
			{ idempotencyKey: key }
		)
	);

export const useBuySet = (onDone?: (res: ChemistryPurchaseResult) => void) =>
	useBenchMutation(
		(targetItemId: string, key) =>
			api.post<ChemistryPurchaseResult>(
				"/api/chemistry/purchases",
				{ targetItemId },
				{ idempotencyKey: key }
			),
		onDone
	);
