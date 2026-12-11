// Player profiles (profiles.php, profile.php): key resolution, presence and
// the profile view. Wall comments live in ./wall, the directory in
// ./directory, the activity score in ./activity-score.

import { hasRole } from "@hype/auth";
import { CRAFTED_ONLY_QUALITIES } from "@hype/contracts/items";
import type { mongoose } from "@hype/db";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { isSteamId64, tryToSteamId64 } from "@hype/db/lib/steamid";
import { renderContentMarkdown, resolveMentions } from "../core/format";

import { calculateLevel } from "../core/level";
import { factionTagOfUser } from "../factions/tags";
import { guildTagOfUser } from "../guilds/tags";
import { itemImageUrl } from "../inventory/catalog";
import { loadNameTags } from "../inventory/name-tags";
import { cached, clearCache } from "../stats/cache";
import { countryCode, countryName } from "../stats/countries";
import type { StandingRanks } from "../stats/player-standing";
import { standingRanks } from "../stats/player-standing";
import type { ActivityCounts } from "./activity-score";
import { activityCounts, activityScore } from "./activity-score";
import type { AuthorSummary } from "./authors";
import { toAuthorSummary } from "./authors";
import { ONLINE_WINDOW_MS } from "./directory";
import { socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { playtimeOf } from "./profile-analysis";
import type { CasinoStats } from "./profile-extras";
import { casinoStats } from "./profile-extras";
import type { Viewer } from "./viewer";

type ObjectIdT = mongoose.Types.ObjectId;

/** Badge showcase loadout slot (legacy store_loadout loadoutid = 10). */
export const BADGE_SLOT = 10;
/**
 * Featured items: Mythic / Titanium quality or Badge type (legacy), plus the
 * crafted-only Chemistry Set rarities (Holy, Divine, Grand).
 */
export const FEATURED_QUALITIES: string[] = [
	"Mythic",
	...CRAFTED_ONLY_QUALITIES,
	"Titanium",
];
export const FEATURED_TYPES = ["Badge"];

const DIGITS_RE = /^\d+$/u;
const COUNTRY_PREFIX_RE = /^(?<region>[A-Z]{2}) - /u;

/* -------------------------------- resolving ------------------------------- */

interface ProfileRef {
	steamId: string;
	userId: ObjectIdT;
}

/**
 * Resolve a profile key: SteamID64 / any SteamID format, legacy numeric id
 * (profiles/{id}), custom URL (p/{url}) or username.
 */
export async function resolveProfile(key: string): Promise<ProfileRef | null> {
	const k = key.trim();
	if (!k || k.length > 64) {
		return null;
	}
	const pick = "steamId userId";
	if (isObjectIdString(k)) {
		// User id fallback used by older chips (`/profiles/<userId>`).
		const byUser = await ProfileModel.findOne({ userId: k })
			.select(pick)
			.lean<ProfileRef>();
		if (byUser) {
			return byUser;
		}
	}
	if (isSteamId64(k)) {
		return ProfileModel.findOne({ steamId: k }).select(pick).lean<ProfileRef>();
	}
	if (DIGITS_RE.test(k)) {
		const byLegacy = await ProfileModel.findOne({ legacyId: Number(k) })
			.select(pick)
			.lean<ProfileRef>();
		if (byLegacy) {
			return byLegacy;
		}
	}
	const asSteam = tryToSteamId64(k);
	if (asSteam) {
		const bySteam = await ProfileModel.findOne({ steamId: asSteam })
			.select(pick)
			.lean<ProfileRef>();
		if (bySteam) {
			return bySteam;
		}
	}
	const collation = { locale: "en", strength: 2 } as const;
	const byUrl = await ProfileModel.findOne({ customUrl: k })
		.collation(collation)
		.select(pick)
		.lean<ProfileRef>();
	if (byUrl) {
		return byUrl;
	}
	return ProfileModel.findOne({ username: k })
		.collation(collation)
		.select(pick)
		.lean<ProfileRef>();
}

/* --------------------------------- profile -------------------------------- */

export type Presence =
	| { state: "playing"; server: string; country: string; serverIp: string }
	| { state: "online"; lastSeenWebAt: string; serverIp: string }
	| {
			state: "offline";
			lastSeenWebAt: string | null;
			lastSeenGameAt: string | null;
			serverIp: string;
	  };

/** Legacy status panel: status = server name (playing) | "Web" | unix time of last game. */
export function presenceOf(
	p: {
		lastPlayedAt?: Date | null;
		lastSeenWebAt?: Date | null;
		serverIp?: string;
		status?: string;
	},
	now = Date.now()
): Presence {
	const status = (p.status ?? "").trim();
	const serverIp = p.serverIp ?? "";
	if (status && status !== "Web" && !DIGITS_RE.test(status)) {
		return {
			country: COUNTRY_PREFIX_RE.exec(status)?.[1] ?? status.slice(0, 2),
			server: status.replace(COUNTRY_PREFIX_RE, ""),
			serverIp,
			state: "playing",
		};
	}
	if (p.lastSeenWebAt && now - p.lastSeenWebAt.getTime() < ONLINE_WINDOW_MS) {
		return {
			lastSeenWebAt: p.lastSeenWebAt.toISOString(),
			serverIp,
			state: "online",
		};
	}
	let lastSeenGameAt: string | null = null;
	if (DIGITS_RE.test(status) && Number(status) > 0) {
		lastSeenGameAt = new Date(Number(status) * 1000).toISOString();
	} else if (p.lastPlayedAt) {
		lastSeenGameAt = p.lastPlayedAt.toISOString();
	}
	return {
		lastSeenGameAt,
		lastSeenWebAt: p.lastSeenWebAt ? p.lastSeenWebAt.toISOString() : null,
		serverIp,
		state: "offline",
	};
}

export interface ItemCard {
	id: string;
	image: string;
	name: string;
	quality: string;
	type: string;
}

const toItemCard = (i: {
	_id: ObjectIdT;
	image?: string;
	name: string;
	quality?: string;
	type?: string;
}): ItemCard => ({
	id: String(i._id),
	image: itemImageUrl(i.image),
	name: i.name,
	quality: i.quality ?? "",
	type: i.type ?? "",
});

/**
 * Mythic / Titanium / Badge items the player owns. The featured definitions
 * are a small, indexed set ({quality}, {type, name}), so only the owner's rows
 * of those items are read (the old distinct read every row of the backpack).
 */
async function featuredItems(userId: ObjectIdT): Promise<ItemCard[]> {
	const featured = await StoreItemModel.find({
		$or: [
			{ quality: { $in: FEATURED_QUALITIES } },
			{ type: { $in: FEATURED_TYPES } },
		],
	})
		.select("name image quality type")
		.lean();
	if (featured.length === 0) {
		return [];
	}
	const owned = new Set(
		(
			await InventoryItemModel.distinct("itemId", {
				itemId: { $in: featured.map((i) => i._id) },
				// Emptied stacks are deleted in the same transaction; legacy rows
				// may still carry 0.
				quantity: { $gt: 0 },
				userId,
			})
		).map(String)
	);
	return featured
		.filter((i) => owned.has(String(i._id)))
		.slice(0, 48)
		.map(toItemCard);
}

async function badgeShowcase(
	userId: ObjectIdT,
	preset: number
): Promise<ItemCard | null> {
	const slot = await LoadoutSlotModel.findOne({
		preset,
		slot: BADGE_SLOT,
		userId,
	})
		.select("itemId")
		.lean();
	if (!slot?.itemId) {
		return null;
	}
	// Only show a badge the player still owns (a sold/traded badge stays in the slot until pruned).
	if (!(await InventoryItemModel.exists({ itemId: slot.itemId, userId }))) {
		return null;
	}
	const item = await StoreItemModel.findById(slot.itemId)
		.select("name image quality type")
		.lean();
	return item ? toItemCard(item) : null;
}

export interface ProfileView {
	activity: ActivityCounts & { score: number };
	background: string;
	badgeShowcase: ItemCard | null;
	bio: { html: string; markdown: string };
	canComment: boolean;
	canEdit: boolean;
	casino: CasinoStats;
	/** Display name ("Singapore"), '' when unknown. */
	country: string;
	/** ISO2 code for the flag, null when unknown. */
	countryCode: string | null;
	customUrl: string | null;
	enlisted: { at: string | null; generation: 1 | 2 | 3 };
	/** The player's faction tag chip (links to /factions/<tag>); null when in none. */
	faction: { color: string; name: string; tag: string } | null;
	featuredItems: ItemCard[];
	/** The player's guild tag chip (links to /guilds/<tag>); null when in none. */
	guild: { color: string; name: string; tag: string } | null;
	isOwner: boolean;
	isPrivate: boolean;
	presence: Presence;
	/** Overall, region ("#12 in Southeast Asia") and country rank. */
	ranking: StandingRanks;
	stats: {
		credits: number;
		deaths: number;
		dodgeball: {
			s1: { rating: number; topSpeed: number };
			s2: { rating: number; seasonHigh: number; topSpeed: number };
		};
		events: {
			killingCamp: number;
			summerChallenge: number;
			tourOfDestruction: number;
		};
		gems: number;
		/** Legacy Hours Played (mostactive total), 1 dp; null when never tracked. */
		hoursPlayed: number | null;
		kdr: number;
		kills: number;
		level: number;
		questsCompleted: number;
		robotAssists: number;
		robotDeaths: number;
		robotKills: number;
		roundsWon: number;
		xp: number;
	};
	statusText: string;
	user: AuthorSummary;
}

/** Private profiles are visible only to the owner, mods and admins. */
export function canViewProfile(
	profile: {
		userId: ObjectIdT;
		settings?: { privateProfile?: boolean } | null;
	},
	viewer: Viewer | null
) {
	if (!profile.settings?.privateProfile) {
		return true;
	}
	return Boolean(
		viewer &&
			(viewer.id === String(profile.userId) || hasRole(viewer.role, "mod"))
	);
}

export async function loadProfileDoc(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	return profile;
}

type ProfileDocLean = Awaited<ReturnType<typeof loadProfileDoc>>;

function buildStats(
	profile: ProfileDocLean,
	playtimeSeconds: number | null
): ProfileView["stats"] {
	const stats = profile.stats ?? {};
	const kills = stats.kills ?? 0;
	const deaths = stats.deaths ?? 0;
	const score = profile.score ?? 0;
	return {
		credits: profile.credits ?? 0,
		deaths,
		dodgeball: {
			s1: {
				rating: stats.srDodgeball ?? 0,
				topSpeed: stats.speedDodgeball ?? 0,
			},
			s2: {
				rating: stats.srDodgeballS2 ?? 0,
				seasonHigh: stats.shDodgeballS2 ?? 0,
				topSpeed: stats.speedDodgeballS2 ?? 0,
			},
		},
		events: {
			killingCamp: stats.battlepassKillingCamp ?? 0,
			summerChallenge: stats.summerChallenge ?? 0,
			tourOfDestruction: stats.battlepassTourOfDestruction ?? 0,
		},
		gems: profile.gems ?? 0,
		hoursPlayed:
			playtimeSeconds === null
				? null
				: Math.round((playtimeSeconds / 3600) * 10) / 10,
		// Legacy: KDR = kills / max(deaths, 1), 3 dp.
		kdr: Math.round((kills / Math.max(deaths, 1)) * 1000) / 1000,
		kills,
		level: calculateLevel(score),
		questsCompleted: stats.questsCompleted ?? 0,
		robotAssists: stats.robotAssists ?? 0,
		robotDeaths: stats.robotDeaths ?? 0,
		robotKills: stats.robotKills ?? 0,
		roundsWon: stats.roundsWon ?? 0,
		xp: score,
	};
}

/**
 * Which Titan a player first enlisted on. Profiles imported from the Titan 2
 * database carry a `legacyId`; Titan 2 kept `joined = 0` for the players it
 * inherited from Titan 1 ("Enlisted sometime very long ago (1st Gen)"). A
 * profile with no `legacyId` was made by this site, Titan 3. Generations 1
 * and 2 earn the legacy medal on the profile.
 */
export function enlisted(
	joined: Date | null | undefined,
	legacyId: unknown
): ProfileView["enlisted"] {
	const imported = legacyId !== undefined && legacyId !== null;
	const at = joined && joined.getTime() > 0 ? joined.toISOString() : null;
	if (!imported) {
		return { at, generation: 3 };
	}
	return at ? { at, generation: 2 } : { at: null, generation: 1 };
}

/** How long other viewers may see a profile's counters/ranks (owner: always fresh). */
export const PROFILE_AGGREGATES_TTL_MS = 60_000;

/**
 * The heavy, viewer-independent part of a profile view: activity counts
 * (posts, comments, likes, forum), overall/country rank, casino stats and
 * playtime — dozens of counts/aggregations. Cached per profile for
 * PROFILE_AGGREGATES_TTL_MS with in-flight de-duplication; the owner always
 * gets a fresh read so their own changes show immediately (and refresh the
 * cache for everyone else).
 */
function profileAggregates(profile: ProfileDocLean, fresh: boolean) {
	const key = `social:profile:${String(profile.userId)}`;
	const load = async () => {
		const [activity, ranks, casino, playtime] = await Promise.all([
			activityCounts(profile.userId),
			// Overall, region and country rank (stats/player-standing).
			standingRanks(profile),
			casinoStats(profile.userId),
			playtimeOf(profile.steamId),
		]);
		return { activity, casino, playtime, ranks };
	};
	if (fresh) {
		clearCache(key);
	}
	return cached(key, PROFILE_AGGREGATES_TTL_MS, load);
}

export async function getProfileView(
	steamId: string,
	viewer: Viewer | null
): Promise<
	ProfileView | { isPrivate: true; user: AuthorSummary; viewable: false }
> {
	const profile = await loadProfileDoc(steamId);
	const user = await UserModel.findById(profile.userId)
		.select("role name image")
		.lean();
	const tags = await loadNameTags([
		{ preset: profile.gameSettings?.loadoutPreset, userId: profile.userId },
	]);
	const summary: AuthorSummary = {
		...toAuthorSummary(profile, user?.role, user ?? undefined),
		tags: tags.get(String(profile.userId)) ?? null,
	};
	if (!canViewProfile(profile, viewer)) {
		return { isPrivate: true, user: summary, viewable: false };
	}
	const isOwner = Boolean(viewer && viewer.id === String(profile.userId));
	const [
		{ activity, ranks, casino, playtime },
		featured,
		badge,
		guild,
		faction,
		bioSource,
	] = await Promise.all([
		profileAggregates(profile, isOwner),
		featuredItems(profile.userId),
		badgeShowcase(profile.userId, profile.gameSettings?.loadoutPreset ?? 0),
		guildTagOfUser(profile.userId),
		factionTagOfUser(profile.userId),
		// @name and @<profile id> in the bio link to that player, as in posts.
		resolveMentions(profile.bio ?? ""),
	]);
	return {
		activity: { ...activity, score: activityScore(activity) },
		background: profile.background ?? "",
		badgeShowcase: badge,
		casino,
		bio: {
			html: renderContentMarkdown(bioSource),
			markdown: profile.bio ?? "",
		},
		canComment: Boolean(viewer),
		canEdit: isOwner,
		country: countryName(profile.country),
		countryCode: countryCode(profile.country),
		customUrl: profile.customUrl ?? null,
		enlisted: enlisted(profile.joinedAt, profile.legacyId),
		faction,
		featuredItems: featured,
		guild,
		isOwner,
		isPrivate: Boolean(profile.settings?.privateProfile),
		presence: presenceOf(profile),
		ranking: ranks,
		stats: buildStats(profile, playtime?.total ?? null),
		statusText: profile.statusText ?? "",
		user: summary,
	};
}
