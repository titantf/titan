"use client";

import type {
	ChatAuthor,
	ChatMessage,
	ChatViewers,
	MessagesResponse,
	OpenChannelResponse,
} from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	addTypist,
	applyPresence,
	dropTypist,
	laterId,
	liveTypists,
	type Typist,
} from "@/components/chat/chat-stream";
import { withoutAuthors } from "@/components/chat/message-groups";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { takeAccountReads } from "./chat-reads";
import { AWAY_LINES, keepNewest, READING_LINES } from "./feed-limit";
import {
	byTime,
	type Entry,
	freshEntries,
	messageEntry,
	unseenEvents,
	unseenMaps,
	unseenMessages,
} from "./message-list";
import { catchUpAfter, deletedSince, mergeLines } from "./unread";
import { type ChatStreamHandlers, useChatStream } from "./use-chat-stream";
import { isAway, useUnread } from "./use-unread";

/** Poll interval while the tab is visible (only while the stream is down). */
export const POLL_MS = 3000;
/**
 * Poll interval while the tab is hidden: background tabs only need to notice
 * that something happened (for the "New messages" divider); returning to
 * the tab reads the gap immediately.
 */
export const HIDDEN_POLL_MS = 60_000;
/**
 * Pages (of 50) one catch-up read follows. A gap longer than this is read
 * on by the next catch-up (the next return to the tab or reconnect).
 */
export const CATCH_UP_MAX_PAGES = 20;

export const pollInterval = (hidden: boolean): number =>
	hidden ? HIDDEN_POLL_MS : POLL_MS;

interface Cursor {
	after: string | null;
	before: string | null;
	eventsAfter: string | null;
}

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
 * while the stream is down), the catch-up read after the page was away or
 * the stream reconnected, history paging, the unread divider, who is typing
 * and who is playing. `atBottom` tells whether the viewer has the newest
 * line in view; `folded` that the channel is off the screen (the corner chat's
 * pill), where nothing is read.
 */
