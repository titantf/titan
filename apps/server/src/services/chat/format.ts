// Pure helpers shared by the chat package (no DB / env access).

import type { ChatBadge } from "@hype/contracts/chat";
import { EMOTE_NAME_RE } from "@hype/contracts/chat";
import { hasPlus, userBadge } from "../core/badges";

export type { ChatBadge } from "@hype/contracts/chat";
export {
	CHAT_MESSAGE_MAX,
	EMOTE_NAME_RE,
	isValidChannel,
} from "@hype/contracts/chat";

/** SteamID64 of the legacy "master" account — shown without a chat badge. */
export { MASTER_STEAM_ID } from "../core/badges";

/** A server is live when it pinged within this window (legacy `time + 180 > now`). */
export const SERVER_LIVE_WINDOW_MS = 180_000;

/** Messages returned when a channel is opened (legacy load_chat LIMIT 100). */
export const CHANNEL_INITIAL_LIMIT = 100;
/** Messages per history / poll page (legacy load_chat_history LIMIT 50). */
export const CHANNEL_PAGE_LIMIT = 50;

/** Legacy emote token regex: `/:[^:\s]*(?:::[^:\s]*)*:/`. */
const EMOTE_TOKEN_RE = /:[^:\s]*(?:::[^:\s]*)*:/gu;

/** Unique emote names referenced as `:name:` in a message (colons stripped, trimmed). */
export function extractEmoteNames(message: string): string[] {
	const names = new Set<string>();
	for (const match of message.matchAll(EMOTE_TOKEN_RE)) {
		const name = match[0].replaceAll(":", "").trim();
		if (name && EMOTE_NAME_RE.test(name)) {
			names.add(name);
		}
	}
	return [...names];
}

const TITAN_PREFIX_RE = /Titan.TF.*[|-] /iu;
const AOT_PREFIX_RE = /Attack on Teufort Official Server.*[|-] /u;
const WINNER_PREFIX_RE = /WINNER.TF.*[|-] /u;
const DECORATION_RE = /[◄►✦]/gu;
const GLOBAL_LABEL_RE = /Titan.TF /iu;

/**
 * Display name of a game server from its hostname (legacy chat_post /
 * load_chatlist cleanup): "| AOT" → "/ AOT", strip "Titan.TF…| ",
 * "Attack on Teufort Official Server…| ", "WINNER.TF…| " prefixes and the
 * ◄ ► ✦ decorations, trim.
 */
export function cleanServerName(hostname: string): string {
	return hostname
		.replaceAll("| AOT", "/ AOT")
		.replace(TITAN_PREFIX_RE, "")
		.replace(AOT_PREFIX_RE, "")
		.replace(WINNER_PREFIX_RE, "")
		.replace(DECORATION_RE, "")
		.trim();
}

/** Server label in the global channel (legacy strips "Titan.TF "). */
export const globalServerLabel = (serverName: string): string =>
	serverName.replace(GLOBAL_LABEL_RE, "");

/** Legacy `CalculateLevel($XP)` (one implementation: services/core/level). */
export { calculateLevel as levelFromScore } from "../core/level";

/** Level badge bucket (css `lvl_N`): <100 → floor(l/10)*10, else floor(l/100)*100. */
export function levelBucket(level: number): number {
	return level < 100
		? Math.floor(level / 10) * 10
		: Math.floor(level / 100) * 100;
}

/**
 * Role badge, legacy precedence: master (none) > root "Chief Admin" > admin >
 * mod > Titan+. Legacy flags map to `user.role` (z → root, b → admin,
 * o → mod) and `profile.plusUntil` (r).
 */
export function badgeFor(input: {
	plusUntil?: Date | null;
	role?: string | null;
	steamId: string;
	now?: Date;
}): ChatBadge {
	return userBadge(input.role, input.plusUntil, {
		hideMaster: true,
		now: input.now ?? Date.now(),
		steamId: input.steamId,
	});
}

/** Legacy emote limit: 5, or 100 for master/root/admin/mod/Titan+ (all set `$plus`). */
export function emoteLimitFor(input: {
	plusUntil?: Date | null;
	role?: string | null;
	now?: Date;
}): number {
	const plus = hasPlus(input.plusUntil, input.role, {
		now: input.now ?? Date.now(),
		staffImpliesPlus: true,
	});
	return plus ? 100 : 5;
}

/** Emotes can be deleted by their creator within this window (legacy 3600 s). */
export const EMOTE_DELETE_WINDOW_MS = 3_600_000;

/** LFG parties are listed for 6 hours (legacy `now - date < 21600`). */
export const LFG_VISIBLE_MS = 21_600_000;

/** Legacy chat_post strips literal "\n" sequences; we also normalise whitespace. */
export const normaliseChatMessage = (message: string): string =>
	message
		.replaceAll("\\n", "")
		.normalize("NFC")
		// biome-ignore lint/suspicious/noControlCharactersInRegex: strip control chars from user input
		.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/gu, "")
		.trim();
