// Who may withdraw metal (titantf/titan#1695): Steam linked, a level, time
// played on titan servers, an account age, no ban or trade ban here or on
// Steam, a trade reputation that is not below zero, gems that were bought or
// earned by playing (#524), no gems bought with TF2 items in the last days,
// and a daily limit that grows with the level and the reputation. Staff set the
// numbers (./withdrawal-settings). One place decides, for the Bank page and for
// the order itself.
import {
	BOT_GEMS_HOLD_DAYS,
	DAILY_REPUTATION_MAX,
	type WithdrawalRequirementState,
	withdrawalRequirementText,
} from "@hype/contracts/withdrawal-limits";
import type {
	WithdrawalRequirement,
	WithdrawalRequirementsResponse,
	WithdrawalSettings,
} from "@hype/contracts/withdrawal-requirements";
import {
	BanModel,
	ExchangeOrderModel,
	KeyPaymentModel,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	UserModel,
} from "@hype/db";
import { activeBanFilter, userMirrorBanned } from "@hype/db/lib/bans";
import { withdrawableGemsOf } from "@hype/db/lib/gem-parts";

import { joinDateOrNull } from "../core/join-date";
import { calculateLevel } from "../core/level";
import { tradeBannedAmong } from "../core/trade-bans";
import { tradeScoresOf } from "../market/trade-scores";
import { owedBy } from "../tradebot/owed";
import { gemsBoughtSince } from "./bought-gems";
import { SCRAP_PER_REFINED } from "./constants";
import { CommerceError } from "./errors";
import { assertNotErased } from "./not-erased";
import {
	isPlayerSteamId,
	STEAM_BAN_MAX_AGE_MS,
	type SteamBanState,
	steamBanState,
} from "./steam-bans";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";
import { getWithdrawalSettings } from "./withdrawal-settings";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const HOUR_S = 3600;
const BOT_GEMS_HOLD_MS = BOT_GEMS_HOLD_DAYS * DAY_MS;

export interface WithdrawalCheck {
	/** What the withdrawal costs. */
	gems: number;
	/** An order that exists already: itself never counts towards its limit. */
	order?: {
		/** Its gems that could be withdrawn when they were taken; null = not known. */
		gemsWithdrawable: number | null;
		id: string | ObjectId;
		placedAt: Date;
	};
	refined: number;
	userId: string | ObjectId;
}

interface PlayerFacts {
	banned: boolean;
	/** When they got gems for TF2 items, as far back as that stops a withdrawal. */
	boughtGemsAt: Date[];
	joinedAt: Date | null;
	/** Their open, failed and delivered withdrawals. */
	orders: { amount: number; date: Date | null; id: string }[];
	/** Gems of payments taken back that they had already spent. */
	owedGems: number;
	playSeconds: number;
	/** Trade reputation (../market/trade-scores.ts). */
	reputation: number;
	/** Gem payments that were taken back: when they came, and when they went. */
	reversed: { at: Date; from: Date }[];
	score: number;
	steamId: string;
	tradeBanned: boolean;
	/** Gems they can withdraw now. Read for new withdrawals only. */
	withdrawable: number;
}

type PlayerFactsOf = (userId: string | ObjectId) => PlayerFacts;

