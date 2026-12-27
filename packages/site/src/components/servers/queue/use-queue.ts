"use client";

import type {
	ServerQueueJoinInput,
	ServerQueueState,
} from "@hype/contracts/server-queue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { WANTS_KEY } from "../interested/wants-key";
import { CHECK_EVERY_MS, isQueued } from "./queue-model";

const QUEUE_PATH = "/api/servers/queue";
const QUEUE_QUERY_KEY = ["servers", "queue"] as const;

/**
 * The player's place in the server queue (#510), one answer for the whole
 * site. The first question only reads; while queued every question is a
 * check, which keeps the place and matches.
 *
 * `ask`: read it when nothing is known yet. `poll`: keep checking, in a tab in
 * the background too. One place on the page polls: the bar.
 */
export function useServerQueue({
	ask,
	poll = false,
}: {
	ask: boolean;
	poll?: boolean;
}) {
	const queryClient = useQueryClient();
	return useQuery<ServerQueueState>({
		enabled: (query) => ask || isQueued(query.state.data),
		queryFn: () =>
			isQueued(queryClient.getQueryData<ServerQueueState>(QUEUE_QUERY_KEY))
				? api.post<ServerQueueState>(`${QUEUE_PATH}/check`)
				: api.get<ServerQueueState>(QUEUE_PATH),
		queryKey: QUEUE_QUERY_KEY,
		refetchInterval: livePoll<ServerQueueState>(
			(data) => (poll && isQueued(data) ? CHECK_EVERY_MS : false),
			{ unseen: CHECK_EVERY_MS }
		),
		refetchIntervalInBackground: true,
		staleTime: CHECK_EVERY_MS,
	});
}

/** An answer on its way is older than the one a press brings. */
function useSetQueue() {
	const queryClient = useQueryClient();
	return async (state: ServerQueueState | undefined) => {
		await queryClient.cancelQueries({ queryKey: QUEUE_QUERY_KEY });
		if (state) {
			queryClient.setQueryData(QUEUE_QUERY_KEY, state);
		} else {
			queryClient.setQueryData<ServerQueueState>(QUEUE_QUERY_KEY, (old) =>
				old ? { ...old, joinedAt: null, match: null, state: "idle" } : old
			);
		}
		// The leader's place is the party's too (#2202).
		queryClient.invalidateQueries({ queryKey: ["servers", "party"] });
		queryClient.invalidateQueries({ queryKey: WANTS_KEY });
	};
}

export function useJoinQueue() {
	const setQueue = useSetQueue();
	return useMutation({
		mutationFn: (body: ServerQueueJoinInput) =>
			api.post<ServerQueueState>(QUEUE_PATH, body),
		onError: (error) =>
			toast.error(errorMessage(error, "You could not join the queue.")),
		onSuccess: (state) => setQueue(state),
	});
}

export function useLeaveQueue() {
	const setQueue = useSetQueue();
	return useMutation({
		mutationFn: () => api.post<{ ok: true }>(`${QUEUE_PATH}/leave`),
		onError: (error) =>
			toast.error(errorMessage(error, "You could not leave the queue.")),
		onSuccess: () => setQueue(undefined),
	});
}
