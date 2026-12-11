// Player directory (profiles.php list) and the home panel's online users and
// community stats (load_home.php).
import { ProfileModel, UserModel } from "@hype/db";

import { BIRTHDAY_PROFILE_FIELDS } from "../core/birthday";
import { caseInsensitivePrefix } from "../core/text-search";
import { NAME_TAG_PROFILE_FIELD } from "../inventory/name-tags";
import { cached } from "../stats/cache";
import { countryCode, countryName } from "../stats/countries";
import { toAuthorSummaries } from "./authors";

/** Legacy: "Online" when lastseen_web is within 600 s. */
export const ONLINE_WINDOW_MS = 600_000;

/** Unfiltered first pages are the hot path (the /profiles landing page). */
const DIRECTORY_CACHE_TTL_MS = 30_000;
const DIRECTORY_CACHE_PAGES = 3;
const directoryCache = new Map<
	string,
	{ at: number; data: Awaited<ReturnType<typeof queryProfiles>> }
>();

/** profiles.php directory: name prefix search, most recently seen first. */
export async function searchProfiles(
	q: string | undefined,
	page: number,
	limit: number
) {
	if (q || page > DIRECTORY_CACHE_PAGES) {
		return queryProfiles(q, page, limit);
	}
	const key = `${page}:${limit}`;
	const hit = directoryCache.get(key);
	if (hit && Date.now() - hit.at < DIRECTORY_CACHE_TTL_MS) {
		return hit.data;
	}
	const data = await queryProfiles(undefined, page, limit);
	directoryCache.set(key, { at: Date.now(), data });
	return data;
}

async function queryProfiles(
	q: string | undefined,
	page: number,
	limit: number
) {
	// Prefix search inside {name} index ranges (an unbounded /^q/i walked every key).
	const filter = q ? caseInsensitivePrefix("name", q) : {};
	const [docs, total] = await Promise.all([
		ProfileModel.find(filter)
			// Matches the { lastSeenWebAt: -1, _id: -1 } index (no blocking sort).
			.sort("-lastSeenWebAt -_id")
			.skip((page - 1) * limit)
			.limit(limit)
			.select(
				`userId steamId name avatar nameColor score plusUntil username legacyId country lastSeenWebAt status flair ${BIRTHDAY_PROFILE_FIELDS} ${NAME_TAG_PROFILE_FIELD}`
			)
			.lean(),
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
			const online = Boolean(
				d.lastSeenWebAt && now - d.lastSeenWebAt.getTime() < ONLINE_WINDOW_MS
			);
			return [
				{
					...summary,
					country: countryName(d.country),
					countryCode: countryCode(d.country),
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

/** Online web users (load_home.php "Online" section; last 30 min). */
export async function onlineWebUsers(limit = 48) {
	const since = new Date(Date.now() - 1_800_000);
	const docs = await ProfileModel.find({ lastSeenWebAt: { $gte: since } })
		.sort("-lastSeenWebAt")
		.limit(limit)
		.select(
			`userId steamId name avatar nameColor score plusUntil username legacyId flair ${BIRTHDAY_PROFILE_FIELDS} ${NAME_TAG_PROFILE_FIELD}`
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
		readCommunityStats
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
