// The family medals' progress for the medal collection (titantf/titan#769):
// one read of the player's own records per family. Nothing is stored; the
// collection works out which medals that earns (medal-families.ts in
// apps/web). The level rules of #676 (contributor and donor levels) can
// replace the commit count and the donation total when they land.

import { CLASS_TIERS } from "@hype/contracts/contract-time";
import type { MedalProgress } from "@hype/contracts/medal-progress";
import {
	AccountModel,
	AdventClaimModel,
	ChallengeModel,
	DonationModel,
	FxRateModel,
	ItemHistoryModel,
	mongoose,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
	StoreItemModel,
	TradeBotDonationModel,
	UserChallengeModel,
} from "@hype/db";

import { dayOf } from "../commerce/fx-rates";
import { oldestJoinDate } from "../core/join-date";
import {
	joinDateOfEntry,
	legacyRosterEntry,
	type RosterEntry,
} from "../flair/legacy";
import { rankClears } from "../game/challenges-contracts/ranks";
import { CARD_SERIES, inLegacySet, legacyIdFilter } from "../inventory/catalog";
import { githubLinkOf } from "../social/profile-links";

type Id = mongoose.Types.ObjectId;

/** The first advent calendar's year: claims start here. */
const FIRST_ADVENT_YEAR = 2025;

/**
 * The player's GitHub work: their commits, or their merged and landed pull
 * requests (#3276) when those are more. Never the sum: a merged pull request
 * is in the commits too (#6998). `onlyShown`: 0 while their profile hides the
 * link.
 */
async function commitsOf(userId: Id, onlyShown: boolean): Promise<number> {
	const row = await AccountModel.findOne(
		{ providerId: "github", userId },
		{ contributions: 1, githubMergedPrs: 1, showOnProfile: 1, username: 1 }
	).lean<{
		contributions?: { commits: number }[];
		githubMergedPrs?: number | null;
		showOnProfile?: boolean | null;
		username?: string | null;
	}>();
	if (onlyShown && !githubLinkOf(row)) {
		return 0;
	}
	const commits = (row?.contributions ?? []).reduce(
		(s, r) => s + (r.commits || 0),
		0
	);
	return Math.max(commits, row?.githubMergedPrs ?? 0);
}

/** Units of `currency` per USD on the stored day nearest `day`, or null. */
async function rateNear(currency: string, day: string): Promise<number | null> {
	const field = `perUsd.${currency}`;
	const has = { [field]: { $gt: 0 } };
	const row =
		(await FxRateModel.findOne({ day: { $lte: day }, ...has }, { [field]: 1 })
			.sort({ day: -1 })
			.lean<{ perUsd?: Record<string, number> }>()) ??
		(await FxRateModel.findOne({ day: { $gt: day }, ...has }, { [field]: 1 })
			.sort({ day: 1 })
			.lean<{ perUsd?: Record<string, number> }>());
	const rate = row?.perUsd?.[currency];
	return rate && rate > 0 ? rate : null;
}

async function donatedOf(userId: Id, steamId: string): Promise<number> {
	const [payments, items] = await Promise.all([
		DonationModel.find(
			{ userId },
			{ amountCents: 1, createdAt: 1, currency: 1, date: 1 }
		).lean<
			{
				amountCents?: number;
				createdAt?: Date;
				currency?: string;
				date?: Date | null;
			}[]
		>(),
		TradeBotDonationModel.aggregate<{ cents: number }>([
			{ $match: { state: "received", steamId } },
			{ $group: { _id: null, cents: { $sum: "$valueCents" } } },
		]),
	]);
	let total = items[0]?.cents ?? 0;
	const rates = new Map<string, Promise<number | null>>();
	const converted = payments.map(async (p) => {
		const cents = p.amountCents ?? 0;
		const code = (p.currency ?? "SGD").toUpperCase();
		if (cents <= 0 || code === "USD") {
			return cents;
		}
		// Legacy rows kept no date: their import day stands in.
		const day = dayOf(p.date ?? p.createdAt ?? new Date());
		const key = `${code}:${day}`;
		if (!rates.has(key)) {
			rates.set(key, rateNear(code, day));
		}
		const rate = await rates.get(key);
		return rate ? Math.round(cents / rate) : 0;
	});
	for (const cents of await Promise.all(converted)) {
		total += cents;
	}
	return Math.max(0, Math.round(total));
}

async function adventOf(
	userId: Id,
	now: Date
): Promise<MedalProgress["advent"]> {
	const rows = await AdventClaimModel.aggregate<{ _id: number; doors: number }>(
		[
			{
				$match: {
					day: { $gte: 1 },
					userId,
					year: { $gte: FIRST_ADVENT_YEAR, $lte: now.getUTCFullYear() },
				},
			},
			{ $group: { _id: "$year", doors: { $sum: 1 } } },
			{ $sort: { _id: 1 } },
		]
	);
	return rows.map((r) => ({ doors: r.doors, year: r._id }));
}

