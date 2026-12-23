// Titan Plus: status, extension rules, free trial, top subscribers, monthly
// goal, staff grants, subscriber settings.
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
import { queueInGameBroadcast, rconSafe } from "../casino/common";
import { isPlusActive } from "../core/badges";
import { checkRolesOfUser } from "../discord-bot/role-nudge";
import { getServerCosts } from "../servers/costs";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { PROMOTION_FREE_TRIAL } from "./constants";
import { CommerceError, isDuplicateKey, wrapError } from "./errors";
import { plusLoyalty } from "./plus-loyalty";
import { sortBy } from "./sort";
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
	checkRolesOfUser(userId);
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
	checkRolesOfUser(userId);
	syncRoleTitlesSoon(userId, session);
	const previous = before.plusUntil.getTime();
	return previous - Math.max(now.getTime(), previous - ms);
}

/** When a subscription ends, on Titan's clock: "Sun, 1 Nov 2026, 00:00 UTC". */
const formatEnd = (date: Date): string =>
	isLifetime(date) ? "never (lifetime)" : formatUtcDateTime(date);

/** "Welcome to Titan Plus" notification (legacy text). */
export const notifyPlusRenewed = (
	userId: Id,
	until: Date,
	session?: ClientSession | null
) =>
	notify(
		{
			message: `Your Titan+ subscription has been renewed. Your subscription will now end on ${formatEnd(until)}.`,
			payload: { plusUntil: until.toISOString() },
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
			message: `${why} Your Titan+ now ends on ${formatEnd(until)}.`,
			payload: { plusUntil: until.toISOString() },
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

export async function topSubscribers(limit = 10) {
	const rows = await DonationModel.aggregate<{
		_id: ObjectId;
		total: number;
	}>([
		{ $group: { _id: "$userId", total: { $sum: "$amountCents" } } },
		{ $sort: sortBy(["total", -1], ["_id", 1]) },
		{ $limit: limit },
	]);
	const profiles = await ProfileModel.find(
		{ userId: { $in: rows.map((r) => r._id) } },
		"userId steamId name avatar nameColor"
	).lean<CommerceProfile[]>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return rows.map((r, i) => {
		const p = byUser.get(String(r._id));
		return {
			avatar: p?.avatar ?? "",
			name: p?.name ?? "Unknown",
			nameColor: p?.nameColor ?? "",
			rank: i + 1,
			steamId: p?.steamId ?? "",
			totalCents: r.total,
			userId: String(r._id),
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
	const [hadPlus, trial, loyalty] = await Promise.all([
		hasHadPlus(profile),
		PromotionClaimModel.exists({
			promotionId: PROMOTION_FREE_TRIAL,
			userId,
		}),
		plusLoyalty(profile.userId, until),
	]);
	return {
		// The subscription itself: staff do not count (services/core/badges).
		active: isPlusActive(until),
		firstTimeOffer: !hadPlus,
		lifetime: isLifetime(until),
		/** Whole months with Titan+ (./plus-loyalty.ts). */
		loyalty,
		plusUntil: until ? until.toISOString() : null,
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

/* ---------------------------- in-game broadcast ---------------------------- */

/** "S$12" / "$12" / "EUR 12" (legacy printed S$ + number_format of the amount). */
export function contributionAmount(amountCents: number, currency: string) {
	const amount = Math.round(amountCents / 100).toLocaleString("en-US");
	const cur = currency.toUpperCase();
	if (cur === "SGD") {
		return `S$${amount}`;
	}
	return cur === "USD" ? `$${amount}` : `${cur} ${amount}`;
}

/**
 * edit.php broadcast on every game server: "<name> has just paid S$N
 * for M months of Titan+!" (chat with colour tags + center text).
 * Runs inside the grant's transaction, so a rolled-back grant announces nothing.
 */
export async function broadcastPlusContribution(
	input: {
		amountCents: number;
		currency: string;
		months: number;
		name: string;
	},
	session?: ClientSession
): Promise<number> {
	const name = rconSafe(input.name).slice(0, 64) || "Someone";
	const amount = contributionAmount(input.amountCents, input.currency);
	const months = `${input.months.toLocaleString("en-US")} ${input.months === 1 ? "month" : "months"}`;
	return await queueInGameBroadcast(
		{
			center: `${name} has just paid ${amount} for ${months} of Titan+!`,
			chat: `{titanpink}${name} {titanwhite}has just paid {titangreen2}${amount}{titanwhite} for {titanblue}${months}{titanwhite} of Titan+!`,
		},
		session
	);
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
					months: input.months,
					steamId: input.target.steamId,
					type: "plus",
					userId: input.target.userId,
				},
			],
			{ session }
		);
		await notifyPlusRenewed(input.target.userId, until, session);
		await broadcastPlusContribution(
			{
				amountCents: input.amountCents,
				currency: input.currency,
				months,
				name: input.target.name ?? "",
			},
			session
		);
		await logStaffAction(
			input.grantedBy,
			`granted ${input.months} month(s) of Titan Plus${firstTime ? " (+1 bonus month)" : ""} to "${input.target.steamId}" (paid ${input.amountCents} ${input.currency} cents)`,
			{ session }
		);
		// Legacy post type 14 ("plus purchase") → activity feed.
		await ActivityModel.create(
			[
				{
					actorId: input.target.userId,
					payload: {
						amountCents: input.amountCents,
						currency: input.currency,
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
