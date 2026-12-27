"use client";

import {
	type BulkJobView,
	bulkFailedCount,
	type EggsJobRequest,
	type EggsJobStart,
} from "@hype/contracts/bulk-jobs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
	isAdultGateClosed,
	withAdultCheck,
} from "@/components/age/adult-check";
import { openBulkResult } from "@/components/bulk-jobs/bulk-store";
import { pressLock } from "@/components/bulk-jobs/press-lock";
import {
	bulkJobKey,
	useBulkStart,
	useMarkSeen,
} from "@/components/bulk-jobs/use-bulk-jobs";
import { useInvalidateInventory } from "@/components/inventory/hooks";
import { type ChestPick, openedIds } from "@/components/inventory/open-chests";
import { whileOpening } from "@/components/inventory/refresh-inventory";
import { toast } from "@/lib/toast";

import { petRefusal } from "./pet-words";

/**
 * Hatching eggs, wherever it starts (#1997): the 18+ question when it was not
 * answered yet, then one job on the server, as opening chests is. A few eggs
 * come back at once and the site-wide result window hatches them; more than
 * that and the toast of bulk jobs takes over, and opens the same window.
 */
export function useEggHatching(onStarted?: () => void): {
	busy: boolean;
	hatch: (pick: ChestPick) => void;
} {
	const queryClient = useQueryClient();
	const invalidate = useInvalidateInventory();
	const markSeen = useMarkSeen();
	const [lock] = useState(pressLock);
	const start = useBulkStart<EggsJobRequest, EggsJobStart>(
		"/api/pets/hatch/jobs"
	);
	const hatching = useMutation({
		mutationFn: (pick: ChestPick) =>
			withAdultCheck(
				() =>
					whileOpening(
						queryClient,
						openedIds({ pick }),
						() => start({ pick }),
						({ results, started }) =>
							started ? (results?.map((r) => r.eggId) ?? null) : []
					),
				"arcade"
			),
		onError: (error) => {
			if (!isAdultGateClosed(error)) {
				toast.error(petRefusal("hatch", error));
			}
		},
		onSettled: lock.done,
		onSuccess: ({ job, results, started }) => {
			if (!started) {
				return; // others are still hatching, and the player was told
			}
			onStarted?.();
			invalidate();
			if (!results) {
				return;
			}
			if (results.length > 0) {
				queryClient.setQueryData<BulkJobView>(bulkJobKey(job.id), {
					detail: null,
					job,
				});
				openBulkResult(job.id);
				return;
			}
			markSeen(job.id); // no window: the message is the whole result
			toast.error(
				bulkFailedCount(job) === 1
					? "The egg could not be hatched"
					: "The eggs could not be hatched",
				{ description: job.failed[0]?.message }
			);
		},
	});
	return {
		busy: hatching.isPending,
		hatch: (pick) => lock.press(() => hatching.mutate(pick)),
	};
}
