"use client";

/**
 * Australium Mine data on the client. Hits show at once and go to the server
 * in small bundles; every answer is the mine after it and replaces what the
 * page counted. Everything goes out one after the other (./send-line.ts), so an
 * answer never comes in before the hits it should count.
 */
import type {
	MineBlastResult,
	MineBuyResult,
	MineDigResult,
	MineSmeltResult,
	MineState,
} from "@hype/contracts/mine";
import { type MineHelperId, mineHits } from "@hype/contracts/mine-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNewDay } from "@/components/arcade/new-day";
import { showPlayReward } from "@/components/arcade/play-reward";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, api, outcomeUncertain } from "@/lib/api-client";
import { countLabel, formatCredits } from "@/lib/format";
import { seenAt } from "@/lib/page-answer";
import { toast } from "@/lib/toast";

import { type ReplayOptions, withReplay } from "../fortune/fortune-replay";
import { sendLine } from "./send-line";

export const MINE_KEY = ["mine"] as const;
/** Hits wait this long for more of them. */
const BUNDLE_MS = 2000;

const failureText = (error: unknown) =>
	error instanceof ApiError
		? error.message
		: "The mine could not do that. Try again.";

/**
 * Sends a bundle of hits, and once more when no answer comes. Its own key: two
 * bundles of as many hits are not one request, and one bundle counts once.
 * `leaving`: the page may be gone before there is time for a second try.
 */
export const sendHits = (
	hits: number,
	leaving = false,
	options?: ReplayOptions
): Promise<MineDigResult> =>
	withReplay(
		(idempotencyKey) =>
			api.post<MineDigResult>(
				"/api/mine/dig",
				{ hits },
				{ idempotencyKey, keepalive: leaving }
			),
		{ retries: leaving ? 0 : 1, ...options }
	);

export function useMine(initial: MineState) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [line] = useState(sendLine);
	const timer = useRef<number | null>(null);
	/** Hits that wait for the next bundle. */
	const waiting = useRef(0);
	/** The time the hits used up, as the server counts it. */
	const used = useRef(0);
	/** Hits the last answer does not know yet. */
	const [unseen, setUnseen] = useState(0);

	const put = useCallback(
		(state: MineState) => queryClient.setQueryData(MINE_KEY, state),
		[queryClient]
	);
	const refresh = useCallback(() => {
		queryClient.invalidateQueries({ queryKey: MINE_KEY });
	}, [queryClient]);
	const failed = useCallback(
		(error: unknown) => {
			toast.error(failureText(error));
			refresh();
		},
		[refresh]
	);

	const query = useQuery({
		initialData: initial,
		initialDataUpdatedAt: seenAt(initial),
		queryFn: () => line.after(() => api.get<MineState>("/api/mine")),
		queryKey: MINE_KEY,
	});
	useNewDay(query.data.now, query.dataUpdatedAt, refresh);

	/**
	 * Sends the hits that wait. `leaving`: the page may be gone before the
	 * answer, so they go at once and outlive it.
	 */
	const flush = useCallback(
		(leaving = false) => {
			if (timer.current !== null) {
				window.clearTimeout(timer.current);
				timer.current = null;
			}
			const hits = waiting.current;
			if (hits === 0) {
				return;
			}
			waiting.current = 0;
			const sent = leaving
				? // Another answer may come in later than this one: read the mine again.
					line.now(() => sendHits(hits, true)).then(refresh, failed)
				: line
						.after(() => sendHits(hits))
						.then((result) => put(result.state), failed);
			sent.finally(() => setUnseen((count) => count - hits));
		},
		[failed, line, put, refresh]
	);

	/** One hit on the rock; false when it is one too many for this second. */
	const hit = useCallback((): boolean => {
		const { counted, used: next } = mineHits(1, used.current, Date.now());
		used.current = next;
		if (counted === 0) {
			return false;
		}
		waiting.current += 1;
		setUnseen((count) => count + 1);
		timer.current ??= window.setTimeout(() => flush(), BUNDLE_MS);
		return true;
	}, [flush]);

	// Leaving the page or the tab sends the last hits.
	useEffect(() => {
		const onHide = () => {
			if (document.hidden) {
				flush(true);
			}
		};
		document.addEventListener("visibilitychange", onHide);
		return () => {
			document.removeEventListener("visibilitychange", onHide);
			flush();
		};
	}, [flush]);

	/** An action comes after the hits before it, so their ore counts. */
	const act = <T>(path: string, body: unknown): Promise<T> => {
		flush();
		return line.after(() => api.post<T>(path, body));
	};

	const buy = useMutation({
		meta: { refreshed: true },
		mutationFn: (order: {
			count: number;
			from: number;
			helper: MineHelperId;
		}) => act<MineBuyResult>("/api/mine/helpers", order),
		onError: failed,
		onSuccess: (result) => put(result.state),
	});
	const smelt = useMutation({
		meta: { refreshed: true },
		mutationFn: (order: { bars: number; from: number }) =>
			act<MineSmeltResult>("/api/mine/smelt", order),
		onError: (error) => {
			failed(error);
			// It may have gone through and paid.
			if (outcomeUncertain(error)) {
				invalidateMe();
			}
		},
		onSuccess: (result) => {
			put(result.state);
			invalidateMe();
			toast.success(
				`Smelted ${countLabel(result.bars, "gold bar")} for ${formatCredits(result.creditsCents, { unit: true })}.`,
				{ icon: creditsToastIcon }
			);
			showPlayReward(result.play);
		},
	});
	const blast = useMutation({
		meta: { refreshed: true },
		mutationFn: (from: number) =>
			act<MineBlastResult>("/api/mine/blast", { from }),
		onError: failed,
		onSuccess: (result) => put(result.state),
	});

	return {
		answeredAt: query.dataUpdatedAt,
		blast,
		buy,
		hit,
		smelt,
		state: query.data,
		unseen,
	};
}
