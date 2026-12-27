"use client";

import type { Party, PartyState } from "@hype/contracts/party";
import type { PartyChat } from "@hype/contracts/party-chat";
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { PARTY_QUERY_KEY } from "./use-party";

const CHAT_PATH = "/api/servers/party/chat";
/** A chat on screen asks this often. */
const CHAT_EVERY_MS = 3000;

const keyOf = (partyId: string) => ["servers", "party-chat", partyId] as const;

/** The chat of the party; it asks for news while it is on screen. */
export const usePartyChat = (partyId: string, onScreen: boolean) =>
	useQuery<PartyChat>({
		enabled: onScreen,
		queryFn: () => api.get<PartyChat>(CHAT_PATH),
		queryKey: keyOf(partyId),
		refetchInterval: livePoll<PartyChat>(CHAT_EVERY_MS),
	});

export function useWriteToParty(partyId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ key, text }: { key: string; text: string }) =>
			api.post<PartyChat>(CHAT_PATH, { text }, { idempotencyKey: key }),
		onError: (error) =>
			toast.error(errorMessage(error, "The message was not sent. Try again.")),
		onSuccess: async (chat) => {
			await queryClient.cancelQueries({ queryKey: keyOf(partyId) });
			queryClient.setQueryData(keyOf(partyId), chat);
		},
	});
}

const readAll = (queryClient: QueryClient) =>
	queryClient.setQueryData<PartyState>(PARTY_QUERY_KEY, (old) =>
		old?.party
			? {
					...old,
					party: { ...old.party, chat: { ...old.party.chat, unread: 0 } },
				}
			: old
	);

/**
 * Marks the chat read up to its newest line once it is on screen; a tab in
 * the background leaves it unread. Every device of the player then knows.
 */
export function useReadPartyChat(
	{ chat: { last: known, unread } }: Pick<Party, "chat">,
	chat: PartyChat | undefined,
	onScreen: boolean
) {
	const queryClient = useQueryClient();
	const { mutate } = useMutation({
		mutationFn: (line: string) => api.post(`${CHAT_PATH}/read`, { last: line }),
		// A failure stays quiet: it is sent again with the next line or visit.
		onSuccess: async () => {
			// An answer on its way still counts what was read just now.
			await queryClient.cancelQueries({ queryKey: PARTY_QUERY_KEY });
			readAll(queryClient);
		},
	});
	const newest = chat?.items.at(-1);
	const last = newest?.id;
	const seen = !newest || newest.mine || (unread === 0 && last === known);
	useEffect(() => {
		if (!(last && onScreen) || seen) {
			return;
		}
		const read = () => {
			if (document.visibilityState === "visible") {
				document.removeEventListener("visibilitychange", read);
				mutate(last);
			}
		};
		document.addEventListener("visibilitychange", read);
		read();
		return () => document.removeEventListener("visibilitychange", read);
	}, [last, mutate, onScreen, seen]);
}
