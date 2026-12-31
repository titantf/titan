"use client";

import { useEffect, useRef, useState } from "react";

const ROUND_HASH = /^#round-(\d{1,9})$/u;

/** The round that the address names, or null. */
export function linkedRound(hash: string): number | null {
	const [, round] = ROUND_HASH.exec(hash) ?? [];
	return round ? Number(round) : null;
}

/** Reading on for a round ends here: a long history is not loaded whole. */
export const MAX_ROUNDS_READ = 500;

interface Pages {
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	/** The last read failed, of the list or of its next page. */
	isError: boolean;
	/** The list is being read, also when an older one is shown. */
	isFetching: boolean;
	refetch: (options: { cancelRefetch: false }) => unknown;
}

/**
 * What to do for the linked round now; `rounds` is the list, newest first.
 * `reload`: the round ended after the list was read, so it is read again,
 * once. `wait`: the list is on its way, or a read failed, which says nothing
 * about the round.
 */
export function linkedRoundStep(
	round: number,
	rounds: readonly number[],
	{
		hasNextPage,
		isError,
		isFetching,
		reloaded,
	}: Omit<Pages, "fetchNextPage" | "refetch"> & { reloaded: boolean }
): "load" | "reload" | "show" | "stop" | "wait" {
	if (rounds.includes(round)) {
		return "show";
	}
	if (isFetching || isError) {
		return "wait";
	}
	if (round > (rounds[0] ?? 0)) {
		return reloaded ? "stop" : "reload";
	}
	const older = round < (rounds.at(-1) ?? 0);
	return older && hasNextPage && rounds.length < MAX_ROUNDS_READ
		? "load"
		: "stop";
}

/**
 * Which rounds of the jackpot history are open. The round of the address
 * (`#round-<n>`, from a win's notification or its post in the feed) opens and
 * comes into view, and the list reads on until it is there.
 */
export function useLinkedRound(
	rounds: readonly number[],
	{ fetchNextPage, hasNextPage, isError, isFetching, refetch }: Pages
) {
	const [opened, setOpened] = useState<readonly number[]>([]);
	const [linked, setLinked] = useState<{ round: number | null }>({
		round: null,
	});
	const asked = useRef<object | null>(null);
	const done = useRef<object | null>(null);
	const setOpen = (round: number, open: boolean) =>
		setOpened((was) => {
			const others = was.filter((one) => one !== round);
			return open ? [...others, round] : others;
		});
	useEffect(() => {
		const look = () => setLinked({ round: linkedRound(window.location.hash) });
		look();
		window.addEventListener("hashchange", look);
		return () => window.removeEventListener("hashchange", look);
	}, []);
	useEffect(() => {
		const { round } = linked;
		if (round === null || done.current === linked) {
			return;
		}
		const step = linkedRoundStep(round, rounds, {
			hasNextPage,
			isError,
			isFetching,
			reloaded: asked.current === linked,
		});
		if (step === "wait") {
			return;
		}
		if (step === "reload") {
			asked.current = linked;
			refetch({ cancelRefetch: false });
			return;
		}
		if (step === "load") {
			fetchNextPage();
			return;
		}
		done.current = linked;
		if (step === "show") {
			setOpened((was) => (was.includes(round) ? was : [...was, round]));
			document
				.getElementById(`round-${round}`)
				?.scrollIntoView({ block: "center" });
		}
	}, [
		fetchNextPage,
		hasNextPage,
		isError,
		isFetching,
		linked,
		refetch,
		rounds,
	]);
	return { isOpen: (round: number) => opened.includes(round), setOpen };
}
