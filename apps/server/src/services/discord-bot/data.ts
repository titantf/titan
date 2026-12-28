// Data behind the Discord bot (apps/discord-bot): leaderboards, a player's
// rank card and the Discord to Steam link. The bot is its own service and has
// no database access; it reads these through /api/discord/bot/* (routes/discord.ts).
//
// Linking itself stays on the website (Settings > Connections, Discord OAuth
// through Better Auth), so a link always proves both the Steam sign-in and the
// Discord account. The bot only reads that link (`account` rows with
// providerId "discord"), and for the caller's own link it can remove it or
// change its sharing flag.
//
// Privacy rules, enforced here and not in the bot:
// - Someone else sees the player behind a Discord account only when the
//   owner of the link turned sharing on (`shareRank` on the link row, off by
//   default) and the profile is not private. Global chat is the exception: a
//   linked member shows there unless they turned it off (titantf/titan#2003,
//   services/chat/discord-bridge.ts).
// - Whatever the asker may not see answers "not_found", exactly like a player
//   or a link that does not exist.
import { AccountModel, type mongoose, ProfileModel } from "@hype/db";

import { getActiveBan } from "../core/bans";
import { levelTag, type ShownLevelSource } from "../core/shown-level";
import { cached } from "../stats/cache";
import { countryCode, countryName } from "../stats/countries";
import { kdr } from "../stats/formulas";
import {
	dodgeballLeaderboard,
	overallLeaderboard,
} from "../stats/leaderboards";
import { standingRanks } from "../stats/player-standing";
import { countryStandings } from "../stats/standings";
import type {
	Board,
	LeaderboardRow,
	LinkSharing,
	PlayerCard,
	PlayerLookup,
} from "./schemas";

/** Leaderboards share the website's 5 minute cache keys (routes/stats.ts). */
const LB_TTL_MS = 5 * 60_000;
const TOP = 10;

export async function leaderboardRows(board: Board): Promise<LeaderboardRow[]> {
	if (board === "countries") {
		// The site's cached standings (same key), so the bot never forces a
		// recount while a stale value is still being served.
		const rows = await countryStandings();
		return rows.slice(0, TOP).map((r) => ({
			countryCode: r.code ?? null,
			name: r.name,
			players: r.players,
			rank: r.rank,
			score: r.score,
		}));
	}
	if (board === "dodgeball") {
		const rows = await cached("lb:dodgeball", LB_TTL_MS, () =>
			dodgeballLeaderboard(25)
		);
		return rows.slice(0, TOP).map((r) => ({
			countryCode: null,
			name: r.player.name,
			rank: r.rank,
			skillRating: r.s1.skillRating,
			topSpeed: r.s1.topSpeed,
		}));
	}
	const rows = await cached(`lb:overall:${TOP}`, LB_TTL_MS, () =>
		overallLeaderboard(TOP)
	);
	return rows.map((r) => ({
		countryCode: r.country.code ?? null,
		kdr: r.kdr,
		level: r.level,
		name: r.player.name,
		rank: r.rank,
		rebirths: r.rebirths,
		score: r.score,
	}));
}

/* ------------------------------- player card ------------------------------ */

interface RankProfile {
	avatar?: string;
	country?: string;
	name?: string;
	rebirth?: ShownLevelSource["rebirth"];
	score?: number;
	settings?: { privateProfile?: boolean } | null;
	stats?: Record<string, number | undefined>;
	steamId: string;
}

const RANK_PROJECTION = {
	avatar: 1,
	country: 1,
	name: 1,
	rebirth: 1,
	score: 1,
	"settings.privateProfile": 1,
	"stats.deaths": 1,
	"stats.kills": 1,
	steamId: 1,
} as const;

const NOT_FOUND: PlayerLookup = { player: null, status: "not_found" };

async function card(p: RankProfile): Promise<PlayerCard> {
	const score = p.score ?? 0;
	const code = countryCode(p.country);
	// The website profile's own counts: the country rank covers every stored
	// spelling of the country, and the region rank comes with it.
	const ranks = await standingRanks(p);
	const kills = p.stats?.kills ?? 0;
	const deaths = p.stats?.deaths ?? 0;
	return {
		avatar: p.avatar?.startsWith("https://") ? p.avatar : null,
		country: code ? { code, name: countryName(p.country) } : null,
		deaths,
		kdr: kdr(kills, deaths),
		kills,
		...levelTag(p),
		name: p.name || p.steamId,
		private: Boolean(p.settings?.privateProfile),
		rank: {
			country: code && ranks.country ? ranks.country.rank : null,
			overall: ranks.overall.rank,
			region: ranks.region
				? { name: ranks.region.name, rank: ranks.region.rank }
				: null,
			total: ranks.overall.total,
		},
		score,
		steamId: p.steamId,
	};
}

