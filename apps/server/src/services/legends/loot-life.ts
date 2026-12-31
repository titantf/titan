// Legend loot (#863) when a server kills a legend's robot (`legend.loot`,
// titan-legends): one roll of the legend's table for each present player
// with at least the floor of damage on that robot (legendLifeFloor: 5% of
// the robot's health, 150 minimum), the top hitters of the robot luckier.
// Granted through the reward kernel inside the event transaction (value
// budget, ledger "game:legends.loot", found-items inbox seen in game).
//
// No farming from respawns: one LegendLoot row per player and robot (unique
// boss + life + player), and at most LEGEND_LIFE_DROPS_PER_DAY robot drops per
// player, legend and UTC day (unique boss + player + `<day>#<n>`).
import { legendAwakeFrom } from "@hype/contracts/legends-hunt";
import {
	LEGEND_LIFE_DROPS_PER_DAY,
	legendLifeFloor,
} from "@hype/contracts/legends-loot";
import {
	LegendBossModel,
	LegendHuntModel,
	LegendLootModel,
	ProfileModel,
} from "@hype/db";
import { randomHex } from "@hype/db/lib/fair";
import type {
	LEGEND_LOOT_SKIPS,
	LegendLootPlayerGameSchema,
	legendLoot,
} from "@hype/game-contract";
import type { z } from "zod";

import { isObjectId } from "../game/challenges-contracts/caps";
import { presentOnServer } from "../game/core/presence";
import type { EventCtx } from "../game/core/registry";
import {
	GEM_AUTOCONVERT_CENTS,
	type GrantSummary,
	type Reward,
} from "../game/core/rewards";
import type { ObjectId } from "../game/core/types";
import { dropEggs } from "../game/economy/egg-drops";
import { utcDay } from "../game/presentation-gamemodes/common";
import { dropsText, LEGEND_LOOT_REASON } from "./loot-grant";
import {
	currencyName,
	dropView,
	type LootDrop,
	resolveDrop,
} from "./loot-items";
import {
	lootShares,
	nextCapKey,
	rollLife,
	type Share,
	seededRng,
} from "./loot-roll";
import { addWelcomeCredits } from "./loot-welcome";
import { legendTitle } from "./news";

type Payload = z.infer<typeof legendLoot.payload>;
type Skip = (typeof LEGEND_LOOT_SKIPS)[number];
type PlayerOut = z.infer<typeof LegendLootPlayerGameSchema>;

/** A robot killed just as the pool emptied still pays (the fold runs after commit). */
const BEATEN_GRACE_MS = 30 * 60_000;

interface LifeBoss {
	_id: ObjectId;
	beatenAt: Date | null;
	hunt: ObjectId;
	name: string;
	robotHealth: number;
	season: number;
	slot: number;
	wakesAt: Date;
}

/** The boss when its robot may drop loot at `at`, else null. */
async function lootableBoss(
	ctx: EventCtx,
	legendId: string
): Promise<LifeBoss | null> {
	if (!isObjectId(legendId)) {
		return null;
	}
	const at = ctx.occurredAt;
	const boss = await LegendBossModel.findById(
		legendId,
		{
			beatenAt: 1,
			hunt: 1,
			name: 1,
			robotHealth: 1,
			season: 1,
			slot: 1,
			wakesAt: 1,
		},
		{ session: ctx.session }
	).lean<LifeBoss>();
	if (
		!boss ||
		legendAwakeFrom(boss.wakesAt) > at ||
		(boss.beatenAt && boss.beatenAt.getTime() < at.getTime() - BEATEN_GRACE_MS)
	) {
		return null;
	}
	const hunt = await LegendHuntModel.findById(
		boss.hunt,
		{ endsAt: 1, launchAt: 1 },
		{ session: ctx.session }
	).lean<{ endsAt: Date; launchAt: Date }>();
	return hunt && hunt.launchAt <= at && hunt.endsAt > at ? boss : null;
}

/** The kernel reward of one resolved drop. */
function rewardOf(d: LootDrop): Reward {
	if (d.itemId) {
		return {
			found: { method: "drop" },
			itemRef: String(d.itemId),
			kind: "item",
			qty: 1,
		};
	}
	return d.kind === "gems"
		? { amount: d.amount ?? 0, kind: "gems" }
		: { cents: d.amount ?? 0, kind: "credits" };
}

/** Why `share` gets nothing from this robot, or its account and cap key. */
async function eligibility(
	ctx: EventCtx,
	bossId: ObjectId,
	life: string,
	day: string,
	steamId: string
): Promise<{ reason: Skip } | { capKey: string; userId: ObjectId }> {
	const { session } = ctx;
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ userId: 1 },
		{ session }
	).lean<{ userId?: ObjectId }>();
	if (!profile?.userId) {
		return { reason: "NO_PROFILE" };
	}
	if (
		await LegendLootModel.exists({ bossId, life, steamId }).session(session)
	) {
		return { reason: "GRANTED" };
	}
	const used = await LegendLootModel.countDocuments(
		{ bossId, day, moment: "robot", steamId },
		{ session }
	);
	const capKey = nextCapKey(day, used, LEGEND_LIFE_DROPS_PER_DAY);
	return capKey ? { capKey, userId: profile.userId } : { reason: "CAP" };
}

