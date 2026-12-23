// GET /insights (#924): the overview of a player's Insights page. Finished
// days come from the stored daily totals, the days since the last night from
// the rows themselves; interactions and follows are read live.
import {
	PROFILE_INSIGHT_DAYS,
	PROFILE_VIEW_SOURCES,
	PROFILE_VIEWS_SINCE,
	type ProfileInsightDayRow,
	type ProfileInsightRange,
	type ProfileInsights,
	type ProfileInsightsQuery,
} from "@hype/contracts/profile-insights";
import {
	FollowModel,
	type mongoose,
	ProfileInsightDayModel,
	ProfileModel,
} from "@hype/db";

import { countryCode } from "../../stats/countries";
import { utcDay } from "../reader";
import type { Viewer } from "../viewer";
import { bump, type DayTotals, dayTotals, emptyTotals } from "./day-totals";
import { INTERACTIONS, interactionDays, PER_DAY } from "./interactions";
import { lastTotalsDay, shiftDay } from "./rollup";
import { insightSubject } from "./subject";

type ObjectId = mongoose.Types.ObjectId;

/** Followers whose countries are counted, newest first. */
const COUNTRY_FOLLOWERS = 5000;
/** Before anything of the site: "all time". */
const FIRST_DAY = "2000-01-01";

interface NamedCount {
	k: string;
	n: number;
}

/** A row of `profile_insight_days`. */
interface StoredDay {
	countries?: NamedCount[];
	day: string;
	followerViewers: number;
	hours?: number[];
	links?: NamedCount[];
	lostFollows: number;
	postViews: number;
	profileViews: number;
	sources?: NamedCount[];
	unfollows: number;
	viewers: number;
}

const emptyDay = (day: string): ProfileInsightDayRow => ({
	comments: 0,
	day,
	followerViewers: 0,
	follows: 0,
	likes: 0,
	postViews: 0,
	profileViews: 0,
	quotes: 0,
	reposts: 0,
	shares: 0,
	unfollows: 0,
	viewers: 0,
});

const mapOf = (counts?: NamedCount[]) =>
	new Map((counts ?? []).map(({ k, n }) => [k, n] as const));

const fromStored = (row: StoredDay): DayTotals => ({
	...emptyTotals(),
	countries: mapOf(row.countries),
	followerViewers: row.followerViewers,
	hours: row.hours?.length === 24 ? [...row.hours] : emptyTotals().hours,
	links: mapOf(row.links),
	postViews: row.postViews,
	profileViews: row.profileViews,
	sources: mapOf(row.sources),
	viewers: row.viewers,
});

/** New follows per day that still stand. */
const followDays = (userId: ObjectId, since: string) =>
	FollowModel.aggregate<{ _id: string | null; n: number }>([
		{
			$match: {
				createdAt: { $gte: new Date(`${since}T00:00:00Z`) },
				followeeId: userId,
			},
		},
		PER_DAY,
	]);

/** Everything per day since `since`: the chart's rows and the breakdowns. */
async function loadDays(userId: ObjectId, since: string, today: string) {
	const last = await lastTotalsDay();
	const liveFrom = last && last >= since ? shiftDay(last, 1) : since;
	const [stored, live, interactions, follows] = await Promise.all([
		ProfileInsightDayModel.find({ day: { $gte: since }, userId }).lean<
			StoredDay[]
		>(),
		dayTotals({ from: liveFrom, to: today }, userId),
		interactionDays(userId, since),
		followDays(userId, since),
	]);
	const days = new Map<string, ProfileInsightDayRow>();
	const views = new Map<string, DayTotals>();
	const of = (day: string) => {
		const row = days.get(day) ?? emptyDay(day);
		days.set(day, row);
		return row;
	};
	for (const row of stored) {
		const day = of(row.day);
		day.unfollows += row.unfollows;
		// Follows made on that day and undone since.
		day.follows += row.lostFollows;
		if (row.day < liveFrom) {
			views.set(row.day, fromStored(row));
		}
	}
	for (const row of live) {
		views.set(row.day, row.totals);
	}
	for (const [day, totals] of views) {
		const { followerViewers, postViews, profileViews, viewers } = totals;
		Object.assign(of(day), {
			followerViewers,
			postViews,
			profileViews,
			viewers,
		});
	}
	for (const row of follows) {
		if (row._id) {
			of(row._id).follows += row.n;
		}
	}
	for (const kind of INTERACTIONS) {
		for (const row of interactions[kind]) {
			if (row._id) {
				of(row._id)[kind] += row.n;
			}
		}
	}
	return {
		days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
		views,
	};
}

