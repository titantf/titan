// Titan Plus: status, extension rules, free trial, top subscribers, monthly
// goal, staff grants, subscriber settings.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	ActivityModel,
	DonationModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	PLUS_TRIAL_MS,
	ProfileModel,
	PromotionClaimModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { formatUtcDateTime } from "@hype/db/lib/utc-week";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { isPlusActive } from "../core/badges";
import { checkRolesOfUser } from "../discord-bot/role-nudge";
import { getServerCosts } from "../servers/costs";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { PROMOTION_FREE_TRIAL } from "./constants";
import { CommerceError, isDuplicateKey, wrapError } from "./errors";
import { type PaymentRow, paymentCents, rateTable } from "./paid-usd";
import { plusLoyalty } from "./plus-loyalty";
import { cardSubscription } from "./staff-perk";
import type { ClientSession, ObjectId } from "./types";
import { type CommerceProfile, getProfileByUserId, notify } from "./users";

type Id = string | ObjectId;

export const isLifetime = (until: Date | null | undefined): boolean =>
	Boolean(until && until.getTime() >= PLUS_LIFETIME.getTime());

/**
 * Atomically extend Titan+ by `ms` (legacy role.expire rules):
 * expired/none → now + ms; active → expire + ms; lifetime stays lifetime.
 * Returns the new expiry.
 */
