// Player profiles (profiles.php, profile.php): key resolution, presence and
// the profile view. Wall comments live in ./wall, the directory in
// ./directory, the activity score in ./activity-score.

import { hasRole } from "@hype/auth";
import type { FeaturedItem } from "@hype/contracts/featured-items";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { isSteamId64, tryToSteamId64 } from "@hype/db/lib/steamid";
import { renderContentMarkdown, resolveMentions } from "../core/format";

import { factionTagOfUser } from "../factions/tags";
import { guildTagOfUser } from "../guilds/tags";
import { loadNameTags } from "../inventory/name-tags";
import { cached, clearCache } from "../stats/cache";
import { contractRunsOf } from "../stats/contracts-done";
import { countryCode, countryName } from "../stats/countries";
import { type StandingRanks, standingRanks } from "../stats/player-standing";
import {
	type ActivityCounts,
	activityCounts,
	activityScore,
} from "./activity-score";
import { type AuthorSummary, toAuthorSummary } from "./authors";
import { ONLINE_WINDOW_MS } from "./directory";
import { socialNotFound } from "./errors";
import { featuredItems, toFeaturedItem } from "./featured-items";
import { isObjectIdString } from "./ids";
import { playtimeOf } from "./profile-analysis";
import { buildStats, type ProfileStats } from "./profile-career";
import { type CasinoStats, casinoStats } from "./profile-extras";
import {
	type ProfileLinks,
	type ProfileLinksView,
	profileLinksOf,
} from "./profile-links";
import type { Viewer } from "./viewer";

type ObjectIdT = mongoose.Types.ObjectId;

/** Badge showcase loadout slot (legacy store_loadout loadoutid = 10). */
export const BADGE_SLOT = 10;
const DIGITS_RE = /^\d+$/;
const COUNTRY_PREFIX_RE = /^([A-Z]{2}) - /;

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

async function badgeShowcase(
	userId: ObjectIdT,
	preset: number
): Promise<FeaturedItem | null> {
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
	return item ? toFeaturedItem(item) : null;
}

export interface ProfileView {
	activity: ActivityCounts & { score: number };
	background: string;
	badgeShowcase: FeaturedItem | null;
	bio: { html: string; markdown: string };
	canComment: boolean;
	canEdit: boolean;
	casino: CasinoStats;
	/** The Contributor badge (commits to titantf on GitHub), null when not one. */
	contributor: ProfileLinksView["contributor"];
	/** Display name ("Singapore"), '' when unknown. */
	country: string;
	/** ISO2 code for the flag, null when unknown. */
	countryCode: string | null;
	customUrl: string | null;
	enlisted: { at: string | null; generation: 1 | 2 | 3 };
	/** The player's faction tag chip (links to /factions/<tag>); null when in none. */
	faction: { color: string; name: string; tag: string } | null;
	/** The header's badges the player picked, in order (#1430); empty: automatic. */
	featuredBadges: string[];
	featuredItems: FeaturedItem[];
	/** The player's guild tag chip (links to /guilds/<tag>); null when in none. */
	guild: { color: string; name: string; tag: string } | null;
	isOwner: boolean;
	isPrivate: boolean;
	/** Linked accounts the owner shows (GitHub login, Discord username). */
	links: ProfileLinks;
	presence: Presence;
	/** Overall, region ("#12 in Southeast Asia") and country rank. */
	ranking: StandingRanks;
	stats: ProfileStats;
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

export type ProfileDocLean = Awaited<ReturnType<typeof loadProfileDoc>>;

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
		const [activity, ranks, casino, playtime, runs] = await Promise.all([
			activityCounts(profile.userId),
			// Overall, region and country rank (stats/player-standing).
			standingRanks(profile),
			casinoStats(profile.userId),
			playtimeOf(profile.steamId),
			contractRunsOf(profile.userId),
		]);
		return { activity, casino, playtime, ranks, runs };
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
		{ activity, ranks, casino, playtime, runs },
		featured,
		badge,
		guild,
		faction,
		bioSource,
		linked,
	] = await Promise.all([
		profileAggregates(profile, isOwner),
		featuredItems(profile.userId, profile.settings?.featuredItems),
		badgeShowcase(profile.userId, profile.gameSettings?.loadoutPreset ?? 0),
		guildTagOfUser(profile.userId),
		factionTagOfUser(profile.userId),
		// @name and @<profile id> in the bio link to that player, as in posts.
		resolveMentions(profile.bio ?? ""),
		profileLinksOf(profile.userId),
	]);
	return {
		activity: { ...activity, score: activityScore(activity) },
		background: profile.background ?? "",
		badgeShowcase: badge,
		casino,
		contributor: linked.contributor,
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
		featuredBadges: profile.settings?.featuredBadges ?? [],
		featuredItems: featured,
		guild,
		isOwner,
		isPrivate: Boolean(profile.settings?.privateProfile),
		links: linked.links,
		presence: presenceOf(profile),
		ranking: ranks,
		stats: buildStats(profile, playtime?.total ?? null, runs),
		statusText: profile.statusText ?? "",
		user: summary,
	};
}
