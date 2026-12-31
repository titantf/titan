"use client";

import type { PlacePlinkoBetInput, PlinkoRound } from "@hype/contracts/solo";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { toast } from "@/lib/toast";
import {
	hasRound,
	type SoloView,
	soloKey,
	useHeldRounds,
	useSoloAction,
	viewKey,
} from "./use-solo";

/** Balls that may wait or fall at once: more is a crowd nobody can follow. */
const MOST_BALLS = 8;

type Drop = Omit<PlacePlinkoBetInput, "round">;

/**
 * Drops balls one after the other: each bet names the round that came with the
 * answer to the one before, so they cannot be sent side by side. The player
 * can press on while balls fall. After an error nothing more is sent.
 */
export function useDrops(view: SoloView<PlinkoRound>) {
	const queryClient = useQueryClient();
	const { held, hold, land } = useHeldRounds<PlinkoRound>();
	const queue = useRef<readonly Drop[]>([]);
	const [waiting, setWaiting] = useState<readonly Drop[]>([]);
	const running = useRef(false);
	const change = (next: readonly Drop[]) => {
		queue.current = next;
		setWaiting(next);
	};
	// Leaving the page takes back the bets that were not sent yet.
	useEffect(
		() => () => {
			queue.current = [];
		},
		[]
	);

	const bet = useSoloAction<PlacePlinkoBetInput, PlinkoRound>({
		game: "plinko",
		onDone: (after, { round }) => {
			// Together, so the bet is never off the balance twice.
			change(queue.current.slice(1));
			const played = after.last.find((one) => one.number === round);
			if (played) {
				hold(played);
			}
		},
		onFail: () => change([]),
		path: "bets",
		wasDone: (after, { round }) => hasRound(after, round),
	});

	const send = async () => {
		if (running.current) {
			return;
		}
		running.current = true;
		try {
			for (let [drop] = queue.current; drop; [drop] = queue.current) {
				const newest =
					queryClient.getQueryData<SoloView<PlinkoRound>>(viewKey("plinko")) ??
					view;
				if (!newest.next) {
					change([]);
					toast.error("Your next round is not ready yet. Try again.");
					queryClient.invalidateQueries({ queryKey: soloKey("plinko") });
					break;
				}
				// biome-ignore lint/performance/noAwaitInLoops: each bet needs the round of the answer before
				await bet.mutateAsync({ ...drop, round: newest.next.number });
			}
		} catch {
			// The player was told in useSoloAction, and the queue is empty.
		} finally {
			running.current = false;
		}
	};

	const falling = held.filter(({ landed }) => !landed);
	const sent = bet.isPending ? bet.variables.round : null;
	/** The page must not tell these results yet. */
	const secret = new Set(falling.map(({ round }) => round.number));
	return {
		balls: falling.map(({ round }) => ({ id: round.number, path: round.path })),
		drop: (next: Drop) => {
			change([...queue.current, next]);
			send();
		},
		full: falling.length + waiting.length >= MOST_BALLS,
		held,
		isSecret: ({ number }: PlinkoRound) =>
			secret.has(number) || (sent !== null && number >= sent),
		land,
		waiting,
	};
}
