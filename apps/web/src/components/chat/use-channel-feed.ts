"use client";

import type {
	ChatAuthor,
	ChatMessage,
	MessagesResponse,
	OpenChannelResponse,
} from "@hype/contracts/chat";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import type { Typist } from "./chat-stream";
import {
	addTypist,
	applyPresence,
	dropTypist,
	laterId,
	liveTypists,
} from "./chat-stream";
import type { Entry } from "./message-list";
import { freshEntries, messageEntry, unseenMessages } from "./message-list";
import type { ChatStreamHandlers } from "./use-chat-stream";
import { useChatStream } from "./use-chat-stream";

/** Poll interval while the tab is visible (only while the stream is down). */
export const POLL_MS = 3000;
/**
 * Poll interval while the tab is hidden: background tabs only need to notice
 * that something happened (for the "New messages" marker); returning to the
 * tab refetches immediately.
 */
export const HIDDEN_POLL_MS = 60_000;

export const pollInterval = (hidden: boolean): number =>
	hidden ? HIDDEN_POLL_MS : POLL_MS;

interface Cursor {
	after: string | null;
	before: string | null;
	eventsAfter: string | null;
}

/** True when the user is not looking at the page. */
const isAway = () => document.hidden || !document.hasFocus();

/** A read that carries only join/leave lines. */
const eventsOnly = (events: MessagesResponse["events"]): MessagesResponse => ({
	cursor: { after: null, before: null, eventsAfter: null },
	emotes: {},
	events,
	hasMore: false,
	items: [],
});

/**
 * State of one open channel: the initial load, the live stream (polling only
 * while the stream is down), history paging, the unread marker, who is
 * typing and who is playing.
 */
