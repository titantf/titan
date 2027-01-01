// Reward kernel (ARCHITECTURE.md §10.5): every grant goes through
// `ctx.rewards.grant(...)` in the event transaction, with its wallet lines, hot
// values, notices and server budgets. No domain writes balances or items itself.
import { type ItemSource, sourceKindOf } from "@hype/contracts/item-source";
import { mongoose, ProfileModel } from "@hype/db";
import { applyDeltas, type Currency } from "@hype/db/lib/wallet";
import { ENV } from "../../../env.server";
import {
	type ColouredGemEarning,
	payColouredGems,
} from "../../coloured-gems/earn";
import { careerHotValues, raiseCareerXp } from "../../core/career-xp";
import { levelProgress } from "../../core/level";
import { recordXpDay } from "../../core/xp-day";
import type { XpLedgerLine } from "../../core/xp-ledger";
import { itemRefs } from "../../inventory/found";
import { causeSource } from "../../inventory/item-earned";
import { grantItems } from "../../inventory/items";
import { GameRejection } from "./errors";
import {
	addGameFound,
	type FoundVia,
	foundMethodForReason,
	type GameFound,
	recordGameFound,
} from "./found";
import { classifyGameReason, gameItemCause } from "./item-cause";
import { petCreditTenths, playCents, welcomeCreditPct } from "./play-credits";
import type { EventCtx } from "./registry";
import { resolveItem } from "./reward-items";
import type { ObjectId } from "./types";
import { runMilliXp, suspendXpBoostsForTests } from "./xp-boosts";
import { joinXp, type XpRun } from "./xp-runs";
import { exactXp, grantSeasonXp, settleXp, type XpUser } from "./xp-settle";

export { registerXpBoostProvider, type XpBoostInput } from "./xp-boosts";

export type Reward =
	| { kind: "credits"; cents: number }
	/** Honours `gameSettings.autoConvert` (0.30 credits per gem). */
	| { kind: "gems"; amount: number }
	/** Daily tokens are retired (#1000): no reward grants them. */
	| { kind: "luckycoins"; amount: number }
	/**
	 * `itemRef`: StoreItem `_id` (24 hex) or legacy item id (digits). `found`:
	 * how it reached the player (default: from the grant reason, ./found).
	 * `earned`: what the player did for this one (default: the grant's).
	 */
	| {
			kind: "item";
			itemRef: string;
			qty: number;
			earned?: ItemSource;
			found?: FoundVia;
	  }
	/**
	 * Base milli-XP; boosts from the registered XP boost providers, then rebirth.
	 * `exact`: this much XP and no more, whatever boosts the player has (what a
	 * bought item promises, #1770; an EXP pack, #2050).
	 * `noLevelRewards`: the levels this XP reaches pay no credits and no chests.
	 * For the XP of an item that can be bought or gifted (#1938).
	 * `ownedItem`: XP of an owned item that is used up (an EXP pack). It does not
	 * count for the server's `xpOut` and `levelUps` limits, so it always means
	 * `noLevelRewards` too.
	 */
	| {
			kind: "xp";
			baseMilliXp: number;
			exact?: boolean;
			noLevelRewards?: boolean;
			ownedItem?: boolean;
			reason: string;
	  }
	| { kind: "battlepassXp"; amount: number }
	/** `earned` and `found` as for an item (default: a reward, ./found). */
	| {
			kind: "chest";
			tier?: string;
			earned?: ItemSource;
			found?: FoundVia;
	  };

export interface GrantSummary {
	/** Results of pluggable kinds (battlepassXp, chest), in order. */
	extra: { kind: string; result: unknown }[];
	items: { inventoryIds: string[]; itemId: string }[];
	levelUps: number[];
	wallet: Partial<Record<Currency, number>>;
	xp: number;
}

export interface GrantOpts {
	/** What the player did, with its name or level; `reason` alone says the kind. */
	earned?: ItemSource;
	/** Granted items: the hold of the copy they are made from (#483). */
	heldUntil?: Date;
	/** Granted items: from a repeat set crate, the shop does not buy them (#2038). */
	noResale?: boolean;
	reason: string;
	/** What it is for, if one event can pay for more than one (coloured gems). */
	ref?: ColouredGemEarning["ref"];
	/** The chest or fragment granted items came out of (item history, drops feed). */
	sourceItemId?: ObjectId | string;
}

