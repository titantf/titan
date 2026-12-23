// The views of a day, added up from the rows of readers (#924): for every
// player once a night (./rollup), and for one player for the days the night
// has not reached yet (./overview).
import { type mongoose, PostInsightModel, ProfileViewerModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export interface DayTotals {
	countries: Map<string, number>;
	followerViewers: number;
	/** Views in each UTC hour. */
	hours: number[];
	links: Map<string, number>;
	postViews: number;
	profileViews: number;
	sources: Map<string, number>;
	viewers: number;
}

export const emptyTotals = (): DayTotals => ({
	countries: new Map(),
	followerViewers: 0,
	hours: new Array<number>(24).fill(0),
	links: new Map(),
	postViews: 0,
	profileViews: 0,
	sources: new Map(),
	viewers: 0,
});

export const bump = (
	counts: Map<string, number>,
	key: string,
	by: number
): void => {
	counts.set(key, (counts.get(key) ?? 0) + by);
};

export interface PlayerDay {
	day: string;
	totals: DayTotals;
	userId: ObjectId;
}

/** UTC days, both included. */
export interface DaySpan {
	from: string;
	to: string;
}

interface Key {
	d: string;
	u: ObjectId;
}
interface ViewRow {
	_id: Key & { h: number; s?: string | null };
	n: number;
}
interface ReaderRow {
	_id: Key;
	f: number;
	n: number;
}
interface NamedRow {
	_id: Key & { k?: string | null };
	n: number;
}

const HOUR = { $hour: "$createdAt" };
const FOLLOWERS = { $sum: { $cond: ["$follower", 1, 0] } };

/** Rows for all players can be many: let Mongo use the disk. */
const posts = <T>(stages: mongoose.PipelineStage[]) =>
	PostInsightModel.aggregate<T>(stages).allowDiskUse(true);
const readers = <T>(stages: mongoose.PipelineStage[]) =>
	ProfileViewerModel.aggregate<T>(stages).allowDiskUse(true);

/** The totals per player and day; a day without any view is left out. */
export async function dayTotals(
	span: DaySpan,
	userId?: ObjectId
): Promise<PlayerDay[]> {
	const day = { $gte: span.from, $lte: span.to };
	const views = {
		$match: { day, kind: "view", ...(userId ? { authorId: userId } : {}) },
	};
	const seen = { $match: { day, ...(userId ? { userId } : {}) } };
	const post = { d: "$day", u: "$authorId" };
	const reader = { d: "$day", u: "$userId" };
	const [postViews, postReaders, countries, visits, links] = await Promise.all([
		posts<ViewRow>([
			views,
			{ $group: { _id: { ...post, h: HOUR, s: "$source" }, n: { $sum: 1 } } },
		]),
		posts<ReaderRow>([
			views,
			{
				$group: {
					_id: { ...post, v: "$viewer" },
					follower: { $max: "$follower" },
				},
			},
			{
				$group: {
					_id: { d: "$_id.d", u: "$_id.u" },
					f: FOLLOWERS,
					n: { $sum: 1 },
				},
			},
		]),
		readers<NamedRow & ReaderRow>([
			seen,
			{
				$group: {
					_id: { ...reader, k: "$country" },
					f: FOLLOWERS,
					n: { $sum: 1 },
				},
			},
		]),
		readers<ViewRow>([
			{ $match: { ...seen.$match, profileAt: { $exists: true } } },
			{
				$group: {
					_id: { ...reader, h: { $hour: "$profileAt" }, s: "$from" },
					n: { $sum: 1 },
				},
			},
		]),
		readers<NamedRow>([
			{ $match: { ...seen.$match, links: { $exists: true } } },
			{ $unwind: "$links" },
			{ $group: { _id: { ...reader, k: "$links" }, n: { $sum: 1 } } },
		]),
	]);

	const rows = new Map<string, PlayerDay>();
	const of = ({ d, u }: Key): DayTotals => {
		const key = `${d}|${u}`;
		const row = rows.get(key) ?? { day: d, totals: emptyTotals(), userId: u };
		rows.set(key, row);
		return row.totals;
	};
	const addViews = (row: ViewRow, kind: "postViews" | "profileViews") => {
		const totals = of(row._id);
		totals[kind] += row.n;
		totals.hours[row._id.h] = (totals.hours[row._id.h] ?? 0) + row.n;
		if (row._id.s) {
			bump(totals.sources, row._id.s, row.n);
		}
	};
	for (const row of postViews) {
		addViews(row, "postViews");
	}
	for (const row of visits) {
		addViews(row, "profileViews");
	}
	for (const row of countries) {
		const totals = of(row._id);
		totals.viewers += row.n;
		totals.followerViewers += row.f;
		if (row._id.k) {
			bump(totals.countries, row._id.k, row.n);
		}
	}
	// Readers of posts from before the rows of readers existed.
	for (const row of postReaders) {
		const totals = of(row._id);
		if (row.n > totals.viewers) {
			totals.viewers = row.n;
			totals.followerViewers = row.f;
		}
	}
	for (const row of links) {
		if (row._id.k) {
			bump(of(row._id).links, row._id.k, row.n);
		}
	}
	return [...rows.values()];
}
