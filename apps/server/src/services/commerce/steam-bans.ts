// Whether Steam bars an account from trading (ISteamUser/GetPlayerBans).
// Every good answer is stored (`steam_ban_checks`) and used again for a short
// while. No answer is never read as "not banned": the caller gets "unknown".
//
// This may ask Steam, so call it before a transaction, never inside one.
import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import { SteamBanCheckModel } from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { createSteamWebApi } from "../tf2/steam/web-api";

export type SteamBanState = "banned" | "clean" | "unknown";

/** How old a stored answer may be for the Bank page and a new order. */
export const STEAM_BAN_MAX_AGE_MS = 10 * 60_000;

/** The bot and the player both wait for this answer. */
const TIMEOUT_MS = 5000;

/** True for an individual account's SteamID64. */
export const isPlayerSteamId = (steamId: string | null | undefined): boolean =>
	isSteamId64(steamId ?? "");

/** GetPlayerBans for one account, as Steam sent it. */
export type SteamBanReader = (steamId: string) => Promise<unknown>;

let reader: SteamBanReader | null = null;

function defaultReader(): SteamBanReader {
	reader ??= createSteamWebApi({
		key: () => ENV.STEAM_API_KEY,
		timeoutMs: TIMEOUT_MS,
	}).playerBans;
	return reader;
}

/** TEST ONLY: ask `next` instead of Steam (null builds the real one again). */
export function setSteamBanReader(next: SteamBanReader | null): void {
	reader = next;
}

/** Steam's answer for this account, or null when it holds none. */
function readAnswer(body: unknown, steamId: string): boolean | null {
	const players = (body as { players?: unknown } | null | undefined)?.players;
	if (!Array.isArray(players)) {
		return null;
	}
	const row = players.find(
		(p: { SteamId?: unknown } | null) => p?.SteamId === steamId
	) as { CommunityBanned?: unknown; EconomyBan?: unknown } | undefined;
	if (
		typeof row?.CommunityBanned !== "boolean" ||
		typeof row.EconomyBan !== "string"
	) {
		return null;
	}
	return row.CommunityBanned || row.EconomyBan !== "none";
}

const stateOf = (banned: boolean): SteamBanState =>
	banned ? "banned" : "clean";

interface StoredAnswer {
	banned: boolean;
	checkedAt: Date;
	steamId: string;
}

const storedAnswers = (steamIds: string[]): Promise<StoredAnswer[]> =>
	SteamBanCheckModel.find({ steamId: { $in: steamIds } }).lean<
		StoredAnswer[]
	>();

/**
 * The last stored answers, of any age, and when they came, by SteamID64: for
 * lists that show their age. Never asks Steam.
 */
export async function storedSteamChecks(
	steamIds: string[]
): Promise<{ bans: Map<string, SteamBanState>; checkedAt: Map<string, Date> }> {
	const rows = await storedAnswers(steamIds);
	return {
		bans: new Map(rows.map((r) => [r.steamId, stateOf(r.banned)])),
		checkedAt: new Map(rows.map((r) => [r.steamId, r.checkedAt])),
	};
}

/** An account's Steam bans, at most `maxAgeMs` old. */
export async function steamBanState(
	steamId: string | null | undefined,
	maxAgeMs: number,
	now = new Date()
): Promise<SteamBanState> {
	if (!(steamId && isPlayerSteamId(steamId))) {
		return "unknown";
	}
	const stored = await SteamBanCheckModel.findOne({
		checkedAt: { $gt: new Date(now.getTime() - maxAgeMs) },
		steamId,
	}).lean<{ banned: boolean }>();
	if (stored) {
		return stateOf(stored.banned);
	}
	let banned: boolean | null;
	try {
		banned = readAnswer(await defaultReader()(steamId), steamId);
	} catch (error) {
		logEvent("warn", { action: "steam_bans.failed" }, error);
		return "unknown";
	}
	if (banned === null) {
		logEvent("warn", { action: "steam_bans.unreadable" });
		return "unknown";
	}
	await SteamBanCheckModel.updateOne(
		{ steamId },
		{ $set: { banned, checkedAt: now } },
		{ upsert: true }
	);
	return stateOf(banned);
}
