"use client";

import {
	BULK_REEL_MAX,
	bulkFailedCount,
	type ChestJobRequest,
	type ChestJobStart,
} from "@hype/contracts/bulk-jobs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	isAdultGateClosed,
	withAdultCheck,
} from "@/components/age/adult-check";
import { showPlayReward } from "@/components/arcade/play-reward";
import { holdBulkJob, releaseBulkJob } from "@/components/bulk-jobs/bulk-store";
import { pressLock } from "@/components/bulk-jobs/press-lock";
import {
	useBulkStart,
	useMarkSeen,
} from "@/components/bulk-jobs/use-bulk-jobs";
import { useT } from "@/i18n/provider";
import { useHoldWindows } from "@/lib/hold-windows";
import { toast } from "@/lib/toast";
import type { OpeningSession } from "./chest-reel/opening-dialog";
import { useSkipRoll } from "./chest-reel/skip-roll";
import { useActionError, useInvalidateInventory } from "./hooks";
import {
	type ChestOpening,
	openedIds,
	pickSize,
	reelTiles,
} from "./open-chests";
import { whileOpening } from "./refresh-inventory";

/* The reel loads with the first chest. */
const OpeningDialog = dynamic(
	() => import("./chest-reel/opening-dialog").then((m) => m.OpeningDialog),
	{ ssr: false }
);

/**
 * Opening chests, wherever it starts (the Chests view, an item's inspect
 * window): the 18+ question when it was not answered yet, then one job on the
 * server (#1721). A few chests come back at once and roll in the reel, with
 * the XP they paid; more than that and the toast of bulk jobs takes over.
 * Render `layer` once, outside any dialog that closes when the opening starts.
 */
export function useChestOpening({
	next,
	onOpened,
}: {
	/** What "Open another" opens, given the chests just opened. */
	next: (opened: ReadonlySet<string>) => ChestOpening | undefined;
	/** Runs when the chests opened, or a big opening started. */
	onOpened?: () => void;
}): { busy: boolean; layer: ReactNode; open: (what: ChestOpening) => void } {
	const t = useT();
	const queryClient = useQueryClient();
	const invalidate = useInvalidateInventory();
	const refused = useActionError();
	const [session, setSession] = useState<OpeningSession | null>(null);
	const skipRoll = useSkipRoll();
	// The window for new items waits until the reel is closed.
	useHoldWindows(session !== null);

	const start = useBulkStart<ChestJobRequest, ChestJobStart>(
		"/api/inventory/chests/jobs"
	);
	const reel = useReelJob();
	const [lock] = useState(pressLock);

	const opening = useMutation({
		mutationFn: (what: ChestOpening) =>
			withAdultCheck(async () => {
				const { pick, reelChestId } = what;
				const rolls = !skipRoll && pickSize(pick) <= BULK_REEL_MAX;
				const fillers =
					rolls && reelChestId ? await reelTiles(reelChestId) : [];
				const answer = await whileOpening(
					queryClient,
					openedIds(what),
					() => start({ pick }),
					({ results, started }) =>
						started ? (results?.map((r) => r.chestId) ?? null) : []
				);
				return { fillers, ...answer };
			}, "arcade"),
		onError: (error) => {
			if (!isAdultGateClosed(error)) {
				refused(error);
			}
		},
		onSettled: lock.done,
		onSuccess: ({ fillers, job, results, started }) => {
			if (!started) {
				return; // another opening is still going on, and the player was told
			}
			if (!results) {
				onOpened?.();
				return;
			}
			reel.show(job.id);
			if (results.length > 0) {
				setSession({ fillers, results });
				onOpened?.();
			} else {
				reel.close(); // no reel: the message below is the whole result
			}
			showPlayReward(job.play);
			const failed = bulkFailedCount(job);
			if (failed > 0) {
				toast.error(
					failed === 1
						? t("{count} chest could not be opened", { count: failed })
						: t("{count} chests could not be opened", { count: failed }),
					{ description: job.failed[0]?.message }
				);
			}
			invalidate();
		},
	});

	const open = (what: ChestOpening) => lock.press(() => opening.mutate(what));

	// Never one that was just opened: the list may still be refreshing behind
	// the dialog.
	const another = session
		? next(new Set(session.results.map((r) => r.chestId)))
		: undefined;

	return {
		busy: opening.isPending,
		layer: session ? (
			<OpeningDialog
				busy={opening.isPending}
				key={session.results[0]?.inventoryId}
				onClose={() => {
					setSession(null);
					reel.close();
				}}
				onOpenAnother={another ? () => open(another) : undefined}
				session={session}
				skipRoll={skipRoll}
			/>
		) : null,
		open,
	};
}

/**
 * The job whose chests are in the reel. The toast leaves it out while the reel
 * shows it, and closing the reel counts as having seen it. A player who
 * leaves the page mid-roll finds it in the toast.
 */
function useReelJob() {
	const shown = useRef<string | null>(null);
	const gone = useRef<boolean>(false);
	const markSeen = useMarkSeen();
	useEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
			if (shown.current) {
				releaseBulkJob(shown.current);
			}
		};
	}, []);

	function close() {
		if (shown.current && !gone.current) {
			markSeen(shown.current);
			shown.current = null;
		}
	}

	return {
		close,
		show: (id: string) => {
			close(); // "Open another": the one before was looked at
			if (!gone.current) {
				shown.current = id;
				holdBulkJob(id);
			}
		},
	};
}
