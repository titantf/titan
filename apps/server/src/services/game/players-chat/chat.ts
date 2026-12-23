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
//   markup and control bytes stripped (§9.6). A global game line also
//   carries `styled`, the line as its server's chat drew it (colour codes
//   only), so other servers print it like local chat (titantf/titan#813).
//   It is answered from the live chat hub (services/chat/live) the moment a
//   line commits; nothing polls the database while it waits.
// - A public line offered with `crossChat`, like a `!gc` line, is stored as a
//   global line when cross-chat.ts lets it through (flag, bans, network gags,
//   cap), else as a local one. Relayed lines name their server
//   "DE - Machine Attacks".
// - The other servers also hear "is changing to" / "is now on" of a server that
//   changes map (titantf/titan#1513, chat/map-lines.ts). Those are not chat
//   messages: nothing is stored here and a server that was not listening
//   misses them.
// - Joins, leaves and hops of the public servers come the same way
//   (titantf/titan#1569, chat/player-lines.ts), never to a server they are
//   about: it shows its own.
// - A public line that mentions a player ("@kiwi") is stored with who that is
//   (titantf/titan#1568, chat/mention-people.ts); the relayed line lists in
//   `mentions` whom the plugin tells "X has mentioned you.".
import { ChatMessageModel, mongoose } from "@hype/db";
import {
	CHAT_RELAY_CURSOR_RE,
	CHAT_STYLED_MAX,
	chatMessage,
	cleanStyledText,
} from "@hype/game-contract";

import { isDraining } from "../../../lib/drain";
import { ensureChatFeed } from "../../chat/live/feed";
import {
	type ChatLiveEntry,
	type ChatLiveRow,
	chatHub,
	memoOf,
} from "../../chat/live/hub";
import { type MapLineRow, mapLineText } from "../../chat/map-lines";
import {
	mentionsOf,
	noticedPlayers,
	sendMentionNotices,
} from "../../chat/mention-people";
import {
	type PlayerLineRow,
	playerLineText,
} from "../../chat/player-line-reads";
import {
	chatServerNames,
	gameServerTag,
	globalLineServer,
	serverLabel,
	storedServerName,
} from "../../chat/server-names";
import { loadProfileCards } from "../../core/user-cards";
import { registerEvent } from "../core/registry";
import type { GameServerCtx } from "../core/types";
import { relaysEverywhere } from "./cross-chat";
import { stripGameMarkup } from "./util";

export function registerChat(): void {
	registerEvent(chatMessage, async (ctx, payload, session) => {
		// A registry row without an alias is named by its address: store the
		// server's hostname instead (titantf/titan#1353).
		const serverName = await storedServerName(
			ctx.server.address,
			ctx.server.name
		);
		const steamId = ctx.steamId as string;
		const global = await relaysEverywhere(steamId, {
			crossChat: payload.crossChat,
			global: payload.global,
			message: payload.message,
			occurredAt: ctx.occurredAt,
			teamOnly: payload.teamOnly,
		});
		const { mentions, notices } = payload.teamOnly
			? { mentions: [], notices: [] } // team chat reaches nobody else
			: await mentionsOf({
					channel: ctx.server.address,
					global,
					message: payload.message,
					steamId,
					userId: ctx.userId,
					web: false,
				});
		const [doc] = await ChatMessageModel.create(
			[
				{
					channel: ctx.server.address,
					createdAt: ctx.occurredAt,
					global,
					map: payload.map,
					mentions,
					message: payload.message,
					serverName,
					steamId,
					styled: global && payload.styled ? payload.styled : undefined,
					userId: ctx.userId ?? undefined,
					web: false,
				},
			],
			{ session }
		);
		if (!doc) {
			return ctx.retry("INTERNAL");
		}
		if (notices.length > 0) {
			ctx.afterCommit(() => sendMentionNotices(notices));
		}
		ctx.audit({ crossChat: payload.crossChat, global });
		return { id: String(doc._id) };
	});
}