export interface RewardKernel {
	grant: (
		userId: ObjectId | string,
		rewards: readonly Reward[],
		opts: GrantOpts
	) => Promise<GrantSummary>;
	levelForScore: (score: number) => { level: number; progress: number };
}

/** 0.30 credits per gem when `autoConvert` is on (legacy `titan/currency/gem.sp:129`). */
export const GEM_AUTOCONVERT_CENTS = 30;

/** Level and 0..1 progress inside it (`services/core/level`). */
export const levelForScore = levelProgress;

export interface LevelUpInput {
	from: number;
	rebirths?: number; // for the level-up rebirth perks (#756)
	steamId: string;
	to: number;
	userId: ObjectId;
}

export type LevelUpHook = (ctx: EventCtx, input: LevelUpInput) => Promise<void>;

const levelUpHooks: LevelUpHook[] = [];

/**
 * Suites of other domains assert base XP and exact balances: since every
 * domain is registered in one process, they suspend economy's boost providers
 * and level-up rewards (which depend on the wall clock and on RNG) while they
 * run. Refused outside NODE_ENV=test.
 */
let suspendLevelUp = false;
export function suspendRewardPluginsForTests(input: {
	levelUp?: boolean;
	xpBoosts?: boolean;
}): void {
	// Tests and the simulation (which sets NODE_ENV=test after `ENV` loaded).
	if (ENV.NODE_ENV === "production") {
		throw new Error("suspendRewardPluginsForTests: test-only");
	}
	suspendLevelUp = input.levelUp ?? suspendLevelUp;
	if (input.xpBoosts !== undefined) {
		suspendXpBoostsForTests(input.xpBoosts);
	}
}

/** Level-up rewards (credits + chest) are economy's; they run inside the event transaction. */
export function registerLevelUpHook(fn: LevelUpHook): void {
	levelUpHooks.push(fn);
}

/** Pays the levels an XP gain reached, inside the event transaction. */
export async function payLevelUps(
	ctx: EventCtx,
	input: LevelUpInput
): Promise<void> {
	for (const hook of suspendLevelUp ? [] : levelUpHooks) {
		// biome-ignore lint/performance/noAwaitInLoops: hooks run in order in the transaction
		await hook(ctx, input);
	}
}

type PluggableKind = "battlepassXp" | "chest";
export type RewardHandler = (
	ctx: EventCtx,
	input: { reward: Reward; steamId: string; userId: ObjectId }
) => Promise<unknown>;

const rewardHandlers = new Map<PluggableKind, RewardHandler>();

/** `battlepassXp` (quests-law) and `chest` (store) need domain catalogues: they plug in here. */
export function registerRewardHandler(
	kind: PluggableKind,
	fn: RewardHandler
): void {
	if (rewardHandlers.has(kind)) {
		throw new Error(`registerRewardHandler(${kind}): already registered`);
	}
	rewardHandlers.set(kind, fn);
}

/** Whether a pluggable kind has its domain handler (tests may load only a few domains). */
export function hasRewardHandler(kind: PluggableKind): boolean {
	return rewardHandlers.has(kind);
}

/* ---------------------------------- grants --------------------------------- */

interface GrantUser extends XpUser {
	petTenths: number;
	welcomePct: number;
}

