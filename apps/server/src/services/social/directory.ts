// Player directory (profiles.php list) and the home panel's online users and
// community stats (load_home.php).
import { ProfileModel, UserModel } from "@hype/db";

import { BIRTHDAY_PROFILE_FIELDS } from "../core/birthday";
import { searchUsers } from "../core/search";
import { caseInsensitivePrefix } from "../core/text-search";
import { FLAIR_PROFILE_FIELD, UNUSUAL_PROFILE_FIELD } from "../flair/ref";
import { NAME_TAG_PROFILE_FIELD } from "../inventory/name-tags";
import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { countryCode, countryName } from "../stats/countries";
import { toAuthorSummaries } from "./authors";

/** Legacy: "Online" when lastseen_web is within 600 s. */
export const ONLINE_WINDOW_MS = 600_000;

/** Unfiltered first pages are the hot path (the /profiles landing page). */
const DIRECTORY_CACHE_TTL_MS = 30_000;
const DIRECTORY_CACHE_PAGES = 3;

/**
 * profiles.php directory: search by name, username or SteamID, most recently
 * seen first.
 * Private profiles stand at the end by account age, without country or
 * presence: their place in the list would tell when they were last here.
 */
export function searchProfiles(
	q: string | undefined,
	page: number,
	limit: number
) {
	if (q || page > DIRECTORY_CACHE_PAGES) {
		return queryProfiles(q, page, limit);
	}
	return cached(
		`social:directory:${page}:${limit}`,
		DIRECTORY_CACHE_TTL_MS,
		() => queryProfiles(undefined, page, limit),
		BRIEF_STALE_MS
	);
}

/** One slice of the directory; `settings.undercover` hides a staff badge (#1242). */
const readDirectory = (
	filter: Record<string, unknown>,
	sort: string,
	skip: number,
	limit: number
) =>
	ProfileModel.find(filter)
		.sort(sort)
		.skip(skip)
		.limit(limit)
		.select(
			`userId steamId name avatar nameColor score rebirth plusUntil username legacyId country lastSeenWebAt status settings.privateProfile settings.undercover ${FLAIR_PROFILE_FIELD} ${UNUSUAL_PROFILE_FIELD} ${BIRTHDAY_PROFILE_FIELDS} ${NAME_TAG_PROFILE_FIELD}`
		)
		.lean();

/** One page: the open profiles by last visit, then the private ones. */
async function directoryPage(
	filter: Record<string, unknown>,
	page: number,
	limit: number
) {
	const skip = (page - 1) * limit;
	const open = { ...filter, "settings.privateProfile": { $ne: true } };
	// Matches the { lastSeenWebAt: -1, _id: -1 } index (no blocking sort).
	const seen = await readDirectory(open, "-lastSeenWebAt -_id", skip, limit);
	if (seen.length === limit) {
		return seen;
	}
	// The open profiles end on this page, or ended on an earlier one.
	const before =
		seen.length > 0 ? skip : await ProfileModel.countDocuments(open);
	const hidden = await readDirectory(
		{ ...filter, "settings.privateProfile": true },
		"-_id",
		Math.max(0, skip - before),
		limit - seen.length
	);
	return [...seen, ...hidden];
}

/** Players of the site search that a directory search can add. */
const ALSO_FOUND = 50;

/**
 * Who a directory search lists: every name that starts with `q`, inside the
 * { name } index ranges (an unbounded /^q/i walked every key), and the best
 * matches of the site search that those ranges miss: a SteamID, a username, a
 * name with accents or colour codes.
 */
async function directoryFilter(q: string): Promise<Record<string, unknown>> {
	const byName = caseInsensitivePrefix("name", q);
	const start = q.toLowerCase();
	const others = (await searchUsers(q, ALSO_FOUND))
		.filter((hit) => !hit.name.toLowerCase().startsWith(start))
		.map((hit) => hit.userId);
	return others.length > 0
		? { $or: [byName, { userId: { $in: others } }] }
		: byName;
}

