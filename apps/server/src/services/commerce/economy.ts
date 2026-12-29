// The whole economy for staff (GET /api/admin/economy): what every player
// holds, by country, and where each currency came from and went over a range.
//
// Holdings: one read of every profile (about 8 s on live), kept as the
// `economy_snapshots` document "latest" (every six hours, or a staff
// "Refresh"); the ledger rows written since bring the totals up to now.
// Flows: the ledger rows of the range per (player, reason), cached a minute,
// folded by country and kind here.
import {
	ECONOMY_RANGES,
	type EconomyCountry,
	type EconomyFlowReason,
	type EconomyHolder,
	type EconomyOverview,
	type EconomyRange,
	UNKNOWN_COUNTRY,
} from "@hype/contracts/economy";
import {
	LEDGER_CURRENCIES,
	LEDGER_GROUPS,
	LEDGER_WALLETS,
	type LedgerCurrency,
	ledgerRule,
	ledgerSentence,
} from "@hype/contracts/ledger";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";

import { loadProfileCards } from "../core/user-cards";
import { cached } from "../stats/cache";
import {
	type Amounts,
	countryOf,
	ECONOMY_TOP,
	economySnapshot,
	type Snapshot,
	type SnapshotCountry,
	zeroAmounts,
} from "./economy-snapshot";

export {
	countryMatch,
	countryOf,
	ECONOMY_TOP,
	economySnapshot,
	type Snapshot,
	takeEconomySnapshot,
	UNKNOWN_COUNTRY_VALUES,
} from "./economy-snapshot";

type ObjectId = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
/** Reasons listed under the flows. */
export const ECONOMY_REASONS = 25;
const FLOWS_MAX_TIME_MS = 15_000;
/** The flows of a range are read at most once a minute. */
export const FLOWS_CACHE_MS = 60_000;
/** Players whose country is read at once. */
const COUNTRY_BATCH = 5000;

/* ----------------------------- ledger readers ----------------------------- */

interface Movement {
	currency: LedgerCurrency;
	entries: number;
	in: number;
	out: number;
	reason: string;
	userId: string;
}

interface MovementDoc {
	_id: { currency?: LedgerCurrency; reason: string; userId: ObjectId };
	entries: number;
	in: number;
	out: number;
}

/**
 * Every row since `from` (all rows when null) summed per player, reason and
 * currency. `currency` null reads every shown currency.
 */
async function movements(
	from: Date | null,
	currency: LedgerCurrency | null
): Promise<Movement[]> {
	const match = from ? { createdAt: { $gte: from } } : {};
	const group = (byCurrency: boolean) => ({
		$group: {
			_id: {
				...(byCurrency ? { currency: "$currency" } : {}),
				reason: "$reason",
				userId: "$userId",
			},
			entries: { $sum: 1 },
			in: { $sum: { $max: ["$delta", 0] } },
			out: { $sum: { $max: [{ $multiply: ["$delta", -1] }, 0] } },
		},
	});
	const toMovement =
		(fixed?: LedgerCurrency) =>
		(doc: MovementDoc): Movement => ({
			currency: fixed ?? (doc._id.currency as LedgerCurrency),
			entries: doc.entries,
			in: doc.in,
			out: doc.out,
			reason: doc._id.reason,
			userId: String(doc._id.userId),
		});
	const wallet =
		currency === "xp"
			? []
			: LedgerEntryModel.aggregate<MovementDoc>([
					// Retired daily tokens (#1000) are left out.
					{
						$match: {
							...match,
							currency: currency ?? { $in: [...LEDGER_WALLETS] },
						},
					},
					group(true),
				])
					.allowDiskUse(true)
					.option({ maxTimeMS: FLOWS_MAX_TIME_MS })
					.exec()
					.then((docs) => docs.map(toMovement()));
	const xp =
		currency && currency !== "xp"
			? []
			: XpEntryModel.aggregate<MovementDoc>([{ $match: match }, group(false)])
					.allowDiskUse(true)
					.option({ maxTimeMS: FLOWS_MAX_TIME_MS })
					.exec()
					.then((docs) => docs.map(toMovement("xp")));
	const [a, b] = await Promise.all([wallet, xp]);
	return [...a, ...b];
}

