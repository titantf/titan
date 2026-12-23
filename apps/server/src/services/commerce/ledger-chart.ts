// The ledger chart (GET /api/commerce/ledger/chart, and the staff view of any
// player): one currency's closing balance and what came in and went out per
// day of the caller's zone (UTC without one). XP reads `xp_entries`, the wallets `ledger_entries`; one
// aggregation per request over the `{ userId, currency, createdAt }` and
// `{ userId, createdAt }` indexes.
import type {
	LedgerChart,
	LedgerChartDay,
	LedgerCurrency,
} from "@hype/contracts/ledger";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import {
	chartZone,
	DAY_MS,
	dayIn,
	dayKey,
	dayOf,
	dayStart,
} from "../core/zone-days";
import { CommerceError } from "./errors";
import { assertRange, LEDGER_MAX_TIME_MS } from "./ledger";

/** Days shown when the range has no start. */
export const CHART_DEFAULT_DAYS = 30;
/** At most this many days: a longer range shows its last year. */
export const CHART_MAX_DAYS = 366;

export interface ChartQuery {
	currency: LedgerCurrency;
	from?: Date;
	/** The zone the days are cut in; UTC without one. */
	timezone?: string;
	to?: Date;
}

/** Totals of one day that has entries. */
export interface ChartBucket {
	close: number;
	/** "YYYY-MM-DD" in the chart's zone. */
	day: string;
	in: number;
	open: number;
	out: number;
}

interface NextEntry {
	balanceAfter: number;
	delta: number;
}

/** First and last day the chart covers, as ../core/zone-days.ts writes days. */
export function chartWindow(
	query: Pick<ChartQuery, "from" | "to">,
	now: Date,
	zone = "UTC"
): { first: number; last: number } {
	const last = dayIn(
		Math.min((query.to ?? now).getTime(), now.getTime()),
		zone
	);
	const earliest = last - (CHART_MAX_DAYS - 1) * DAY_MS;
	const first = query.from
		? Math.max(dayIn(query.from.getTime(), zone), earliest)
		: last - (CHART_DEFAULT_DAYS - 1) * DAY_MS;
	return { first: Math.min(first, last), last };
}

/**
 * Every day of the window from the days that have entries. Before the first
 * entry the balance was that entry's opening balance; with no entry in the
 * window it is `idle` (the balance the window ends with).
 */
export function fillDays(
	buckets: ChartBucket[],
	first: number,
	last: number,
	idle: number
): LedgerChartDay[] {
	const byDay = new Map(buckets.map((b) => [b.day, b]));
	const sorted = [...buckets].sort((a, b) => a.day.localeCompare(b.day));
	let balance = sorted[0]?.open ?? idle;
	const days: LedgerChartDay[] = [];
	for (let at = first; at <= last; at += DAY_MS) {
		const date = dayKey(at);
		const bucket = byDay.get(date);
		balance = bucket?.close ?? balance;
		days.push({
			balance,
			date,
			in: bucket?.in ?? 0,
			out: bucket?.out ?? 0,
		});
	}
	return days;
}

/** The balance now, for a currency whose window has no entries. */
async function balanceNow(
	userId: mongoose.Types.ObjectId,
	currency: LedgerCurrency
): Promise<number> {
	if (currency === "xp") {
		const profile = await ProfileModel.findOne({ userId }, { score: 1 }).lean<{
			score?: number;
		}>();
		if (!profile) {
			throw new CommerceError(404, "PROFILE_NOT_FOUND", "Profile not found");
		}
		return profile.score ?? 0;
	}
	const balances = await getBalances(String(userId));
	if (!balances) {
		throw new CommerceError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return balances[currency];
}

/** One player's chart of one currency. */
export async function ledgerChart(
	userId: string,
	query: ChartQuery,
	now = new Date()
): Promise<LedgerChart> {
	assertRange(query.from, query.to);
	const zone = chartZone(query.timezone);
	const { first, last } = chartWindow(query, now, zone);
	const end = new Date(dayStart(last + DAY_MS, zone));
	const owner = new mongoose.Types.ObjectId(userId);
	const xp = query.currency === "xp";
	const match: Record<string, unknown> = {
		createdAt: { $gte: new Date(dayStart(first, zone)), $lt: end },
		userId: owner,
		...(xp ? {} : { currency: query.currency }),
	};
	const pipeline = [
		{ $match: match },
		// In (createdAt, _id) order, so $first / $last are the day's opening
		// and closing balance.
		{ $sort: { createdAt: 1, _id: 1 } },
		{
			$group: {
				_id: dayOf("$createdAt", zone),
				close: { $last: "$balanceAfter" },
				in: { $sum: { $max: ["$delta", 0] } },
				open: { $first: { $subtract: ["$balanceAfter", "$delta"] } },
				out: { $sum: { $max: [{ $multiply: ["$delta", -1] }, 0] } },
			},
		},
		{ $project: { _id: 0, close: 1, day: "$_id", in: 1, open: 1, out: 1 } },
	];
	const stages = pipeline as mongoose.PipelineStage[];
	const buckets = await (xp
		? XpEntryModel.aggregate<ChartBucket>(stages)
				.option({ maxTimeMS: LEDGER_MAX_TIME_MS })
				.exec()
		: LedgerEntryModel.aggregate<ChartBucket>(stages)
				.option({ maxTimeMS: LEDGER_MAX_TIME_MS })
				.exec());
	let idle = 0;
	if (buckets.length === 0) {
		// Nothing moved in the window: the balance then is the opening balance
		// of the next entry, or the balance now when there is none.
		const after = { ...match, createdAt: { $gte: end } };
		const fields = { balanceAfter: 1, delta: 1 };
		const next = await (xp
			? XpEntryModel.findOne(after, fields)
					.sort({ createdAt: 1, _id: 1 })
					.lean<NextEntry>()
					.exec()
			: LedgerEntryModel.findOne(after, fields)
					.sort({ createdAt: 1, _id: 1 })
					.lean<NextEntry>()
					.exec());
		idle = next
			? next.balanceAfter - next.delta
			: await balanceNow(owner, query.currency);
	}
	return {
		currency: query.currency,
		days: fillDays(buckets, first, last, idle),
	};
}