/** Reads run one after the other: a transaction's session takes one at a time. */
async function loadFacts(
	checks: WithdrawalCheck[],
	now: Date,
	session?: ClientSession
): Promise<PlayerFactsOf> {
	const opts = session ? { session } : {};
	const userIds = [...new Set(checks.map((c) => String(c.userId)))].map(
		(id) => new mongoose.Types.ObjectId(id)
	);
	const oldest = Math.min(
		...checks.map((c) => (c.order?.placedAt ?? now).getTime())
	);
	const profiles = await ProfileModel.find(
		{ userId: { $in: userIds } },
		"joinedAt score steamId userId",
		opts
	).lean<
		{
			joinedAt?: Date | null;
			score?: number;
			steamId?: string;
			userId: ObjectId;
		}[]
	>();
	const steamIds = profiles.flatMap((p) => (p.steamId ? [p.steamId] : []));
	const users = await UserModel.find(
		{ _id: { $in: userIds } },
		"banExpires banned createdAt",
		opts
	).lean<
		{
			_id: ObjectId;
			banExpires?: Date | null;
			banned?: boolean | null;
			createdAt?: Date | null;
		}[]
	>();
	const bans = await BanModel.find(
		activeBanFilter({ $in: steamIds }, now, "any"),
		"steamId",
		opts
	).lean<{ steamId: string }[]>();
	const playtimes = await ServerPlaytimeModel.find(
		{ steamId: { $in: steamIds } },
		"steamId total",
		opts
	).lean<{ steamId: string; total?: number }[]>();
	const orders = await ExchangeOrderModel.find(
		{
			date: { $gt: new Date(oldest - DAY_MS) },
			// A failed order keeps the player's gems and can still be delivered.
			status: { $in: ["delivered", "failed", "pending"] },
			type: "Withdraw Gems",
			userId: { $in: userIds },
		},
		"amount date userId",
		opts
	).lean<
		{ _id: ObjectId; amount: number; date?: Date | null; userId: ObjectId }[]
	>();
	const tradeBans = await tradeBannedAmong(
		userIds.map((userId) => ({ userId })),
		now,
		session
	);
	const reputations = await tradeScoresOf(userIds, session);
	// An order that exists has paid: its own gems count, not what is left.
	const paying = new Set(
		checks.flatMap((c) => (c.order ? [] : [String(c.userId)]))
	);
	const withdrawable = await withdrawableGemsOf([...paying], session);
	const owed = await owedBy(userIds, session);
	const bought = await gemsBoughtSince(
		userIds,
		new Date(now.getTime() - BOT_GEMS_HOLD_MS),
		session
	);
	const reversed = await KeyPaymentModel.find(
		{
			product: "gems",
			"refund.flaggedAt": { $gte: new Date(oldest) },
			userId: { $in: userIds },
		},
		"createdAt refund.flaggedAt userId",
		opts
	).lean<
		{ createdAt: Date; refund: { flaggedAt: Date }; userId: ObjectId }[]
	>();

	const profileBy = new Map(profiles.map((p) => [String(p.userId), p]));
	const userBy = new Map(users.map((u) => [String(u._id), u]));
	const banned = new Set(bans.map((b) => b.steamId));
	const secondsBy = new Map(playtimes.map((p) => [p.steamId, p.total ?? 0]));
	const tradeBanned = new Set(
		userIds.filter((_, i) => tradeBans[i]).map(String)
	);
	return (userId) => {
		const id = String(userId);
		const profile = profileBy.get(id);
		const user = userBy.get(id);
		const steamId = profile?.steamId ?? "";
		return {
			banned:
				banned.has(steamId) || (user ? userMirrorBanned(user, now) : false),
			boughtGemsAt: bought
				.filter((p) => String(p.userId) === id)
				.map((p) => p.createdAt),
			joinedAt:
				joinDateOrNull(profile?.joinedAt) ?? joinDateOrNull(user?.createdAt),
			orders: orders
				.filter((o) => String(o.userId) === id)
				.map((o) => ({
					amount: o.amount,
					date: o.date ?? null,
					id: String(o._id),
				})),
			owedGems: owed(id, "gems"),
			playSeconds: secondsBy.get(steamId) ?? 0,
			reputation: reputations.get(id) ?? 0,
			reversed: reversed
				.filter((p) => String(p.userId) === id)
				.map((p) => ({ at: p.refund.flaggedAt, from: p.createdAt })),
			score: profile?.score ?? 0,
			steamId,
			tradeBanned: tradeBanned.has(id),
			withdrawable: withdrawable.get(id) ?? 0,
		};
	};
}

/** Refined this player may withdraw in 24 hours at this level and reputation. */
const dailyLimitAt = (
	level: number,
	reputation: number,
	settings: WithdrawalSettings
): number =>
	Math.min(
		settings.dailyMax,
		settings.dailyRefined +
			settings.dailyPerLevel * Math.max(0, level - settings.minLevel) +
			Math.min(
				DAILY_REPUTATION_MAX,
				settings.dailyPerReputation * Math.max(0, reputation)
			)
	);

/**
 * Refined of the player's other withdrawals in the 24 hours before this one.
 * A new order counts everything up to now; an order that exists counts only
 * what was placed before it, so checking it again later gives the same sum.
 */