/** Country of each player, as the economy shows it. */
export async function countriesOf(
	userIds: Iterable<string>
): Promise<Map<string, string>> {
	const ids = [...new Set(userIds)].filter((id) =>
		mongoose.Types.ObjectId.isValid(id)
	);
	const out = new Map<string, string>();
	for (let i = 0; i < ids.length; i += COUNTRY_BATCH) {
		const batch = ids.slice(i, i + COUNTRY_BATCH);
		// biome-ignore lint/performance/noAwaitInLoops: bounded batches, in order
		const found = await ProfileModel.find(
			{ userId: { $in: batch.map((id) => new mongoose.Types.ObjectId(id)) } },
			{ country: 1, userId: 1 }
		)
			.lean<{ country?: string; userId: ObjectId }[]>()
			.exec();
		for (const p of found) {
			out.set(String(p.userId), countryOf(p.country));
		}
	}
	for (const id of ids) {
		if (!out.has(id)) {
			out.set(id, UNKNOWN_COUNTRY);
		}
	}
	return out;
}

interface Located extends Movement {
	country: string;
}

async function locate(rows: Movement[]): Promise<Located[]> {
	const where = await countriesOf(rows.map((r) => r.userId));
	return rows.map((r) => ({
		...r,
		country: where.get(r.userId) ?? UNKNOWN_COUNTRY,
	}));
}

/** The range's rows of one currency, with each player's country (cached). */
function rangeFlows(
	range: EconomyRange,
	currency: LedgerCurrency,
	now: Date
): Promise<Located[]> {
	const from = rangeStart(range, now);
	// Minute buckets keep the key stable within the cache window.
	const minute = Math.floor(now.getTime() / FLOWS_CACHE_MS);
	return cached(
		`economy:flows:${range}:${currency}:${minute}`,
		FLOWS_CACHE_MS,
		() => movements(from, currency).then(locate)
	);
}

/** Net of every row since the snapshot, per country and currency. */
async function sinceSnapshot(takenAt: Date): Promise<Map<string, Amounts>> {
	const rows = await locate(await movements(takenAt, null));
	const out = new Map<string, Amounts>();
	for (const r of rows) {
		const amounts = out.get(r.country) ?? zeroAmounts();
		amounts[r.currency] += r.in - r.out;
		out.set(r.country, amounts);
	}
	return out;
}

/** `sinceSnapshot`, read at most once a minute; a new snapshot starts anew. */
const sinceSnapshotKept = (takenAt: Date): Promise<Map<string, Amounts>> =>
	cached(`economy:since:${new Date(takenAt).getTime()}`, FLOWS_CACHE_MS, () =>
		sinceSnapshot(takenAt)
	);

/* -------------------------------- overview -------------------------------- */

export function rangeStart(range: EconomyRange, now: Date): Date | null {
	const days = { "24h": 1, "30d": 30, "7d": 7, all: 0 }[range];
	return days ? new Date(now.getTime() - days * DAY_MS) : null;
}

export const isEconomyRange = (value: string): value is EconomyRange =>
	(ECONOMY_RANGES as readonly string[]).includes(value);

export interface OverviewQuery {
	country?: string;
	currency: LedgerCurrency;
	range: EconomyRange;
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
	const out = new Map<string, T[]>();
	for (const row of rows) {
		const key = keyOf(row);
		const list = out.get(key);
		if (list) {
			list.push(row);
		} else {
			out.set(key, [row]);
		}
	}
	return out;
}

const sumOf = (rows: Located[]) => {
	const total = { entries: 0, in: 0, out: 0 };
	for (const r of rows) {
		total.entries += r.entries;
		total.in += r.in;
		total.out += r.out;
	}
	return total;
};

function flowsOf(rows: Located[]): EconomyOverview["flows"] {
	const total = sumOf(rows);
	const byReason = groupBy(rows, (r) => r.reason);
	const reasons: EconomyFlowReason[] = [...byReason].map(([reason, list]) => {
		const sum = sumOf(list);
		return {
			entries: sum.entries,
			group: ledgerRule(reason).group,
			in: sum.in,
			net: sum.in - sum.out,
			out: sum.out,
			reason,
			text: ledgerSentence(reason, sum.in >= sum.out ? 1 : -1),
		};
	});
	const groups = LEDGER_GROUPS.map((group) => {
		const list = reasons.filter((r) => r.group === group);
		const sumIn = list.reduce((n, r) => n + r.in, 0);
		const sumOut = list.reduce((n, r) => n + r.out, 0);
		return { group, in: sumIn, net: sumIn - sumOut, out: sumOut };
	}).filter((g) => g.in > 0 || g.out > 0);
	return {
		entries: total.entries,
		groups: groups.sort((a, b) => b.in + b.out - (a.in + a.out)),
		in: total.in,
		net: total.in - total.out,
		out: total.out,
		players: new Set(rows.map((r) => r.userId)).size,
		reasons: reasons
			.sort((a, b) => b.in + b.out - (a.in + a.out))
			.slice(0, ECONOMY_REASONS),
	};
}

