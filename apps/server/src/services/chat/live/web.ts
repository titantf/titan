// Live chat for the website: hub events as the frames one viewer of one
// channel receives (`GET /api/chat/stream`, routes/chat/stream.ts).
import type {
	ChatStreamEventName,
	ChatStreamEvents,
} from "@hype/contracts/chat";
import { ChatSignalModel } from "@hype/db";

import { loadAuthors } from "../authors";
import { ObjectId } from "../db";
import type { ChatActor } from "../emotes";
import { isGlobal, presenceToDtos, toDtos } from "../messages";
import type { ChatHub, ChatLiveEntry } from "./hub";
import { memoOf } from "./hub";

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
	steamId: string;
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
	const scope = everywhere ? "global" : "server";
	switch (event.kind) {
		case "delete":
			return { data: { id: event.id }, event: "delete", id };
		case "reset":
			return { data: { live: id }, event: "reset", id };
		case "message": {
			if (!(everywhere || event.row.channel === viewer.channel)) {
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
			if (!(everywhere || event.event.serverIp === viewer.channel)) {
				return null;
			}
			const [item] = await memoOf(entry, `presence:${scope}`, () =>
				presenceToDtos([event.event], viewer.channel)
			);
			return item ? { data: { item }, event: "presence", id } : null;
		}
		case "typing": {
			if (event.channel !== viewer.channel) {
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
