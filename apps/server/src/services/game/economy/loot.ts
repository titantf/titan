// `economy.loot` (ARCHITECTURE.md §13, rows 116/117, I10): the plugin reports
// WHAT was picked up; the server rolls every amount with fair RNG, enforces
// hourly caps per kind and grants through the reward kernel. Legacy sources:
// `titan/loot/{gem,badge,drop,item,fragment,crumpkin}.sp`,
// `titan/loot/supply/{chest,faucet}.sp`, `OnEntityDestroyed` in `titan/event.sp`.
import { PINATA_BADGE_XP } from "@hype/contracts/pinata";
import { GameEventModel, GameSupplyRollModel, StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import {
	economyLoot,
	FAUCET_SPECIAL_TIER,
	FAUCET_TIERS,
	LIMITS,
	type LootKind,
	type LootPayload,
	type LootResult,
	type LootSource,
} from "@hype/game-contract";

import { addGuildXp } from "../../guilds/xp";
import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import type { ObjectId } from "../core/types";
import { rollTimerBlueprint } from "./blueprint-drops";
import { isWeekend, localTime } from "./clock";
import { CONTAINERS, containerLoot } from "./loot-containers";
import {
	emptyGranted,
	type Granted,
	gemPickup,
	giveItem,
	rollRandomItem,
	rollTimerCard,
	type TimerRoll,
} from "./loot-rolls";
import { luckyTimerRoll } from "./pet-luck";
import { claimPinataPiece } from "./pinata";
import {
	countWeeklyDrops,
	sureTimerRoll,
	weeklyDropIsDue,
} from "./weekly-drops";

export {
	rollRandomItem,
	rollTimerCard,
	rollTradingCard,
	TIMER_ODDS,
	timerRoll,
} from "./loot-rolls";

const HOUR_MS = 3_600_000;

/** Sources each kind may come from. */
const ALLOWED_SOURCES: Readonly<Record<LootKind, readonly LootSource[]>> = {
	cardboardBox: ["cardboardBox"],
	crumpkin: ["death", "supplyDrop", "supplyChest", "vault"],
	faucet: ["faucet"],
	fragment: ["supplyDrop", "supplyChest"],
	gems: ["death", "supplyDrop", "supplyChest", "vault", "drop", "pinata"],
	item: ["drop", "timer"],
	trashBag: ["trashBag"],
	xpBadge: [
		"death",
		"supplyDrop",
		"supplyChest",
		"faucet",
		"vault",
		"drop",
		"pinata",
	],
	xpVial: ["death", "drop", "supplyDrop"],
};

/**
 * Applied loot events per player and hour (this event included). Legacy rates:
 * timer items every 20 min, death drops need ≥ 6 players and 1/10–1/1000 rolls,
 * supply drops every 30–40 min (25–50 gems, 5–15 badges, 1–3 fragments).
 */
const HOURLY_CAP: Readonly<Record<string, number>> = {
	cardboardBox: CONTAINERS.cardboardBox.hourlyCap,
	crumpkin: 200,
	"fragment:supplyChest": 6,
	"fragment:supplyDrop": 8,
	gems: 150,
	"item:drop": 6,
	"item:timer": 4,
	trashBag: CONTAINERS.trashBag.hourlyCap,
	xpBadge: 200,
	xpVial: 6,
};

/**
 * Base XP of one floor XP badge (medal), both ends included (#931). Scaled to
 * the level curve (1 000 XP a level up to 25, then 20 000): about six kills
 * (30 XP each), a quarter of the smallest XP vial at most. The legacy 1–49 was
 * set for the old curve and went unnoticed.
 */
export const XP_BADGE_XP = { max: 250, min: 100 } as const;

/** Legacy `SpawnDrop` vial tiers (percent thresholds → XP, unboosted). */
const XP_VIAL_TIERS = [
	{ upTo: 45, xp: 1000 },
	{ upTo: 67, xp: 2500 },
	{ upTo: 83, xp: 5000 },
	{ upTo: 94, xp: 10_000 },
	{ upTo: 99, xp: 25_000 },
	{ upTo: 100, xp: 50_000 },
] as const;

/** Legacy fragment items and their XP (`Item_Create(..., 3473 | 3474, ...)`). */
export const FRAGMENTS = {
	supplyChest: { itemId: 3474, reason: "loot:supplyChest", xp: 20 },
	supplyDrop: { itemId: 3473, reason: "loot:fragment", xp: 5 },
} as const;

/**
 * Counts the hour before the pickup itself, as the rate windows do (#825), not
 * the hour before it arrived: after an outage the loot of a longer time comes in
 * at once. The bound on `receivedAt` only keeps the query on its index: an event
 * never arrives earlier than the clock slack before it happened.
 */
async function enforceHourlyCap(
	ctx: EventCtx,
	payload: LootPayload
): Promise<void> {
	const key =
		HOURLY_CAP[`${payload.kind}:${payload.source}`] === undefined
			? payload.kind
			: `${payload.kind}:${payload.source}`;
	const cap = HOURLY_CAP[key];
	if (cap === undefined) {
		return;
	}
	const from = ctx.occurredAt.getTime() - HOUR_MS;
	const filter: Record<string, unknown> = {
		occurredAt: { $gt: new Date(from), $lte: ctx.occurredAt },
		"payload.kind": payload.kind,
		receivedAt: { $gte: new Date(from - LIMITS.maxFutureSkewSeconds * 1000) },
		status: "applied",
		steamId: ctx.steamId,
		type: economyLoot.type,
	};
	if (key.includes(":")) {
		filter["payload.source"] = payload.source;
	} else {
		// The pieces of a Piñata are limited by the Piñata itself (#1770).
		filter["payload.source"] = { $ne: "pinata" };
	}
	// Includes this event: its GameEvent row is inserted first in the transaction.
	const count = await GameEventModel.countDocuments(filter, {
		session: ctx.session,
	});
	if (count > cap) {
		ctx.reject("LOOT_CAP", `At most ${cap} ${key} loot per hour`);
	}
}

/** The XP of one floor badge. Legacy `Hook_BadgeTouch` paid skin 0..48 + 1 XP; now XP_BADGE_XP (boosted). */
const badgeXp = (): Reward => ({
	baseMilliXp: randomInt(XP_BADGE_XP.min, XP_BADGE_XP.max + 1) * 1000,
	kind: "xp",
	reason: "loot:xpBadge",
});

/**
 * One piece of a Piñata (#1770). It is bought in the shop, so nothing is
 * rolled: one gem or a badge of fixed XP, and never more pieces than it holds.
 */
async function pinataPiece(
	ctx: EventCtx,
	kind: "gems" | "xpBadge",
	rewards: Reward[],
	granted: Granted
): Promise<void> {
	await claimPinataPiece(ctx, kind);
	if (kind === "gems") {
		granted.gems = 1;
		rewards.push({ amount: 1, kind: "gems" });
		return;
	}
	rewards.push({
		baseMilliXp: PINATA_BADGE_XP * 1000,
		exact: true,
		kind: "xp",
		noLevelRewards: true,
		reason: "loot:xpBadge",
	});
}

async function faucetLoot(
	ctx: EventCtx,
	payload: LootPayload,
	rewards: Reward[]
): Promise<void> {
	const steamId = ctx.steamId as string;
	const roll = await GameSupplyRollModel.findOne(
		{ _id: payload.rollId, kind: "faucet", serverId: ctx.server._id },
		null,
		{ session: ctx.session }
	).lean();
	if (!roll) {
		ctx.reject("UNKNOWN_ROLL", "Unknown faucet roll");
		return;
	}
	if (ctx.occurredAt.getTime() > roll.expiresAt.getTime()) {
		ctx.reject("ROLL_EXPIRED", "The faucet has vanished");
	}
	const looter = payload.role === "looter";
	const claimed = await GameSupplyRollModel.findOneAndUpdate(
		{
			_id: roll._id,
			claims: { $ne: steamId },
			...(looter ? { looterSteamId: null } : {}),
		},
		{
			$push: { claims: steamId },
			...(looter ? { $set: { looterSteamId: steamId } } : {}),
		},
		{ returnDocument: "after", session: ctx.session }
	).lean();
	if (!claimed) {
		ctx.reject(
			roll.claims.includes(steamId) ? "ALREADY_CLAIMED" : "LOOTER_TAKEN",
			"Faucet already claimed"
		);
	}
	const tier = FAUCET_TIERS[roll.tier] ?? FAUCET_TIERS[0];
	// Legacy: special faucets pay the looter 2× and team mates 1×; normal ones 1× to the whole team.
	const factor = looter && roll.tier >= FAUCET_SPECIAL_TIER ? 2 : 1;
	rewards.push({
		baseMilliXp: tier.xp * factor * 1000,
		kind: "xp",
		reason: "loot:faucet",
	});
}

/** Legacy `Timer_DropItems` (see TIMER_ODDS) and item drop boxes. */
/** What the play timer rolled: an item, a trading card or nothing. */
async function timerLoot(
	ctx: EventCtx,
	roll: TimerRoll,
	rewards: Reward[],
	granted: Granted
): Promise<string | undefined> {
	if (!roll) {
		return "NO_DROP";
	}
	const item =
		roll === "card" ? await rollTimerCard(ctx) : await rollRandomItem(ctx);
	return giveItem(item, rewards, granted);
}

async function itemLoot(
	ctx: EventCtx,
	payload: LootPayload,
	rewards: Reward[],
	granted: Granted
): Promise<string | undefined> {
	if (payload.source !== "timer") {
		return giveItem(await rollRandomItem(ctx), rewards, granted);
	}
	const weekend = isWeekend(localTime(ctx.occurredAt, ctx.server.region));
	const roll = await luckyTimerRoll(ctx, weekend);
	const skipped = await timerLoot(ctx, roll, rewards, granted);
	// On top of that, a roll of its own (#1895).
	const blueprint = await rollTimerBlueprint(ctx, weekend);
	if (blueprint) {
		ctx.audit({ blueprint: blueprint.name });
		return giveItem(blueprint, rewards, granted);
	}
	// Nothing at all: a player behind on their weekly drops gets one (#157).
	if (!(skipped && (await weeklyDropIsDue(ctx)))) {
		return skipped;
	}
	ctx.audit({ weeklyDrop: true });
	return await timerLoot(ctx, sureTimerRoll(weekend), rewards, granted);
}

/** Supply drop / supply chest fragments: a catalog item plus a little (boosted) XP. */
async function fragmentLoot(
	ctx: EventCtx,
	payload: LootPayload,
	rewards: Reward[],
	granted: Granted
): Promise<string | undefined> {
	const f = FRAGMENTS[payload.source as keyof typeof FRAGMENTS];
	rewards.push({ baseMilliXp: f.xp * 1000, kind: "xp", reason: f.reason });
	const item = await StoreItemModel.findOne(
		{ legacyId: f.itemId },
		{ name: 1, quality: 1 },
		{ session: ctx.session }
	).lean();
	if (!item) {
		return "NO_ITEM";
	}
	rewards.push({ itemRef: String(item._id), kind: "item", qty: 1 });
	granted.items.push({
		itemId: String(item._id),
		name: item.name,
		quality: item.quality ?? "Legendary",
	});
}

/** Roll the loot of one pickup into `rewards`; returns why nothing was granted, if so. */
async function collectLoot(
	ctx: EventCtx,
	payload: LootPayload,
	rewards: Reward[],
	granted: Granted
): Promise<string | undefined> {
	switch (payload.kind) {
		case "item":
			return await itemLoot(ctx, payload, rewards, granted);
		case "gems":
			await (payload.source === "pinata"
				? pinataPiece(ctx, payload.kind, rewards, granted)
				: gemPickup(ctx, rewards, granted));
			return;
		case "xpBadge":
			if (payload.source === "pinata") {
				await pinataPiece(ctx, payload.kind, rewards, granted);
			} else {
				rewards.push(badgeXp());
			}
			return;
		case "xpVial": {
			const r = randomInt(1, 101);
			const tier = XP_VIAL_TIERS.find((t) => r <= t.upTo) ?? XP_VIAL_TIERS[0];
			rewards.push({
				baseMilliXp: tier.xp * 1000,
				kind: "xp",
				reason: "loot:xpVial",
			});
			return;
		}
		case "fragment":
			return await fragmentLoot(ctx, payload, rewards, granted);
		case "faucet":
			await faucetLoot(ctx, payload, rewards);
			return;
		case "trashBag":
		case "cardboardBox":
			return await containerLoot(ctx, payload.kind, rewards, granted);
		default:
			// crumpkin: crit candy is applied in game; nothing to grant (audit only).
			return;
	}
}

export async function applyLoot(
	ctx: EventCtx,
	payload: LootPayload
): Promise<LootResult> {
	const userId = ctx.userId as ObjectId;
	if (
		!(ALLOWED_SOURCES[payload.kind] as readonly string[]).includes(
			payload.source
		)
	) {
		ctx.reject(
			"INVALID_SOURCE",
			`${payload.kind} loot cannot come from ${payload.source}`
		);
	}
	if (payload.kind !== "faucet" && payload.source !== "pinata") {
		await enforceHourlyCap(ctx, payload);
	}
	const granted = emptyGranted();
	const rewards: Reward[] = [];
	const skipped = await collectLoot(ctx, payload, rewards, granted);

	if (rewards.length > 0) {
		const summary = await ctx.rewards.grant(userId, rewards, {
			// A Piñata is bought with credits: its gems never leave the site (#524).
			reason:
				payload.source === "pinata" ? "loot:pinata" : `loot:${payload.kind}`,
		});
		granted.xp = summary.xp;
		granted.cents = summary.wallet.credits ?? 0;
		// autoConvert turns gems into credits inside the kernel.
		if (granted.gems > 0 && summary.wallet.gems === undefined) {
			granted.gems = 0;
		}
	}
	if (payload.kind === "fragment") {
		// Only out of a supply drop or a supply chest, and capped by the hour.
		await addGuildXp(
			{ at: ctx.occurredAt, id: ctx.gameEventId, source: "supply", userId },
			ctx.session
		);
	}
	if (payload.kind === "item") {
		await countWeeklyDrops(ctx, granted.items.length);
	}
	return { granted, kind: payload.kind, ...(skipped ? { skipped } : {}) };
}
