"use client";

import type {
	ChemistryAddResult,
	ChemistryCompleteResult,
	ChemistryOverview,
	ChemistryProgressView,
	ChemistryPurchaseResult,
} from "@hype/contracts/chemistry";
import { useMutation, useQuery } from "@tanstack/react-query";

import { toastBuyError } from "@/components/commerce/use-api-error";
import {
	INVENTORY_KEY,
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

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
 * error replays the server's answer instead of moving items twice; another
 * amount or item is a new attempt), then a refresh of the inventory, the
 * bench and the balances.
 */
function useBenchMutation<TVars, TResult>(
	run: (vars: TVars, key: string) => Promise<TResult>,
	onDone?: (result: TResult) => void,
	/** Another answer to an error than reading the bench again. */
	failed?: (error: unknown) => void,
	/** The copies it uses up: they are not read again (#2199). */
	usedUp: (vars: TVars) => string[] = () => []
) {
	const invalidate = useInvalidateWithout();
	const refused = useActionError();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (vars: TVars) => run(vars, attempt.keyFor(vars)),
		onError: (error) => {
			attempt.settle(error);
			return (failed ?? refused)(error);
		},
		onSuccess: (result, vars) => {
			attempt.reset();
			onDone?.(result);
			invalidate(...usedUp(vars));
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
		onDone,
		undefined,
		(inventoryId) => [inventoryId]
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
		(vars: { amount: number; targetItemId: string }, key) =>
			api.post<ChemistryPurchaseResult>("/api/chemistry/purchases", vars, {
				idempotencyKey: key,
			}),
		onDone,
		toastBuyError
	);
