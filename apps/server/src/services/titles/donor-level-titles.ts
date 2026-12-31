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
	mongoose,
	ProfileModel,
	TradeBotDonationModel,
} from "@hype/db";

import { type PaymentRow, paymentCents, rateTable } from "../commerce/paid-usd";
import type { TitleDefinitionInput } from "./grants";
import {
	handSetLevels,
	handSetLevelsOf,
	type LoadedPlayer,
} from "./role-level-rows";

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

interface DonationRow extends PaymentRow {
	userId: ObjectId;
}

interface ProfileRow {
	steamId?: string;
	userId: ObjectId;
}

/**
 * Lifetime totals given in US cents by user id (players with a profile and
 * more than nothing given only). `only` limits it to some users, `loaded` are
 * their profiles when the caller has them.
 */
export async function donorTotals(
	only?: ObjectId[],
	loaded?: ProfileRow[]
): Promise<Map<string, number>> {
	const owners = only ? { userId: { $in: only } } : {};
	const known =
		loaded ??
		(only
			? await ProfileModel.find(owners, { steamId: 1, userId: 1 }).lean<
					ProfileRow[]
				>()
			: null);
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
		}).lean<DonationRow[]>(),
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
export async function donorLevelOf(
	userId: string,
	loaded?: LoadedPlayer
): Promise<DonorLevel | null> {
	if (!mongoose.Types.ObjectId.isValid(userId)) {
		return null;
	}
	const id = new mongoose.Types.ObjectId(userId);
	const [totals, byHand] = await Promise.all([
		donorTotals([id], loaded && [{ steamId: loaded.steamId, userId: id }]),
		loaded?.byHand ?? handSetLevelsOf(id),
	]);
	return raiseDonorLevel(
		donorLevelFor(totals.get(String(id))),
		byHand.get("donor") ?? 0
	);
}
