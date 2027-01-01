// One open chat channel, the way the website's use-channel-feed.ts runs it:
// the first read, then the live stream (chat-stream.ts) for new messages,
// deletions, joins/leaves, map changes (#802) and who is in the channel;
// polling (every 3 s, every minute while hidden or behind a running TF2) only
// while the stream is down or what it missed is not all read; paging back
// through history. Mount it keyed by the channel id.
import type {
	ChatAuthor,
	ChatMapChange,
	ChatMessage,
	ChatPresence,
	ChatViewers,
	MessagesResponse,
} from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { inFront, useActivity } from "./activity";
import {
	HIDDEN_POLL_MS,
	laterId,
	membersAfter,
	POLL_MS,
	unseen,
	unseenMaps,
	withEmotes,
	withoutPlayers,
} from "./chat";
import { linesShown } from "./chat-answers";
import { readSpan } from "./chat-span";
import type { StreamStatus } from "./chat-stream";
import { readGap } from "./chat-stream";
import { listenToChannel } from "./chat-transport";
import { call } from "./tauri";

interface Cursor {
	after: string | null;
	before: string | null;
	eventsAfter: string | null;
}

/** The player is not looking: new lines get the "New messages" marker. */
const away = () =>
	typeof document !== "undefined" && (document.hidden || !inFront());

const byId = (a: ChatMessage, b: ChatMessage) => (a.id < b.id ? -1 : 1);