/** Pays a run of XP rewards with one write each to the player's XP rows. */
async function grantXp(
	ctx: EventCtx,
	user: GrantUser,
	{ parts, rules: reward }: XpRun,
	summary: GrantSummary,
	line: XpLedgerLine
) {
	const milliXp = await runMilliXp(ctx, user.userId, parts);
	const settled = reward.exact
		? exactXp(milliXp)
		: await settleXp(ctx, user, milliXp);
	if (settled.seasonXp > 0) {
		await grantSeasonXp(ctx, user, settled.seasonXp);
	}
	if (settled.careerXp === 0) {
		return;
	}
	const career = await raiseCareerXp({
		carryMilli: settled.carryMilli,
		flat: reward.exact,
		line,
		milliXp,
		rebirths: user.rebirths,
		session: ctx.session,
		userId: user.userId,
	});
	if (!career) {
		throw new GameRejection("PROFILE_NOT_FOUND", "No profile");
	}
	const { from, level, xp } = career;
	// Profile graph and title races: XP per UTC day, on the server's own clock.
	await recordXpDay(user.steamId, xp, "game", ctx.session, ctx.receivedAt);
	summary.xp += xp;
	if (!reward.ownedItem) {
		ctx.budget("xpOut", xp);
	}
	for (const [path, value] of careerHotValues(career)) {
		ctx.hot(user.steamId, path, value);
	}
	if (level > from) {
		if (!reward.ownedItem) {
			ctx.budget("levelUps", level - from);
		}
		for (let up = from + 1; up <= level; up += 1) {
			summary.levelUps.push(up);
		}
		ctx.notice(user.steamId, "economy.levelUp", { from, level });
		if (!(reward.ownedItem || reward.noLevelRewards)) {
			await payLevelUps(ctx, {
				from,
				rebirths: user.rebirths,
				steamId: user.steamId,
				to: level,
				userId: user.userId,
			});
		}
	}
}

/** What a reward was earned with: its own source, the grant's, or the reason's kind. */
function earnedWith(
	reward: { earned?: ItemSource },
	opts: GrantOpts
): ItemSource | undefined {
	const known = reward.earned ?? opts.earned;
	if (known) {
		return known;
	}
	const kind = sourceKindOf(classifyGameReason(opts.reason).activity);
	return kind ? { kind } : undefined;
}

/** A reward kind implemented by a domain handler (battle-pass XP, chests). */
async function grantPluggable(
	ctx: EventCtx,
	reward: Extract<Reward, { kind: PluggableKind }>,
	user: { steamId: string; userId: ObjectId },
	opts: GrantOpts
): Promise<{ kind: PluggableKind; result: unknown }> {
	if (reward.kind === "battlepassXp") {
		ctx.budget("battlepassXpOut", reward.amount);
	}
	const handler = rewardHandlers.get(reward.kind);
	if (!handler) {
		throw new GameRejection(
			"REWARD_UNSUPPORTED",
			`No handler registered for ${reward.kind} rewards`
		);
	}
	return {
		kind: reward.kind,
		result: await handler(ctx, {
			reward:
				reward.kind === "chest"
					? { ...reward, earned: earnedWith(reward, opts) }
					: reward,
			steamId: user.steamId,
			userId: user.userId,
		}),
	};
}

/** One `item` reward: the copies, the event budget, the summary and the found notice. */
async function grantItemReward(
	ctx: EventCtx,
	into: {
		found: GameFound[];
		opts: GrantOpts;
		summary: GrantSummary;
		user: GrantUser;
	},
	reward: Extract<Reward, { kind: "item" }>
): Promise<void> {
	const { found, opts, summary, user } = into;
	if (!(Number.isSafeInteger(reward.qty) && reward.qty >= 1)) {
		throw new GameRejection("INVALID_REWARD", "Invalid item quantity");
	}
	const itemId = await resolveItem(reward.itemRef, ctx);
	const cause = await gameItemCause(ctx, opts.reason, {
		earned: reward.earned ?? opts.earned,
		found: reward.found,
		sourceItemId: opts.sourceItemId,
	});
	const ids = await grantItems(user, itemId, reward.qty, ctx.session, {
		cause,
		heldUntil: opts.heldUntil,
		noResale: opts.noResale,
	});
	ctx.budget("itemsOut", reward.qty);
	summary.items.push({
		inventoryIds: ids.map(String),
		itemId: String(itemId),
	});
	addGameFound(
		found,
		{
			...(reward.found ?? { method: foundMethodForReason(opts.reason) }),
			earned: causeSource(cause),
		},
		itemRefs(ids, itemId)
	);
	ctx.touch(user.steamId, "inventory");
}

