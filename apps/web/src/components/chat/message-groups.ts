import type {
	ChatAuthor,
	ChatMapChange,
	ChatMessage,
	ChatPresence,
	MessagesResponse,
} from "@hype/contracts/chat";

/** One line of the channel timeline. */
export type Entry =
	| { kind: "msg"; id: string; msg: ChatMessage }
	| { kind: "event"; id: string; ev: ChatPresence }
	| { kind: "map"; id: string; change: ChatMapChange }
	| { kind: "marker"; id: string };

/** The viewer's own messages sit on the right, everyone else's on the left. */
export type BubbleSide = "own" | "other";

/** Where a bubble sits in its group (its corners follow). */
export type BubblePosition = "single" | "first" | "middle" | "last";

/** Consecutive messages of one author, shown as one group of bubbles. */
export type Group =
	| {
			kind: "msgs";
			id: string;
			author: ChatAuthor;
			side: BubbleSide;
			msgs: ChatMessage[];
	  }
	| { kind: "event"; id: string; ev: ChatPresence }
	| { kind: "map"; id: string; change: ChatMapChange }
	| { kind: "marker"; id: string };

/** Messages further apart than this start a new group (with its own time). */
export const GROUP_GAP_MS = 5 * 60_000;

export const messageEntry = (msg: ChatMessage): Entry => ({
	id: msg.id,
	kind: "msg",
	msg,
});

/** Same author, written from the same place, close enough in time. */
function continues(prev: ChatMessage, next: ChatMessage): boolean {
	return (
		prev.author.steamId === next.author.steamId &&
		prev.serverName === next.serverName &&
		prev.web === next.web &&
		Date.parse(next.createdAt) - Date.parse(prev.createdAt) <= GROUP_GAP_MS
	);
}

/**
 * Consecutive messages by the same author are grouped (legacy load_chat),
 * split where the place they were written from changes or after a pause of
 * {@link GROUP_GAP_MS}. A group is on the viewer's side when its messages
 * are the viewer's own.
 */
export function groupEntries(entries: readonly Entry[]): Group[] {
	const groups: Group[] = [];
	for (const entry of entries) {
		if (entry.kind !== "msg") {
			groups.push(entry);
			continue;
		}
		const last = groups.at(-1);
		const prev = last?.kind === "msgs" ? last.msgs.at(-1) : undefined;
		if (last?.kind === "msgs" && prev && continues(prev, entry.msg)) {
			last.msgs.push(entry.msg);
		} else {
			groups.push({
				author: entry.msg.author,
				id: entry.id,
				kind: "msgs",
				msgs: [entry.msg],
				side: entry.msg.mine ? "own" : "other",
			});
		}
	}
	return groups;
}

export function bubblePosition(index: number, count: number): BubblePosition {
	if (count <= 1) {
		return "single";
	}
	if (index === 0) {
		return "first";
	}
	return index === count - 1 ? "last" : "middle";
}

/** Where a message was written: the server (in Global) and/or the website. */
export function originText(msg: ChatMessage, showServer: boolean): string {
	const parts: string[] = [];
	if (showServer && msg.serverName) {
		parts.push(msg.serverName);
	}
	if (msg.web) {
		parts.push("Web");
	}
	return parts.join(" · ");
}

/** What a player did: "joined HK x1000", "moved from SG x10 to HK x1000". */
export function presenceText(
	ev: Pick<ChatPresence, "from" | "kind" | "serverName">
): string {
	if (ev.kind === "hop") {
		return `moved from ${ev.from} to ${ev.serverName}`;
	}
	const verb = ev.kind === "join" ? "joined" : "left";
	return ev.serverName ? `${verb} ${ev.serverName}` : verb;
}

/** Messages not seen yet (marks them seen). */
export function unseenMessages(
	items: ChatMessage[],
	seen: Set<string>
): Entry[] {
	const fresh: Entry[] = [];
	for (const msg of items) {
		if (!seen.has(msg.id)) {
			seen.add(msg.id);
			fresh.push(messageEntry(msg));
		}
	}
	return fresh;
}

/** The player a line is about; none for a combined line, a map or the marker. */
function authorOf(entry: Entry): string | null {
	if (entry.kind === "msg") {
		return entry.msg.author.steamId;
	}
	return entry.kind === "event" && !entry.ev.count
		? entry.ev.author.steamId
		: null;
}

/** The timeline without the lines of `authors` (SteamID64s the viewer blocks). */
export const withoutAuthors = (
	entries: Entry[],
	authors: ReadonlySet<string>
): Entry[] =>
	authors.size > 0
		? entries.filter((e) => !authors.has(authorOf(e) ?? ""))
		: entries;

/** Map change markers not seen yet (marks them seen). */
export function unseenMaps(
	maps: readonly ChatMapChange[] | undefined,
	seen: Set<string>
): Entry[] {
	const fresh: Entry[] = [];
	for (const change of maps ?? []) {
		const key = `map:${change.id}`;
		if (!seen.has(key)) {
			seen.add(key);
			fresh.push({ change, id: key, kind: "map" });
		}
	}
	return fresh;
}

/** Join, leave and hop lines not seen yet (marks them seen). */
export function unseenEvents(
	events: readonly ChatPresence[] | undefined,
	seen: Set<string>
): Entry[] {
	const fresh: Entry[] = [];
	for (const ev of events ?? []) {
		const key = `ev:${ev.id}`;
		if (!seen.has(key)) {
			seen.add(key);
			fresh.push({ ev, id: key, kind: "event" });
		}
	}
	return fresh;
}

/** When a line happened (the unread marker has no time of its own). */
function entryTime(entry: Entry): number {
	switch (entry.kind) {
		case "msg":
			return Date.parse(entry.msg.createdAt);
		case "event":
			return Date.parse(entry.ev.at);
		case "map":
			return Date.parse(entry.change.at);
		default:
			return Number.NaN;
	}
}

/**
 * One batch of lines in time order (messages, join/leave lines and map
 * markers arrive as separate lists). Equal times keep their order.
 */
export function byTime(entries: readonly Entry[]): Entry[] {
	return entries
		.map((entry, index) => ({ entry, index, time: entryTime(entry) }))
		.sort((a, b) => {
			const diff = (a.time || 0) - (b.time || 0);
			return diff || a.index - b.index;
		})
		.map(({ entry }) => entry);
}

/** New (unseen) messages, join/leave lines and map markers from a poll. */
export function freshEntries(
	data: MessagesResponse,
	seen: Set<string>
): Entry[] {
	return byTime([
		...unseenMessages(data.items, seen),
		...unseenEvents(data.events, seen),
		...unseenMaps(data.maps, seen),
	]);
}
