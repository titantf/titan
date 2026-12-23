// Donor level titles (#676): one title per donor level, Supporter to Titan
// (@hype/contracts/donor-levels), from the player's lifetime total given:
// every payment (`Donation`: Titan+ and legacy donations, converted to US
// cents at the rate of their day) plus every trade bot gift received
// (`TradeBotDonation`, valued on the day). A refunded payment's row is
// removed and a gift Steam took back is "reversed", so neither counts. A
// donor holds exactly their level's title: a level-up swaps it. Nothing here
// equips a title.
//
// ./role-sync.ts grants and takes them back with the other role titles; this
// file says who should hold which. A new payment or gift moves the level at
// the next 15-minute run with no staff action. Donors from before these
// titles existed get theirs in a one-time silent backfill of their own
// (DONOR_LEVEL_TITLE_BACKFILL_ID): no "New title" notice. Until it ran, the
// per-player sync leaves donor titles alone. A level staff set by hand
// (./role-level-rows.ts, #1431) is the least a player has.
import {
	DONOR_LEVELS,
	type DonorLevel,
	donorLevelFor,
	raiseDonorLevel,
} from "@hype/contracts/donor-levels";
import { donorTitleKey } from "@hype/contracts/title-keys";
import {
	DonationModel,
	FxRateModel,
	mongoose,
	ProfileModel,
	TradeBotDonationModel,
} from "@hype/db";

import { dayOf } from "../commerce/fx-rates";
import type { TitleDefinitionInput } from "./grants";
import { handSetLevelOf, handSetLevels } from "./role-level-rows";

type ObjectId = mongoose.Types.ObjectId;

export type DonorLevelTitleKey = `donor.${number}`;

/** The title key of a donor level: "donor.3". */
export const donorLevelTitleKey = (level: number): DonorLevelTitleKey =>
	donorTitleKey(level) as DonorLevelTitleKey;

/** The donor title keys, lowest level first: "donor.1" to "donor.5". */
export const DONOR_LEVEL_TITLE_KEYS: readonly DonorLevelTitleKey[] =
	DONOR_LEVELS.map((step) => donorLevelTitleKey(step.level));

/** The badges' emerald enamel (contracts/level-badges.ts). */
export const DONOR_TITLE_COLOR = "2FA36B";

/** The donor title items: the level's name in the badge's emerald. */
export const DONOR_LEVEL_TITLE_DEFINITIONS: readonly TitleDefinitionInput[] =
	DONOR_LEVELS.map((step) => ({
		color: DONOR_TITLE_COLOR,
		key: donorLevelTitleKey(step.level),
		text: step.name,
	}));

/** `data_migrations` marker of the donor titles' one-time backfill. */
export const DONOR_LEVEL_TITLE_BACKFILL_ID = "titles-donor-level-backfill";

interface PaymentRow {
	amountCents?: number;
	createdAt?: Date;
	currency?: string;
	date?: Date | null;
	userId: ObjectId;
}

/** Units per USD by currency, each day's rates in day order. */
type RateTable = Map<string, { day: string; rate: number }[]>;

interface ProfileRow {
	steamId?: string;
	userId: ObjectId;
}

/** Past days' rates do not change: one read an hour is plenty. */
const RATE_CACHE_MS = 60 * 60_000;
let cached: { at: number; table: RateTable } | null = null;

/** Every stored day's rate of the currencies these payments were made in. */
async function rateTable(payments: PaymentRow[]): Promise<RateTable> {
	const codes = new Set(
		payments.map((p) => (p.currency ?? "SGD").toUpperCase())
	);
	codes.delete("USD");
	if (codes.size === 0) {
		return new Map();
	}
	const now = Date.now();
	if (
		cached &&
		now - cached.at < RATE_CACHE_MS &&
		[...codes].every((code) => cached?.table.has(code))
	) {
		return cached.table;
	}
	const rows = await FxRateModel.find({}, { day: 1, perUsd: 1 })
		.sort({ day: 1 })
		.lean<{ day: string; perUsd?: Record<string, number> }[]>();
	const table: RateTable = new Map();
	for (const row of rows) {
		for (const [code, rate] of Object.entries(row.perUsd ?? {})) {
			if (rate > 0) {
				const list = table.get(code) ?? [];
				list.push({ day: row.day, rate });
				table.set(code, list);
			}
		}
	}
	cached = { at: now, table };
	return table;
}