export function useChatFeed(channel: string) {
	const [items, setItems] = useState<ChatMessage[]>([]);
	const [events, setEvents] = useState<ChatPresence[]>([]);
	/** Map starts of the channel's server (in Global: the servers' map changes). */
	const [maps, setMaps] = useState<ChatMapChange[]>([]);
	const [players, setPlayers] = useState<ChatAuthor[]>([]);
	/** Who has the server's chat open on the website (none in Global). */
	const [viewers, setViewers] = useState<ChatViewers | undefined>();
	const [emotes, setEmotes] = useState<Record<string, string>>({});
	const [hasMore, setHasMore] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [olderError, setOlderError] = useState<unknown>(null);
	const [ready, setReady] = useState(false);
	const [status, setStatus] = useState<StreamStatus>("connecting");
	/** Stream cursor of the first read (a later refetch does not restart the stream). */
	const [live, setLive] = useState<string | null>(null);
	/** Id of the first message that arrived while the player was away. */
	const [markerBefore, setMarkerBefore] = useState<string | null>(null);
	/** Players blocked while the channel is open: their lines leave it. */
	const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
	const seen = useRef(new Set<string>());
	const seenEvents = useRef(new Set<string>());
	const seenMaps = useRef(new Set<string>());
	const cursor = useRef<Cursor>({
		after: null,
		before: null,
		eventsAfter: null,
	});
	/**
	 * Where a catch-up stopped with lines left to read. A live line moves
	 * `cursor.after` past them, this stays.
	 */
	const gap = useRef<string | null>(null);
	/** Ids on screen, for `rereadShown`. */
	const shownIds = useRef<string[]>([]);
	/** Live updates were away: lines deleted meanwhile may still show (#6209). */
	const unchecked = useRef(false);
	/** The last catch-up left something: polling goes on until it is read. */
	const [behind, setBehind] = useState(false);
	const checkBehind = useCallback(
		() => setBehind(gap.current !== null || unchecked.current),
		[]
	);
	useEffect(() => {
		shownIds.current = items.map((item) => item.id);
	}, [items]);

	const open = useQuery({
		gcTime: 0,
		queryFn: () => call("chat_open", { channel }),
		queryKey: ["chat", "open", channel],
		refetchOnMount: "always",
		staleTime: 0,
	});

	const openData = open.data;
	useEffect(() => {
		if (!openData || ready) {
			return;
		}
		seen.current = new Set(openData.items.map((m) => m.id));
		seenEvents.current = new Set((openData.events ?? []).map((e) => e.id));
		seenMaps.current = new Set();
		cursor.current = {
			after: openData.cursor.after,
			before: openData.cursor.before,
			eventsAfter: openData.cursor.eventsAfter,
		};
		setItems(openData.items);
		setEvents(openData.events ?? []);
		setMaps(unseenMaps(openData.maps, seenMaps.current));
		setEmotes(openData.emotes);
		setHasMore(openData.hasMore);
		setPlayers(openData.players);
		setViewers(openData.viewers);
		setLive(openData.cursor.live ?? null);
		setReady(true);
		linesShown(channel, openData.items);
	}, [channel, openData, ready]);

	/** New lines from the stream or a poll, each shown once, in id order. */
	const addFresh = useCallback(
		(list: ChatMessage[], newEmotes: Record<string, string>) => {
			const fresh = unseen(list, seen.current);
			if (fresh.length === 0) {
				return;
			}
			for (const item of fresh) {
				cursor.current.after = laterId(cursor.current.after, item.id);
			}
			setEmotes((prev) => withEmotes(prev, newEmotes));
			setItems((prev) => [...prev, ...fresh].sort(byId));
			const theirs = fresh.find((m) => !m.mine);
			if (theirs && away()) {
				setMarkerBefore((prev) => prev ?? theirs.id);
			}
			linesShown(channel, fresh);
		},
		[channel]
	);

	/** Join, leave and hop lines not shown yet; returns them. */
	const showEvents = useCallback((list: ChatPresence[]): ChatPresence[] => {
		const fresh = list.filter((e) => !seenEvents.current.has(e.id));
		for (const ev of fresh) {
			seenEvents.current.add(ev.id);
		}
		if (fresh.length > 0) {
			setEvents((prev) => [...prev, ...fresh]);
		}
		return fresh;
	}, []);

	/** New join/leave lines, and who is in the channel now when the read says so. */
	const addEvents = useCallback(
		(list: ChatPresence[], members?: ChatAuthor[]) => {
			const fresh = showEvents(list);
			const global = channel === GLOBAL_CHANNEL;
			setPlayers((prev) => membersAfter(prev, fresh, members, global));
		},
		[channel, showEvents]
	);

	/** Map changes from the stream, a poll or an older page, each shown once. */
	const addMaps = useCallback((list: ChatMapChange[] | undefined) => {
		const fresh = unseenMaps(list, seenMaps.current);
		if (fresh.length > 0) {
			setMaps((prev) => [...prev, ...fresh]);
		}
	}, []);

	/** One page of what came after the cursor, from a poll or a resync. */
	const applyRead = useCallback(
		(data: MessagesResponse) => {
			gap.current = data.hasMore ? data.cursor.after : null;
			cursor.current.after = laterId(cursor.current.after, data.cursor.after);
			cursor.current.eventsAfter =
				data.cursor.eventsAfter ?? cursor.current.eventsAfter;
			addFresh(data.items, data.emotes);
			addEvents(data.events, data.players);
			setViewers(data.viewers);
			addMaps(data.maps);
		},
		[addFresh, addEvents, addMaps]
	);

	/**
	 * The loaded part again. After a block or an unblock: lines of a player who
	 * was blocked were never sent. They are old, so no marker and no cursor.
	 * `dropGone`: lines titan.tf no longer has leave the screen.
	 */
	const rereadShown = useCallback(
		async (stopped: () => boolean, dropGone = false) => {
			const { before } = cursor.current;
			if (!before) {
				return;
			}
			await readSpan({
				apply: ({ emotes: newEmotes, gone, items: page }) => {
					const lines = unseen(page, seen.current);
					if (lines.length > 0) {
						setEmotes((prev) => withEmotes(prev, newEmotes));
						setItems((prev) => [...prev, ...lines].sort(byId));
					}
					if (dropGone && gone.size > 0) {
						// A blocked player's lines can come back with an unblock.
						for (const id of gone) {
							seen.current.delete(id);
						}
						setItems((prev) => prev.filter((m) => !gone.has(m.id)));
					}
				},
				oldest: before,
				read: (after) => call("chat_messages", { after, channel }),
				shown: () => shownIds.current,
				stopped,
			});
		},
		[channel]
	);

	const catchUp = useCallback(
		async (stopped: () => boolean) => {
			await readGap({
				after: gap.current ?? cursor.current.after,
				apply: applyRead,
				read: (after) =>
					call("chat_messages", {
						after,
						channel,
						eventsAfter: cursor.current.eventsAfter,
					}),
				stopped,
			});
			if (!unchecked.current || stopped()) {
				return;
			}
			unchecked.current = false;
			let done = false;
			try {
				await rereadShown(stopped, true);
				done = !stopped();
			} finally {
				// Cut off: the next catch-up does it.
				unchecked.current ||= !done;
			}
		},
		[applyRead, channel, rereadShown]
	);

	const activity = useActivity();
	const poll = useQuery({
		enabled: ready && (status === "fallback" || behind),
		gcTime: 0,
		queryFn: async ({ signal }) => {
			try {
				await catchUp(() => signal.aborted);
			} finally {
				if (!signal.aborted) {
					checkBehind();
				}
			}
			return null;
		},
		queryKey: ["chat", "poll", channel],
		// Hidden, or out of focus while TF2 runs (activity.ts, #1101).
		refetchInterval: activity === "active" ? POLL_MS : HIDDEN_POLL_MS,
		refetchIntervalInBackground: true,
		retry: false,
		staleTime: 0,
	});

	/** Drops a deleted line (a staff delete here, or one the stream reports). */
	const remove = useCallback((id: string) => {
		setItems((prev) => prev.filter((m) => m.id !== id));
	}, []);

	useEffect(() => {
		if (!ready) {
			return;
		}
		let stopped = false;
		const stop = listenToChannel(channel, live, {
			onBlocks: (blocks) => {
				setHidden(new Set(blocks.hidden));
				// Offline: they are there the next time the channel opens.
				rereadShown(() => stopped).catch(() => undefined);
			},
			onDelete: ({ id }) => remove(id),
			onMap: ({ item }) => addMaps([item]),
			// Players who crash or time out have no leave line, and web visitors
			// none at all: this list is what takes them out.
			onMembers: (members) => {
				setPlayers(members.players);
				setViewers(members.viewers);
			},
			onMessage: ({ emotes: newEmotes, item }) => addFresh([item], newEmotes),
			onPresence: ({ item }) => addEvents([item]),
			// Missed events: read all that came after the last line shown, and
			// look which of the lines shown were deleted.
			onResync: () => {
				unchecked.current = true;
				gap.current ??= cursor.current.after;
				catchUp(() => stopped)
					.catch(() => undefined)
					.then(() => {
						if (!stopped) {
							checkBehind();
						}
					});
			},
			onStatus: setStatus,
		});
		return () => {
			stopped = true;
			stop();
		};
	}, [
		channel,
		live,
		ready,
		addFresh,
		addEvents,
		addMaps,
		catchUp,
		checkBehind,
		remove,
		rereadShown,
	]);

	/** `beforePrepend` runs when the older lines are here, just before they show. */
	const loadOlder = useCallback(
		async (beforePrepend: () => void) => {
			const { before } = cursor.current;
			if (!before || loadingOlder) {
				return;
			}
			setLoadingOlder(true);
			setOlderError(null);
			try {
				const data = await call("chat_messages", { before, channel });
				cursor.current.before = data.cursor.before ?? before;
				const older = unseen(data.items, seen.current);
				beforePrepend();
				setEmotes((prev) => withEmotes(prev, data.emotes));
				setItems((prev) => [...older, ...prev]);
				// Old lines: they say nothing about who is here now.
				showEvents(data.events);
				addMaps(data.maps);
				setHasMore(data.hasMore);
			} catch (error) {
				setOlderError(error);
			} finally {
				setLoadingOlder(false);
			}
		},
		[addMaps, channel, loadingOlder, showEvents]
	);

	/**
	 * Adds the player's own message (from the send response) once. The poll
	 * cursor stays put: lines others sent just before it still arrive, and
	 * the stream or the next poll skips this one as seen.
	 */
	const appendOwn = useCallback(
		(item: ChatMessage, newEmotes: Record<string, string>) => {
			setEmotes((prev) => withEmotes(prev, newEmotes));
			if (!seen.current.has(item.id)) {
				seen.current.add(item.id);
				setItems((prev) => [...prev, item].sort(byId));
			}
		},
		[]
	);

	const shown = useMemo(() => withoutPlayers(items, hidden), [items, hidden]);

	const clearMarker = useCallback(() => setMarkerBefore(null), []);

	return {
		appendOwn,
		clearMarker,
		emotes,
		events,
		hasMore,
		items: shown,
		loadingOlder,
		loadOlder,
		maps,
		markerBefore,
		olderError,
		open,
		players,
		/** The stream is down and polling fails too. */
		reconnecting: status === "fallback" && poll.isError,
		ready,
		remove,
		status,
		viewers,
	};
}
