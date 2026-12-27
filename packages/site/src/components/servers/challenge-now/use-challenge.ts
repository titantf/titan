"use client";

import type {
	ChallengeInput,
	ChallengeState,
	ChallengeTarget,
	ChallengeTargets,
} from "@hype/contracts/challenge-now";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { usePings } from "@/lib/ping/use-pings";
import { platform } from "@/lib/platform";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { WANTS_KEY } from "../interested/wants-key";
import { CHECK_EVERY_MS } from "../queue/queue-model";
import { isAsked, pingPoints, pingsOf } from "./challenge-model";

const CHALLENGE_PATH = "/api/servers/challenge";
const CHALLENGE_QUERY_KEY = ["servers", "challenge"] as const;
const TARGETS_QUERY_KEY = ["servers", "challenge-targets"] as const;
/** Map pools change a few times a week. */
const TARGETS_STALE_MS = 5 * 60_000;
/** The app asks the servers itself. */
const NO_POINTS: string[] = [];

/**
 * The player's "Challenge now" request (#1894), one answer for the whole site.
 * The first question only reads; while a request runs every question is a
 * check, which takes it further.
 *
 * `ask`: read it when nothing is known yet. `poll`: keep checking, in a tab in
 * the background too. One place on the page polls: the bar.
 */
export function useChallenge({
	ask,
	poll = false,
}: {
	ask: boolean;
	poll?: boolean;
}) {
	const queryClient = useQueryClient();
	return useQuery<ChallengeState>({
		enabled: (query) => ask || isAsked(query.state.data),
		queryFn: () =>
			isAsked(queryClient.getQueryData<ChallengeState>(CHALLENGE_QUERY_KEY))
				? api.post<ChallengeState>(`${CHALLENGE_PATH}/check`)
				: api.get<ChallengeState>(CHALLENGE_PATH),
		queryKey: CHALLENGE_QUERY_KEY,
		refetchInterval: livePoll<ChallengeState>(
			(data) => (poll && isAsked(data) ? CHECK_EVERY_MS : false),
			{ unseen: CHECK_EVERY_MS }
		),
		refetchIntervalInBackground: true,
		staleTime: CHECK_EVERY_MS,
	});
}

/** The maps and missions our servers can run now. */
export const useChallengeTargets = () =>
	useQuery<ChallengeTargets>({
		queryFn: () => api.get<ChallengeTargets>(`${CHALLENGE_PATH}/targets`),
		queryKey: TARGETS_QUERY_KEY,
		staleTime: TARGETS_STALE_MS,
	});

/** An answer on its way is older than the one a press brings. */
function useSetChallenge() {
	const queryClient = useQueryClient();
	return async (state: ChallengeState | undefined) => {
		await queryClient.cancelQueries({ queryKey: CHALLENGE_QUERY_KEY });
		if (state) {
			queryClient.setQueryData(CHALLENGE_QUERY_KEY, state);
			// A request ends the player's place in the server queue.
			queryClient.invalidateQueries({ queryKey: ["servers", "queue"] });
		} else {
			queryClient.setQueryData<ChallengeState>(CHALLENGE_QUERY_KEY, (old) =>
				old ? { ...old, joinedAt: null, match: null, state: "idle" } : old
			);
		}
		// The leader's server is the party's too (#2202).
		queryClient.invalidateQueries({ queryKey: ["servers", "party"] });
		queryClient.invalidateQueries({ queryKey: WANTS_KEY });
	};
}

/** Asks for a place. The nearest server is picked by the player's own ping. */
export function useStartChallenge() {
	const setChallenge = useSetChallenge();
	const { data: targets } = useChallengeTargets();
	const points = useMemo(() => pingPoints(targets), [targets]);
	const { serverPings } = platform();
	const { readings } = usePings(serverPings ? NO_POINTS : points);
	return useMutation({
		mutationFn: async (ask: {
			target: ChallengeTarget;
			title: string;
			/** What it is for: a map, a contract or a record (an `interestedKey`). */
			wants?: string;
		}) =>
			api.post<ChallengeState>(CHALLENGE_PATH, {
				...ask,
				pings: (await serverPings?.()) ?? pingsOf(targets, readings),
			} satisfies ChallengeInput),
		onError: (error) =>
			toast.error(errorMessage(error, "The server could not be asked.")),
		onSuccess: (state) => setChallenge(state),
	});
}

export function useLeaveChallenge() {
	const setChallenge = useSetChallenge();
	return useMutation({
		mutationFn: () => api.post<{ ok: true }>(`${CHALLENGE_PATH}/leave`),
		onError: (error) =>
			toast.error(errorMessage(error, "The request could not be ended.")),
		onSuccess: () => setChallenge(undefined),
	});
}
