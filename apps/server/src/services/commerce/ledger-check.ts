// Every balance must equal its ledger. For each player and currency with
// rows: the opening ("Before history started", the balance before the first
// row) plus every row's delta must equal the balance on the profile (XP: the
// score), and so must the newest row's balanceAfter. A write that changed a
// balance without a row, or a row whose amount was edited, shows up as a
// mismatch. Currencies without rows match by definition: all of it is the
// opening.
//
// checkPlayerLedger: one player (the staff ledger page).
// runLedgerCheck:    every player with rows (nightly job, staff "Check now");
//                    the latest result is kept in `ledger_check_runs`.
import {
	LEDGER_CURRENCIES,
	type LedgerCheck,
	type LedgerCheckFlag,
	type LedgerCheckLine,
	type LedgerCheckRun,
	type LedgerCurrency,
} from "@hype/contracts/ledger";
import {
	LedgerCheckRunModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";

import { loadProfileCards } from "../core/user-cards";
import { BALANCE_FIELD, balanceOf } from "./ledger-opening";

type ObjectId = mongoose.Types.ObjectId;

/** Mismatches kept on the run (the rest are only counted). */
export const LEDGER_CHECK_KEEP = 200;
/** Players whose balances are read at once. */
const BATCH = 500;
const RUN_KEY = "latest";

interface Totals {
	currency: LedgerCurrency;
	last: number;
	opening: number;
	rows: number;
	sum: number;
	userId: ObjectId;
}

interface TotalsDoc {
	_id: { currency?: LedgerCurrency; userId: ObjectId };
	last: number;
	opening: number;
	rows: number;
	sum: number;
}

/** Group stage: oldest row first, so $first is the opening and $last the newest. */
const GROUP = {
	$group: {
		_id: { currency: "$currency", userId: "$userId" },
		last: { $last: "$balanceAfter" },
		opening: { $first: { $subtract: ["$balanceAfter", "$delta"] } },
		rows: { $sum: 1 },
		sum: { $sum: "$delta" },
	},
};

const totalsOf = (doc: TotalsDoc, currency?: LedgerCurrency): Totals => ({
	currency: currency ?? (doc._id.currency as LedgerCurrency),
	last: doc.last,
	opening: doc.opening,
	rows: doc.rows,
	sum: doc.sum,
	userId: doc._id.userId,
});

/** The check of one currency. */
export function checkLine(
	currency: LedgerCurrency,
	balance: number,
	totals: Totals | undefined
): LedgerCheckLine {
	if (!totals) {
		return {
			balance,
			currency,
			last: null,
			ledger: balance,
			ok: true,
			opening: balance,
			rows: 0,
		};
	}
	const ledger = totals.opening + totals.sum;
	return {
		balance,
		currency,
		last: totals.last,
		ledger,
		ok: ledger === balance && totals.last === balance,
		opening: totals.opening,
		rows: totals.rows,
	};
}

const PROFILE_FIELDS = Object.fromEntries(
	LEDGER_CURRENCIES.map((c) => [BALANCE_FIELD[c], 1])
);

/** One player's balances against their ledger, every currency. */
export async function checkPlayerLedger(
	userId: string,
	now: Date = new Date()
): Promise<LedgerCheck> {
	const id = new mongoose.Types.ObjectId(userId);
	const sort = { $sort: { createdAt: 1, _id: 1 } } as const;
	const [profile, wallet, xp] = await Promise.all([
		ProfileModel.findOne({ userId: id }, PROFILE_FIELDS)
			.lean<Record<string, unknown>>()
			.exec(),
		LedgerEntryModel.aggregate<TotalsDoc>([
			{ $match: { userId: id } },
			sort,
			GROUP,
		]),
		XpEntryModel.aggregate<TotalsDoc>([
			{ $match: { userId: id } },
			sort,
			GROUP,
		]),
	]);
	const totals = new Map<LedgerCurrency, Totals>([
		...wallet.map(
			(doc) => [doc._id.currency as LedgerCurrency, totalsOf(doc)] as const
		),
		...xp.map((doc) => ["xp" as const, totalsOf(doc, "xp")] as const),
	]);
	const lines = LEDGER_CURRENCIES.map((currency) =>
		checkLine(currency, balanceOf(profile, currency), totals.get(currency))
	);
	return {
		checkedAt: now.toISOString(),
		lines,
		ok: lines.every((line) => line.ok),
	};
}

/** Every player and currency with rows, oldest row first per player. */
function allTotals(signal?: AbortSignal): AsyncIterable<Totals> {
	// The reverse walk of { userId: 1, createdAt: -1, _id: -1 } is this order.
	const sort = { $sort: { userId: -1, createdAt: 1, _id: 1 } } as const;
	const wallet = LedgerEntryModel.aggregate<TotalsDoc>([sort, GROUP])
		.allowDiskUse(true)
		.cursor({ batchSize: BATCH });
	const xp = XpEntryModel.aggregate<TotalsDoc>([sort, GROUP])
		.allowDiskUse(true)
		.cursor({ batchSize: BATCH });
	return (async function* () {
		for await (const doc of wallet) {
			if (signal?.aborted) {
				return;
			}
			yield totalsOf(doc);
		}
		for await (const doc of xp) {
			if (signal?.aborted) {
				return;
			}
			yield totalsOf(doc, "xp");
		}
	})();
}

async function flagsOf(batch: Totals[]): Promise<Totals[]> {
	const profiles = await ProfileModel.find(
		{ userId: { $in: [...new Set(batch.map((t) => String(t.userId)))] } },
		{ ...PROFILE_FIELDS, userId: 1 }
	)
		.lean<Record<string, unknown>[]>()
		.exec();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return batch.filter(
		(t) =>
			!checkLine(
				t.currency,
				balanceOf(byUser.get(String(t.userId)), t.currency),
				t
			).ok
	);
}

export interface LedgerCheckSummary {
	checked: number;
	flaggedCount: number;
}

/**
 * Compare every player's balances with their ledger and keep the result.
 * A pair that does not match is read again on its own before it is kept, so
 * a payment that landed between the two reads is not reported.
 */
export async function runLedgerCheck(
	signal?: AbortSignal,
	now: Date = new Date()
): Promise<LedgerCheckSummary> {
	let checked = 0;
	const suspects: Totals[] = [];
	let batch: Totals[] = [];
	for await (const totals of allTotals(signal)) {
		checked += 1;
		batch.push(totals);
		if (batch.length >= BATCH) {
			suspects.push(...(await flagsOf(batch)));
			batch = [];
		}
	}
	if (batch.length > 0) {
		suspects.push(...(await flagsOf(batch)));
	}
	const flagged: LedgerCheckFlag[] = [];
	let flaggedCount = 0;
	for (const userId of new Set(suspects.map((t) => String(t.userId)))) {
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time, few
		const check = await checkPlayerLedger(userId, now);
		for (const line of check.lines.filter((l) => !l.ok)) {
			flaggedCount += 1;
			if (flagged.length < LEDGER_CHECK_KEEP) {
				flagged.push({
					balance: line.balance,
					currency: line.currency,
					last: line.last,
					ledger: line.ledger,
					name: "",
					userId,
				});
			}
		}
	}
	await LedgerCheckRunModel.updateOne(
		{ key: RUN_KEY },
		{
			$set: {
				checked,
				flagged: flagged.map(({ name: _name, ...flag }) => ({
					...flag,
					userId: new mongoose.Types.ObjectId(flag.userId),
				})),
				flaggedCount,
				ranAt: now,
			},
		},
		{ upsert: true }
	);
	return { checked, flaggedCount };
}

/** The latest run with player names; `ranAt` null before the first run. */
export async function latestLedgerCheck(): Promise<LedgerCheckRun> {
	const run = await LedgerCheckRunModel.findOne({ key: RUN_KEY }).lean().exec();
	if (!run) {
		return { checked: 0, flagged: [], flaggedCount: 0, ranAt: null };
	}
	const cards = await loadProfileCards(run.flagged.map((f) => f.userId));
	return {
		checked: run.checked,
		flagged: run.flagged.map((f) => ({
			balance: f.balance,
			currency: f.currency as LedgerCurrency,
			last: f.last ?? null,
			ledger: f.ledger,
			name: cards.get(String(f.userId))?.name || "",
			userId: String(f.userId),
		})),
		flaggedCount: run.flaggedCount,
		ranAt: run.ranAt.toISOString(),
	};
}