export interface GameChatLine {
	createdAt: number;
	global: boolean;
	id: string;
	map: string;
	/** SteamID64s of the players to tell "<name> has mentioned you." (titantf/titan#1568). */
	mentions: string[];
	message: string;
	name: string;
	serverName: string;
	steamId: string;
	/** The line as the sender's server drew it ("" for website lines; titantf/titan#813). */
	styled: string;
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
	const [cards, names] = await Promise.all([
		loadProfileCards(
			rows.map((r) => r.steamId),
			{ by: "steamId" }
		),
		chatServerNames(),
	]);
	return rows.map((r) => ({
		createdAt: Math.floor(r.createdAt.getTime() / 1000),
		global: Boolean(r.global),
		id: String(r._id),
		map: stripGameMarkup(r.map ?? "", 64),
		mentions: noticedPlayers(r),
		message: stripGameMarkup(r.message ?? ""),
		name: stripGameMarkup(cards.get(r.steamId)?.name || "Unknown", 64),
		serverName: stripGameMarkup(
			r.web && !r.global ? "Web" : gameServerTag(globalLineServer(names, r)),
			64
		),
		steamId: r.steamId,
		styled:
			r.global && !r.web
				? cleanStyledText(r.styled ?? "", CHAT_STYLED_MAX)
				: "",
		web: Boolean(r.web),
	}));
}

/** White, the colour of plain chat text (after the grey server tag). */
const WHITE = "\u0007FFFFFF";

/** A line without a sender: a grey "(tag)", then white text. */
const systemLine = (
	row: { _id: { toString: () => string }; at: Date },
	line: { map?: string; message: string; tag: string }
): GameChatLine => ({
	createdAt: Math.floor(row.at.getTime() / 1000),
	global: true,
	id: String(row._id),
	map: stripGameMarkup(line.map ?? "", 64),
	mentions: [],
	message: line.message,
	name: "",
	serverName: stripGameMarkup(line.tag, 64),
	steamId: "",
	styled: `${WHITE}${line.message}`,
	web: false,
});

/** "(EU - MvM x1000) is changing to Upward". */
async function toMapLine(row: MapLineRow): Promise<GameChatLine[]> {
	const names = await chatServerNames();
	return [
		systemLine(row, {
			map: row.map,
			message: stripGameMarkup(mapLineText(row)),
			tag: gameServerTag(serverLabel(names.get(row.channel), row.serverName)),
		}),
	];
}

/** "(Global) Kiwi moved from SG - x10 to HK - x1000". */
async function toPlayerLine(row: PlayerLineRow): Promise<GameChatLine[]> {
	const message = stripGameMarkup(await playerLineText(row));
	return message ? [systemLine(row, { message, tag: "Global" })] : [];
}

/** Whether a live event is a line for `server`. */
const hears = (server: GameServerCtx, { event }: ChatLiveEntry): boolean =>
	(event.kind === "message" && relays(server, event.row)) ||
	(event.kind === "mapLine" && event.row.channel !== server.address) ||
	(event.kind === "presence" &&
		event.row.relayed === true &&
		event.row.channel !== server.address &&
		event.row.fromChannel !== server.address);

/** The line of a live event, built once for every listening server. */
const lineOf = (entry: ChatLiveEntry): Promise<GameChatLine[]> =>
	memoOf(entry, "game", async () => {
		const { event } = entry;
		if (event.kind === "mapLine") {
			return await toMapLine(event.row);
		}
		if (event.kind === "presence") {
			return await toPlayerLine(event.row);
		}
		return event.kind === "message" ? await toLines([event.row]) : [];
	});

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

/** The catch-up read goes by message ids: a system line has another kind. */
const newestMessage = (id: string, { event }: ChatLiveEntry): string =>
	event.kind === "message" ? newest(id, String(event.row._id)) : id;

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
	const mine = (entry: ChatLiveEntry) => hears(server, entry);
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
			const lines = await Promise.all(got.entries.map(lineOf));
			lastId = got.entries.reduce(newestMessage, lastId);
			return {
				items: lines.flat(),
				nextCursor: `${lastId}.${hub.cursor(seq)}`,
			};
		}
		const left = deadline - Date.now();
		// On shutdown the call answers with what it has (lib/drain.ts).
		if (left <= 0 || input.signal?.aborted || isDraining()) {
			return { items: [], nextCursor: `${lastId}.${hub.cursor(seq)}` };
		}
		await hub.changed(left, input.signal);
	}
}
