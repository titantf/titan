// How Outpost posts closed, for staff (GET /api/admin/trade-closes, #1373):
// titan trade posts and TF2 posts counted per week by the owner's answer to
// "Where did it sell?", by "no answer", and by the posts the site closed.
// Posts closed by a moderator, and TF2 posts closed before the question
// existed, are not counted.

import { type CloseStatKey, SOLD_VIA } from "@hype/contracts/trade-close";
import type {
	CloseStats,
	CloseStatsWeek,
} from "@hype/contracts/trade-close-schema";
import { Tf2TradePostModel, TradePostModel, WITH_GUILD_ONLY } from "@hype/db";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** Newest "Other" answers shown. */
const OTHER_LIMIT = 50;

type Source = CloseStats["other"][number]["source"];
type Counts = Record<string, number>;

interface CloseRow {
	_id: { reason: string; via?: string | null; week: Date };
	count: number;
}

interface OtherRow {
	closedAt: Date;
	soldViaText: string;
}

/** Monday 00:00 UTC of the week `date` is in. */
export function weekStart(date: Date): Date {
	const day = Date.UTC(
		date.getUTCFullYear(),
		date.getUTCMonth(),
		date.getUTCDate()
	);
	return new Date(day - ((date.getUTCDay() + 6) % 7) * DAY_MS);
}

const COUNTED_REASONS: ("owner" | "items_gone" | "expired")[] = [
	"owner",
	"items_gone",
	"expired",
];

const closedSince = (from: Date) => ({
	closedAt: { $gte: from },
	closedReason: { $in: COUNTED_REASONS },
	status: "closed" as const,
});

const countPipeline = (from: Date) => [
	{ $match: closedSince(from) },
	{
		$group: {
			_id: {
				reason: "$closedReason",
				via: "$soldVia",
				week: {
					$dateTrunc: {
						date: "$closedAt",
						startOfWeek: "monday",
						timezone: "UTC",
						unit: "week",
					},
				},
			},
			count: { $sum: 1 },
		},
	},
];

/** Only an owner is asked where it sold. */
const otherSince = (from: Date) => ({
	...closedSince(from),
	closedReason: "owner" as const,
	soldVia: "other" as const,
	soldViaText: { $gt: "" },
});

/** The column a closed post counts in. */
function statKey({ reason, via }: CloseRow["_id"]): CloseStatKey {
	if (reason === "items_gone" || reason === "expired") {
		return reason;
	}
	return SOLD_VIA.find((answer) => answer === via) ?? "skipped";
}

const add = (counts: Counts, key: string, count: number) => {
	counts[key] = (counts[key] ?? 0) + count;
};

/** The last `weeks` weeks, this one included, newest first. */
export async function closeStats(
	weeks: number,
	now = new Date()
): Promise<CloseStats> {
	const from = new Date(weekStart(now).getTime() - (weeks - 1) * WEEK_MS);
	const [titanRows, tf2Rows, titanOther, tf2Other] = await Promise.all([
		TradePostModel.aggregate<CloseRow>(countPipeline(from)).option(
			WITH_GUILD_ONLY
		),
		Tf2TradePostModel.aggregate<CloseRow>(countPipeline(from)),
		TradePostModel.find(
			otherSince(from),
			{ closedAt: 1, soldViaText: 1 },
			WITH_GUILD_ONLY
		)
			.sort({ closedAt: -1 })
			.limit(OTHER_LIMIT)
			.lean<OtherRow[]>(),
		Tf2TradePostModel.find(otherSince(from), { closedAt: 1, soldViaText: 1 })
			.sort({ closedAt: -1 })
			.limit(OTHER_LIMIT)
			.lean<OtherRow[]>(),
	]);

	const byWeek = new Map<string, CloseStatsWeek>();
	for (let back = 0; back < weeks; back += 1) {
		const start = new Date(weekStart(now).getTime() - back * WEEK_MS);
		const week = start.toISOString().slice(0, 10);
		byWeek.set(week, { counts: {}, total: 0, week });
	}
	const totals: Record<"all" | Source, Counts> = {
		all: {},
		tf2: {},
		titan: {},
	};
	const count = (source: Source, rows: readonly CloseRow[]) => {
		for (const row of rows) {
			const key = statKey(row._id);
			add(totals.all, key, row.count);
			add(totals[source], key, row.count);
			const week = byWeek.get(row._id.week.toISOString().slice(0, 10));
			if (week) {
				add(week.counts, key, row.count);
				week.total += row.count;
			}
		}
	};
	count("titan", titanRows);
	count("tf2", tf2Rows);

	const texts = (source: Source, rows: readonly OtherRow[]) =>
		rows.map((row) => ({
			at: row.closedAt.toISOString(),
			source,
			text: row.soldViaText,
		}));
	return {
		from: from.toISOString(),
		other: [...texts("titan", titanOther), ...texts("tf2", tf2Other)]
			.sort((a, b) => b.at.localeCompare(a.at))
			.slice(0, OTHER_LIMIT),
		totals,
		weeks: [...byWeek.values()],
	};
}
