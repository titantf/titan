"use client";

// What the web reads of guild and group chats (#1964). The live topics
// `group-chats` and `group-typing` read these keys again. A chat's own keys
// hold its id, also the guild chat's, whose address is `guild`.
import { CHAT_TYPING_VISIBLE_SECONDS } from "@hype/contracts/chat-limits";
import type {
	GroupChat,
	GroupChatCard,
	GroupChatInvite,
	GroupChatList,
	GroupChatMembers,
	GroupChatRow,
	GroupMessage,
	GroupMessageReads,
	GroupTyping,
} from "@hype/contracts/group-chats";
import {
	type QueryClient,
	type QueryKey,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import { useRef } from "react";

import type { AuthorSummary } from "@/components/social/types";
import { api, withQuery } from "@/lib/api-client";
import {
	GROUP_CHATS_KEY,
	groupChatKey,
	groupTypingKey,
	NEWS_KEY,
} from "@/lib/live/query-keys";
import { livePoll, pollInterval } from "@/lib/query-policy";

import {
	LIST_POLL_MS,
	OPEN_POLL_MS,
	useReadOnView,
	useSendTo,
} from "../message-queries";
import { chatAddress, typingDue } from "./group-text";

export type ChatCard = GroupChatCard;
export type ChatView = GroupChat<AuthorSummary>;
export type ChatListView = GroupChatList<AuthorSummary>;
export type ChatRowView = GroupChatRow<AuthorSummary>;
export type ChatInviteView = GroupChatInvite<AuthorSummary>;
export type ChatMessageView = GroupMessage<AuthorSummary>;
export type ChatMembersView = GroupChatMembers<AuthorSummary>;

export const GROUP_CHATS_PATH = "/api/social/group-chats";
export const chatPath = (ref: string) => `${GROUP_CHATS_PATH}/${ref}`;

/** Where a chat is: its address and its id. */
export type ChatPlace = Pick<ChatCard, "id" | "ref">;

export const messagesKey = (id: string) =>
	[...groupChatKey(id), "messages"] as const;

/** Drops what was read of a chat the viewer left; the list is read again. */
export function forgetChat(queryClient: QueryClient, id: string): void {
	queryClient.removeQueries({ queryKey: groupChatKey(id) });
	queryClient.removeQueries({ queryKey: groupTypingKey(id) });
	queryClient.invalidateQueries({ queryKey: GROUP_CHATS_KEY });
}

/** The list of chats. `initial` is what the page read. */
export function useGroupChats(initial?: ChatListView) {
	return useQuery({
		initialData: initial,
		// Asked again at once, as the inbox is (useInbox).
		initialDataUpdatedAt: 0,
		queryFn: () => api.get<ChatListView>(GROUP_CHATS_PATH),
		queryKey: GROUP_CHATS_KEY,
		refetchInterval: livePoll(LIST_POLL_MS),
	});
}

/** One chat, newest page first. `initial` is what the page read. */
export function useGroupChat(initial: ChatView) {
	const { id, ref } = initial.chat;
	return useInfiniteQuery({
		getNextPageParam: (last: ChatView) => last.nextBefore ?? undefined,
		initialData: { pageParams: [undefined], pages: [initial] },
		initialPageParam: undefined as number | undefined,
		queryFn: ({ pageParam }) =>
			api.get<ChatView>(chatPath(ref), { before: pageParam }),
		queryKey: messagesKey(id),
		refetchInterval: livePoll(OPEN_POLL_MS),
		// A message, or being removed, while the page still loads has no
		// listener yet, so the open page asks once itself.
		refetchOnMount: "always",
	});
}

export function useGroupMembers({ id, ref }: ChatPlace) {
	return useQuery({
		queryFn: () => api.get<ChatMembersView>(`${chatPath(ref)}/members`),
		queryKey: [...groupChatKey(id), "members"],
	});
}

/** Who read one of the viewer's messages; read when the list opens. */
export function useMessageReads({ id, ref }: ChatPlace, messageId: string) {
	return useQuery({
		queryFn: () =>
			api.get<GroupMessageReads<AuthorSummary>>(
				`${chatPath(ref)}/messages/${messageId}/reads`
			),
		queryKey: [...groupChatKey(id), "reads", messageId],
		// A refusal (read ticks off) is an answer, not a hiccup.
		retry: false,
	});
}

/** Who writes now. A name that is not sent again goes away by itself. */
export function useGroupTyping({ id, ref }: ChatPlace) {
	return useQuery({
		queryFn: () =>
			api.get<GroupTyping<AuthorSummary>>(`${chatPath(ref)}/typing`),
		queryKey: groupTypingKey(id),
		refetchInterval: ({ state }) =>
			pollInterval(
				state.data?.items.length ? CHAT_TYPING_VISIBLE_SECONDS * 1000 : false,
				state
			),
	});
}

/** Tells the chat that the viewer writes, at most once every few seconds. */
export function useTypingSignal(ref: string) {
	const lastSent = useRef(0);
	return (text: string) => {
		const now = Date.now();
		if (typingDue(text, lastSent.current, now)) {
			lastSent.current = now;
			// Only a hint for the others: nothing to say when it is lost.
			api.post<unknown>(`${chatPath(ref)}/typing`).catch(() => undefined);
		}
	};
}

/**
 * Sends to the chat that is open. The address `guild` is another chat after
 * the viewer changed guild, so the id goes with it: the server then refuses
 * what was written for the old guild (#6691).
 */
export const useSendGroupMessage = ({ id, ref }: ChatPlace) =>
	useSendTo<ChatMessageView, ChatView>({
		listKey: GROUP_CHATS_KEY,
		path: withQuery(`${chatPath(ref)}/messages`, { chatId: id }),
		queryKey: messagesKey(id),
	});

export function useReadGroupChat(
	{ id, ref }: ChatPlace,
	newest: number | undefined,
	unread: number
) {
	const refresh: readonly QueryKey[] = [
		GROUP_CHATS_KEY,
		messagesKey(id),
		NEWS_KEY,
	];
	useReadOnView({
		href: chatAddress(ref),
		newest,
		path: chatPath(ref),
		refresh,
		unread,
	});
}
