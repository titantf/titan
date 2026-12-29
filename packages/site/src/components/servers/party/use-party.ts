"use client";

import type { ChallengeState } from "@hype/contracts/challenge-now";
import type { PickTargets } from "@hype/contracts/interested";
import type {
	Party,
	PartyJoinInput,
	PartySettingsInput,
	PartyState,
} from "@hype/contracts/party";
import type { ServerQueueState } from "@hype/contracts/server-queue";
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";

import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { isAsked } from "../challenge-now/challenge-model";
import { useChallenge } from "../challenge-now/use-challenge";
import { WANTS_KEY } from "../interested/wants-key";
import { CHECK_EVERY_MS, isQueued } from "../queue/queue-model";
import { useServerQueue } from "../queue/use-queue";
import { myselfIn, partyNews, placesLeft, type Waits } from "./party-model";
import { showParty } from "./show-party";

const PARTY_PATH = "/api/servers/party";
export const PARTY_QUERY_KEY = ["servers", "party"] as const;
const QUEUE_KEY = ["servers", "queue"] as const;
const CHALLENGE_KEY = ["servers", "challenge"] as const;
const TARGETS_QUERY_KEY = ["servers", "pick-targets"] as const;
const TARGETS_STALE_MS = 60_000;
/** Often enough that the others don't see the player as away. */
const UNSEEN_CHECK_MS = 30_000;

const partyIn = (queryClient: QueryClient): Party | null =>
	queryClient.getQueryData<PartyState>(PARTY_QUERY_KEY)?.party ?? null;

/**
 * The leader started something, here or on another device: the player's own
 * place is asked for until it is there.
 */
function followPlay(queryClient: QueryClient, party: Party | null) {
	if (!party?.play) {
		return;
	}
	if (party.play.kind === "challenge" && party.leading) {
		const known = queryClient.getQueryData<ChallengeState>(CHALLENGE_KEY);
		if (!isAsked(known)) {
			queryClient.invalidateQueries({ queryKey: CHALLENGE_KEY });
		}
		return;
	}
	const known = queryClient.getQueryData<ServerQueueState>(QUEUE_KEY);
	if (!isQueued(known)) {
		queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
	}
}

/** "I am still here": keeps the place, and says what others changed. */
async function check(queryClient: QueryClient): Promise<PartyState> {
	const before = partyIn(queryClient);
	if (!before) {
		return api.get<PartyState>(PARTY_PATH);
	}
	const state = await api.post<PartyState>(`${PARTY_PATH}/check`);
	followPlay(queryClient, state.party);
	// A press of their own in the meantime is no news to them.
	const news =
		partyIn(queryClient)?.id === before.id
			? partyNews(before, state.party)
			: null;
	if (news) {
		toast.info(news);
	}
	return state;
}

/**
 * The player's party and their invites (#2202), one answer for the whole
 * site. The first question only reads; while in a party every question is a
 * check, which keeps their place.
 *
 * `poll`: keep checking, in a tab in the background too. One place on the page
 * polls: the bar.
 */
export function useParty({ poll = false }: { poll?: boolean } = {}) {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	return useQuery<PartyState>({
		enabled: Boolean(me),
		queryFn: () => check(queryClient),
		queryKey: PARTY_QUERY_KEY,
		refetchInterval: livePoll<PartyState>(
			(data) => (poll && data?.party ? CHECK_EVERY_MS : false),
			{ unseen: UNSEEN_CHECK_MS }
		),
		refetchIntervalInBackground: true,
		staleTime: CHECK_EVERY_MS,
	});
}

/** The place in the queue or the line of "Challenge now" the party has. */
export function useWaits(): Waits {
	const { data: queue } = useServerQueue({ ask: false });
	const { data: challenge } = useChallenge({ ask: false });
	return { challenge, queue };
}

/** An answer on its way is older than the one a press brings. */
function useSetParty() {
	const queryClient = useQueryClient();
	return async (state: PartyState) => {
		await queryClient.cancelQueries({ queryKey: PARTY_QUERY_KEY });
		queryClient.setQueryData(PARTY_QUERY_KEY, state);
		queryClient.invalidateQueries({ queryKey: WANTS_KEY });
	};
}

/** One press on the party: the answer is the whole party as it is now. */
function usePartyPress<Body = void>(path: string, failed: string) {
	const setParty = useSetParty();
	return useMutation({
		mutationFn: (body: Body) =>
			api.post<PartyState>(`${PARTY_PATH}${path}`, body ?? undefined),
		onError: (error) => toast.error(errorMessage(error, failed)),
		onSuccess: setParty,
	});
}

export const useStartParty = () =>
	usePartyPress<PartySettingsInput>("", "Your party did not start.");
/** "Start a party" on the Play page; in one already it leads there. */
export function useGoToParty() {
	const start = useStartParty();
	const party = useParty().data?.party ?? null;
	return {
		busy: start.isPending,
		label: party ? "Your party" : "Start a party",
		press: () =>
			party ? showParty() : start.mutate({}, { onSuccess: showParty }),
	};
}

export const usePartySettings = () =>
	usePartyPress<PartySettingsInput>("/settings", "This did not change.");
