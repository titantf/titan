"use client";

// The signed-in viewer's part in the hunt (GET /api/legends/me): damage,
// rank, tier and vote per legend. One query for every part of the page that
// shows it (the roster cards, the reward track, the vote), asked only while
// signed in. POST /api/legends/vote answers the same shape, so a vote puts
// its answer straight into this query.
import { type LegendsMe, legendsMeSchema } from "@hype/contracts/legends-hunt";
import { useQuery } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";

export const LEGENDS_ME_PATH = "/api/legends/me";
export const LEGENDS_ME_KEY = ["legends", "me"] as const;

/**
 * The viewer's part in the hunt; null when there is no hunt (404). Any other
 * failure is thrown: "no damage yet" is only true when the API says so (#3479).
 */
export async function fetchLegendsMe(): Promise<LegendsMe | null> {
	let answer: unknown;
	try {
		answer = await api.get<unknown>(LEGENDS_ME_PATH);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) {
			return null;
		}
		throw error;
	}
	return legendsMeSchema.parse(answer);
}

export type LegendYou = LegendsMe["legends"][number];

/** The parts of the read that {@link legendYouOf} looks at. */
interface LegendsMeRead {
	data: LegendsMe | null | undefined;
	isError: boolean;
	/** No answer and no error yet, also while it loads again after one. */
	isPending: boolean;
}

/** What a signed-in viewer's read says about the legend in `slot`. */
export const legendYouOf = (slot: number, read: LegendsMeRead) => ({
	failed: read.isError && read.data === undefined,
	ready: !read.isPending,
	you: read.data?.legends.find((l) => l.slot === slot),
});

/**
 * `signedIn` from the site's viewer; `you` is the viewer's row of the legend
 * in `slot` (undefined signed out, before the answer or on failure);
 * `ready` once the answer came (or there is nothing to ask); `failed` when it
 * did not load, and `retry` asks again.
 */
export function useLegendYou(slot: number): {
	failed: boolean;
	ready: boolean;
	retry: () => unknown;
	signedIn: boolean;
	you: LegendYou | undefined;
} {
	const { data: me, isFetched: meFetched } = useMe();
	const signedIn = Boolean(me);
	const { data, isError, isPending, refetch } = useQuery({
		enabled: signedIn,
		queryFn: fetchLegendsMe,
		queryKey: LEGENDS_ME_KEY,
		retry: false,
		staleTime: 30_000,
	});
	if (signedIn) {
		return {
			...legendYouOf(slot, { data, isError, isPending }),
			retry: refetch,
			signedIn,
		};
	}
	return {
		failed: false,
		ready: meFetched || me === null,
		retry: refetch,
		signedIn,
		you: undefined,
	};
}
