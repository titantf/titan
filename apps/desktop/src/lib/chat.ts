// Pure helpers of the chat page (pages/chat.tsx), kept apart for unit tests.
import type {
	ChatAuthor,
	ChatMapChange,
	ChatMention,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";
import { splitMentions } from "@hype/contracts/chat-mentions";
import { leaveReasonText } from "@hype/contracts/leave-reasons";

import { shownImage } from "./images";

/** Max length of a chat message (`CHAT_MESSAGE_MAX`, @hype/contracts). */
export const CHAT_MAX = 500;
/** Poll interval while the stream is down, the same as the website. */
export const POLL_MS = 3000;
/** Poll interval while it is hidden, minimised or behind a running TF2. */
export const HIDDEN_POLL_MS = 60_000;
/** Lines closer than this from one author share one group (the website's GROUP_GAP_MS). */
const GROUP_MS = 5 * 60_000;

/** `:name:` tokens, the same pattern as the website's chat. */
const EMOTE_RE = /(?<emote>:[^:\s]*(?:::[^:\s]*)*:)/u;

export type Part =
	| { emote: string; text: string }
	| ({ steamId: string; text: string } & Pick<
			ChatMention,
			"badge" | "nameColor" | "plus" | "tags"
	  >)
	| { text: string };

/**
 * Splits a message into text, emote and player parts: a player it mentions
 * (`mentions`, from the API, titantf/titan#1568) is their name now with the
 * look it has (role marks, colour, name tags; only what they wear).
 * The API's emote map is keyed by the lowercased name without colons
 * (`:Happy:` uses `happy`), as the website reads it. Unknown tokens, and
 * emotes whose image the launcher may not load (lib/images.ts), stay text.
 */
export function messageParts(
	message: string,
	emotes: Record<string, string>,
	mentions?: readonly ChatMention[]
): Part[] {
	return splitMentions(message, mentions).flatMap(
		({ mention, text }): Part[] =>
			mention ? [mentionPart(mention)] : emoteParts(text, emotes)
	);
}

const mentionPart = ({
	badge,
	name,
	nameColor,
	plus,
	steamId,
	tags,
}: ChatMention): Part => ({
	steamId,
	text: name,
	...(badge ? { badge } : {}),
	...(nameColor ? { nameColor } : {}),
	...(plus ? { plus } : {}),
	...(tags ? { tags } : {}),
});

function emoteParts(message: string, emotes: Record<string, string>): Part[] {
	const parts: Part[] = [];
	for (const piece of message.split(EMOTE_RE)) {
		if (!piece) {
			continue;
		}
		const name = piece.replaceAll(":", "").trim().toLowerCase();
		const url =
			piece.startsWith(":") && piece.endsWith(":") && name
				? shownImage(emotes[name])
				: null;
		const last = parts.at(-1);
		if (url) {
			parts.push({ emote: url, text: piece });
		} else if (last && !("emote" in last)) {
			last.text += piece;
		} else {
			parts.push({ text: piece });
		}
	}
	return parts;
}

/** The later of two object ids (they sort by creation time). */
export function laterId(a: string | null, b: string | null): string | null {
	if (!a) {
		return b;
	}
	if (!b) {
		return a;
	}
	return b > a ? b : a;
}

/** Messages not seen yet, in order; marks them seen. */
export function unseen(items: ChatMessage[], seen: Set<string>): ChatMessage[] {
	const fresh: ChatMessage[] = [];
	for (const item of items) {
		if (!seen.has(item.id)) {
			seen.add(item.id);
			fresh.push(item);
		}
	}
	return fresh;
}

/** The lines without those of players the viewer blocks. */
export const withoutPlayers = (
	items: ChatMessage[],
	hidden: ReadonlySet<string>
): ChatMessage[] =>
	hidden.size === 0
		? items
		: items.filter((item) => !hidden.has(item.author.steamId));

/** Map changes not seen yet, in order; marks them seen (by id). */
export function unseenMaps(
	maps: readonly ChatMapChange[] | undefined,
	seen: Set<string>
): ChatMapChange[] {
	const fresh: ChatMapChange[] = [];
	for (const change of maps ?? []) {
		if (!seen.has(change.id)) {
			seen.add(change.id);
			fresh.push(change);
		}
	}
	return fresh;
}

/**
 * The member list after a join or leave line (the website's `applyPresence`).
 * In Global (`global`) leaving a server is not leaving: the player may still
 * be on the website, so only the next member list takes them out. A hop and a
 * combined line ("5 players joined") leave it to that list as well. A line
 * about somebody on the website (`web`, #842) is about no player.
 */
export function applyPresence(
	players: ChatAuthor[],
	line: Pick<ChatPresence, "author" | "count" | "kind" | "web">,
	global: boolean
): ChatAuthor[] {
	if (line.kind === "hop" || line.count || line.web) {
		return players;
	}
	const { steamId } = line.author;
	const present = players.some((p) => p.steamId === steamId);
	if (line.kind === "join") {
		return present ? players : [...players, line.author];
	}
	return present && !global
		? players.filter((p) => p.steamId !== steamId)
		: players;
}

/**
 * The member list after a read of the channel: its join and leave lines, then
 * its own list (`members`), which is who is there now and wins over them.
 */
export function membersAfter(
	players: ChatAuthor[],
	lines: readonly Pick<ChatPresence, "author" | "count" | "kind" | "web">[],
	members: ChatAuthor[] | undefined,
	global: boolean
): ChatAuthor[] {
	if (members) {
		return members;
	}
	let next = players;
	for (const line of lines) {
		next = applyPresence(next, line, global);
	}
	return next;
}

/** What a player did: "joined HK x1000", "left HK x1000 (lost connection)". */
export function presenceText(
	line: Pick<ChatPresence, "from" | "kind" | "reason" | "serverName" | "web">
): string {
	if (line.web) {
		return "joined the chat from the web";
	}
	if (line.kind === "hop") {
		return `moved from ${line.from} to ${line.serverName}`;
	}
	const verb = line.kind === "join" ? "joined" : "left";
	const what = line.serverName ? `${verb} ${line.serverName}` : verb;
	return what + leaveReasonText(line.reason);
}

/** Consecutive messages of one author, shown as one group of bubbles. */
export interface MessageGroup {
	author: ChatMessage["author"];
	id: string;
	items: ChatMessage[];
	/** The player's own messages sit on the right, everyone else's on the left. */
	own: boolean;
	/**
	 * The row above is the same author from the same place, split off only by
	 * a pause: the run keeps its one name line, so this group shows none.
	 */
	sameAuthorAbove?: boolean;
}

/**
 * One line of the thread: a run of bubbles, a join/leave line, a map change
 * (#802) or the unread marker.
 */
export type ChatRow =
	| { group: MessageGroup; kind: "group" }
	| { item: ChatPresence; kind: "presence" }
	| { change: ChatMapChange; kind: "map" }
	| { kind: "marker" };

const timeOf = (iso: string) => Date.parse(iso) || 0;

/**
 * The thread as the website shows it (message-groups.ts `groupEntries`):
 * messages, join/leave lines and map changes in time order, bubbles grouped
 * (a map change splits a group), and the "New messages" marker before
 * message `markerBefore`.
 */
export function chatRows(
	items: readonly ChatMessage[],
	events: readonly ChatPresence[],
	markerBefore: string | null,
	maps: readonly ChatMapChange[] = []
): ChatRow[] {
	type Entry =
		| { at: number; item: ChatMessage; kind: "msg" }
		| { at: number; item: ChatPresence; kind: "presence" }
		| { at: number; item: ChatMapChange; kind: "map" };
	const entries: Entry[] = [
		...items.map((item) => ({
			at: timeOf(item.createdAt),
			item,
			kind: "msg" as const,
		})),
		...events.map((item) => ({
			at: timeOf(item.at),
			item,
			kind: "presence" as const,
		})),
		...maps.map((item) => ({
			at: timeOf(item.at),
			item,
			kind: "map" as const,
		})),
	];
	// Stable: messages keep their id order, a line at the same time goes after.
	entries.sort((a, b) => a.at - b.at);
	const rows: ChatRow[] = [];
	for (const entry of entries) {
		if (entry.kind === "presence") {
			rows.push({ item: entry.item, kind: "presence" });
			continue;
		}
		if (entry.kind === "map") {
			rows.push({ change: entry.item, kind: "map" });
			continue;
		}
		const { item } = entry;
		if (item.id === markerBefore) {
			rows.push({ kind: "marker" });
		}
		const last = rows.at(-1);
		const prev = last?.kind === "group" ? last.group.items.at(-1) : undefined;
		if (last?.kind === "group" && prev && continues(prev, item)) {
			last.group.items.push(item);
		} else {
			rows.push({
				group: {
					author: item.author,
					id: item.id,
					items: [item],
					own: item.mine,
					sameAuthorAbove: Boolean(prev && samePlace(prev, item)),
				},
				kind: "group",
			});
		}
	}
	return rows;
}

/** Same author, written from the same place. */
function samePlace(prev: ChatMessage, next: ChatMessage): boolean {
	return (
		prev.author.steamId === next.author.steamId &&
		prev.serverName === next.serverName &&
		prev.web === next.web
	);
}

/** Where a bubble sits in its group (its corners follow). */
export type BubblePosition = "single" | "first" | "middle" | "last";

/** Same author, written from the same place, close enough in time. */
function continues(prev: ChatMessage, next: ChatMessage): boolean {
	return (
		samePlace(prev, next) &&
		Date.parse(next.createdAt) - Date.parse(prev.createdAt) <= GROUP_MS
	);
}

/**
 * Groups consecutive messages by one author the way the website's chat does
 * (apps/web/src/components/chat/message-groups.ts): split where the place
 * they were written from changes or after a pause of five minutes.
 */
export function groupMessages(items: readonly ChatMessage[]): MessageGroup[] {
	const groups: MessageGroup[] = [];
	for (const item of items) {
		const last = groups.at(-1);
		const prev = last?.items.at(-1);
		if (last && prev && continues(prev, item)) {
			last.items.push(item);
		} else {
			groups.push({
				author: item.author,
				id: item.id,
				items: [item],
				own: item.mine,
			});
		}
	}
	return groups;
}

/** Whether two groups show the same: a message object never changes. */
export const sameGroup = (a: MessageGroup, b: MessageGroup): boolean =>
	a.own === b.own &&
	a.sameAuthorAbove === b.sameAuthorAbove &&
	a.items.length === b.items.length &&
	a.items.every((item, i) => item === b.items[i]);

/** `known` with the emotes of `more`; the same object when none is new. */
export const withEmotes = (
	known: Record<string, string>,
	more: Record<string, string>
): Record<string, string> =>
	Object.entries(more).every(([name, url]) => known[name] === url)
		? known
		: { ...known, ...more };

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
export function originText(item: ChatMessage, showServer: boolean): string {
	const parts: string[] = [];
	if (showServer && item.serverName) {
		parts.push(item.serverName);
	}
	if (item.web) {
		parts.push("Web");
	}
	return parts.join(" · ");
}

/** A random UUID v4 for the Idempotency-Key of one message. */
export function uuidV4(): string {
	const random = crypto.getRandomValues(new Uint8Array(16));
	const hex = [...random].map((b) => b.toString(16).padStart(2, "0")).join("");
	// Version digit 4 and the RFC 4122 variant digit (8, 9, a or b).
	const variant = "89ab"[(random[8] ?? 0) % 4] ?? "8";
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
