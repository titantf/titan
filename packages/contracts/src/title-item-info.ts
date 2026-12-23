// What a title item says about itself (#1281): its quality and its
// description (what it is, then how you get it), both read from its title
// key (./title-keys.ts). The server writes them when it makes a title item
// (services/titles/grants.ts) and backfills the items made before
// (services/titles/item-info.ts).
//
// Quality, from the one quality list (./items.ts ITEM_QUALITIES):
//   - titles of the day (one holder a day, moving every day): Mythic;
//   - staff titles (the Admin and Moderator roles, the admin ranks): Corrupted;
//   - every other titled key by how hard it is to get (TITLE_KEY_QUALITY);
//   - titles without a key (a shop or custom title staff made) by how many
//     players hold one (qualityByHolders).
//
// Pure data and functions: web, native and the server import this file.
import { ADMIN_RANK_NAMES, ADMIN_RANKS, type AdminRank } from "./admin-xp";
import { CONTRIBUTOR_LEVELS, CONTRIBUTOR_POINTS } from "./contributor-levels";
import type { ItemQuality } from "./items";
import { isPlayerRegion, playerRegionName } from "./player-regions";
import { type FixedTitleKey, titleKeyFamily } from "./title-keys";
import { REGION_OWNER_XP_BOOST_PCT, titleDef } from "./titles-catalog";

/** Quality of every title of the day. */
export const DAILY_TITLE_QUALITY: ItemQuality = "Mythic";
/** Quality of every staff title. */
export const STAFF_TITLE_QUALITY: ItemQuality = "Corrupted";

const DAILY_PREFIX = "leaderboard.daily.";
const REGION_PREFIX = "leaderboard.region.";
const RANK_PREFIX = "role.rank.";

/** Quality of the fixed keys that are not staff titles: how hard each is to get. */
const FIXED_QUALITY: Partial<Record<FixedTitleKey, ItemQuality>> = {
	"card-designer": "Epic",
	contributor: "Rare",
	"event.host": "Rare",
	"event.legend-of-titan": "Legendary",
	"event.legend-slayer": "Epic",
	hero: "Epic",
	plus: "Uncommon",
	sponsor: "Epic",
	twitch: "Rare",
	youtube: "Rare",
};

/**
 * Holders → quality of a title without a key, rarest first: at most 5
 * holders is Legendary, at most 25 Epic, 100 Rare, 500 Uncommon, then Common.
 */
export const TITLE_HOLDER_LADDER: readonly (readonly [number, ItemQuality])[] =
	[
		[5, "Legendary"],
		[25, "Epic"],
		[100, "Rare"],
		[500, "Uncommon"],
	];

/** Quality of a title without a key held by `holders` players (none: Common). */
export function qualityByHolders(holders: number): ItemQuality {
	if (!(holders >= 1)) {
		return "Common";
	}
	return TITLE_HOLDER_LADDER.find(([most]) => holders <= most)?.[1] ?? "Common";
}

const isStaffTitleKey = (key: string): boolean =>
	titleKeyFamily(key) === "role";

/** Last part of a season key ("season.2026-s1.top1" → "top1"), if a place. */
const seasonPlace = (key: string): string | null => {
	const parts = key.split(".");
	return parts.length > 2 ? (parts.at(-1) ?? null) : null;
};

/** Quality of a title by its key; a title without one by its `holders`. */
export function titleItemQuality(
	key: string | null | undefined,
	holders = 0
): ItemQuality {
	const family = key ? titleKeyFamily(key) : null;
	if (!(key && family)) {
		return qualityByHolders(holders);
	}
	if (key.startsWith(DAILY_PREFIX)) {
		return DAILY_TITLE_QUALITY;
	}
	if (isStaffTitleKey(key)) {
		return STAFF_TITLE_QUALITY;
	}
	if (key.startsWith(REGION_PREFIX)) {
		return "Legendary";
	}
	if (family === "season") {
		const place = seasonPlace(key);
		return place === "top1" || place === "1" ? "Legendary" : "Epic";
	}
	if (family === "leaderboard") {
		return "Epic";
	}
	if (family === "donor" || family === "contributor") {
		return "Rare";
	}
	return FIXED_QUALITY[key as FixedTitleKey] ?? "Common";
}

const lines = (what: string, how: string): string =>
	`${what}\nHow to get it: ${how}`;

