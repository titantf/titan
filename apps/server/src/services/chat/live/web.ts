// Live chat for the website: hub events as the frames one viewer of one
// channel receives (`GET /api/chat/stream`, routes/chat/stream.ts).
import type {
	ChatStreamEventName,
	ChatStreamEvents,
} from "@hype/contracts/chat";
import { ChatSignalModel } from "@hype/db";

import { loadAuthors } from "../authors";
import { hiddenAuthorsOf } from "../blocked";
import { ObjectId } from "../db";
import type { ChatActor } from "../emotes";
import {
	type ChatMapChangeDto,
	type MapChangeRow,
	mapChangeDtos,
} from "../map-changes";
import type { MapLineRow } from "../map-lines";
import { isGlobal, toDtos } from "../messages";
import {
	type ChatPresenceDto,
	type PlayerLineRow,
	playerLineDtos,
	showsPlayerLine,
} from "../player-line-reads";
import { mapLineDtos } from "../timeline";
import { type ChatHub, type ChatLiveEntry, memoOf } from "./hub";

/** One Server-Sent Event: `event:` name, JSON `data:` and the cursor as `id:`. */
export type ChatStreamFrame = {
	[K in ChatStreamEventName]: {
		data: ChatStreamEvents<Date>[K];
		event: K;
		id: string;
	};
}[ChatStreamEventName];

/** What the stream needs to know about its viewer. */
export interface ChatStreamViewer {
	/** "global" or a server "ip:port". */
	channel: string;
	/**
	 * Players the viewer blocked: their lines and typing are not sent (#216).
	 * Read when the stream opens and again after each block or unblock
	 * ({@link followBlocks}).
	 */
	hidden?: ReadonlySet<string>;
	steamId: string;
	/** Whose blocks the stream follows. */
	userId?: string;
}

/**
 * Keep `viewer.hidden` right while the stream is open (#1313): read the blocks
 * again when the viewer blocked or unblocked someone, and after a `reset`,
 * which may have hidden that signal. Call it before `frameOf`, in hub order.
 * True when they were read again, so the client is told ({@link blocksOf}).
 */
export async function followBlocks(
	{ event }: ChatLiveEntry,
	viewer: ChatStreamViewer
): Promise<boolean> {
	const { userId } = viewer;
	const changed = event.kind === "blocks" && event.userId === userId;
	if (!(userId && (changed || event.kind === "reset"))) {
		return false;
	}
	viewer.hidden = await hiddenAuthorsOf({ userId });
	return true;
}

/** The `blocks` event: everyone the viewer blocks now. */
export const blocksOf = (
	viewer: ChatStreamViewer
): ChatStreamEvents["blocks"] => ({ hidden: [...(viewer.hidden ?? [])] });

/**
 * A server channel shows every map start of its server; Global only the real
 * changes of the public servers (rows marked `global`).
 */
const showsMap = (row: MapChangeRow, channel: string) =>
	isGlobal(channel) ? Boolean(row.global) : row.channel === channel;

/** A player the viewer blocked (#216): their lines and typing are not sent. */
const hides = (viewer: ChatStreamViewer, steamId: string) =>
	Boolean(viewer.hidden?.has(steamId));

/** A chat line in the viewer's channel (global shows every server's). */
const showsMessage = (
	row: { channel: string; steamId: string },
	viewer: ChatStreamViewer
) =>
	(isGlobal(viewer.channel) || row.channel === viewer.channel) &&
	!hides(viewer, row.steamId);

const scopeOf = (channel: string) => (isGlobal(channel) ? "global" : "server");

/** "is changing to"; the start of the new map is a "map" event of its own. */
async function mapLineFor(
	entry: ChatLiveEntry,
	row: MapLineRow,
	{ channel }: ChatStreamViewer
): Promise<ChatMapChangeDto | undefined> {
	const everywhere = isGlobal(channel);
	if (row.phase !== "changing" || !(everywhere || row.channel === channel)) {
		return undefined;
	}
	const [item] = await memoOf(entry, `mapLine:${scopeOf(channel)}`, () =>
		mapLineDtos([row], everywhere)
	);
	return item;
}

/** A join, leave or hop without the players the viewer blocked. */
async function playerLineFor(
	entry: ChatLiveEntry,
	row: PlayerLineRow,
	viewer: ChatStreamViewer
): Promise<ChatPresenceDto | undefined> {
	const { channel, hidden } = viewer;
	if (!showsPlayerLine(row, channel)) {
		return undefined;
	}
	if (row.players.some((p) => hides(viewer, p.steamId))) {
		// This viewer's own version of the line.
		const [own] = await playerLineDtos([row], channel, hidden);
		return own;
	}
	const [item] = await memoOf(entry, `presence:${scopeOf(channel)}`, () =>
		playerLineDtos([row], channel)
	);
	return item;
}

/**
 * The frame of `entry` for a viewer, or null when the event does not concern
 * the viewer's channel. The global channel shows every server (like the
 * channel's history); a server channel shows its own lines only. Author
 * cards and emotes are loaded once per event, not once per viewer.
 */
export async function frameOf(
	hub: ChatHub,
	entry: ChatLiveEntry,
	viewer: ChatStreamViewer
): Promise<ChatStreamFrame | null> {
	const { event } = entry;
	const id = hub.cursor(entry.seq);
	const everywhere = isGlobal(viewer.channel);
	const scope = scopeOf(viewer.channel);
	switch (event.kind) {
		case "delete":
			return { data: { id: event.id }, event: "delete", id };
		case "reset":
			return { data: { live: id }, event: "reset", id };
		case "map": {
			if (!showsMap(event.row, viewer.channel)) {
				return null;
			}
			const [item] = await memoOf(entry, `map:${scope}`, () =>
				mapChangeDtos([event.row], everywhere)
			);
			return item ? { data: { item }, event: "map", id } : null;
		}
		case "mapLine": {
			const item = await mapLineFor(entry, event.row, viewer);
			return item ? { data: { item }, event: "map", id } : null;
		}
		case "message": {
			if (!showsMessage(event.row, viewer)) {
				return null;
			}
			const { emotes, items } = await memoOf(entry, `message:${scope}`, () =>
				toDtos([event.row], viewer.channel, null)
			);
			const [item] = items;
			if (!item) {
				return null;
			}
			return {
				data: {
					emotes,
					item: { ...item, mine: event.row.steamId === viewer.steamId },
				},
				event: "message",
				id,
			};
		}
		case "presence": {
			const item = await playerLineFor(entry, event.row, viewer);
			return item ? { data: { item }, event: "presence", id } : null;
		}
		case "typing": {
			if (event.channel !== viewer.channel || hides(viewer, event.steamId)) {
				return null;
			}
			const authors = await memoOf(entry, "typing", () =>
				loadAuthors([event.steamId])
			);
			const name = authors.get(event.steamId)?.name ?? "Someone";
			return {
				data: { name, steamId: event.steamId },
				event: "typing",
				id,
			};
		}
		default:
			return null;
	}
}

/**
 * Record that `actor` is typing in `channel`. The row reaches every API
 * process through the change stream and deletes itself (TTL).
 */
export async function sendTyping(
	actor: Pick<ChatActor, "steamId" | "userId">,
	channel: string
): Promise<void> {
	await ChatSignalModel.create({
		channel,
		kind: "typing",
		steamId: actor.steamId,
		userId: new ObjectId(actor.userId),
	});
}
