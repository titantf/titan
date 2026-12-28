"use client";

import type {
	InterestedJoin,
	InterestedList,
	InterestedState,
} from "@hype/contracts/interested";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useInGame } from "@/hooks/use-in-game";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { NOTIFICATIONS_KEY } from "@/lib/live/query-keys";
import { platform } from "@/lib/platform";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { announceJoin } from "../announce-join";
import {
	INTERESTED_POLL_MS,
	type Want,
	withInterest,
	withRow,
	withWant,
} from "./interested-model";
import { useStartWanted } from "./use-start-wanted";
import { WANTS_KEY } from "./wants-key";

const INTERESTED_PATH = "/api/servers/interested";
/** While a server gets ready or is full, Join can come back any moment. */
const WAITING_POLL_MS = 5000;

const LIST_KEY = [...WANTS_KEY, "list"] as const;
const stateKey = (target: string) => [...WANTS_KEY, target] as const;
const joinKey = (target: string) =>
	["servers", "interested-join", target] as const;

const readJoin = (target: string) =>
	api.get<InterestedJoin>(`${INTERESTED_PATH}/join`, { target });

/**
 * Who wants to play `target` (an `interestedKey`) right now (#1922); `initial`
 * is the answer a server page read.
 */
export const useInterested = (
	target: string,
	initial?: InterestedState | undefined
) =>
	useQuery<InterestedState>({
		initialData: initial,
		queryFn: () => api.get<InterestedState>(INTERESTED_PATH, { target }),
		queryKey: stateKey(target),
		refetchInterval: livePoll<InterestedState>(() => INTERESTED_POLL_MS),
		staleTime: WAITING_POLL_MS,
	});

/** Everything players want to play now (#2202), one answer for the page. */
export const useInterestedList = () =>
	useQuery<InterestedList>({
		queryFn: () => api.get<InterestedList>(`${INTERESTED_PATH}/list`),
		queryKey: LIST_KEY,
		refetchInterval: livePoll<InterestedList>(() => INTERESTED_POLL_MS),
		staleTime: WAITING_POLL_MS,
	});

/** Puts the player on the list for something, or takes them off again. */
export function useSetInterested() {
	const queryClient = useQueryClient();
	const steamId = useMe().data?.profile?.steamId ?? null;
	const save = useInstantSave<Want, InterestedState>({
		failed: ({ on }) =>
			on ? "You are not on the list" : "You are still on the list",
		refresh: () => {
			// Their notice is in the bell already when there are enough.
			queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
			// Join shows with the tap, so it may have asked before the save.
			queryClient.invalidateQueries({
				queryKey: ["servers", "interested-join"],
			});
		},
		save: ({ on, state }) =>
			api.post<InterestedState>(
				on ? INTERESTED_PATH : `${INTERESTED_PATH}/leave`,
				{ target: state.target }
			),
		scope: ["interested"],
		views: (_client, { state }) => [
			instantView<InterestedState, Want, InterestedState>({
				queryKey: stateKey(state.target),
				saved: (_state, _want, answer) => answer,
				show: (old, want) => withInterest(old, want),
			}),
			instantView<InterestedList, Want, InterestedState>({
				queryKey: LIST_KEY,
				saved: (list, _want, answer) => withRow(list, answer),
				show: withWant,
			}),
		],
	});
	return {
		save,
		set: (state: InterestedState, on: boolean) =>
			save.mutate({ on, state, steamId }),
	};
}

/** Where the Join button goes right now. */
export const useInterestedJoin = (target: string) =>
	useQuery<InterestedJoin>({
		queryFn: () => readJoin(target),
		queryKey: joinKey(target),
		refetchInterval: livePoll<InterestedJoin>((data) =>
			data?.state === "starting" || data?.state === "full"
				? WAITING_POLL_MS
				: INTERESTED_POLL_MS
		),
		staleTime: WAITING_POLL_MS,
	});

const LATER = {
	full: {
		description: "Press Join now again when a place is free.",
		title: "Every server with it is full",
	},
	none: {
		description: "You are on the list. We tell you when there is a game.",
		title: "There is no game to join yet",
	},
	starting: {
		description: "Press Join now again in a minute.",
		title: "A server is getting ready for it",
	},
} as const;

/**
 * "Join now": to the server where the players meet, or a server of its own
 * when none has it on. When there is nothing to join this moment the player is
 * put on the list, so the press always does something.
 */
export function useJoinWanted(state: InterestedState) {
	const inGame = useInGame();
	const start = useStartWanted(state.target);
	const { set } = useSetInterested();
	const ask = useMutation({
		mutationFn: () => readJoin(state.target),
		onError: (error) =>
			toast.error(errorMessage(error, "You could not join. Try again.")),
		onSuccess: (join) => {
			if (join.state === "ready") {
				// The game's own browser cannot open a connect link.
				if (inGame) {
					toast.info(`Type !servers in chat to go to ${join.server}.`);
					return;
				}
				if (announceJoin()) {
					platform().joinServer(join.connectUrl);
				}
				return;
			}
			if (join.state === "start" && join.play) {
				start.press({ play: join.play, title: join.title });
				return;
			}
			const { description, title } =
				LATER[join.state === "start" ? "none" : join.state];
			toast.info(title, { description });
			if (!state.mine) {
				set(state, true);
			}
		},
	});
	return { busy: ask.isPending || start.busy, press: () => ask.mutate() };
}
