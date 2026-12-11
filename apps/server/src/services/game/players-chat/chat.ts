// In-game chat (legacy titan/chat/log.sp + titan/chat/global.sp, rows 100,
// 232, 254, 256).
//
// - `chat.message` stores the line as a `ChatMessage` of the calling server's
//   channel with `web: false` (the chat package's `postMessage` is web-only and
//   hard-codes `web: true`, see core/AUDIT.md). `global` lines keep the server
//   channel and set `global: true`, exactly like the legacy `chat` rows, so the
//   website's global channel and the server's own channel both show them.
// - `GET /chat/messages` is the server's listen call: global lines of OTHER
//   servers and website lines posted into THIS server's channel (legacy
//   filter `(global && ip != me) || (web && ip == me)`), with `{color}`
//   markup and control bytes stripped (§9.6). It is answered from the live
//   chat hub (services/chat/live) the moment a line commits; nothing polls
//   the database while it waits.
import { ChatMessageModel, mongoose } from "@hype/db";
import { CHAT_RELAY_CURSOR_RE, chatMessage } from "@hype/game-contract";

import { isDraining } from "../../../lib/drain";
import { cleanServerName, globalServerLabel } from "../../chat/format";
import { ensureChatFeed } from "../../chat/live/feed";
import type { ChatLiveEntry, ChatLiveRow } from "../../chat/live/hub";
import { chatHub, memoOf } from "../../chat/live/hub";
import { loadProfileCards } from "../../core/user-cards";
import { registerEvent } from "../core/registry";
import type { GameServerCtx } from "../core/types";
import { stripGameMarkup } from "./util";

export function registerChat(): void {
	registerEvent(chatMessage, async (ctx, payload, session) => {
		const [doc] = await ChatMessageModel.create(
			[
				{
					channel: ctx.server.address,
					createdAt: ctx.occurredAt,
					global: payload.global,
					map: payload.map,
					message: payload.message,
					serverName: ctx.server.name,
					steamId: ctx.steamId as string,
					userId: ctx.userId ?? undefined,
					web: false,
				},
			],
			{ session }
		);
		if (!doc) {
			return ctx.retry("INTERNAL");
		}
		ctx.audit({ global: payload.global });
		return { id: String(doc._id) };
	});
}

export interface GameChatLine {
	createdAt: number;
	global: boolean;
	id: string;
	map: string;
	message: string;
	name: string;
	serverName: string;
	steamId: string;
	web: boolean;
}

type Row = ChatLiveRow;

/** Mongo form of the relay rule (the catch-up read). */
const relayFilter = (server: GameServerCtx) => ({
	$or: [
		{ channel: { $ne: server.address }, global: true },
		{ channel: server.address, web: true },
	],
});

/** The relay rule for one row (the live path). Keep in step with `relayFilter`. */
const relays = (server: GameServerCtx, row: Row): boolean =>
	row.channel === server.address ? row.web === true : row.global === true;

async function toLines(rows: Row[]): Promise<GameChatLine[]> {
	const cards = await loadProfileCards(
		rows.map((r) => r.steamId),
		{ by: "steamId" }
	);
	return rows.map((r) => ({
		createdAt: Math.floor(r.createdAt.getTime() / 1000),
		global: Boolean(r.global),
		id: String(r._id),
		map: stripGameMarkup(r.map ?? "", 64),
		message: stripGameMarkup(r.message ?? ""),
		name: stripGameMarkup(cards.get(r.steamId)?.name || "Unknown", 64),
		serverName: stripGameMarkup(
			r.web && !r.global
				? "Web"
				: globalServerLabel(cleanServerName(r.serverName ?? "")),
			64
		),
		steamId: r.steamId,
		web: Boolean(r.web),
	}));
}

/** The line of a live event, built once for every listening server. */
const lineOf = (entry: ChatLiveEntry, row: Row): Promise<GameChatLine[]> =>
	memoOf(entry, "game", () => toLines([row]));

export interface ChatPollInput {
	/** `<message id>` or `<message id>.<hub cursor>` (an earlier `nextCursor`). */
	after?: string;
	limit: number;
	signal?: AbortSignal;
	wait: number;
}

export interface ChatPollResult {
	items: GameChatLine[];
	nextCursor: string;
}

/** Fixed-width hex ids: string order is id order. */
const newest = (a: string, b: string): string => (a > b ? a : b);

/**
 * Lines to relay to `server` after the cursor. Without `after` it returns no
 * lines and the cursor of now (legacy `SELECT MAX(id) FROM chat` at start).
 *
 * The cursor carries the server's place in the live hub, so consecutive calls
 * continue exactly where the last one stopped, in commit order. When the hub
 * cannot replay from it (first call after an API restart, another replica, a
 * long absence, a feed gap) the lines newer than the cursor's message id are
 * read from the database once. A line can then reach a server twice (it was
 * read from the database and is still in the hub), so the plugin drops ids it
 * already printed.
 *
 * With `wait > 0` and nothing to deliver the call stays open until a line for
 * this server commits, or `wait` seconds passed.
 */
/** A first poll delivers nothing: its cursor starts at the newest line now. */
async function firstPoll(head: string): Promise<ChatPollResult> {
	const latest = await ChatMessageModel.findOne({}, { _id: 1 })
		.sort({ _id: -1 })
		.lean<{ _id: mongoose.Types.ObjectId }>();
	// No line yet: an id of "now" (ids are time-ordered).
	const id =
		latest?._id ??
		mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000));
	return { items: [], nextCursor: `${String(id)}.${head}` };
}

export async function pollGameChat(
	server: GameServerCtx,
	input: ChatPollInput
): Promise<ChatPollResult> {
	await ensureChatFeed();
	const hub = chatHub();
	const cursor = input.after ? CHAT_RELAY_CURSOR_RE.exec(input.after) : null;
	if (!cursor) {
		return await firstPoll(hub.cursor());
	}
	let lastId = cursor[1] as string;
	let seq = hub.parse(cursor[2]);
	const deadline = Date.now() + input.wait * 1000;
	const mine = (entry: ChatLiveEntry) =>
		entry.event.kind === "message" && relays(server, entry.event.row);
	for (;;) {
		const got = seq === null ? null : hub.collect(seq, mine, input.limit);
		if (got === null || got.gap) {
			// Taken before the read: what commits during it is replayed next.
			const head = got?.seq ?? hub.head();
			// biome-ignore lint/performance/noAwaitInLoops: one catch-up read per gap
			const rows = await ChatMessageModel.find({
				...relayFilter(server),
				_id: { $gt: new mongoose.Types.ObjectId(lastId) },
			})
				.sort({ _id: 1 })
				.limit(input.limit)
				.lean<Row[]>();
			if (rows.length > 0) {
				return {
					items: await toLines(rows),
					nextCursor: `${String(rows.at(-1)?._id)}.${hub.cursor(head)}`,
				};
			}
			seq = head;
			continue;
		}
		({ seq } = got);
		if (got.entries.length > 0) {
			const lines = await Promise.all(
				got.entries.map((entry) =>
					lineOf(entry, (entry.event as { row: Row }).row)
				)
			);
			const items = lines.flat();
			for (const item of items) {
				lastId = newest(lastId, item.id);
			}
			return { items, nextCursor: `${lastId}.${hub.cursor(seq)}` };
		}
		const left = deadline - Date.now();
		// On shutdown the call answers with what it has (lib/drain.ts).
		if (left <= 0 || input.signal?.aborted || isDraining()) {
			return { items: [], nextCursor: `${lastId}.${hub.cursor(seq)}` };
		}
		await hub.changed(left, input.signal);
	}
}