function usedBefore(
	{ orders }: PlayerFacts,
	{ order }: WithdrawalCheck,
	now: Date
): number {
	const until = order ? order.placedAt.getTime() : Number.POSITIVE_INFINITY;
	const from = (order?.placedAt ?? now).getTime() - DAY_MS;
	const self = order ? String(order.id) : null;
	let scrap = 0;
	for (const o of orders) {
		const at = o.date?.getTime() ?? 0;
		if (o.id !== self && at > from && at <= until) {
			scrap += o.amount;
		}
	}
	return scrap / SCRAP_PER_REFINED;
}

const metIf = (met: boolean): WithdrawalRequirementState =>
	met ? "met" : "missing";

/**
 * Gems from other players, chance games and unknown sources never leave the
 * site, and neither do gems of a payment that Steam took back, not even for
 * an order that was placed before: one that such gems may have paid has none,
 * also when nothing is owed, and staff decide. An order that does not say where
 * its gems came from is not checked.
 */
function gemsRequirement(
	{ owedGems, reversed, withdrawable }: PlayerFacts,
	{ gems, order }: WithdrawalCheck
): WithdrawalRequirement {
	const from = order ? order.gemsWithdrawable : withdrawable;
	const mixed = reversed.some(
		(p) => order && p.from <= order.placedAt && p.at >= order.placedAt
	);
	const kept = from === null ? null : Math.max(0, from - owedGems);
	const have = mixed ? 0 : kept;
	return {
		have,
		key: "gems",
		need: gems,
		state: have === null ? "unknown" : metIf(have >= gems),
	};
}

/**
 * Gems for TF2 items, and Steam can still take that trade back, whether the
 * bot or staff took the items: no withdrawal until the days are over, listed
 * only while it applies. An order that exists waits for what was bought before
 * it, never for a later trade, whose gems cannot have paid it.
 */
function newGemsRequirement(
	{ boughtGemsAt }: PlayerFacts,
	{ order }: WithdrawalCheck,
	now: Date
): WithdrawalRequirement[] {
	const until = order ? order.placedAt.getTime() : Number.POSITIVE_INFINITY;
	const last = Math.max(
		0,
		...boughtGemsAt.map((at) => at.getTime()).filter((at) => at <= until)
	);
	const left = last + BOT_GEMS_HOLD_MS - now.getTime();
	return left > 0
		? [
				{
					have: Math.ceil(left / HOUR_MS),
					key: "newGems",
					need: BOT_GEMS_HOLD_DAYS,
					state: "missing",
				},
			]
		: [];
}

/** Requirements that still mean something at 0; any other one is off then. */
const ZERO_COUNTS = new Set<WithdrawalRequirement["key"]>([
	"dailyLimit",
	"gems",
	"reputation",
]);

const STEAM_STATE: Record<SteamBanState, WithdrawalRequirementState> = {
	banned: "missing",
	clean: "met",
	unknown: "unknown",
};

function requirementsOf(
	facts: PlayerFacts,
	check: WithdrawalCheck,
	settings: WithdrawalSettings,
	steam: SteamBanState,
	now: Date
): WithdrawalRequirement[] {
	const level = calculateLevel(facts.score);
	const used = usedBefore(facts, check, now);
	const limit = dailyLimitAt(level, facts.reputation, settings);
	const days = facts.joinedAt
		? Math.floor((now.getTime() - facts.joinedAt.getTime()) / DAY_MS)
		: null;
	const linked = isPlayerSteamId(facts.steamId);
	const yesNo = (
		key: WithdrawalRequirement["key"],
		state: WithdrawalRequirementState
	): WithdrawalRequirement => ({ have: null, key, need: null, state });
	const all: WithdrawalRequirement[] = [
		yesNo("steam", metIf(linked)),
		{
			have: level,
			key: "level",
			need: settings.minLevel,
			state: metIf(level >= settings.minLevel),
		},
		{
			// Rounded down, so it never reads as enough before it is.
			have: Math.floor((facts.playSeconds / HOUR_S) * 10) / 10,
			key: "playtime",
			need: settings.minPlayHours,
			state: metIf(facts.playSeconds >= settings.minPlayHours * HOUR_S),
		},
		{
			// The import has no date for the oldest accounts: they are old enough.
			have: days,
			key: "accountAge",
			need: settings.minAccountDays,
			state: metIf(days === null || days >= settings.minAccountDays),
		},
		yesNo("titanBan", metIf(!facts.banned)),
		yesNo("tradeBan", metIf(!facts.tradeBanned)),
		yesNo("steamBan", STEAM_STATE[steam]),
		{
			have: facts.reputation,
			key: "reputation",
			need: settings.minReputation,
			state: metIf(facts.reputation >= settings.minReputation),
		},
		gemsRequirement(facts, check),
		...newGemsRequirement(facts, check, now),
		{
			have: used,
			key: "dailyLimit",
			need: limit,
			state: metIf(used + check.refined <= limit),
		},
	];
	// A minimum of 0 is switched off: there is nothing to show for it. Without
	// a linked account there is nobody to ask Steam about.
	return all.filter(
		(r) =>
			(r.need !== 0 || ZERO_COUNTS.has(r.key)) &&
			(linked || r.key !== "steamBan")
	);
}

