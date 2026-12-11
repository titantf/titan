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
//   default) and the profile is not private.
// - Whatever the asker may not see answers "not_found", exactly like a player
//   or a link that does not exist.
import type { mongoose } from "@hype/db";
import { AccountModel, ProfileModel } from "@hype/db";

import { cached } from "../stats/cache";
import { countryCode, countryName } from "../stats/countries";
import { calculateLevel, kdr } from "../stats/formulas";
import {
	countryLeaderboard,
	dodgeballLeaderboard,
	overallLeaderboard,
} from "../stats/leaderboards";
import type {
	Board,
	LeaderboardRow,
	LinkSharing,
	PlayerCard,
	PlayerLookup,
} from "./schemas";

/** Leaderboards share the website's 5 minute cache keys (routes/stats.ts). */
const LB_TTL_MS = 5 * 60_000;
const RANK_TTL_MS = 2 * 60_000;
const TOP = 10;

export async function leaderboardRows(board: Board): Promise<LeaderboardRow[]> {
	if (board === "countries") {
		const rows = await cached("lb:countries", LB_TTL_MS, () =>
			countryLeaderboard()
		);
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
		score: r.score,
	}));
}

/* ------------------------------- player card ------------------------------ */

interface RankProfile {
	avatar?: string;
	country?: string;
	name?: string;
	score?: number;
	settings?: { privateProfile?: boolean } | null;
	stats?: Record<string, number | undefined>;
	steamId: string;
}

const RANK_PROJECTION = {
	avatar: 1,
	country: 1,
	name: 1,
	score: 1,
	"settings.privateProfile": 1,
	"stats.deaths": 1,
	"stats.kills": 1,
	steamId: 1,
} as const;

const NOT_FOUND: PlayerLookup = { player: null, status: "not_found" };

/** Same counts as the website profile (COUNT(score >= mine)), cached per (score, country). */
function rankOf(score: number, country: string | null) {
	return cached(
		`discord:rank:${score}:${country ?? ""}`,
		RANK_TTL_MS,
		async () => {
			const [overall, total, inCountry] = await Promise.all([
				ProfileModel.countDocuments({ score: { $gte: score } }),
				ProfileModel.estimatedDocumentCount(),
				country
					? ProfileModel.countDocuments({ country, score: { $gte: score } })
					: Promise.resolve(0),
			]);
			return { inCountry, overall, total };
		}
	);
}

async function card(p: RankProfile): Promise<PlayerCard> {
	const score = p.score ?? 0;
	const code = countryCode(p.country);
	const country = p.country?.trim() ? p.country : null;
	const { overall, total, inCountry } = await rankOf(score, country);
	const kills = p.stats?.kills ?? 0;
	const deaths = p.stats?.deaths ?? 0;
	return {
		avatar: p.avatar?.startsWith("https://") ? p.avatar : null,
		country: code ? { code, name: countryName(p.country) } : null,
		deaths,
		kdr: kdr(kills, deaths),
		kills,
		level: calculateLevel(score),
		name: p.name || p.steamId,
		private: Boolean(p.settings?.privateProfile),
		rank: { country: code ? inCountry : null, overall, total },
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
	userId: mongoose.Types.ObjectId;
}

function findLink(discordId: string): Promise<DiscordLink | null> {
	return AccountModel.findOne(linkOf(discordId))
		.select({ shareRank: 1, userId: 1 })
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
 * nothing is stored: consent cannot be given ahead of linking.
 */
export async function setLinkSharing(
	discordId: string,
	shared: boolean
): Promise<LinkSharing> {
	const { matchedCount } = await AccountModel.updateOne(linkOf(discordId), {
		$set: { shareRank: shared },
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
			// index), the highest scoring one when several share it.
			await ProfileModel.findOne({ name: key.trim() })
				.sort({ score: -1 })
				.select(RANK_PROJECTION)
				.lean<RankProfile | null>();
	if (!p || p.settings?.privateProfile) {
		return NOT_FOUND;
	}
	return { player: await card(p), status: "ok" };
}

/**
 * Remove the Discord link of one Discord account. True when a link existed.
 * The sharing flag is part of the row and goes with it.
 */
export async function removeLink(discordId: string): Promise<boolean> {
	const { deletedCount } = await AccountModel.deleteOne(linkOf(discordId));
	return deletedCount > 0;
}
