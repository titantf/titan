"use client";

// The web client of private messages (#249). Every key starts with
// MESSAGES_KEY, which the live topic `messages` reads again when a message
// arrives or is read on another device. `useSendTo` and `useReadOnView` serve
// the guild and group chats too (groups/group-queries.ts, #1964).
import type {
	Conversation,
	ConversationPage,
	PrivateMessage,
} from "@hype/contracts/private-messages";
import {
	type QueryKey,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { errorToast } from "@/components/social/feedback";
import type { AuthorSummary } from "@/components/social/types";
import { api } from "@/lib/api-client";
import { MESSAGES_KEY, NEWS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { tellHere } from "@/lib/told-here";

import { type Emotes, type MessagePage, showSent } from "./sent-message";

export type InboxPage = ConversationPage<AuthorSummary>;
export type InboxRow = InboxPage["items"][number];
export type ConversationView = Conversation<AuthorSummary>;

const PATH = "/api/social/messages";

/**
 * While the live connection is down: how often the open conversation and the
 * lists beside it are read again.
 */
export const OPEN_POLL_MS = 10_000;
export const LIST_POLL_MS = 30_000;
const inboxKey = [...MESSAGES_KEY, "inbox"] as const;
const conversationKey = (steamId: string) =>
	[...MESSAGES_KEY, "with", steamId] as const;

/** The inbox, the latest message first. `initial` is what the page read. */
export function useInbox(initial?: InboxPage) {
	return useInfiniteQuery({
		getNextPageParam: (last: InboxPage) => last.nextCursor ?? undefined,
		initialData: initial && { pageParams: [undefined], pages: [initial] },
		// Shown at once, asked again at once: a message that comes while the
		// page still loads has no listener yet.
		initialDataUpdatedAt: 0,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => api.get<InboxPage>(PATH, { cursor: pageParam }),
		queryKey: inboxKey,
		refetchInterval: livePoll(LIST_POLL_MS),
	});
}

/** The messages with one player, newest page first. */
export function useConversation(steamId: string, initial?: ConversationView) {
	return useInfiniteQuery({
		getNextPageParam: (last: ConversationView) => last.nextBefore ?? undefined,
		initialData: initial && { pageParams: [undefined], pages: [initial] },
		initialPageParam: undefined as number | undefined,
		queryFn: ({ pageParam }) =>
			api.get<ConversationView>(`${PATH}/${steamId}`, { before: pageParam }),
		queryKey: conversationKey(steamId),
		refetchInterval: livePoll(OPEN_POLL_MS),
		// What changes while the page still loads has no listener yet, so the
		// open page asks once itself.
		refetchOnMount: "always",
	});
}

/** The emote images of every loaded page. */
export const emotesOf = (
	pages: readonly { emotes: Emotes }[] | undefined
): Emotes => Object.assign({}, ...(pages ?? []).map((page) => page.emotes));

/** One attempt at sending a message. */
export interface SendInput {
	/** The box's key of this attempt (`sendLine`). */
	key: string;
	/** The players picked from the @ list (SteamID64s). */
	mentions: string[];
	text: string;
}

/**
 * Sends a message to `path`. The key belongs to the attempt, so sending the
 * same text again after a lost answer is still one message.
 */
export function useSendTo<
	Message extends { id: string },
	Page extends MessagePage<Message>,
>({
	listKey,
	path,
	queryKey,
}: {
	/** The list that shows the newest message of each conversation. */
	listKey: QueryKey;
	path: string;
	/** The open conversation. */
	queryKey: QueryKey;
}) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ key, mentions, text }: SendInput) =>
			api.post<Message & { emotes: Emotes }>(
				path,
				{ text, ...(mentions.length > 0 ? { mentions } : {}) },
				{ idempotencyKey: key }
			),
		onError: (error) => {
			errorToast(error, "Could not send the message. Try again.");
			// A block or a changed setting: the page then says so.
			queryClient.invalidateQueries({ queryKey });
		},
		onSuccess: (sent) =>
			showSent<Message, Page>(queryClient, { listKey, queryKey }, sent),
	});
}

export const useSendMessage = (steamId: string) =>
	useSendTo<PrivateMessage, ConversationView>({
		listKey: MESSAGES_KEY,
		path: `${PATH}/${steamId}`,
		queryKey: conversationKey(steamId),
	});

/** Marks the change that made a chat read: other counts then follow it. */
export const READ_CHAT_KEY = "read-chat";

/**
 * Marks a conversation read up to its newest message, once the page is on
 * screen: a tab in the background leaves it unread. While it is open, no
 * corner notice covers it to say the same.
 */
export function useReadOnView({
	href,
	newest,
	path,
	refresh,
	unread,
}: {
	/** The page of the conversation, as its notices link it. */
	href: string;
	/** `seq` of the newest message. */
	newest: number | undefined;
	/** The address of the conversation. */
	path: string;
	/** What shows the unread number. */
	refresh: readonly QueryKey[];
	unread: number;
}) {
	const queryClient = useQueryClient();
	const { mutate } = useMutation({
		mutationFn: (seq: number) => api.put<unknown>(`${path}/read`, { seq }),
		mutationKey: [READ_CHAT_KEY],
		// A failure stays quiet: it is sent again with the next message or visit.
		onSuccess: () => {
			for (const queryKey of refresh) {
				queryClient.invalidateQueries({ queryKey });
			}
		},
	});
	useEffect(() => tellHere([href]), [href]);
	useEffect(() => {
		if (!newest || unread === 0) {
			return;
		}
		const read = () => {
			if (document.visibilityState === "visible") {
				document.removeEventListener("visibilitychange", read);
				mutate(newest);
			}
		};
		document.addEventListener("visibilitychange", read);
		read();
		return () => document.removeEventListener("visibilitychange", read);
	}, [mutate, newest, unread]);
}

const READ_REFRESH: readonly QueryKey[] = [MESSAGES_KEY, NEWS_KEY];

export const useReadConversation = (
	steamId: string,
	newest: number | undefined,
	unread: number
) =>
	useReadOnView({
		href: `/messages/${steamId}`,
		newest,
		path: `${PATH}/${steamId}`,
		refresh: READ_REFRESH,
		unread,
	});