async function santaOf(userId: Id): Promise<MedalProgress["santa"]> {
	const events = await SecretSantaEventModel.find({}, { year: 1 })
		.sort({ year: 1 })
		.lean<{ _id: Id; year: number }[]>();
	const none = { gave: null, joined: null, opened: null };
	if (events.length === 0) {
		return none;
	}
	const ids = events.map((e) => e._id);
	const yearOf = new Map(events.map((e) => [String(e._id), e.year]));
	const [entries, gave, opened] = await Promise.all([
		SecretSantaEntryModel.find(
			{ eventId: { $in: ids }, state: { $ne: "returned" }, userId },
			{ eventId: 1 }
		).lean<{ eventId: Id }[]>(),
		SecretSantaParcelModel.find(
			{ eventId: { $in: ids }, santaId: userId, state: "opened" },
			{ eventId: 1 }
		).lean<{ eventId: Id }[]>(),
		SecretSantaParcelModel.find(
			{ eventId: { $in: ids }, recipientId: userId, state: "opened" },
			{ eventId: 1 }
		).lean<{ eventId: Id }[]>(),
	]);
	const first = (rows: { eventId: Id }[]) => {
		const years = rows
			.map((r) => yearOf.get(String(r.eventId)))
			.filter((y): y is number => typeof y === "number");
		return years.length ? Math.min(...years) : null;
	};
	return { gave: first(gave), joined: first(entries), opened: first(opened) };
}

/** Challenge sets where every challenge is done. */
async function setsOf(userId: Id): Promise<number> {
	const done = await UserChallengeModel.aggregate<{ _id: Id; n: number }>([
		{ $match: { status: "completed", userId } },
		{ $group: { _id: "$setId", n: { $sum: 1 } } },
	]);
	if (done.length === 0) {
		return 0;
	}
	const totals = await ChallengeModel.aggregate<{ _id: Id; n: number }>([
		{ $match: { setId: { $in: done.map((d) => d._id) } } },
		{ $group: { _id: "$setId", n: { $sum: 1 } } },
	]);
	const total = new Map(totals.map((t) => [String(t._id), t.n]));
	return done.filter((d) => {
		const of = total.get(String(d._id)) ?? 0;
		return of > 0 && d.n >= of;
	}).length;
}

/**
 * The trading card sets a player crafted, per series (#207), from the item
 * log: a craft uses up one of each card, so a series was crafted as often as
 * its least used card. Cards that went into something else (a Chemistry Set, a
 * blueprint) have a `ref` to it and make no set (#6584). Cards added to a set
 * later do not take away the sets crafted before (`first`).
 */
export async function cardSetsOf(
	userId: Id,
	session: mongoose.ClientSession | null = null
): Promise<MedalProgress["cardSets"]> {
	const rows = await ItemHistoryModel.aggregate<{ _id: Id; n: number }>([
		{
			$match: {
				event: "used",
				fromUserId: userId,
				refType: null,
				via: "craft",
			},
		},
		{
			$group: { _id: "$itemId", n: { $sum: { $ifNull: ["$quantity", 1] } } },
		},
	]).session(session);
	if (rows.length === 0) {
		return [];
	}
	const used = new Map(rows.map((r) => [String(r._id), r.n]));
	const cards = await StoreItemModel.find(
		{ $or: CARD_SERIES.map(({ set }) => legacyIdFilter(set)) },
		{ legacyId: 1 }
	)
		.session(session)
		.lean<{ _id: Id; legacyId?: number | null }[]>();
	return CARD_SERIES.flatMap(({ first, id, set }) => {
		const counts = cards
			.filter((card) => inLegacySet(card.legacyId, first ?? set))
			.map((card) => used.get(String(card._id)) ?? 0);
		const crafted = counts.length > 0 ? Math.min(...counts) : 0;
		return crafted > 0 ? [{ crafted, series: id }] : [];
	});
}

async function memberSinceOf(
	createdAt: Date | null | Promise<Date | null>,
	entry: Promise<RosterEntry | null>
): Promise<string | null> {
	const [joined, veteran] = await Promise.all([createdAt, entry]);
	return (
		oldestJoinDate(joined, joinDateOfEntry(veteran))?.toISOString() ?? null
	);
}

/**
 * A player's progress toward every family medal. The profile's medals
 * (./player.ts) give reads they started themselves, so that nothing is read
 * twice (#4616), and count GitHub work only while the GitHub link is shown.
 */
export async function medalProgress(viewer: {
	createdAt: Date | null | Promise<Date | null>;
	onlyShownCommits?: boolean;
	rosterEntry?: Promise<RosterEntry | null>;
	steamId: string;
	userId: string;
}): Promise<MedalProgress> {
	const userId = new mongoose.Types.ObjectId(viewer.userId);
	const now = new Date();
	const [
		commits,
		donatedCents,
		advent,
		santa,
		challengeSets,
		clears,
		memberSince,
		cardSets,
	] = await Promise.all([
		commitsOf(userId, viewer.onlyShownCommits ?? false),
		donatedOf(userId, viewer.steamId),
		adventOf(userId, now),
		santaOf(userId),
		setsOf(userId),
		rankClears(userId),
		memberSinceOf(
			viewer.createdAt,
			viewer.rosterEntry ?? legacyRosterEntry(viewer.steamId)
		),
		cardSetsOf(userId),
	]);
	return {
		advent,
		cardSets,
		challengeSets,
		commits,
		contractRanks: CLASS_TIERS.filter((tier) => (clears[tier] ?? 0) > 0),
		donatedCents,
		memberSince,
		santa,
	};
}