const sum = (
	days: ProfileInsightDayRow[],
	of: (day: ProfileInsightDayRow) => number
) => days.reduce((total, day) => total + of(day), 0);

const METRICS = {
	interactions: (d) => d.likes + d.comments + d.reposts + d.quotes + d.shares,
	netFollowers: (d) => d.follows - d.unfollows,
	viewers: (d) => d.viewers,
	views: (d) => d.postViews + d.profileViews,
} satisfies Record<
	keyof ProfileInsights["totals"],
	(day: ProfileInsightDayRow) => number
>;

/** The breakdowns of the range: every day's counts added up. */
function addUp(views: DayTotals[]): DayTotals {
	const total = emptyTotals();
	for (const day of views) {
		total.followerViewers += day.followerViewers;
		total.viewers += day.viewers;
		for (const [hour, n] of day.hours.entries()) {
			total.hours[hour] = (total.hours[hour] ?? 0) + n;
		}
		for (const part of ["countries", "links", "sources"] as const) {
			for (const [key, n] of day[part]) {
				bump(total[part], key, n);
			}
		}
	}
	return total;
}

const byCount = (counts: Map<string, number>) =>
	[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

const countryList = (counts: Map<string, number>) =>
	byCount(counts).map(([code, n]) => ({ code, n }));

/** Followers now, and the countries on the profiles of the newest ones. */
async function followersOf(
	userId: ObjectId
): Promise<ProfileInsights["followers"]> {
	const [total, newest] = await Promise.all([
		FollowModel.countDocuments({ followeeId: userId }),
		FollowModel.find({ followeeId: userId }, "followerId")
			.sort({ createdAt: -1, _id: -1 })
			.limit(COUNTRY_FOLLOWERS)
			.lean<{ followerId: ObjectId }[]>(),
	]);
	const profiles = await ProfileModel.find(
		{ userId: { $in: newest.map((f) => f.followerId) } },
		"country"
	).lean<{ country?: string | null }[]>();
	const countries = new Map<string, number>();
	for (const profile of profiles) {
		const code = countryCode(profile.country);
		if (code) {
			bump(countries, code, 1);
		}
	}
	return {
		countries: countryList(countries),
		countriesOf: newest.length,
		total,
	};
}

/** First day of the range, and of the same number of days before it. */
function spanOf(range: ProfileInsightRange, today: string) {
	if (range === "all") {
		return { before: null, from: FIRST_DAY };
	}
	const from = shiftDay(today, 1 - PROFILE_INSIGHT_DAYS[range]);
	const before = shiftDay(from, -PROFILE_INSIGHT_DAYS[range]);
	// Compared only with days on which everything was counted already.
	return { before: before >= PROFILE_VIEWS_SINCE ? before : null, from };
}

export async function profileInsights(
	viewer: Viewer | null,
	query: ProfileInsightsQuery,
	now = new Date()
): Promise<ProfileInsights> {
	const player = await insightSubject(viewer, query.player);
	const today = utcDay(now);
	const span = spanOf(query.range, today);
	const [loaded, followers] = await Promise.all([
		loadDays(player.id, span.before ?? span.from, today),
		followersOf(player.id),
	]);
	const days = loaded.days.filter((d) => d.day >= span.from && d.day <= today);
	const earlier = loaded.days.filter((d) => d.day < span.from);
	const from = query.range === "all" ? (days[0]?.day ?? today) : span.from;
	const views = addUp(
		[...loaded.views].flatMap(([day, totals]) =>
			day >= span.from ? [totals] : []
		)
	);
	const total = (metric: keyof typeof METRICS) => ({
		previous: span.before ? sum(earlier, METRICS[metric]) : null,
		value: sum(days, METRICS[metric]),
	});
	return {
		days,
		followers,
		from,
		links: byCount(views.links).map(([link, n]) => ({ link, n })),
		player: { name: player.name, steamId: player.steamId },
		range: query.range,
		to: today,
		totals: {
			interactions: total("interactions"),
			netFollowers: total("netFollowers"),
			viewers: total("viewers"),
			views: total("views"),
		},
		viewers: {
			countries: countryList(views.countries),
			followers: views.followerViewers,
			hours: views.hours,
			others: views.viewers - views.followerViewers,
			sources: PROFILE_VIEW_SOURCES.flatMap((source) => {
				const n = views.sources.get(source);
				return n ? [{ n, source }] : [];
			}).sort((a, b) => b.n - a.n),
		},
	};
}
