"use client";

import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";

/**
 * A vote or a favourite, one for every place that shows it (#2015): pressed in
 * a dialog it changes in the list behind it, and in a list the viewer goes Back
 * to. The router keeps such a page as the server drew it, so its numbers can be
 * older than what the viewer did since. Numbers count as new only the first
 * time they are seen, or when they change under a control on the screen.
 */
export interface Shared<T> {
	/** Marks of the server's numbers seen so far, the newest last. */
	seen: readonly string[];
	state: T;
}

/** As long as someone may take to go back to a page the router still has. */
const KEEP_MS = 30 * 60_000;

/**
 * Do the server's numbers with this mark replace the shared state? `passed`
 * is the mark the control had before, null when it was just put on the page.
 */
export const isNews = (
	{ seen }: Shared<unknown>,
	mark: string,
	passed: string | null
): boolean =>
	passed === null
		? !seen.includes(mark)
		: passed !== mark && seen.at(-1) !== mark;

/** The shared state after new numbers from the server. */
export const withNews = <T>(
	{ seen }: Shared<T>,
	mark: string,
	state: T
): Shared<T> => ({
	seen: [...seen.filter((one) => one !== mark), mark],
	state,
});

/**
 * The shared state under `queryKey` and how to change it. `initial` is what
 * the server sent, `mark` tells one set of its numbers from another.
 */
export function useSharedChoice<T>({
	initial,
	mark,
	queryKey,
}: {
	initial: T;
	mark: string;
	queryKey: readonly string[];
}): [T, (state: T) => void] {
	const client = useQueryClient();
	const start: Shared<T> = { seen: [mark], state: initial };
	const { data: shared = start } = useQuery<Shared<T>>({
		gcTime: KEEP_MS,
		initialData: start,
		queryFn: skipToken,
		queryKey,
		staleTime: Number.POSITIVE_INFINITY,
	});
	/** The mark of the numbers that this control passed on. */
	const [passed, setPassed] = useState<string | null>(null);
	const fresh = isNews(shared, mark, passed);
	const pass = useEffectEvent(() => {
		if (fresh) {
			client.setQueryData<Shared<T>>(queryKey, (now = start) =>
				withNews(now, mark, initial)
			);
		}
		setPassed(mark);
	});
	const id = queryKey.join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for each set of numbers.
	useEffect(() => pass(), [mark, id]);
	return [
		fresh ? initial : shared.state,
		(state) =>
			client.setQueryData<Shared<T>>(queryKey, (now = start) => ({
				...now,
				state,
			})),
	];
}
