// Profit of one player from the ledger (GET /profit): per currency, what came
// in and went out by group, the net, and the market + trades line on its own.
// Currency only: an item that changed hands has no ledger entry, so item
// values are not counted (the page says so). Only the player themselves can
// read it; it is never part of a public profile.
import type {
	LedgerGroup,
	ProfitCurrency,
	ProfitRange,
	ProfitReport,
	WalletCurrency,
} from "@hype/contracts/ledger";
import {
	LEDGER_GROUPS,
	ledgerRule,
	WALLET_CURRENCIES,
} from "@hype/contracts/ledger";
import { LedgerEntryModel, mongoose } from "@hype/db";

import { cached, clearCache } from "../stats/cache";
import { LEDGER_MAX_TIME_MS } from "./ledger";

const DAY_MS = 86_400_000;
const RANGE_DAYS: Record<ProfitRange, number | null> = {
	"30d": 30,
	"7d": 7,
	all: null,
};
/** One aggregation per player, range and minute. */
export const PROFIT_CACHE_MS = 60_000;
const CACHE_PREFIX = "commerce:profit:";

interface ReasonSum {
	_id: { currency: WalletCurrency; reason: string };
	count: number;
	in: number;
	out: number;
}

const emptyTrading = () => ({
	marketPurchases: 0,
	marketSales: 0,
	net: 0,
	tradesPaid: 0,
	tradesReceived: 0,
});

/** Adds one reason's sums to the trading block (market sales and trades only). */
function addTrading(
	trading: ReturnType<typeof emptyTrading>,
	rule: ReturnType<typeof ledgerRule>,
	sum: ReasonSum
): void {
	if (!rule.trading) {
		return;
	}
	if (rule.group === "market") {
		// A returned buy order hold lowers what was spent; it is not a sale.
		trading.marketSales += rule.refund ? 0 : sum.in;
		trading.marketPurchases += sum.out - (rule.refund ? sum.in : 0);
	} else {
		trading.tradesReceived += sum.in;
		trading.tradesPaid += sum.out;
	}
}

function fold(
	sums: ReasonSum[],
	previous: Map<WalletCurrency, number> | null
): ProfitCurrency[] {
	return WALLET_CURRENCIES.map((currency) => {
		const groups = new Map<LedgerGroup, { in: number; out: number }>();
		const trading = emptyTrading();
		for (const sum of sums) {
			if (sum._id.currency !== currency) {
				continue;
			}
			const rule = ledgerRule(sum._id.reason);
			const line = groups.get(rule.group) ?? { in: 0, out: 0 };
			line.in += sum.in;
			line.out += sum.out;
			groups.set(rule.group, line);
			addTrading(trading, rule, sum);
		}
		trading.net =
			trading.marketSales -
			trading.marketPurchases -
			trading.tradesPaid +
			trading.tradesReceived;
		const lines = LEDGER_GROUPS.flatMap((group) => {
			const line = groups.get(group);
			return line ? [{ group, ...line, net: line.in - line.out }] : [];
		});
		const totalIn = lines.reduce((n, l) => n + l.in, 0);
		const totalOut = lines.reduce((n, l) => n + l.out, 0);
		return {
			currency,
			groups: lines,
			in: totalIn,
			net: totalIn - totalOut,
			out: totalOut,
			previousNet: previous ? (previous.get(currency) ?? 0) : null,
			trading,
		};
	});
}

async function computeProfit(
	userId: string,
	range: ProfitRange,
	now: Date
): Promise<ProfitReport> {
	const uid = new mongoose.Types.ObjectId(userId);
	const days = RANGE_DAYS[range];
	const from = days === null ? null : new Date(now.getTime() - days * DAY_MS);
	const [sums, before] = await Promise.all([
		LedgerEntryModel.aggregate<ReasonSum>([
			{
				$match: {
					createdAt: { ...(from ? { $gte: from } : {}), $lte: now },
					userId: uid,
				},
			},
			{
				$group: {
					_id: { currency: "$currency", reason: "$reason" },
					count: { $sum: 1 },
					in: { $sum: { $max: ["$delta", 0] } },
					out: { $sum: { $max: [{ $multiply: ["$delta", -1] }, 0] } },
				},
			},
		]).option({ maxTimeMS: LEDGER_MAX_TIME_MS }),
		from && days !== null
			? LedgerEntryModel.aggregate<{ _id: WalletCurrency; net: number }>([
					{
						$match: {
							createdAt: {
								$gte: new Date(from.getTime() - days * DAY_MS),
								$lt: from,
							},
							userId: uid,
						},
					},
					{ $group: { _id: "$currency", net: { $sum: "$delta" } } },
				]).option({ maxTimeMS: LEDGER_MAX_TIME_MS })
			: null,
	]);
	return {
		currencies: fold(
			sums,
			before ? new Map(before.map((b) => [b._id, b.net])) : null
		),
		entries: sums.reduce((n, s) => n + s.count, 0),
		from: from ? from.toISOString() : null,
		range,
		to: now.toISOString(),
	};
}

/**
 * The caller's profit report, cached for a minute. The cache key holds the
 * user id, so one player's numbers are never served to another.
 */
export function profitReport(
	userId: string,
	range: ProfitRange,
	now = new Date()
): Promise<ProfitReport> {
	return cached(`${CACHE_PREFIX}${userId}:${range}`, PROFIT_CACHE_MS, () =>
		computeProfit(userId, range, now)
	);
}

/** Tests: forget cached reports. */
export const clearProfitCache = (): void => clearCache(CACHE_PREFIX);
