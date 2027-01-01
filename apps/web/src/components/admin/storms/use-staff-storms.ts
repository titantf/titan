"use client";

import type {
	StaffStorms,
	StormSettingsSave,
} from "@hype/contracts/overcharge-storm";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { toastError } from "@/components/commerce/use-api-error";
import { api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

const STAFF_STORMS_KEY = ["admin", "storms"] as const;
const PATH = "/api/admin/storms";

export const useStaffStorms = () =>
	useQuery({
		queryFn: () => api.get<StaffStorms>(PATH),
		queryKey: STAFF_STORMS_KEY,
		// States change with the clock: upcoming, running, over.
		refetchInterval: livePoll(60_000),
	});

export type StormChange =
	| { id: string; kind: "cancel"; running: boolean }
	| { kind: "save"; settings: StormSettingsSave }
	| { kind: "start" };

const FAILED: Record<StormChange["kind"], string> = {
	cancel: "Could not cancel the Storm",
	save: "Could not save the Storm settings",
	start: "Could not start a Storm",
};

const doneText = (change: StormChange): string => {
	if (change.kind === "save") {
		return "Storm settings saved";
	}
	if (change.kind === "start") {
		return "The Storm begins in 10 minutes";
	}
	return change.running ? "Storm ended" : "Storm cancelled";
};

const send = (change: StormChange, idempotencyKey: string) => {
	const init = { idempotencyKey };
	if (change.kind === "save") {
		return api.patch<StaffStorms>(`${PATH}/settings`, change.settings, init);
	}
	return api.post<StaffStorms>(
		change.kind === "start"
			? `${PATH}/start`
			: `${PATH}/${encodeURIComponent(change.id)}/cancel`,
		undefined,
		init
	);
};

/**
 * One change of the Storms. The answer is the whole page again. A second try
 * after a lost answer sends the same Idempotency-Key, so a Storm never
 * starts twice.
 */
export function useStormChange(onDone?: () => void) {
	const queryClient = useQueryClient();
	const attempts = useAttemptKeys();
	const scopeOf = (change: StormChange) =>
		change.kind === "cancel" ? `cancel:${change.id}` : change.kind;
	return useMutation({
		mutationFn: (change: StormChange) =>
			send(change, attempts.keyFor(scopeOf(change), change)),
		onError: (error, change) => {
			attempts.settle(scopeOf(change), error);
			toastError(error, FAILED[change.kind]);
		},
		onSuccess: (storms, change) => {
			attempts.done(scopeOf(change));
			queryClient.setQueryData(STAFF_STORMS_KEY, storms);
			toast.success(doneText(change));
			onDone?.();
		},
	});
}