/** Reason, ref and meta of a grant's ledger rows, wallet and XP alike. */
const ledgerLine = (ctx: EventCtx, opts: GrantOpts): XpLedgerLine => ({
	meta: { eventId: ctx.eventId, type: ctx.type },
	reason: `${ctx.origin === "site" ? "site" : "game"}:${opts.reason}`,
	ref: ctx.ledgerRef ?? { id: ctx.gameEventId, type: "GameEvent" },
});

/** Grant rewards to a user inside the event transaction. */
export async function grantRewards(
	ctx: EventCtx,
	userIdLike: ObjectId | string,
	rewards: readonly Reward[],
	opts: GrantOpts
): Promise<GrantSummary> {
	const userId = new mongoose.Types.ObjectId(String(userIdLike));
	const profile = await ProfileModel.findOne(
		{ userId },
		{ country: 1, gameSettings: 1, "rebirth.count": 1, steamId: 1 },
		{ session: ctx.session }
	).lean<{
		country?: string;
		gameSettings?: { autoConvert?: boolean };
		rebirth?: { count?: number };
		steamId: string;
	}>();
	if (!profile) {
		throw new GameRejection("PROFILE_NOT_FOUND", "No profile for reward");
	}
	const user = {
		country: profile.country ?? null,
		petTenths: await petCreditTenths(ctx, userId, opts.reason),
		rebirths: profile.rebirth?.count ?? 0,
		steamId: profile.steamId,
		userId,
		welcomePct: await welcomeCreditPct(ctx, userId, opts.reason),
	};
	const summary: GrantSummary = {
		extra: [],
		items: [],
		levelUps: [],
		wallet: {},
		xp: 0,
	};
	const deltas: Partial<Record<Currency, number>> = {};
	const add = (c: Currency, n: number) => {
		if (!(Number.isSafeInteger(n) && n >= 0)) {
			throw new GameRejection("INVALID_REWARD", `Invalid ${c} amount`);
		}
		deltas[c] = (deltas[c] ?? 0) + n;
	};
	const found: GameFound[] = [];
	for (const reward of joinXp(rewards)) {
		switch (reward.kind) {
			case "credits":
				add("credits", playCents(reward.cents, user, opts.reason));
				break;
			case "gems":
				if (profile.gameSettings?.autoConvert) {
					add("credits", reward.amount * GEM_AUTOCONVERT_CENTS);
				} else {
					add("gems", reward.amount);
				}
				break;
			case "luckycoins":
				add("luckycoins", reward.amount);
				break;
			case "item":
				// biome-ignore lint/performance/noAwaitInLoops: grants are ordered
				await grantItemReward(ctx, { found, opts, summary, user }, reward);
				break;
			case "xpRun":
				await grantXp(ctx, user, reward, summary, ledgerLine(ctx, opts));
				break;
			case "battlepassXp":
			case "chest":
				summary.extra.push(await grantPluggable(ctx, reward, user, opts));
				break;
			default:
				throw new GameRejection("INVALID_REWARD", "Unknown reward kind");
		}
	}
	const nonZero = Object.fromEntries(
		Object.entries(deltas).filter(([, v]) => v !== 0)
	) as Partial<Record<Currency, number>>;
	if (Object.keys(nonZero).length > 0) {
		ctx.budget("creditsOutCents", nonZero.credits ?? 0);
		ctx.budget("gemsOut", nonZero.gems ?? 0);
		ctx.budget("luckycoinsOut", nonZero.luckycoins ?? 0);
		const balances = await applyDeltas(userId, nonZero, {
			...ledgerLine(ctx, opts),
			session: ctx.session,
		});
		for (const c of Object.keys(nonZero) as Currency[]) {
			summary.wallet[c] = nonZero[c];
			ctx.hot(user.steamId, `wallet.${c}`, balances[c]);
		}
	}
	await recordGameFound(ctx, user, found);
	await payColouredGems(ctx, userId, opts);
	return summary;
}

/** The kernel bound to one event context (`ctx.rewards`). */
export function createRewardKernel(ctx: () => EventCtx): RewardKernel {
	return {
		grant: (userId, rewards, opts) =>
			grantRewards(ctx(), userId, rewards, opts),
		levelForScore,
	};
}
