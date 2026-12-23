// The stored join, leave and hop lines (player-lines.ts) as the website and the
// game servers show them.
import type { ChatPresence } from "@hype/contracts/chat";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { isSteamId64 } from "@hype/contracts/mentions";
import { ChatPlayerLineModel, GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { loadProfileCards } from "../core/user-cards";
import { stripGameMarkup } from "../game/players-chat/util";
import { type ChatAuthor, loadAuthors } from "./authors";
import { CHANNEL_PAGE_LIMIT } from "./format";
import type { MapChangeSpan } from "./map-changes";
import { chatServerNames, gameServerTag, serverLabel } from "./server-names";

export type ChatPresenceDto = ChatPresence<Date>;

/** A stored line (lean `ChatPlayerLine`). */
export interface PlayerLineRow {
	_id: { toString: () => string };
	at: Date;
	channel: string;
	fromChannel?: string | null;
	fromServerName?: string | null;
	kind: "hop" | "join" | "leave";
	players: { steamId: string }[];
	relayed?: boolean;
	serverName?: string;
}

/** A hop shows on both servers, a join or leave on its own. */
export const showsPlayerLine = (
	row: Pick<PlayerLineRow, "channel" | "fromChannel">,
	channel: string
): boolean =>
	channel === GLOBAL_CHAT_CHANNEL ||
	row.channel === channel ||
	row.fromChannel === channel;

/** The players of a line a viewer sees (not the ones they blocked). */
export const shownPlayers = (
	row: Pick<PlayerLineRow, "players">,
	hidden?: ReadonlySet<string>
): string[] =>
	row.players
		.map((p) => p.steamId)
		.filter((id) => isSteamId64(id) && !hidden?.has(id));

/** The stored form of a time span (map lines and player lines have `at`). */
export function spanFilter(span: MapChangeSpan): {
	at?: Record<string, Date>;
} {
	const at: Record<string, Date> = {
		...(span.after ? { $gt: span.after } : {}),
		...(span.since ? { $gte: span.since } : {}),
		...(span.before ? { $lt: span.before } : {}),
	};
	return Object.keys(at).length > 0 ? { at } : {};
}

/** Lines as clients show them in `channel`, without the players in `hidden`. */
export async function playerLineDtos(
	rows: readonly PlayerLineRow[],
	channel: string,
	hidden?: ReadonlySet<string>
): Promise<ChatPresenceDto[]> {
	const shown = rows
		.map((row) => ({ row, steamIds: shownPlayers(row, hidden) }))
		.filter(({ steamIds }) => steamIds.length > 0);
	if (shown.length === 0) {
		return [];
	}
	const everywhere = channel === GLOBAL_CHAT_CHANNEL;
	const [authors, names] = await Promise.all([
		loadAuthors(shown.map(({ steamIds }) => steamIds[0] as string)),
		chatServerNames(),
	]);
	return shown.map(({ row, steamIds }) => ({
		at: row.at,
		author: authors.get(steamIds[0] as string) as ChatAuthor,
		...(steamIds.length > 1 ? { count: steamIds.length } : {}),
		...(row.kind === "hop"
			? {
					from: serverLabel(
						names.get(row.fromChannel ?? ""),
						row.fromServerName
					),
				}
			: {}),
		id: String(row._id),
		kind: row.kind,
		serverName:
			everywhere || row.kind === "hop"
				? serverLabel(names.get(row.channel), row.serverName)
				: null,
	}));
}

/** The newest `limit` lines of a channel in a span, oldest first. */
export async function playerLinesIn(
	channel: string,
	span: MapChangeSpan,
	hidden?: ReadonlySet<string>,
	limit = CHANNEL_PAGE_LIMIT
): Promise<ChatPresenceDto[]> {
	const where =
		channel === GLOBAL_CHAT_CHANNEL
			? {}
			: { $or: [{ channel }, { fromChannel: channel }] };
	const rows = await ChatPlayerLineModel.find({ ...where, ...spanFilter(span) })
		.sort({ at: -1 })
		.limit(limit)
		.lean<PlayerLineRow[]>();
	return playerLineDtos(rows.reverse(), channel, hidden);
}

/**
 * The words of a line in game, player and server names without colour codes:
 * "Kiwi moved from SG - x10 to HK - x1000". Empty when nobody is left to name.
 */
export async function playerLineText(row: PlayerLineRow): Promise<string> {
	const steamIds = shownPlayers(row);
	const [first] = steamIds;
	if (!first) {
		return "";
	}
	const [cards, names] = await Promise.all([
		loadProfileCards([first], { by: "steamId" }),
		chatServerNames(),
	]);
	const tag = (channel: string, stored: string | null | undefined) =>
		stripGameMarkup(gameServerTag(serverLabel(names.get(channel), stored)), 64);
	const who =
		steamIds.length > 1
			? `${steamIds.length} players`
			: stripGameMarkup(plainPlayerName(cards.get(first)?.name), 64) ||
				"A player";
	const server = tag(row.channel, row.serverName);
	if (row.kind === "hop") {
		return `${who} moved from ${tag(row.fromChannel ?? "", row.fromServerName)} to ${server}`;
	}
	return `${who} ${row.kind === "join" ? "joined" : "left"} ${server}`;
}