async function queryProfiles(
	q: string | undefined,
	page: number,
	limit: number
) {
	const filter = q ? await directoryFilter(q) : {};
	const [docs, total] = await Promise.all([
		directoryPage(filter, page, limit),
		// No filter: the collection count from metadata, not a full scan.
		q
			? ProfileModel.countDocuments(filter)
			: ProfileModel.estimatedDocumentCount(),
	]);
	const users = await UserModel.find({
		_id: { $in: docs.map((d) => d.userId) },
	})
		.select("role")
		.lean();
	const roles = new Map(users.map((u) => [String(u._id), u.role]));
	const now = Date.now();
	const summaries = await toAuthorSummaries(docs, (d) =>
		roles.get(String(d.userId))
	);
	const byUser = new Map(summaries.map((a) => [a.id, a]));
	return {
		items: docs.flatMap((d) => {
			const summary = byUser.get(String(d.userId));
			if (!summary) {
				return [];
			}
			const hidden = Boolean(d.settings?.privateProfile);
			const country = hidden ? null : d.country;
			const online = Boolean(
				!hidden &&
					d.lastSeenWebAt &&
					now - d.lastSeenWebAt.getTime() < ONLINE_WINDOW_MS
			);
			return [
				{
					...summary,
					country: countryName(country),
					countryCode: countryCode(country),
					online,
				},
			];
		}),
		limit,
		page,
		pages: Math.max(1, Math.ceil(total / limit)),
		total,
	};
}

/**
 * Online web users (load_home.php "Online" section; last 30 min). A private
 * profile counts in the total, but the list does not name it.
 */
export async function onlineWebUsers(limit = 48) {
	const since = new Date(Date.now() - 1_800_000);
	const docs = await ProfileModel.find({
		lastSeenWebAt: { $gte: since },
		"settings.privateProfile": { $ne: true },
	})
		.sort("-lastSeenWebAt")
		.limit(limit)
		.select(
			`userId steamId name avatar nameColor score rebirth plusUntil username legacyId settings.undercover ${FLAIR_PROFILE_FIELD} ${UNUSUAL_PROFILE_FIELD} ${BIRTHDAY_PROFILE_FIELDS} ${NAME_TAG_PROFILE_FIELD}`
		)
		.lean();
	const total = await ProfileModel.countDocuments({
		lastSeenWebAt: { $gte: since },
	});
	const users = await UserModel.find({
		_id: { $in: docs.map((d) => d.userId) },
	})
		.select("role")
		.lean();
	const roles = new Map(users.map((u) => [String(u._id), u.role]));
	return {
		total,
		users: await toAuthorSummaries(docs, (d) => roles.get(String(d.userId))),
	};
}

/** Viewer-independent home/feed counters are shared for this long. */
export const COMMUNITY_STATS_TTL_MS = 60_000;

/** load_home.php stats modal (web part): new users + logged-in users per window. */
export function communityStats() {
	return cached(
		"social:community-stats",
		COMMUNITY_STATS_TTL_MS,
		readCommunityStats,
		BRIEF_STALE_MS
	);
}

async function readCommunityStats() {
	const now = Date.now();
	const windows = { day: 86_400_000, month: 2_629_746_000, week: 604_800_000 };
	const entries = await Promise.all(
		Object.entries(windows).map(async ([key, ms]) => {
			const since = new Date(now - ms);
			const [joined, loggedIn] = await Promise.all([
				ProfileModel.countDocuments({ joinedAt: { $gte: since } }),
				ProfileModel.countDocuments({ lastSeenWebAt: { $gte: since } }),
			]);
			return [key, { loggedIn, new: joined }] as const;
		})
	);
	return Object.fromEntries(entries) as Record<
		keyof typeof windows,
		{ loggedIn: number; new: number }
	>;
}