export const useLeaveParty = () =>
	usePartyPress("/leave", "You could not leave the party.");
export const useAnswerRequest = () =>
	usePartyPress<{ accept: boolean; steamId: string }>(
		"/requests",
		"The answer was not sent."
	);
export const useCancelRequest = () =>
	usePartyPress<{ id: string }>(
		"/requests/cancel",
		"This did not change. Try again."
	);
export const useDeclineInvite = () =>
	usePartyPress<{ id: string }>("/invites/decline", "The answer was not sent.");
export const useRemoveMember = () =>
	usePartyPress<{ steamId: string }>(
		"/remove",
		"They could not be removed. Try again."
	);
export const useHandOverLead = () =>
	usePartyPress<{ steamId: string }>(
		"/lead",
		"The leader did not change. Try again."
	);

/** A new code and link; the old ones stop working. */
export const useNewCode = () =>
	usePartyPress("/code", "The code did not change. Try again.");

/** Ready, shown with the press. */
export function useSetReady(steamId: string | null) {
	const queryClient = useQueryClient();
	const setParty = useSetParty();
	return useMutation({
		mutationFn: (ready: boolean) =>
			api.post<PartyState>(`${PARTY_PATH}/ready`, { ready }),
		onError: (error, _ready, before) => {
			queryClient.setQueryData(PARTY_QUERY_KEY, before);
			toast.error(errorMessage(error, "This did not change. Try again."));
		},
		onMutate: async (ready) => {
			await queryClient.cancelQueries({ queryKey: PARTY_QUERY_KEY });
			const before = queryClient.getQueryData<PartyState>(PARTY_QUERY_KEY);
			queryClient.setQueryData<PartyState>(PARTY_QUERY_KEY, (old) =>
				old?.party
					? {
							...old,
							party: {
								...old.party,
								members: old.party.members.map((member) =>
									member.steamId === steamId && !member.leader
										? { ...member, ready }
										: member
								),
							},
						}
					: old
			);
			return before;
		},
		onSuccess: setParty,
	});
}

/** Whether the viewer can invite this player: signed in, not there already. */
export function useCanInvite(steamId: string): boolean {
	const { data: me } = useMe();
	const party = useParty().data?.party ?? null;
	return (
		Boolean(me) &&
		me?.profile?.steamId !== steamId &&
		(party === null ||
			(placesLeft(party) > 0 && myselfIn(party, steamId) === null))
	);
}

/** Invite one player; without a party this starts one. */
export function useInviteToParty(onDone?: () => void) {
	const setParty = useSetParty();
	return useMutation({
		mutationFn: ({ steamId }: { name?: string; steamId: string }) =>
			api.post<PartyState>(`${PARTY_PATH}/invites`, { steamId }),
		onError: (error) =>
			toast.error(errorMessage(error, "The invite was not sent. Try again.")),
		// The menu is gone by now: say that it runs (#1533).
		onMutate: ({ steamId }) => {
			toast.loading("Sending the invite", { id: `party-invite-${steamId}` });
		},
		onSettled: (_data, _error, { steamId }) => {
			toast.dismiss(`party-invite-${steamId}`);
		},
		onSuccess: (state, { name }) => {
			toast.success(`Party invite sent${name ? ` to ${name}` : ""}.`);
			onDone?.();
			return setParty(state);
		},
	});
}

const isSwitch = (error: unknown) =>
	error instanceof ApiError && error.code === "PARTY_SWITCH";

/**
 * Join a party, or ask to. In a party with others already the server asks
 * first: `switching` is then open, and `confirm` leaves the one for the other.
 */
export function useJoinParty(onDone?: (state: PartyState) => void) {
	const setParty = useSetParty();
	const [switching, setSwitching] = useState<PartyJoinInput | null>(null);
	const join = useMutation({
		mutationFn: (input: PartyJoinInput) =>
			api.post<PartyState>(`${PARTY_PATH}/join`, input),
		onError: (error, input) => {
			if (isSwitch(error)) {
				setSwitching(input);
			} else {
				toast.error(errorMessage(error, "You could not join. Try again."));
			}
		},
		onSuccess: async (state) => {
			await setParty(state);
			onDone?.(state);
		},
	});
	return {
		close: () => setSwitching(null),
		confirm: () => {
			if (switching) {
				join.mutate({ ...switching, leave: true });
			}
		},
		isPending: join.isPending,
		join: join.mutate,
		switching: switching !== null,
	};
}

/** Everything there is to pick, read when a picker opens. */
export const usePickTargets = (ask: boolean) =>
	useQuery<PickTargets>({
		enabled: ask,
		queryFn: () => api.get<PickTargets>("/api/servers/interested/targets"),
		queryKey: TARGETS_QUERY_KEY,
		staleTime: TARGETS_STALE_MS,
	});

/** The few of them that the tiles of an empty list can show. */
export const usePickTiles = () =>
	useQuery<PickTargets>({
		queryFn: () =>
			api.get<PickTargets>("/api/servers/interested/targets", {
				for: "tiles",
			}),
		queryKey: [...TARGETS_QUERY_KEY, "tiles"],
		staleTime: TARGETS_STALE_MS,
	});