export function useChannelFeed(
	channelId: string,
	atBottom: () => boolean,
	folded = false
) {
	const { data: me } = useMe();
	const selfSteamId = me?.user.steamId ?? null;
	const [entries, setEntries] = useState<Entry[]>([]);
	const [emotes, setEmotes] = useState<Record<string, string>>({});
	const [hasMore, setHasMore] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [ready, setReady] = useState(false);
	const [players, setPlayers] = useState<ChatAuthor[]>([]);
	/** Who has the server's chat open on the website (none in Global). */
	const [viewers, setViewers] = useState<ChatViewers | undefined>();
	const [typists, setTypists] = useState<Typist[]>([]);
	/** Players blocked while the channel is open: their lines leave it. */
	const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
	const unread = useUnread(channelId, atBottom, folded);
	const { arrived, back, dismiss, leave, opened } = unread;

	const seen = useRef(new Set<string>());
	const cursor = useRef<Cursor>({
		after: null,
		before: null,
		eventsAfter: null,
	});
	const readyRef = useRef<boolean>(false);
	/** The lines the channel opened with: maybe those of an earlier visit. */
	const openedWith = useRef<ChatMessage[]>([]);
	/** The catch-up read in flight: a second request joins it. */
	const catching = useRef<Promise<void> | null>(null);

	// A channel left open keeps its newest lines only (#1819). Not while someone
	// reads further up: what they look at stays.
	useEffect(() => {
		const away = isAway();
		if (loadingOlder || !(away || atBottom())) {
			return;
		}
		const kept = keepNewest(entries, away ? AWAY_LINES : READING_LINES);
		if (!kept) {
			return;
		}
		for (const id of kept.dropped) {
			seen.current.delete(id);
		}
		if (kept.before) {
			cursor.current.before = kept.before;
			setHasMore(true);
		}
		const gone = new Set(kept.dropped);
		setEntries((prev) => prev.filter((e) => !gone.has(e.id)));
	}, [atBottom, entries, loadingOlder]);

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
		queryFn: async () => {
			const opening = await api.get<OpenChannelResponse>(
				`/api/chat/channels/${encodeURIComponent(channelId)}`
			);
			// Before the lines are shown: the divider goes by these marks.
			takeAccountReads(opening.reads);
			return opening;
		},
		queryKey: ["chat", "open", channelId],
		refetchOnMount: "always",
		staleTime: 0,
	});

	// Seed state once from the initial load. Back on a channel that is what it
	// had last time: the read that follows takes out what was deleted since.
	const openData = open.data;
	useEffect(() => {
		const data = openData;
		if (!data) {
			return;
		}
		if (ready) {
			const gone = new Set(deletedSince(openedWith.current, data));
			if (gone.size > 0) {
				setEntries((prev) => prev.filter((e) => !gone.has(e.id)));
			}
			return;
		}
		openedWith.current = data.items;
		seen.current = new Set(data.items.map((m) => m.id));
		cursor.current = {
			after: data.cursor.after,
			before: data.cursor.before,
			eventsAfter: data.cursor.eventsAfter,
		};
		const first = byTime([
			...data.items.map(messageEntry),
			...unseenEvents(data.events, seen.current),
			...unseenMaps(data.maps, seen.current),
		]);
		setEntries(first);
		opened(first);
		setEmotes(data.emotes);
		setHasMore(data.hasMore);
		setPlayers(data.players);
		setViewers(data.viewers);
		readyRef.current = true;
		setReady(true);
	}, [openData, ready, opened]);

	/** Add new lines in time order (no line twice) and count the unread ones. */
	const appendFresh = useCallback(
		(fresh: Entry[], newEmotes: Record<string, string>) => {
			if (fresh.length === 0) {
				return;
			}
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			setEntries((prev) => mergeLines(prev, fresh));
			arrived(fresh);
		},
		[arrived]
	);

	/** Apply a poll or catch-up read: cursors, new lines, players. */
	const applyRead = useCallback(
		(data: MessagesResponse) => {
			if (data.cursor.after) {
				cursor.current.after = laterId(cursor.current.after, data.cursor.after);
			}
			cursor.current.eventsAfter =
				data.cursor.eventsAfter ?? cursor.current.eventsAfter;
			const global = channelId === GLOBAL_CHANNEL;
			for (const ev of data.events) {
				setPlayers((list) => applyPresence(list, ev, global));
			}
			// A poll's member list is who is there now: it wins over the lines.
			const { players: members } = data;
			if (members) {
				setPlayers(members);
				setViewers(data.viewers);
			}
			appendFresh(freshEntries(data, seen.current), data.emotes);
		},
		[appendFresh, channelId]
	);

	const read = useCallback(
		(after: string | null) =>
			api.get<MessagesResponse>("/api/chat/messages", {
				after,
				channel: channelId,
				eventsAfter: cursor.current.eventsAfter,
			}),
		[channelId]
	);

	/**
	 * Read every line since the newest one seen, page after page, oldest
	 * first; lines already shown are dropped by id. Runs when the page is
	 * shown again, the network comes back and the stream reconnects.
	 */
	const readGap = useCallback((): Promise<void> => {
		if (!readyRef.current) {
			return Promise.resolve();
		}
		if (catching.current) {
			return catching.current;
		}
		const run = async () => {
			let from = catchUpAfter(cursor.current.after);
			for (let page = 0; page < CATCH_UP_MAX_PAGES; page += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: each page starts where the last ended
				const data = await read(from);
				applyRead(data);
				const next = data.cursor.after;
				if (!(data.hasMore && next) || next === from) {
					return;
				}
				from = next;
			}
		};
		const running = run().finally(() => {
			catching.current = null;
		});
		catching.current = running;
		return running;
	}, [applyRead, read]);

	/**
	 * The same for everybody but the poll. Offline or the API is away: the next
	 * return, reconnect or `online` event reads again.
	 */
	const catchUp = useCallback(
		(): Promise<void> => readGap().catch(() => undefined),
		[readGap]
	);

	/**
	 * Read the loaded span again after a block or unblock: lines by a player
	 * who is no longer blocked were never sent. They are old, so they do not
	 * count as unread.
	 */
	const readSpan = useCallback(async (): Promise<void> => {
		let from = cursor.current.before;
		for (let page = 0; from && page < CATCH_UP_MAX_PAGES; page += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each page starts where the last ended
			const data = await api.get<MessagesResponse>("/api/chat/messages", {
				after: from,
				channel: channelId,
			});
			const lines = unseenMessages(data.items, seen.current);
			if (lines.length > 0) {
				setEmotes((prev) => ({ ...prev, ...data.emotes }));
				setEntries((prev) => mergeLines(prev, lines));
			}
			from = data.hasMore ? data.cursor.after : null;
		}
	}, [channelId]);

	// Away and back: hidden or unfocused marks the user away; shown and
	// focused again reads the gap (its lines count as unread).
	useEffect(() => {
		const onBack = () => back(catchUp);
		const onVisibility = () => (document.hidden ? leave() : onBack());
		const onOnline = () => {
			catchUp().catch(() => undefined);
		};
		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("blur", leave);
		window.addEventListener("focus", onBack);
		window.addEventListener("online", onOnline);
		return () => {
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("blur", leave);
			window.removeEventListener("focus", onBack);
			window.removeEventListener("online", onOnline);
		};
	}, [back, catchUp, leave]);

	const handlers = useMemo<ChatStreamHandlers>(
		() => ({
			onBlocks: ({ hidden: blocked }) => {
				const gone = new Set(blocked);
				setHidden(gone);
				setTypists((list) => list.filter((t) => !gone.has(t.steamId)));
				// Offline: the lines are there the next time the channel opens.
				readSpan().catch(() => undefined);
			},
			onDelete: ({ id }) =>
				setEntries((prev) => prev.filter((e) => e.id !== id)),
			onMessage: ({ emotes: newEmotes, item }) => {
				cursor.current.after = laterId(cursor.current.after, item.id);
				setTypists((list) => dropTypist(list, item.author.steamId));
				appendFresh(unseenMessages([item], seen.current), newEmotes);
			},
			onMap: ({ item }) => appendFresh(unseenMaps([item], seen.current), {}),
			onMembers: (members) => {
				setPlayers(members.players);
				setViewers(members.viewers);
			},
			onPresence: ({ item }) => {
				cursor.current.eventsAfter = item.at;
				applyRead(eventsOnly([item]));
			},
			// Reconnected, or the stream could not replay the gap: read it.
			onResync: () => {
				catchUp().catch(() => undefined);
			},
			onTyping: (data) =>
				setTypists((list) => addTypist(list, data, Date.now(), selfSteamId)),
		}),
		[appendFresh, applyRead, catchUp, readSpan, selfSteamId]
	);

	const status = useChatStream({
		channelId,
		enabled: ready,
		handlers,
		live: openData?.cursor.live ?? null,
	});

	useQuery({
		enabled: ready && status === "fallback",
		queryFn: async () => {
			// Its failure is the poll's: the next question waits longer.
			await readGap();
			return null;
		},
		queryKey: ["chat", "poll", channelId],
		// Also evaluated while a linked channel renders on the server.
		refetchInterval: livePoll(
			() => pollInterval(typeof document !== "undefined" && document.hidden),
			{ paced: true, unseen: HIDDEN_POLL_MS }
		),
		refetchIntervalInBackground: true,
		refetchOnWindowFocus: "always",
		retry: false,
		staleTime: 0,
	});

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
				const older = byTime([
					...unseenMessages(data.items, seen.current),
					...unseenEvents(data.events, seen.current),
					...unseenMaps(data.maps, seen.current),
				]);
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

	/**
	 * Add the viewer's own message (from the POST response) once. Writing
	 * means the viewer is caught up: the divider goes. The read cursor stays:
	 * others may have written since the last poll.
	 */
	const appendOwn = useCallback(
		(item: ChatMessage, newEmotes: Record<string, string>) => {
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			if (!seen.current.has(item.id)) {
				seen.current.add(item.id);
				const own = [messageEntry(item)];
				setEntries((prev) => mergeLines(prev, own));
				arrived(own);
			}
			dismiss();
		},
		[arrived, dismiss]
	);

	const removeEntry = useCallback(
		(id: string) => setEntries((prev) => prev.filter((e) => e.id !== id)),
		[]
	);

	const shown = useMemo(
		() => withoutAuthors(entries, hidden),
		[entries, hidden]
	);

	return {
		appendOwn,
		emotes,
		entries: shown,
		hasMore,
		loadingOlder,
		loadOlder,
		open,
		players,
		ready,
		removeEntry,
		status,
		typists,
		unread,
		viewers,
	};
}