export async function extendPlus(
	userId: Id,
	ms: number,
	session?: ClientSession | null,
	now = new Date()
): Promise<Date> {
	const updated = await ProfileModel.findOneAndUpdate(
		{ userId },
		[
			{
				$set: {
					plusUntil: {
						$cond: [
							{ $gte: [{ $ifNull: ["$plusUntil", now] }, PLUS_LIFETIME] },
							"$plusUntil",
							{ $add: [{ $max: [{ $ifNull: ["$plusUntil", now] }, now] }, ms] },
						],
					},
				},
			},
		],
		{
			projection: { plusUntil: 1 },
			returnDocument: "after",
			session: session ?? undefined,
			updatePipeline: true,
		}
	).lean<{ plusUntil?: Date | null }>();
	if (!updated?.plusUntil) {
		throw new CommerceError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	// Start or renewal: the Discord Titan+ role follows within a minute or two.
	checkRolesOfUser(userId, session);
	// So does the Titan+ title (#945), once the transaction is over.
	syncRoleTitlesSoon(userId, session);
	return updated.plusUntil;
}

/**
 * Remove up to `ms` of Titan+ (refunds/revocations); never below `now`,
 * lifetime untouched. Returns the milliseconds actually removed.
 */
export async function shortenPlus(
	userId: Id,
	ms: number,
	session?: ClientSession | null,
	now = new Date()
): Promise<number> {
	if (ms <= 0) {
		return 0;
	}
	const before = await ProfileModel.findOneAndUpdate(
		{ plusUntil: { $gt: now, $lt: PLUS_LIFETIME }, userId },
		[
			{
				$set: {
					plusUntil: { $max: [now, { $subtract: ["$plusUntil", ms] }] },
				},
			},
		],
		{
			projection: { plusUntil: 1 },
			returnDocument: "before",
			session: session ?? undefined,
			updatePipeline: true,
		}
	).lean<{ plusUntil?: Date | null }>();
	if (!before?.plusUntil) {
		return 0;
	}
	// Cut short or ended: the Discord Titan+ role goes when nothing is left.
	checkRolesOfUser(userId, session);
	syncRoleTitlesSoon(userId, session);
	const previous = before.plusUntil.getTime();
	return previous - Math.max(now.getTime(), previous - ms);
}

/** "Your Titan+ now ends on Sun, 1 Nov 2026, 00:00 UTC.", or that it never ends. */
export const plusEndLine = (until: Date): string =>
	isLifetime(until)
		? "Your Titan+ never ends."
		: `Your Titan+ now ends on ${formatUtcDateTime(until)}.`;

/** "Welcome to Titan+" notification, for a first purchase, a renewal and a trial. */
export const notifyPlusRenewed = (
	userId: Id,
	until: Date,
	session?: ClientSession | null
) =>
	notify(
		{
			message: `Enjoy your perks. ${plusEndLine(until)}`,
			payload: { href: "/plus/plan", plusUntil: until.toISOString() },
			recipientId: userId,
			title: "Welcome to Titan+",
			type: "plus.renewed",
		},
		session
	);

/**
 * "Titan Plus added" notification for free time from an event (an advent
 * door, a challenge pack). `why` is one sentence saying where it came from.
 */
export const notifyPlusGift = (
	userId: Id,
	until: Date,
	why: string,
	session?: ClientSession | null
) =>
	notify(
		{
			message: `${why} ${plusEndLine(until)}`,
			payload: { href: "/plus/plan", plusUntil: until.toISOString() },
			recipientId: userId,
			title: "Titan+ added",
			type: "plus.renewed",
		},
		session
	);

/** Has this user ever had Titan+ (first-time +1 month offer eligibility)? */
export async function hasHadPlus(
	profile: Pick<CommerceProfile, "plusUntil" | "userId">,
	session?: ClientSession | null
): Promise<boolean> {
	if (profile.plusUntil) {
		return true;
	}
	// Sequential: operations must not run in parallel on one transaction
	// session (the second one fails to start the transaction).
	if (
		await DonationModel.exists({ userId: profile.userId }).session(
			session ?? null
		)
	) {
		return true;
	}
	return Boolean(
		await PromotionClaimModel.exists({ userId: profile.userId }).session(
			session ?? null
		)
	);
}

/* ---------------------------------- page ---------------------------------- */

/** Who paid the most for Titan+, in US cents whatever they paid in. */
export async function topSubscribers(limit = 10) {
	const payments = await DonationModel.find(
		{ amountCents: { $gt: 0 } },
		{ amountCents: 1, createdAt: 1, currency: 1, date: 1, userId: 1 }
	).lean<(PaymentRow & { userId: ObjectId })[]>();
	const rates = await rateTable(payments);
	const totals = new Map<string, number>();
	for (const row of payments) {
		const id = String(row.userId);
		totals.set(id, (totals.get(id) ?? 0) + paymentCents(row, rates));
	}
	const rows = [...totals]
		.map(([id, total]) => ({ id, total }))
		.sort((a, b) => b.total - a.total || (a.id < b.id ? -1 : 1))
		.slice(0, limit);
	const profiles = await ProfileModel.find(
		{ userId: { $in: rows.map((r) => r.id) } },
		"userId steamId name avatar nameColor"
	).lean<CommerceProfile[]>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return rows.map((r, i) => {
		const p = byUser.get(r.id);
		return {
			avatar: p?.avatar ?? "",
			name: plainPlayerName(p?.name) || "Unknown",
			nameColor: p?.nameColor ?? "",
			rank: i + 1,
			steamId: p?.steamId ?? "",
			totalCents: r.total,
			userId: r.id,
		};
	});
}

export interface MonthlyGoal {
	/** Always "USD": `raisedCents`/`targetCents` are US cents. */
	currency: string;
	/** Money this month in a currency with no stored rate yet (not counted). */
	otherCurrencies: { amountCents: number; currency: string }[];
	raisedCents: number;
	targetCents: number;
}

/**
 * All supporter money this month vs the month-end server cost from Azure,
 * in US dollars: the same figures as GET /api/servers/costs
 * (`getServerCosts`, titantf/titan#954). Null before the first cost read:
 * the page hides the card rather than show a made-up goal.
 */
export async function monthlyGoal(
	now = new Date()
): Promise<MonthlyGoal | null> {
	const costs = await getServerCosts(now);
	if (!costs.available) {
		return null;
	}
	return {
		currency: costs.currency,
		otherCurrencies: costs.otherCurrencies.map((o) => ({
			amountCents: o.amountCents,
			currency: o.currency,
		})),
		raisedCents: costs.raisedCents,
		targetCents: costs.goalCents,
	};
}

export async function plusStatus(userId: Id) {
	const profile = await getProfileByUserId(userId);
	const until = profile.plusUntil ?? null;
	const [hadPlus, trial, loyalty, card] = await Promise.all([
		hasHadPlus(profile),
		PromotionClaimModel.exists({
			promotionId: PROMOTION_FREE_TRIAL,
			userId,
		}),
		plusLoyalty(profile.userId, until),
		cardSubscription(userId),
	]);
	return {
		// The subscription itself: staff do not count (services/core/badges).
		active: isPlusActive(until),
		firstTimeOffer: !hadPlus,
		lifetime: isLifetime(until),
		/** Whole months with Titan+ (./plus-loyalty.ts). */
		loyalty,
		/** The last card renewal was refused; a second subscription is refused too. */
		paymentFailed: card === "payment-failed",
		plusUntil: until ? until.toISOString() : null,
		/** Pays by card every month: a second subscription is refused (./checkout.ts). */
		renewing: card === "renews",
		trialClaimed: Boolean(trial),
	};
}

/* ------------------------------- free trial ------------------------------- */

export type SteamGroupChecker = (steamId64: string) => Promise<boolean>;

/**
 * plus.php POST plus_trial: Steam group members get 7 days once.
 * (Fixes legacy re-claim bug: the claim row is always written, uniquely.)
 */
export async function claimFreeTrial(
	userId: Id,
	isGroupMember: SteamGroupChecker
): Promise<{ plusUntil: string }> {
	const profile = await getProfileByUserId(userId);
	if (
		await PromotionClaimModel.exists({
			promotionId: PROMOTION_FREE_TRIAL,
			userId,
		})
	) {
		throw new CommerceError(
			409,
			"ALREADY_CLAIMED",
			"You have already claimed this offer."
		);
	}
	// It would add no time and still use up the one trial of the account.
	if (isLifetime(profile.plusUntil)) {
		throw new CommerceError(
			409,
			"PLUS_LIFETIME",
			"You already have lifetime Titan+, so the free trial adds nothing."
		);
	}
	if (!(await isGroupMember(profile.steamId))) {
		throw new CommerceError(
			403,
			"NOT_IN_GROUP",
			"Join our Steam group to qualify for the free trial."
		);
	}
	try {
		return await withTransaction(async (session) => {
			await PromotionClaimModel.create(
				[
					{
						promotionId: PROMOTION_FREE_TRIAL,
						remarks: "Success",
						steamId: profile.steamId,
						userId,
					},
				],
				{ session }
			);
			const until = await extendPlus(userId, PLUS_TRIAL_MS, session);
			await notifyPlusRenewed(userId, until, session);
			return { plusUntil: until.toISOString() };
		});
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw wrapError(
				error,
				409,
				"ALREADY_CLAIMED",
				"You have already claimed this offer."
			);
		}
		throw error;
	}
}

