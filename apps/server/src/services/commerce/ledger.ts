// A player's own wallet history: the paged ledger (GET /ledger) and the
// wallets strip of the exchange dashboard (GET /wallets: balance, 24 hour
// change and a 30 day balance line per currency). Read-only; every query is
// scoped to one user id and served by the `{ userId, … }` ledger indexes.
import type {
	LedgerGroup,
	LedgerItem,
	WalletCurrency,
	WalletsOverview,
} from "@hype/contracts/ledger";
import {
	LEDGER_REASON_PREFIXES,
	LEDGER_REASONS,
	WALLET_CURRENCIES,
} from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { LedgerEntryModel, mongoose } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { getBalances } from "@hype/db/lib/wallet";

import { cached } from "../stats/cache";
import { CommerceError } from "./errors";
import type { LedgerRow } from "./ledger-text";
import { describeLedger } from "./ledger-text";

const DAY_MS = 86_400_000;
/** Days of the wallets' balance line (today included). */
export const WALLET_SERIES_DAYS = 30;
export const LEDGER_MAX_TIME_MS = 5000;
/** The wallets strip is computed at most once a minute per player. */
export const WALLETS_CACHE_MS = 60_000;

const toObjectId = (id: string) => new mongoose.Types.ObjectId(id);

/* ------------------------------ group filter ------------------------------ */

const EXACT_REASONS = Object.keys(LEDGER_REASONS);
const prefixRegex = (prefix: string) => ({
	$regex: `^${escapeRegex(prefix)}`,
});

/**
 * Mongo filter that selects exactly the reasons `ledgerRule` puts in `group`:
 * the exact names, plus each prefix family minus the exact names and the more
 * specific families inside it. "other" is everything the table does not know.
 */
export function reasonFilterOf(group: LedgerGroup): Record<string, unknown> {
	if (group === "other") {
		return {
			$and: [
				{ reason: { $nin: EXACT_REASONS } },
				...LEDGER_REASON_PREFIXES.map(([prefix]) => ({
					reason: { $not: prefixRegex(prefix) },
				})),
			],
		};
	}
	const exact = EXACT_REASONS.filter((r) => LEDGER_REASONS[r]?.group === group);
	const families = LEDGER_REASON_PREFIXES.flatMap(([prefix, rule], index) => {
		if (rule.group !== group) {
			return [];
		}
		const inner = LEDGER_REASON_PREFIXES.slice(0, index)
			.map(([earlier]) => earlier)
			.filter((earlier) => earlier.startsWith(prefix));
		return [
			{
				$and: [
					{ reason: prefixRegex(prefix) },
					{
						reason: { $nin: EXACT_REASONS.filter((r) => r.startsWith(prefix)) },
					},
					...inner.map((earlier) => ({
						reason: { $not: prefixRegex(earlier) },
					})),
				],
			},
		];
	});
	return { $or: [{ reason: { $in: exact } }, ...families] };
}

/* --------------------------------- history -------------------------------- */

export interface LedgerQuery {
	currency?: WalletCurrency;
	cursor?: string;
	from?: Date;
	kind?: LedgerGroup;
	limit: number;
	to?: Date;
}

/**
 * The caller's ledger, newest first. The cursor is only a position
 * (createdAt, _id): the `userId` filter is always applied, so a cursor copied
 * from another player pages the caller's own entries and nothing else.
 */
export async function listLedger(
	userId: string,
	query: LedgerQuery
): Promise<CursorPage<LedgerItem>> {
	if (query.from && query.to && query.from > query.to) {
		throw new CommerceError(
			400,
			"INVALID_RANGE",
			"The start date is after the end date"
		);
	}
	const filter: Record<string, unknown> = { userId: toObjectId(userId) };
	if (query.currency) {
		filter.currency = query.currency;
	}
	if (query.from || query.to) {
		filter.createdAt = {
			...(query.from ? { $gte: query.from } : {}),
			...(query.to ? { $lte: query.to } : {}),
		};
	}
	const and: Record<string, unknown>[] = [];
	if (query.kind) {
		and.push(reasonFilterOf(query.kind));
	}
	const position = cursorFilter(query.cursor, "createdAt", -1);
	if (Object.keys(position).length > 0) {
		and.push(position);
	}
	if (and.length > 0) {
		filter.$and = and;
	}
	const rows = await LedgerEntryModel.find(filter)
		.sort({ createdAt: -1, _id: -1 })
		.limit(query.limit + 1)
		.maxTimeMS(LEDGER_MAX_TIME_MS)
		.lean<LedgerRow[]>();
	const page = cursorPage(rows, query.limit, (r) => ({
		id: r._id,
		v: r.createdAt,
	}));
	return {
		items: await describeLedger(page.items, userId),
		nextCursor: page.nextCursor,
	};
}

