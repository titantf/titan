// Player profiles (profiles.php, profile.php): key resolution, presence and
// the profile view. Wall comments live in ./wall, the directory in
// ./directory, the activity score in ./activity-score.

import { hasRole, highestRole } from "@hype/auth";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { FeaturedItem } from "@hype/contracts/featured-items";
import type { PlusTierId } from "@hype/contracts/plus-tiers";
import { serverNameParts } from "@hype/contracts/server-name";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { isSteamId64, tryToSteamId64 } from "@hype/db/lib/steamid";
import { profilePlusTier } from "../commerce/plus-profile-tier";
import { renderContentMarkdown, resolveMentions } from "../core/format";
import { joinDateOrNull } from "../core/join-date";

import { factionTagOfUser } from "../factions/tags";
import { guildTagOfUser } from "../guilds/tags";
import { loadNameTags } from "../inventory/name-tags";
import { liveCrowd } from "../servers/live-state/read";
import { BRIEF_STALE_MS, cached, clearCache } from "../stats/cache";
import { contractRunsOf } from "../stats/contracts-done";
import { countryCode, countryName } from "../stats/countries";
import { type StandingRanks, standingRanks } from "../stats/player-standing";
import {
	type ActivityCounts,
	activityCounts,
	activityScore,
} from "./activity-score";
import { type AuthorSummary, toAuthorSummary } from "./authors";
import {
	type LevelBadges,
	levelBadgesOf,
	type RoleBadges,
	shownRoleBadges,
} from "./badge-choices";
import { ONLINE_WINDOW_MS } from "./directory";
import { withoutDownServer } from "./down-server";
import { socialNotFound } from "./errors";
import { featuredItems, storedItems, withOwnCopies } from "./featured-items";
import { isObjectIdString } from "./ids";
import { playtimeOf } from "./profile-analysis";
import { buildStats, type ProfileStats } from "./profile-career";
import { type CasinoStats, casinoStats } from "./profile-extras";
import {
	type ProfileLinks,
	type ProfileLinksView,
	profileLinksOf,
} from "./profile-links";
import { canViewInventory, isModerator, type Viewer } from "./viewer";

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
	| {
			/** AFK in the game right now (#200). Absent when not. */
			away?: boolean;
			/** The place code of the server ("HK"), "" when its name has none. */
			country: string;
			server: string;
			serverIp: string;
			state: "playing";
	  }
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
		const { name, place } = serverNameParts(
			status.replace(COUNTRY_PREFIX_RE, "")
		);
		return {
			country: COUNTRY_PREFIX_RE.exec(status)?.[1] ?? place,
			server: name,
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

/** `copies`: with what their copy has, as `featuredItems` says it. */
async function badgeShowcase(
	userId: ObjectIdT,
	preset: number,
	copies: boolean
): Promise<FeaturedItem | null> {
	const slot = await LoadoutSlotModel.findOne({
		preset,
		slot: BADGE_SLOT,
		userId,
	})
		.select("inventoryId itemId")
		.lean();
	if (!slot?.itemId) {
		return null;
	}
	// Only show a badge the player still owns (a sold/traded badge stays in the slot until pruned).
	const [has, [badge]] = await Promise.all([
		InventoryItemModel.exists({ itemId: slot.itemId, userId }),
		storedItems([slot.itemId]),
	]);
	if (!(has && badge)) {
		return null;
	}
	const [own = badge] = copies
		? await withOwnCopies(userId, [badge], [], slot.inventoryId)
		: [];
	return own;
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
	/** Titan+ loyalty crest (#534); null without Titan+ or before a month of it. */
	plusTier: PlusTierId | null;
	presence: Presence;
	/** Overall, region ("#12 in Southeast Asia") and country rank. */
	ranking: StandingRanks;
	/** The player's order of the left column's sections (#1613); empty: the default. */
	sectionOrder: string[];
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
	const at = joinDateOrNull(joined)?.toISOString() ?? null;
	if (!imported) {
		return { at, generation: 3 };
	}
	return at ? { at, generation: 2 } : { at: null, generation: 1 };
}

/**
 * How long a profile's counters/ranks are shared by other viewers (owner:
 * always fresh). The first visit after that still gets them while they are
 * counted again, for BRIEF_STALE_MS at most (#1459).
 */
export const PROFILE_AGGREGATES_TTL_MS = 60_000;

/**
 * The heavy, viewer-independent part of a profile view: activity counts
 * (posts, comments, likes, forum), overall/country rank, casino stats and
 * playtime — dozens of counts/aggregations. Cached per profile for
 * PROFILE_AGGREGATES_TTL_MS with in-flight de-duplication; nothing in it
 * depends on who may see the profile (getProfileView checks that on every
 * request, before it gets here). The owner always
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
	return cached(key, PROFILE_AGGREGATES_TTL_MS, load, BRIEF_STALE_MS);
}

/** `presenceOf`, with away while the server they are on marks them AFK. */
async function livePresenceOf(
	profile: Parameters<typeof presenceOf>[0] & { steamId: string }
): Promise<Presence> {
	const presence = presenceOf(await withoutDownServer(profile));
	if (presence.state !== "playing") {
		return presence;
	}
	const { away } = await liveCrowd();
	return away.has(profile.steamId) ? { ...presence, away: true } : presence;
}

/**
 * The player's name chip: account and name tags, read together. The real role
 * of undercover staff (#1242) is in it for themselves and staff only.
 */
async function profileSummary(
	profile: ProfileDocLean,
	viewer: Viewer | null
): Promise<AuthorSummary> {
	const [user, tags] = await Promise.all([
		UserModel.findById(profile.userId).select("role name image").lean(),
		loadNameTags([
			{ preset: profile.gameSettings?.loadoutPreset, userId: profile.userId },
		]),
	]);
	const summary = toAuthorSummary(profile, user?.role, user ?? undefined);
	const seesRole = viewer?.id === summary.id || isModerator(viewer);
	return {
		...summary,
		role: seesRole ? highestRole(user?.role) : summary.role,
		// Titles, shared links and labels take it as plain text (#2380).
		name: plainPlayerName(summary.name) || "Unknown",
		tags: tags.get(String(profile.userId)) ?? null,
	};
}

/** What a private profile shows to others. */
export interface PrivateProfileView {
	isPrivate: true;
	user: AuthorSummary;
	viewable: false;
}

const privateView = async (
	profile: ProfileDocLean,
	viewer: Viewer | null
): Promise<PrivateProfileView> => ({
	isPrivate: true,
	user: await profileSummary(profile, viewer),
	viewable: false,
});

export async function getProfileView(
	steamId: string,
	viewer: Viewer | null
): Promise<PrivateProfileView | ProfileView> {
	const profile = await loadProfileDoc(steamId);
	return canViewProfile(profile, viewer)
		? await openView(profile, viewer)
		: await privateView(profile, viewer);
}

/** The view with the badges of the player's roles, as the page shows it. */
export type ProfilePage = LevelBadges & ProfileView & RoleBadges;

/**
 * `getProfileView` with the role badges. The levels are read next to the view,
 * not after it (#1459). Staff with admin XP: rank, level and XP total for
 * every viewer (#1203), unless they hide it (#1242); a hidden contributor
 * level likewise.
 */
export async function getProfilePage(
	steamId: string,
	viewer: Viewer | null
): Promise<PrivateProfileView | ProfilePage> {
	const profile = await loadProfileDoc(steamId);
	if (!canViewProfile(profile, viewer)) {
		return await privateView(profile, viewer);
	}
	const [view, levels] = await Promise.all([
		openView(profile, viewer),
		levelBadgesOf(profile),
	]);
	const badges = await shownRoleBadges({
		choices: profile.settings,
		contributor: view.contributor,
		role: view.user.role,
		userId: view.user.id,
		viewer,
	});
	return { ...view, ...levels, ...badges };
}

/** The view of a profile this viewer may see. */
async function openView(
	profile: ProfileDocLean,
	viewer: Viewer | null
): Promise<ProfileView> {
	const isOwner = Boolean(viewer && viewer.id === String(profile.userId));
	const copies = canViewInventory(profile, viewer);
	const [
		user,
		{ activity, ranks, casino, playtime, runs },
		featured,
		badge,
		guild,
		faction,
		bioSource,
		linked,
		plusTier,
		presence,
	] = await Promise.all([
		profileSummary(profile, viewer),
		profileAggregates(profile, isOwner),
		featuredItems(profile.userId, profile.settings?.featuredItems, copies),
		badgeShowcase(
			profile.userId,
			profile.gameSettings?.loadoutPreset ?? 0,
			copies
		),
		guildTagOfUser(profile.userId),
		factionTagOfUser(profile.userId),
		// @name and @<profile id> in the bio link to that player, as in posts.
		resolveMentions(profile.bio ?? ""),
		profileLinksOf(profile.userId),
		profilePlusTier(profile.userId, profile.plusUntil),
		livePresenceOf(profile),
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
		plusTier,
		presence,
		ranking: ranks,
		sectionOrder: profile.settings?.profileSections ?? [],
		stats: buildStats(profile, playtime?.total ?? null, runs),
		statusText: profile.statusText ?? "",
		user,
	};
}