export function useChannelFeed(channelId: string) {
	const { data: me } = useMe();
	const selfSteamId = me?.user.steamId ?? null;
	const [entries, setEntries] = useState<Entry[]>([]);
	const [emotes, setEmotes] = useState<Record<string, string>>({});
	const [hasMore, setHasMore] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [ready, setReady] = useState(false);
	const [players, setPlayers] = useState<ChatAuthor[]>([]);
	const [typists, setTypists] = useState<Typist[]>([]);

	const seen = useRef(new Set<string>());
	const cursor = useRef<Cursor>({
		after: null,
		before: null,
		eventsAfter: null,
	});
	const markerShown = useRef<boolean>(false);
	/** Set when the user left the tab; the next new line may show the marker. */
	const wasAway = useRef<boolean>(false);

	useEffect(() => {
		const leave = () => {
			if (isAway()) {
				wasAway.current = true;
			}
		};
		document.addEventListener("visibilitychange", leave);
		window.addEventListener("blur", leave);
		return () => {
			document.removeEventListener("visibilitychange", leave);
			window.removeEventListener("blur", leave);
		};
	}, []);

	// Typing notices expire on their own.
	useEffect(() => {
		if (typists.length === 0) {
			return;
		}
		const wait = Math.min(...typists.map((t) => t.until)) - Date.now();
		const timer = setTimeout(
			() => setTypists((list) => liveTypists(list, Date.now())),
			Math.max(wait, 0) + 50
		);
		return () => clearTimeout(timer);
	}, [typists]);

	const open = useQuery({
		queryFn: () =>
			api.get<OpenChannelResponse>(
				`/api/chat/channels/${encodeURIComponent(channelId)}`
			),
		queryKey: ["chat", "open", channelId],
		refetchOnMount: "always",
		staleTime: 0,
	});

	// Seed state once from the initial load.
	const openData = open.data;
	useEffect(() => {
		const data = openData;
		if (!data || ready) {
			return;
		}
		seen.current = new Set(data.items.map((m) => m.id));
		cursor.current = {
			after: data.cursor.after,
			before: data.cursor.before,
			eventsAfter: data.cursor.eventsAfter,
		};
		setEntries(data.items.map(messageEntry));
		setEmotes(data.emotes);
		setHasMore(data.hasMore);
		setPlayers(data.players);
		setReady(true);
	}, [openData, ready]);

	/** Append new lines, with the "New messages" marker if the user is away. */
	const appendFresh = useCallback(
		(fresh: Entry[], newEmotes: Record<string, string>) => {
			const away = isAway() || wasAway.current;
			if (!isAway()) {
				wasAway.current = false;
			}
			if (fresh.length === 0) {
				return;
			}
			const hasOthers = fresh.some((e) => e.kind === "msg" && !e.msg.mine);
			if (away && hasOthers && !markerShown.current) {
				markerShown.current = true;
				fresh.unshift({ id: `marker:${Date.now()}`, kind: "marker" });
			}
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			setEntries((prev) => [...prev, ...fresh]);
		},
		[]
	);

	/** Apply a poll or catch-up read: cursors, new lines, players. */
	const applyRead = useCallback(
		(data: MessagesResponse) => {
			cursor.current.after = data.cursor.after ?? cursor.current.after;
			cursor.current.eventsAfter =
				data.cursor.eventsAfter ?? cursor.current.eventsAfter;
			for (const ev of data.events) {
				setPlayers((list) => applyPresence(list, ev));
			}
			appendFresh(freshEntries(data, seen.current), data.emotes);
		},
		[appendFresh]
	);

	const readNew = useCallback(
		() =>
			api.get<MessagesResponse>("/api/chat/messages", {
				after: cursor.current.after,
				channel: channelId,
				eventsAfter: cursor.current.eventsAfter,
			}),
		[channelId]
	);

	const handlers = useMemo<ChatStreamHandlers>(
		() => ({
			onDelete: ({ id }) =>
				setEntries((prev) => prev.filter((e) => e.id !== id)),
			onMessage: ({ emotes: newEmotes, item }) => {
				cursor.current.after = laterId(cursor.current.after, item.id);
				setTypists((list) => dropTypist(list, item.author.steamId));
				appendFresh(unseenMessages([item], seen.current), newEmotes);
			},
			onPresence: ({ item }) => {
				cursor.current.eventsAfter = item.at;
				applyRead(eventsOnly([item]));
			},
			// The stream could not replay the gap: read it the way a poll does.
			onResync: () => {
				readNew()
					.then(applyRead)
					.catch(() => undefined);
			},
			onTyping: (data) =>
				setTypists((list) => addTypist(list, data, Date.now(), selfSteamId)),
		}),
		[appendFresh, applyRead, readNew, selfSteamId]
	);

	const status = useChatStream({
		channelId,
		enabled: ready,
		handlers,
		live: openData?.cursor.live ?? null,
	});

	const { data: pollData } = useQuery({
		enabled: ready && status === "fallback",
		queryFn: readNew,
		queryKey: ["chat", "poll", channelId],
		// Also evaluated while a linked channel renders on the server.
		refetchInterval: () =>
			pollInterval(typeof document !== "undefined" && document.hidden),
		refetchIntervalInBackground: true,
		refetchOnWindowFocus: "always",
		retry: false,
		staleTime: 0,
	});

	useEffect(() => {
		if (pollData) {
			applyRead(pollData);
		}
	}, [pollData, applyRead]);

	/**
	 * Page back through history. `beforePrepend` runs right before the older
	 * messages are inserted (to anchor the scroll position).
	 */
	const loadOlder = useCallback(
		async (beforePrepend?: () => void): Promise<void> => {
			if (!cursor.current.before || loadingOlder) {
				return;
			}
			setLoadingOlder(true);
			try {
				const data = await api.get<MessagesResponse>("/api/chat/messages", {
					before: cursor.current.before,
					channel: channelId,
				});
				cursor.current.before = data.cursor.before ?? cursor.current.before;
				const older = unseenMessages(data.items, seen.current);
				beforePrepend?.();
				setEmotes((prev) => ({ ...prev, ...data.emotes }));
				setEntries((prev) => [...older, ...prev]);
				setHasMore(data.hasMore);
			} catch {
				toast.error("Could not load older messages.");
			} finally {
				setLoadingOlder(false);
			}
		},
		[channelId, loadingOlder]
	);

	/** Add the viewer's own message (from the POST response) once. */
	const appendOwn = useCallback(
		(item: ChatMessage, newEmotes: Record<string, string>) => {
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			cursor.current.after = laterId(cursor.current.after, item.id);
			if (!seen.current.has(item.id)) {
				seen.current.add(item.id);
				setEntries((prev) => [...prev, messageEntry(item)]);
			}
		},
		[]
	);

	const removeEntry = useCallback(
		(id: string) => setEntries((prev) => prev.filter((e) => e.id !== id)),
		[]
	);

	/** The user read the new messages: drop the marker. */
	const clearMarker = useCallback(() => {
		if (!markerShown.current) {
			return;
		}
		markerShown.current = false;
		setEntries((prev) => prev.filter((e) => e.kind !== "marker"));
	}, []);

	return {
		appendOwn,
		clearMarker,
		emotes,
		entries,
		hasMore,
		loadingOlder,
		loadOlder,
		open,
		players,
		ready,
		removeEntry,
		status,
		typists,
	};
}