/* --------------------------------- wallets -------------------------------- */

const utcDayStart = (date: Date) =>
	Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

interface DayBucket {
	/** `day` is the UTC day, `YYYY-MM-DD`. */
	_id: { currency: WalletCurrency; day: string };
	close: number;
	open: number;
}

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Opening and closing balance per currency and UTC day over the series
 * window. The 30 day scan is the costly part of the strip, so it is cached per
 * player for a minute (the key holds the user id; nothing is shared).
 */
function dayBuckets(userId: string, first: number): Promise<DayBucket[]> {
	return cached(
		`commerce:wallet-days:${userId}:${first}`,
		WALLETS_CACHE_MS,
		() =>
			// In (createdAt, _id) order, so $first / $last are the day's opening
			// and closing balance of each currency.
			LedgerEntryModel.aggregate<DayBucket>([
				{
					$match: {
						createdAt: { $gte: new Date(first) },
						userId: toObjectId(userId),
					},
				},
				{ $sort: { createdAt: 1, _id: 1 } },
				{
					$group: {
						_id: {
							currency: "$currency",
							day: {
								$dateToString: {
									date: "$createdAt",
									format: "%Y-%m-%d",
									timezone: "UTC",
								},
							},
						},
						close: { $last: "$balanceAfter" },
						open: { $first: { $subtract: ["$balanceAfter", "$delta"] } },
					},
				},
			])
				.option({ maxTimeMS: LEDGER_MAX_TIME_MS })
				.exec()
	);
}

/**
 * GET /wallets. The balance and the 24 hour change are read fresh (they must
 * agree with the top bar right after a purchase); the last point of every
 * line is the current balance.
 */
export async function walletsOverview(
	userId: string,
	now = new Date()
): Promise<WalletsOverview> {
	const first = utcDayStart(now) - (WALLET_SERIES_DAYS - 1) * DAY_MS;
	const [balances, buckets, recent] = await Promise.all([
		getBalances(userId),
		dayBuckets(userId, first),
		LedgerEntryModel.aggregate<{ _id: WalletCurrency; net: number }>([
			{
				$match: {
					createdAt: { $gte: new Date(now.getTime() - DAY_MS) },
					userId: toObjectId(userId),
				},
			},
			{ $group: { _id: "$currency", net: { $sum: "$delta" } } },
		]).option({ maxTimeMS: LEDGER_MAX_TIME_MS }),
	]);
	if (!balances) {
		throw new CommerceError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	const change = new Map(recent.map((r) => [r._id, r.net]));
	return {
		days: WALLET_SERIES_DAYS,
		wallets: WALLET_CURRENCIES.map((currency) => {
			const days = buckets
				.filter((b) => b._id.currency === currency)
				.sort((a, b) => a._id.day.localeCompare(b._id.day));
			const byDay = new Map(days.map((b) => [b._id.day, b.close]));
			// Before the first entry in the window the balance was that entry's
			// opening balance; without any entry it never moved.
			let carry = days[0]?.open ?? balances[currency];
			const series: number[] = [];
			for (let i = 0; i < WALLET_SERIES_DAYS; i += 1) {
				carry = byDay.get(dayKey(first + i * DAY_MS)) ?? carry;
				series.push(carry);
			}
			series[series.length - 1] = balances[currency];
			return {
				balance: balances[currency],
				change24h: change.get(currency) ?? 0,
				currency,
				series,
			};
		}),
	};
}
