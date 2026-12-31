"use client";

import type { BulkJob } from "@hype/contracts/bulk-jobs";
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { useInvalidateInventory } from "@/components/inventory/hooks";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { useMe } from "@/hooks/use-me";
import { CONTRACTS_HUB_KEY, NEWS_KEY } from "@/lib/live/query-keys";
import { endedKinds, toastJobs } from "./bulk-model";
import { closeBulkResult, openBulkResult, useBulkStore } from "./bulk-store";
import { hideBulkToast, showBulkToast } from "./bulk-toast";
import { useBulkJobs, useMarkSeen, useStopBulkJob } from "./use-bulk-jobs";

/* The result window loads with the first result. */
const BulkResultWindow = dynamic(
	() => import("./bulk-result-window").then((m) => m.BulkResultWindow),
	{ ssr: false }
);

/** Reads again what a job changed. Lottery and safe do it themselves. */
function useRefreshEnded(jobs: BulkJob[] | undefined) {
	const queryClient = useQueryClient();
	const invalidateInventory = useInvalidateInventory();
	const before = useRef<BulkJob[] | undefined>(undefined);
	useEffect(() => {
		if (!jobs || before.current === jobs) {
			return;
		}
		const kinds = endedKinds(before.current, jobs);
		before.current = jobs;
		if (kinds.includes("contracts")) {
			for (const queryKey of [CONTRACTS_HUB_KEY, NEWS_KEY]) {
				queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
			}
		}
		if (kinds.includes("sell")) {
			queryClient
				.invalidateQueries({ queryKey: MARKET_KEY })
				.catch(() => undefined);
		}
		if (kinds.some((kind) => kind !== "lottery" && kind !== "safe")) {
			invalidateInventory().catch(() => undefined);
		}
	}, [invalidateInventory, jobs, queryClient]);
}

/** Keeps the one toast in step with the jobs. */
function useJobsToast(jobs: BulkJob[] | undefined) {
	const { held, resultId } = useBulkStore();
	const stop = useStopBulkJob();
	const markSeen = useMarkSeen();
	const firstSeen = useRef(new Map<string, number>());
	const shown = useRef<boolean>(false);
	// Moves on when a held reel may show.
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		if (!jobs) {
			return;
		}
		const today = Date.now();
		for (const { id } of jobs) {
			if (!firstSeen.current.has(id)) {
				firstSeen.current.set(id, today);
			}
		}
		const { jobs: rows, nextAt } = toastJobs(jobs, {
			firstSeen: firstSeen.current,
			// Its window is open, so the toast does not offer it as well.
			held: resultId === null ? held : new Set(held).add(resultId),
			now,
		});
		if (rows.length > 0) {
			shown.current = true;
			showBulkToast({
				jobs: rows,
				onClose: markSeen,
				onSee: openBulkResult,
				onStop: stop,
			});
		} else if (shown.current) {
			shown.current = false;
			hideBulkToast();
		}
		if (nextAt === null) {
			return;
		}
		const timer = window.setTimeout(
			() => setNow(Date.now()),
			Math.max(0, nextAt - today)
		);
		return () => window.clearTimeout(timer);
	}, [held, jobs, markSeen, now, resultId, stop]);

	// Signed out: another account's jobs leave the screen.
	useEffect(
		() => () => {
			if (shown.current) {
				shown.current = false;
				hideBulkToast();
			}
		},
		[]
	);
}

function PlayerJobs() {
	const { data } = useBulkJobs();
	const { resultId } = useBulkStore();
	// The last window stays mounted while it closes.
	const [lastId, setLastId] = useState(resultId);
	if (resultId !== null && resultId !== lastId) {
		setLastId(resultId);
	}
	useRefreshEnded(data?.jobs);
	useJobsToast(data?.jobs);
	return lastId === null ? null : (
		<BulkResultWindow
			id={lastId}
			key={lastId}
			onClose={closeBulkResult}
			open={resultId !== null}
		/>
	);
}

/**
 * Bulk jobs on every page (#1721): the toast with the progress and Stop, and
 * the window with the result. Mounted once, beside the other site-wide hosts
 * (components/providers.tsx); a guest has no jobs.
 */
export function BulkJobsHost() {
	const { data: me } = useMe();
	const userId = me?.user.id;
	return userId ? <PlayerJobs key={userId} /> : null;
}