/* ------------------------------ staff grant ------------------------------- */

export interface GrantPlusInput {
	/** Amount paid in cents (legacy S$). */
	amountCents: number;
	currency: string;
	/** The staff member granting it (stored on the donation, written to the staff log). */
	grantedBy: StaffActor;
	months: number;
	target: CommerceProfile;
}

/**
 * edit.php "New Titan Plus Subscriber": donation row, +months (first-time
 * subscribers get one bonus month), welcome notification, feed activity.
 */
export function grantPlus(input: GrantPlusInput) {
	return withTransaction(async (session) => {
		const firstTime = !(await hasHadPlus(input.target, session));
		const months = input.months + (firstTime ? 1 : 0);
		const until = await extendPlus(
			input.target.userId,
			months * PLUS_MONTH_MS,
			session
		);
		await DonationModel.create(
			[
				{
					amountCents: input.amountCents,
					currency: input.currency,
					grantedById: input.grantedBy.id,
					// The bonus month too: the loyalty crest counts these.
					months,
					steamId: input.target.steamId,
					type: "plus",
					userId: input.target.userId,
				},
			],
			{ session }
		);
		await notifyPlusRenewed(input.target.userId, until, session);
		await logStaffAction(
			input.grantedBy,
			`granted ${input.months} month(s) of Titan Plus${firstTime ? " (+1 bonus month)" : ""} to "${input.target.steamId}" (paid ${input.amountCents} ${input.currency} cents)`,
			{ session }
		);
		// Legacy post type 14 ("plus purchase") → activity feed and chat line.
		await ActivityModel.create(
			[
				{
					actorId: input.target.userId,
					payload: {
						amountCents: input.amountCents,
						currency: input.currency,
						// Announced in the game: the months paid for.
						months: input.months,
					},
					refType: "Donation",
					type: "plus.purchase",
				},
			],
			{ session }
		);
		return { bonusMonth: firstTime, plusUntil: until.toISOString() };
	});
}