/* ---------------------------------- links --------------------------------- */

/** The `account` row that links one Discord account to a website user. */
const linkOf = (discordId: string) => ({
	accountId: discordId,
	providerId: "discord",
});

interface DiscordLink {
	shareRank?: boolean;
	showInChat?: boolean;
	userId: mongoose.Types.ObjectId;
}

/** The link of one Discord account, or null. */
export function findLink(discordId: string): Promise<DiscordLink | null> {
	return AccountModel.findOne(linkOf(discordId))
		.select({ shareRank: 1, showInChat: 1, userId: 1 })
		.lean<DiscordLink | null>()
		.exec();
}

/**
 * The player linked to a Discord account.
 *
 * `self` (the owner asks about their own account) always gets the player,
 * private profile included. Anyone else gets it only when the owner turned
 * sharing on and the profile is not private. Every other case answers
 * "not_found": no link, sharing off (the default) and a private profile
 * cannot be told apart from outside.
 */
export async function linkedPlayer(
	discordId: string,
	self: boolean
): Promise<PlayerLookup> {
	const link = await findLink(discordId);
	if (!(link && (self || link.shareRank === true))) {
		return NOT_FOUND;
	}
	const p = await ProfileModel.findOne({ userId: link.userId })
		.select(RANK_PROJECTION)
		.lean<RankProfile | null>();
	if (!p || (p.settings?.privateProfile && !self)) {
		return NOT_FOUND;
	}
	return { player: await card(p), status: "ok" };
}

/** Whether a Discord account is linked and whether its owner shares the rank. */
export async function linkSharing(discordId: string): Promise<LinkSharing> {
	const link = await findLink(discordId);
	return { linked: link !== null, shared: link?.shareRank === true };
}

/**
 * Turn sharing on or off on the link of one Discord account. Without a link
 * nothing is stored: consent cannot be given ahead of linking. Chat follows the
 * newest choice, so this one takes the place of the switch for chat alone.
 */
export async function setLinkSharing(
	discordId: string,
	shared: boolean
): Promise<LinkSharing> {
	const { matchedCount } = await AccountModel.updateOne(linkOf(discordId), {
		$set: { shareRank: shared },
		$unset: { showInChat: 1 },
	});
	const linked = matchedCount > 0;
	return { linked, shared: linked && shared };
}

/**
 * Look a player up by handle, SteamID or exact Steam name. A private profile
 * answers "not_found", like a name nobody has.
 */
export async function findPlayer(key: string): Promise<PlayerLookup> {
	// Lazy import: the social service pulls in a lot the bot API does not need.
	const { resolveProfile } = await import("../social/profiles");
	const ref = await resolveProfile(key);
	const p = ref
		? await ProfileModel.findOne({ steamId: ref.steamId })
				.select(RANK_PROJECTION)
				.lean<RankProfile | null>()
		: // Most players have no handle: fall back to the exact Steam name ({name}
			// index), the highest scoring one when several share it. A private
			// profile must not hide a public player of the same name.
			await ProfileModel.findOne({
				name: key.trim(),
				"settings.privateProfile": { $ne: true },
			})
				.sort({ score: -1 })
				.select(RANK_PROJECTION)
				.lean<RankProfile | null>();
	if (!p || p.settings?.privateProfile) {
		return NOT_FOUND;
	}
	return { player: await card(p), status: "ok" };
}

/**
 * The linked player has an active site ban. The website refuses every change
 * to a banned account (lib/ban-gate.ts); the bot has no session, so its route
 * asks here before it removes a link.
 */
export async function linkHeldByBan(discordId: string): Promise<boolean> {
	const link = await findLink(discordId);
	const profile = link
		? await ProfileModel.findOne({ userId: link.userId })
				.select({ steamId: 1 })
				.lean<{ steamId: string } | null>()
		: null;
	return profile ? Boolean(await getActiveBan(profile.steamId)) : false;
}

/**
 * Remove the Discord link of one Discord account. True when a link existed.
 * The sharing flag is part of the row and goes with it.
 */
export async function removeLink(discordId: string): Promise<boolean> {
	const { deletedCount } = await AccountModel.deleteOne(linkOf(discordId));
	return deletedCount > 0;
}