/**
 * Every requirement of each withdrawal, in the order of `checks`. `steam`
 * holds the Steam ban state by SteamID64, read before any transaction; an
 * account that is not in it counts as unknown.
 */
export async function checkWithdrawals(
	checks: WithdrawalCheck[],
	steam: ReadonlyMap<string, SteamBanState>,
	now: Date,
	session?: ClientSession
): Promise<WithdrawalRequirement[][]> {
	if (checks.length === 0) {
		return [];
	}
	const settings = await getWithdrawalSettings(session);
	const factsOf = await loadFacts(checks, now, session);
	return checks.map((check) => {
		const facts = factsOf(check.userId);
		return requirementsOf(
			facts,
			check,
			settings,
			steam.get(facts.steamId) ?? "unknown",
			now
		);
	});
}

/** No list at all: nothing about the player could be checked. */
const UNCHECKED: WithdrawalRequirement[] = [
	{ have: null, key: "steam", need: null, state: "unknown" },
];

/** What is not met or not checked. No answer is never read as "all met". */
export const notMet = (
	list: WithdrawalRequirement[] | undefined
): WithdrawalRequirement[] =>
	list?.length ? list.filter((r) => r.state !== "met") : UNCHECKED;

/** What is missing, in words: "Level 25. You are level 3. …". */
const missingText = (missing: WithdrawalRequirement[]): string =>
	missing
		.map((r) => {
			const { detail, title } = withdrawalRequirementText(r);
			return `${title}. ${detail}`;
		})
		.join(" ");

/** Refuse a new withdrawal (403) unless the player meets every requirement. */
export async function assertMayWithdraw(
	check: WithdrawalCheck,
	steam: ReadonlyMap<string, SteamBanState>,
	session: ClientSession
): Promise<void> {
	await assertNotErased(check.userId, session);
	const [list] = await checkWithdrawals([check], steam, new Date(), session);
	const missing = notMet(list);
	if (missing.length > 0) {
		throw new CommerceError(
			403,
			"REQUIREMENTS_NOT_MET",
			`You cannot withdraw this yet. ${missingText(missing)}`,
			{ details: { requirements: missing } }
		);
	}
}

/** The Steam ban state of a new order's player, for `assertMayWithdraw`. */
export async function readSteamBans(
	userId: string | ObjectId
): Promise<Map<string, SteamBanState>> {
	const { steamId } = await getProfileByUserId(userId);
	return new Map([
		[steamId, await steamBanState(steamId, STEAM_BAN_MAX_AGE_MS)],
	]);
}

/** GET /exchange/requirements: may this player withdraw anything now? */
export async function withdrawalRequirements(
	userId: string | ObjectId
): Promise<WithdrawalRequirementsResponse> {
	const steam = await readSteamBans(userId);
	const [requirements = []] = await checkWithdrawals(
		// The least an item is worth: any gems will do here.
		[{ gems: 1, refined: 1 / SCRAP_PER_REFINED, userId }],
		steam,
		new Date()
	);
	return {
		allowed: requirements.length > 0 && notMet(requirements).length === 0,
		requirements,
	};
}
