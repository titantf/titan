// The economy's read of every balance (the `economy_snapshots` document
// "latest"): per country, players, totals, holders and the biggest holders of
// each currency. Taken every six hours, on a staff "Read balances now", or by
// the first economy read when none is kept. economy.ts adds the rows since.
import { UNKNOWN_COUNTRY } from "@hype/contracts/economy";
import { LEDGER_CURRENCIES, type LedgerCurrency } from "@hype/contracts/ledger";
import { EconomySnapshotModel, type mongoose, ProfileModel } from "@hype/db";

import { countryName, countryStoredValues } from "../stats/countries";
import { BALANCE_FIELD } from "./ledger-opening";

type ObjectId = mongoose.Types.ObjectId;

const SNAPSHOT_KEY = "latest";
/** Biggest holders kept per country and currency. */
export const ECONOMY_TOP = 10;
/** Reading every profile takes seconds; give it room. */
const SNAPSHOT_MAX_TIME_MS = 120_000;

/** `Profile.country` values that mean "no country". */
export const UNKNOWN_COUNTRY_VALUES = ["", "Unknown Country"];

/**
 * A stored `Profile.country` as the economy shows it: one name per country,
 * whatever spelling or code the profile has.
 */
export const countryOf = (stored: unknown): string =>
	typeof stored === "string" && !UNKNOWN_COUNTRY_VALUES.includes(stored)
		? countryName(stored) || stored
		: UNKNOWN_COUNTRY;

/** Profile filter of a country as the economy shows it. */
export const countryMatch = (country: string) =>
	country === UNKNOWN_COUNTRY
		? { country: { $in: [...UNKNOWN_COUNTRY_VALUES, null] } }
		: { country: { $in: [country, ...countryStoredValues(country)] } };

/** The same normalisation inside an aggregation (`$country` of a profile). */
const COUNTRY_EXPR = {
	$let: {
		in: {
			$cond: [{ $in: ["$$c", UNKNOWN_COUNTRY_VALUES] }, UNKNOWN_COUNTRY, "$$c"],
		},
		vars: { c: { $ifNull: ["$country", ""] } },
	},
};

export type Amounts = Record<LedgerCurrency, number>;
export const zeroAmounts = (): Amounts =>
	Object.fromEntries(LEDGER_CURRENCIES.map((c) => [c, 0])) as Amounts;

interface TopEntry {
	balance: number;
	userId: ObjectId;
}

export interface SnapshotCountry {
	country: string;
	holders: Amounts;
	players: number;
	top: Record<LedgerCurrency, TopEntry[]>;
	totals: Amounts;
}

export interface Snapshot {
	countries: SnapshotCountry[];
	takenAt: Date;
	tookMs: number;
}

/** One pass over every profile: per country, totals, holders and top holders. */
function snapshotPipeline(): mongoose.PipelineStage[] {
	const group: Record<string, unknown> = {
		_id: COUNTRY_EXPR,
		players: { $sum: 1 },
	};
	const project: Record<string, unknown> = { country: 1, userId: 1 };
	for (const currency of LEDGER_CURRENCIES) {
		const field = BALANCE_FIELD[currency];
		const amount = { $ifNull: [`$${field}`, 0] };
		project[field] = 1;
		group[`total_${currency}`] = { $sum: amount };
		group[`holders_${currency}`] = {
			$sum: { $cond: [{ $gt: [amount, 0] }, 1, 0] },
		};
		group[`top_${currency}`] = {
			$topN: {
				n: ECONOMY_TOP,
				output: { balance: amount, userId: "$userId" },
				sortBy: { [field]: -1, _id: 1 },
			},
		};
	}
	return [{ $project: project }, { $group: group }] as mongoose.PipelineStage[];
}

let taking: Promise<Snapshot> | null = null;

/** Read every profile and keep the result. Concurrent calls share one read. */
export function takeEconomySnapshot(now = new Date()): Promise<Snapshot> {
	if (!taking) {
		taking = readSnapshot(now).finally(() => {
			taking = null;
		});
	}
	return taking;
}

/** One row per country as shown: the spellings of a country added together. */
function foldCountries(rows: SnapshotCountry[]): SnapshotCountry[] {
	const out = new Map<string, SnapshotCountry>();
	for (const row of rows) {
		const country = countryOf(row.country);
		const same = out.get(country);
		if (!same) {
			out.set(country, { ...row, country });
			continue;
		}
		const each = <T>(value: (c: LedgerCurrency) => T) =>
			Object.fromEntries(LEDGER_CURRENCIES.map((c) => [c, value(c)])) as Record<
				LedgerCurrency,
				T
			>;
		out.set(country, {
			country,
			holders: each((c) => (same.holders[c] ?? 0) + (row.holders[c] ?? 0)),
			players: same.players + row.players,
			top: each((c) =>
				[...(same.top[c] ?? []), ...(row.top[c] ?? [])]
					.sort((a, b) => b.balance - a.balance)
					.slice(0, ECONOMY_TOP)
			),
			totals: each((c) => (same.totals[c] ?? 0) + (row.totals[c] ?? 0)),
		});
	}
	return [...out.values()];
}

async function readSnapshot(now: Date): Promise<Snapshot> {
	const started = Date.now();
	const rows = await ProfileModel.aggregate<Record<string, unknown>>(
		snapshotPipeline()
	)
		.allowDiskUse(true)
		.option({ maxTimeMS: SNAPSHOT_MAX_TIME_MS })
		.exec();
	const countries: SnapshotCountry[] = rows.map((row) => {
		const pick = <T>(prefix: string) =>
			Object.fromEntries(
				LEDGER_CURRENCIES.map((c) => [c, row[`${prefix}_${c}`]])
			) as Record<LedgerCurrency, T>;
		const top = pick<TopEntry[]>("top");
		return {
			country: String(row._id),
			holders: pick<number>("holders"),
			players: Number(row.players),
			top: Object.fromEntries(
				LEDGER_CURRENCIES.map((c) => [
					c,
					(top[c] ?? []).filter((t) => Number(t.balance) > 0 && t.userId),
				])
			) as Record<LedgerCurrency, TopEntry[]>,
			totals: Object.fromEntries(
				LEDGER_CURRENCIES.map((c) => [c, Number(row[`total_${c}`] ?? 0)])
			) as Amounts,
		};
	});
	const snapshot: Snapshot = {
		countries: foldCountries(countries),
		takenAt: now,
		tookMs: Date.now() - started,
	};
	await EconomySnapshotModel.updateOne(
		{ key: SNAPSHOT_KEY },
		{ $set: snapshot },
		{ upsert: true }
	);
	return snapshot;
}

/** The kept snapshot; the first read of all takes one. */
export async function economySnapshot(): Promise<Snapshot> {
	const kept = await EconomySnapshotModel.findOne({ key: SNAPSHOT_KEY })
		.lean<Snapshot>()
		.exec();
	return kept
		? { ...kept, countries: foldCountries(kept.countries) }
		: takeEconomySnapshot();
}