/** Write the granted copies back onto the drops; note gems the player auto-converts. */
function settleDrops(drops: LootDrop[], summary: GrantSummary): void {
	const copies = [...summary.items];
	for (const drop of drops) {
		if (drop.itemId) {
			const at = copies.findIndex((c) => c.itemId === String(drop.itemId));
			const [copy] = at >= 0 ? copies.splice(at, 1) : [];
			drop.inventoryId = copy?.inventoryIds[0] ?? null;
		} else if (
			drop.kind === "gems" &&
			summary.wallet.gems === undefined &&
			summary.wallet.credits !== undefined
		) {
			// The player's autoConvert setting turned the gems into credits.
			drop.kind = "credits";
			drop.amount = (drop.amount ?? 0) * GEM_AUTOCONVERT_CENTS;
			drop.name = currencyName("credits", drop.amount);
		}
	}
}

/** Roll, grant and record one player's robot drop. */
async function grantShare(
	ctx: EventCtx,
	boss: LifeBoss,
	share: Share,
	key: { capKey: string; day: string; life: string; userId: ObjectId }
): Promise<PlayerOut> {
	const { session } = ctx;
	const seed = randomHex(16);
	const rng = seededRng(seed);
	const drops: LootDrop[] = [];
	for (const rolled of rollLife(boss.slot, share.luck, rng)) {
		// biome-ignore lint/performance/noAwaitInLoops: the seeded picks must stay in order
		drops.push(await resolveDrop(rolled, rng, session));
	}
	await addWelcomeCredits(drops, key.userId, ctx.occurredAt, session);
	const summary = await ctx.rewards.grant(key.userId, drops.map(rewardOf), {
		reason: LEGEND_LOOT_REASON,
	});
	settleDrops(drops, summary);
	await LegendLootModel.create(
		[
			{
				bossId: boss._id,
				capKey: key.capKey,
				damage: share.damage,
				day: key.day,
				drops,
				life: key.life,
				luck: share.luck,
				moment: "robot",
				rank: share.rank,
				season: boss.season,
				seed,
				serverId: ctx.server._id,
				slot: boss.slot,
				steamId: share.steamId,
				userId: key.userId,
			},
		],
		{ session }
	);
	return {
		damage: share.damage,
		drops: drops.map(dropView),
		rank: share.rank,
		steamId: share.steamId,
		text: `You got ${dropsText(drops)} from ${legendTitle(boss)}.`,
	};
}

export async function applyLegendLoot(
	ctx: EventCtx,
	p: Payload
): Promise<{
	capPerDay: number;
	floor: number;
	players: PlayerOut[];
	skipped: { reason: Skip; steamId: string }[];
}> {
	const capPerDay = LEGEND_LIFE_DROPS_PER_DAY;
	const players: PlayerOut[] = [];
	const skipped: { reason: Skip; steamId: string }[] = [];
	const everyone = [...new Set(p.hitters.map((h) => h.steamId))];
	const boss = await lootableBoss(ctx, p.legendId);
	if (!boss) {
		const inactive = everyone.map((steamId) => ({
			reason: "INACTIVE" as const,
			steamId,
		}));
		return { capPerDay, floor: 0, players, skipped: inactive };
	}
	const floor = legendLifeFloor(boss.robotHealth);
	const shares = lootShares(p.hitters, floor);
	const paidIds = new Set(shares.map((s) => s.steamId));
	for (const steamId of everyone.filter((id) => !paidIds.has(id))) {
		skipped.push({ reason: "FLOOR", steamId });
	}
	const present = await presentOnServer(
		ctx.server._id,
		[...paidIds],
		ctx.occurredAt
	);
	const life = `${String(ctx.server._id)}:${p.life}`;
	const day = utcDay(ctx.receivedAt);
	for (const share of shares) {
		const { steamId } = share;
		const ok = present.has(steamId)
			? // biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
				await eligibility(ctx, boss._id, life, day, steamId)
			: ({ reason: "ABSENT" } as const);
		if ("reason" in ok) {
			skipped.push({ reason: ok.reason, steamId });
		} else {
			players.push(await grantShare(ctx, boss, share, { ...ok, day, life }));
		}
	}
	// Each paid player also has a chance of a pet egg (#2001).
	await dropEggs(
		ctx,
		"legendRobot",
		players.map(({ steamId }) => steamId)
	);
	ctx.audit({ legendId: p.legendId, life: p.life, paid: players.length });
	return { capPerDay, floor, players, skipped };
}