const FIXED_DESCRIPTION: Partial<Record<FixedTitleKey, string>> = {
	"card-designer": lines(
		"Title of Titan's card designers.",
		"have a card designer application accepted."
	),
	contributor: lines(
		"Title of the players who helped build Titan.",
		"have a commit in a public titantf repository on GitHub, or an issue completed there, and link your GitHub account."
	),
	"event.host": lines(
		"Title of community event hosts.",
		"host an event staff approved on one of Titan's game servers."
	),
	"event.legend-of-titan": lines(
		"Title of Defeat the 7 Legends.",
		"help beat all seven legends."
	),
	"event.legend-slayer": lines(
		"Title of Defeat the 7 Legends.",
		"reach a contributor tier (Bronze or better) on a legend that falls."
	),
	hero: lines(
		"Title of Titan's Heroes, who look after the community without being staff.",
		"have a Hero application accepted, or get a Hero level from staff."
	),
	plus: lines(
		"Title of Titan+ members.",
		"it comes with an active Titan+ subscription and goes when it ends."
	),
	"role.admin": lines(
		"Staff title of Titan's admins.",
		"it comes with the Admin role and goes when the role ends."
	),
	"role.mod": lines(
		"Staff title of Titan's moderators.",
		"it comes with the Moderator role and goes when the role ends."
	),
	sponsor: lines(
		"Title of Titan's server sponsors.",
		"sponsor a game server; it stays while the sponsorship is live."
	),
	twitch: lines(
		"Title of the players who stream Titan on Twitch.",
		"get a Twitch creator tag, or a Twitch level from staff."
	),
	youtube: lines(
		"Title of the players who make videos about Titan on YouTube.",
		"get a YouTube creator tag or have a video about Titan approved, or get a YouTube level from staff."
	),
};

function dailyDescription(id: string): string | null {
	const def = titleDef(id);
	if (def?.period !== "day") {
		return null;
	}
	return lines(
		"Title of the day: one player holds it for a UTC day, then it moves to the next winner.",
		`top the day before. ${def.how} At least ${def.minimumText}.`
	);
}

function regionDescription(region: string): string | null {
	if (!isPlayerRegion(region)) {
		return null;
	}
	const name = playerRegionName(region);
	return lines(
		`Region owner title of ${name}: one player holds it for a week and earns ${REGION_OWNER_XP_BOOST_PCT}% more XP in game while holding it.`,
		`earn the most XP in game in a week among players from ${name}, with at least 5 hours played that week.`
	);
}

function rankDescription(rank: string): string | null {
	if (!(ADMIN_RANKS as readonly string[]).includes(rank)) {
		return null;
	}
	const name = ADMIN_RANK_NAMES[rank as AdminRank];
	return lines(
		`Staff title of the admin rank ${name}.`,
		`staff reach ${name} by earning team XP; a rank-up swaps it for the next rank's title.`
	);
}

function contributorDescription(level: string): string {
	const step = CONTRIBUTOR_LEVELS.find((s) => String(s.level) === level);
	const name = step?.name ?? `contributor level ${level}`;
	return lines(
		`Title of the players at contributor level ${level}, ${name}.`,
		`reach ${step?.points ?? "more"} contributor points: a merged pull request in a public titantf repository on GitHub is ${CONTRIBUTOR_POINTS.mergedPr}, a completed issue ${CONTRIBUTOR_POINTS.completedIssue}. A level-up swaps it for the next one.`
	);
}

/** Season-end places (#473): who the title is for, and the place to reach. */
const SEASON_PLACES: Readonly<Record<string, { where: string; who: string }>> =
	{
		top1: { where: "in first place", who: "the champion" },
		top10: { where: "in places 2 to 10", who: "the top 10" },
		top100: { where: "in places 11 to 100", who: "the top 100" },
	};

function seasonDescription(key: string, rest: string): string {
	const place = SEASON_PLACES[seasonPlace(key) ?? ""];
	if (!place) {
		return lines(
			`Season title (${rest}).`,
			"finish a season with this result."
		);
	}
	const season = `Season ${key.split(".").slice(1, -1).join(" ")}`;
	return lines(
		`Title of ${place.who} of ${season}.`,
		`finish ${season} ${place.where} by season XP; it is handed out once, when the season ends.`
	);
}

function keyedDescription(key: string): string | null {
	const family = titleKeyFamily(key);
	if (family === null) {
		return null;
	}
	if (key.startsWith(DAILY_PREFIX)) {
		return dailyDescription(key.slice(DAILY_PREFIX.length));
	}
	if (key.startsWith(REGION_PREFIX)) {
		return regionDescription(key.slice(REGION_PREFIX.length));
	}
	if (key.startsWith(RANK_PREFIX)) {
		return rankDescription(key.slice(RANK_PREFIX.length));
	}
	const fixed = FIXED_DESCRIPTION[key as FixedTitleKey];
	if (fixed) {
		return fixed;
	}
	const rest = key
		.slice(family.length + 1)
		.split(".")
		.join(" ");
	if (family === "donor") {
		return lines(`Donor title of level ${rest}.`, `reach donor level ${rest}.`);
	}
	if (family === "contributor") {
		return contributorDescription(rest);
	}
	if (family === "season") {
		return seasonDescription(key, rest);
	}
	if (family === "leaderboard") {
		return lines(`Leaderboard title (${rest}).`, "top that leaderboard.");
	}
	return null;
}

export interface TitleDescriptionOptions {
	/** The item is sold in the store (a title without a key). */
	forSale?: boolean;
}

/**
 * The description of a title item: what it is, then a "How to get it:" line
 * (LF between them, the stored form of ./item-description.ts).
 */
export function titleItemDescription(
	key: string | null | undefined,
	options: TitleDescriptionOptions = {}
): string {
	const keyed = key ? keyedDescription(key) : null;
	if (keyed) {
		return keyed;
	}
	return lines(
		"A title to wear next to your name on the site and in game.",
		options.forSale ? "buy it in the store." : "staff hand it out."
	);
}