/**
 * The rate on the stored day nearest `day`: the last on or before it, else
 * the first after it (as the medals' donor total reads it).
 */
function rateOn(table: RateTable, code: string, day: string): number | null {
	const rates = table.get(code) ?? [];
	let found: number | null = null;
	for (const row of rates) {
		if (row.day > day) {
			return found ?? row.rate;
		}
		found = row.rate;
	}
	return found;
}

function paymentCents(row: PaymentRow, table: RateTable): number {
	const cents = row.amountCents ?? 0;
	const code = (row.currency ?? "SGD").toUpperCase();
	if (cents <= 0 || code === "USD") {
		return Math.max(0, cents);
	}
	// Legacy rows kept no date: their import day stands in.
	const day = dayOf(row.date ?? row.createdAt ?? new Date());
	const rate = rateOn(table, code, day);
	return rate ? Math.round(cents / rate) : 0;
}

/**
 * Lifetime totals given in US cents by user id (players with a profile and
 * more than nothing given only). `only` limits it to some users.
 */
export async function donorTotals(
	only?: ObjectId[]
): Promise<Map<string, number>> {
	const owners = only ? { userId: { $in: only } } : {};
	const known = only
		? await ProfileModel.find(owners, { steamId: 1, userId: 1 }).lean<
				ProfileRow[]
			>()
		: null;
	const gifted = known
		? { steamId: { $in: known.flatMap((p) => (p.steamId ? [p.steamId] : [])) } }
		: {};
	const [payments, gifts] = await Promise.all([
		DonationModel.find(owners, {
			amountCents: 1,
			createdAt: 1,
			currency: 1,
			date: 1,
			userId: 1,
		}).lean<PaymentRow[]>(),
		TradeBotDonationModel.aggregate<{ _id: string; cents: number }>([
			{ $match: { state: "received", ...gifted } },
			{ $group: { _id: "$steamId", cents: { $sum: "$valueCents" } } },
		]),
	]);
	const profiles =
		known ??
		(await ProfileModel.find(
			{
				$or: [
					{ userId: { $in: payments.map((p) => p.userId) } },
					{ steamId: { $in: gifts.map((g) => g._id) } },
				],
			},
			{ steamId: 1, userId: 1 }
		).lean<ProfileRow[]>());
	const userOfSteam = new Map(
		profiles.map((p) => [p.steamId ?? "", String(p.userId)])
	);
	const withProfile = new Set(profiles.map((p) => String(p.userId)));
	const table = await rateTable(payments);
	const totals = new Map<string, number>();
	const add = (userId: string | undefined, cents: number) => {
		if (userId && withProfile.has(userId) && cents > 0) {
			totals.set(userId, (totals.get(userId) ?? 0) + cents);
		}
	};
	for (const row of payments) {
		add(String(row.userId), paymentCents(row, table));
	}
	for (const gift of gifts) {
		add(userOfSteam.get(gift._id), Math.round(gift.cents));
	}
	return totals;
}

/** Everyone with a donor level, with that level's title. */
export async function donorLevelHolders(
	only?: ObjectId[]
): Promise<(readonly [ObjectId, DonorLevelTitleKey])[]> {
	const [totals, byHand] = await Promise.all([
		donorTotals(only),
		handSetLevels("donor", only),
	]);
	return [...new Set([...totals.keys(), ...byHand.keys()])].flatMap((id) => {
		const level = raiseDonorLevel(
			donorLevelFor(totals.get(id)),
			byHand.get(id) ?? 0
		);
		const key = level ? donorLevelTitleKey(level.level) : null;
		return key ? [[new mongoose.Types.ObjectId(id), key] as const] : [];
	});
}

/**
 * A player's donor level for their profile (#676): the level only, never the
 * total. Null below the first level or for an unknown id.
 */
export async function donorLevelOf(userId: string): Promise<DonorLevel | null> {
	if (!mongoose.Types.ObjectId.isValid(userId)) {
		return null;
	}
	const id = new mongoose.Types.ObjectId(userId);
	const [totals, byHand] = await Promise.all([
		donorTotals([id]),
		handSetLevelOf("donor", id),
	]);
	return raiseDonorLevel(donorLevelFor(totals.get(String(id))), byHand);
}