async function topHolders(
	countries: SnapshotCountry[],
	currency: LedgerCurrency
): Promise<EconomyHolder[]> {
	const top = countries
		.flatMap((c) =>
			(c.top?.[currency] ?? []).map((t) => ({ ...t, country: c.country }))
		)
		.sort(
			(a, b) =>
				b.balance - a.balance ||
				String(a.userId).localeCompare(String(b.userId))
		)
		.slice(0, ECONOMY_TOP);
	const cards = await loadProfileCards(top.map((t) => t.userId));
	return top.map((t) => {
		const card = cards.get(String(t.userId));
		return {
			avatar: card?.avatar ?? "",
			balance: t.balance,
			country: t.country,
			name: card?.name ?? "",
			steamId: card?.steamId ?? "",
			userId: String(t.userId),
		};
	});
}

/** Held now by the place: the snapshot's totals plus the rows since. */
function heldNow(
	snapshot: Snapshot,
	live: Map<string, Amounts>,
	country?: string
): Amounts {
	const held = zeroAmounts();
	const inPlace = (name: string) => !country || name === country;
	for (const c of snapshot.countries.filter((k) => inPlace(k.country))) {
		for (const currency of LEDGER_CURRENCIES) {
			held[currency] += Number(c.totals?.[currency] ?? 0);
		}
	}
	for (const [name, amounts] of live) {
		if (inPlace(name)) {
			for (const currency of LEDGER_CURRENCIES) {
				held[currency] += amounts[currency];
			}
		}
	}
	return held;
}

/** The place's supply of each currency now (the global chart's balance line). */
export async function supplyNow(country?: string): Promise<Amounts> {
	const snapshot = await economySnapshot();
	return heldNow(snapshot, await sinceSnapshot(snapshot.takenAt), country);
}

/** GET /api/admin/economy */
export async function economyOverview(
	query: OverviewQuery,
	now = new Date()
): Promise<EconomyOverview> {
	const snapshot = await economySnapshot();
	const [live, flows] = await Promise.all([
		sinceSnapshotKept(snapshot.takenAt),
		rangeFlows(query.range, query.currency, now),
	]);
	const place = query.country
		? snapshot.countries.filter((c) => c.country === query.country)
		: snapshot.countries;
	const held = heldNow(snapshot, live, query.country);
	const holdings = LEDGER_CURRENCIES.map((currency) => ({
		currency,
		holders: place.reduce((n, c) => n + Number(c.holders?.[currency] ?? 0), 0),
		total: held[currency],
	}));
	const flowsByCountry = groupBy(flows, (r) => r.country);
	const names = new Set([
		...snapshot.countries.map((c) => c.country),
		...flowsByCountry.keys(),
	]);
	const countries: EconomyCountry[] = [...names].map((country) => {
		const kept = snapshot.countries.find((c) => c.country === country);
		const sum = sumOf(flowsByCountry.get(country) ?? []);
		return {
			country,
			in: sum.in,
			net: sum.in - sum.out,
			out: sum.out,
			players: kept?.players ?? 0,
			total:
				Number(kept?.totals?.[query.currency] ?? 0) +
				(live.get(country)?.[query.currency] ?? 0),
		};
	});
	countries.sort(
		(a, b) =>
			b.total - a.total ||
			b.players - a.players ||
			a.country.localeCompare(b.country)
	);
	const from = rangeStart(query.range, now);
	return {
		countries,
		country: query.country ?? null,
		currency: query.currency,
		flows: flowsOf(
			query.country ? (flowsByCountry.get(query.country) ?? []) : flows
		),
		from: from ? from.toISOString() : null,
		holdings,
		players: place.reduce((n, c) => n + c.players, 0),
		range: query.range,
		snapshotAt: new Date(snapshot.takenAt).toISOString(),
		top: await topHolders(place, query.currency),
	};
}
