// Reward kernel (ARCHITECTURE.md §10.5). Every grant of every domain goes
// through `ctx.rewards.grant(...)`, inside the event transaction: wallet lines
// carry `ref: GameEvent`, hot values and notices are emitted, and the flow is
// counted against the server's budgets. No domain writes `Profile.score`,
// balances or inventory directly.
import {
	GamePlayerStateModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import { applyDeltas, type Currency } from "@hype/db/lib/wallet";
import { progressInLevel } from "@hype/game-contract";
import { ENV } from "../../../env.server";
import { levelProgress } from "../../core/level";
import { recordXpDay } from "../../core/xp-day";
import { recordXpEntry, type XpLedgerLine } from "../../core/xp-ledger";
import { itemRefs } from "../../inventory/found";
import { grantItems } from "../../inventory/items";
import { addSeasonXp } from "../../progression/seasons/xp";
import { GameRejection } from "./errors";
import {
	addGameFound,
	type FoundVia,
	foundMethodForReason,
	type GameFound,
	recordGameFound,
} from "./found";
import { gameItemCause } from "./item-cause";
import type { EventCtx } from "./registry";
import type { ObjectId } from "./types";

export type Reward =
	| { kind: "credits"; cents: number }
	/** Honours `gameSettings.autoConvert` (0.30 credits per gem). */
	| { kind: "gems"; amount: number }
	| { kind: "luckycoins" | "tokens"; amount: number }
	/**
	 * `itemRef`: StoreItem `_id` (24 hex) or legacy item id (digits). `found`:
	 * how it reached the player (default: from the grant reason, ./found).
	 */
	| { kind: "item"; itemRef: string; qty: number; found?: FoundVia }
	/** Base milli-XP; boosts from the registered XP boost providers. */
	| { kind: "xp"; baseMilliXp: number; reason: string }
	| { kind: "battlepassXp"; amount: number }
	| { kind: "chest"; tier?: string };

export interface GrantSummary {
	/** Results of pluggable kinds (battlepassXp, chest), in order. */
	extra: { kind: string; result: unknown }[];
	items: { inventoryIds: string[]; itemId: string }[];
	levelUps: number[];
	wallet: Partial<Record<Currency, number>>;
	xp: number;
}

export interface GrantOpts {
	reason: string;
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

const MILLI = 1000;

/* -------------------------------- level curve ------------------------------ */

/** Level and 0..1 progress inside it (`services/core/level`). */
export const levelForScore = levelProgress;

/* ------------------------------- plug-in points ----------------------------- */

export interface XpBoostInput {
	baseMilliXp: number;
	ctx: EventCtx;
	reason: string;
	userId: ObjectId;
}

/** Returns a multiplier (1 = none). Implemented by economy (raid, event, twilight, Friday, sponsor, Plus…). */
export type XpBoostProvider = (input: XpBoostInput) => Promise<number> | number;

const boostProviders: XpBoostProvider[] = [];

export function registerXpBoostProvider(fn: XpBoostProvider): void {
	boostProviders.push(fn);
}

export type LevelUpHook = (
	ctx: EventCtx,
	input: { from: number; steamId: string; to: number; userId: ObjectId }
) => Promise<void>;

const levelUpHooks: LevelUpHook[] = [];

/**
 * Suites of other domains assert base XP and exact balances: since every
 * domain is registered in one process, they suspend economy's boost providers
 * and level-up rewards (which depend on the wall clock and on RNG) while they
 * run. Refused outside NODE_ENV=test.
 */
let suspendLevelUp = false;
let suspendXpBoosts = false;
export function suspendRewardPluginsForTests(input: {
	levelUp?: boolean;
	xpBoosts?: boolean;
}): void {
	// Tests and the simulation (which sets NODE_ENV=test after `ENV` loaded).
	if (ENV.NODE_ENV === "production") {
		throw new Error("suspendRewardPluginsForTests: test-only");
	}
	suspendLevelUp = input.levelUp ?? suspendLevelUp;
	suspendXpBoosts = input.xpBoosts ?? suspendXpBoosts;
}

/** Level-up rewards (credits + chest) are economy's; they run inside the event transaction. */
export function registerLevelUpHook(fn: LevelUpHook): void {
	levelUpHooks.push(fn);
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

/* ---------------------------------- grants --------------------------------- */

const LEGACY_ID_RE = /^\d{1,10}$/;

function itemFilter(ref: string): Record<string, unknown> {
	if (isObjectIdString(ref)) {
		return { _id: ref };
	}
	if (LEGACY_ID_RE.test(ref)) {
		return { legacyId: Number(ref) };
	}
	throw new GameRejection("INVALID_ITEM", `Invalid itemRef ${ref}`);
}

async function resolveItem(ref: string, ctx: EventCtx) {
	const filter = itemFilter(ref);
	const item = await StoreItemModel.findOne(filter, null, {
		session: ctx.session,
	})
		.select("_id")
		.lean();
	if (!item) {
		throw new GameRejection("ITEM_NOT_FOUND", `Unknown item ${ref}`);
	}
	return item._id as ObjectId;
}

/**
 * The same whole XP also goes to the player's season XP (never to a wallet,
 * never through the level-up hooks); the `season` section's hot paths follow.
 */
async function grantSeasonXp(
	ctx: EventCtx,
	user: { country: string | null; steamId: string; userId: ObjectId },
	xp: number
) {
	const season = await addSeasonXp({
		country: user.country,
		now: ctx.receivedAt,
		session: ctx.session,
		steamId: user.steamId,
		userId: user.userId,
		xp,
	});
	if (!season) {
		return;
	}
	const p = progressInLevel(season.xp);
	ctx.hot(user.steamId, "season.xp", season.xp);
	ctx.hot(user.steamId, "season.level", p.level);
	ctx.hot(user.steamId, "season.xpIntoLevel", p.xpIntoLevel);
	ctx.hot(user.steamId, "season.xpForNextLevel", p.xpForNextLevel);
}

async function grantXp(
	ctx: EventCtx,
	user: { country: string | null; steamId: string; userId: ObjectId },
	reward: Extract<Reward, { kind: "xp" }>,
	summary: GrantSummary,
	line: XpLedgerLine
) {
	if (!(Number.isSafeInteger(reward.baseMilliXp) && reward.baseMilliXp >= 0)) {
		throw new GameRejection("INVALID_REWARD", "baseMilliXp must be >= 0");
	}
	let multiplier = 1;
	for (const provider of suspendXpBoosts ? [] : boostProviders) {
		// biome-ignore lint/performance/noAwaitInLoops: providers compose in order
		const m = await provider({
			baseMilliXp: reward.baseMilliXp,
			ctx,
			reason: reward.reason,
			userId: user.userId,
		});
		if (Number.isFinite(m) && m > 0) {
			multiplier *= m;
		}
	}
	const state = await GamePlayerStateModel.findOne(
		{ steamId: user.steamId },
		{ accrual: 1 },
		{ session: ctx.session }
	).lean<{ accrual?: Record<string, number> }>();
	const carry = state?.accrual?.xpMilli ?? 0;
	const total = Math.floor(reward.baseMilliXp * multiplier) + carry;
	const xp = Math.floor(total / MILLI);
	await GamePlayerStateModel.updateOne(
		{ steamId: user.steamId },
		{
			$set: { "accrual.xpMilli": total - xp * MILLI, userId: user.userId },
			$setOnInsert: { steamId: user.steamId },
		},
		{ session: ctx.session, upsert: true }
	);
	if (xp === 0) {
		return;
	}
	const after = await ProfileModel.findOneAndUpdate(
		{ userId: user.userId },
		{ $inc: { score: xp } },
		{ projection: { score: 1 }, returnDocument: "after", session: ctx.session }
	).lean<{ score: number }>();
	if (!after) {
		throw new GameRejection("PROFILE_NOT_FOUND", "No profile");
	}
	await recordXpEntry(user.userId, xp, after.score, line, ctx.session);
	// The profile activity graph: XP per UTC day, on the server's own clock.
	await recordXpDay(user.steamId, xp, ctx.session, ctx.receivedAt);
	summary.xp += xp;
	ctx.budget("xpOut", xp);
	await grantSeasonXp(ctx, user, xp);
	const from = levelForScore(after.score - xp).level;
	const now = levelForScore(after.score);
	ctx.hot(user.steamId, "profile.score", after.score);
	ctx.hot(user.steamId, "profile.level", now.level);
	ctx.hot(user.steamId, "profile.levelProgress", now.progress);
	if (now.level > from) {
		ctx.budget("levelUps", now.level - from);
		for (let level = from + 1; level <= now.level; level += 1) {
			summary.levelUps.push(level);
		}
		ctx.notice(user.steamId, "economy.levelUp", { from, level: now.level });
		for (const hook of suspendLevelUp ? [] : levelUpHooks) {
			// biome-ignore lint/performance/noAwaitInLoops: hooks run in order in the transaction
			await hook(ctx, {
				from,
				steamId: user.steamId,
				to: now.level,
				userId: user.userId,
			});
		}
	}
}

/** A reward kind implemented by a domain handler (battle-pass XP, chests). */
async function grantPluggable(
	ctx: EventCtx,
	reward: Extract<Reward, { kind: PluggableKind }>,
	user: { steamId: string; userId: ObjectId }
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
			reward,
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
		user: { country: string | null; steamId: string; userId: ObjectId };
	},
	reward: Extract<Reward, { kind: "item" }>
): Promise<void> {
	const { found, opts, summary, user } = into;
	if (!(Number.isSafeInteger(reward.qty) && reward.qty >= 1)) {
		throw new GameRejection("INVALID_REWARD", "Invalid item quantity");
	}
	const itemId = await resolveItem(reward.itemRef, ctx);
	const cause = await gameItemCause(ctx, opts.reason, opts.sourceItemId);
	const ids = await grantItems(user, itemId, reward.qty, ctx.session, {
		cause,
	});
	ctx.budget("itemsOut", reward.qty);
	summary.items.push({
		inventoryIds: ids.map(String),
		itemId: String(itemId),
	});
	addGameFound(
		found,
		reward.found ?? { method: foundMethodForReason(opts.reason) },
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
		{ country: 1, gameSettings: 1, steamId: 1 },
		{ session: ctx.session }
	).lean<{
		country?: string;
		gameSettings?: { autoConvert?: boolean };
		steamId: string;
	}>();
	if (!profile) {
		throw new GameRejection("PROFILE_NOT_FOUND", "No profile for reward");
	}
	const user = {
		country: profile.country ?? null,
		steamId: profile.steamId,
		userId,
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
	for (const reward of rewards) {
		switch (reward.kind) {
			case "credits":
				add("credits", reward.cents);
				break;
			case "gems":
				if (profile.gameSettings?.autoConvert) {
					add("credits", reward.amount * GEM_AUTOCONVERT_CENTS);
				} else {
					add("gems", reward.amount);
				}
				break;
			case "luckycoins":
			case "tokens":
				add(reward.kind, reward.amount);
				break;
			case "item":
				// biome-ignore lint/performance/noAwaitInLoops: grants are ordered
				await grantItemReward(ctx, { found, opts, summary, user }, reward);
				break;
			case "xp":
				await grantXp(ctx, user, reward, summary, ledgerLine(ctx, opts));
				break;
			case "battlepassXp":
			case "chest":
				summary.extra.push(await grantPluggable(ctx, reward, user));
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
		ctx.budget("tokensOut", nonZero.tokens ?? 0);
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
