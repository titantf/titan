// Farm perks of the Idle server (`!farmshop`, #1754), sent by the plugin
// achievement_strange:
// - `farm.perks.buy` takes gems and adds minutes; the event id is the
//   idempotency key, so a purchase sent twice is paid once;
// - `farm.perks.set` keeps the perks switched on and the rate of fire;
// - the counter `farmtime` takes the seconds used off the time left, and pays
//   an AFK player who stood as a target in farm time, more of it on a server
//   at the highest boost level (#6311);
// - the counter `farmkill` adds up kills of our own target (#1950). It is only
//   a number, with a top 10: it pays nothing.
// All of it counts on idle servers only. Farm time is not an item and not
// money: nothing moves it to another player or pays it out.
import {
	SERVER_BOOST_DROPS_LEVEL,
	SERVER_BOOST_TARGET_TIMES,
} from "@hype/contracts/server-boosts-rules";
import { FarmPerkTimeModel, ProfileModel } from "@hype/db";
import { debit } from "@hype/db/lib/wallet";
import {
	FARM_ALL_PERKS,
	FARM_PERK_TIME_NOTICE,
	FARM_PERKS,
	FARM_POOLS,
	FARM_TARGET_TOP_SIZE,
	type FarmPerkState,
	type FarmPool,
	type FarmTargetTopResponse,
	farmPerksBuy,
	farmPerksSet,
} from "@hype/game-contract";

import { isPlusActive } from "../../core/badges";
import { actor, namesOf, type Player } from "../casino/common";
import { playPaysNothing } from "../core/idle-server";
import {
	type CounterEntryInput,
	type EventCtx,
	registerCounterPrefix,
	registerEvent,
} from "../core/registry";
import type { ObjectId } from "../core/types";
import { serverBoostState } from "../economy/boosts";
import { utcDay } from "../presentation-gamemodes/common";
import { farmPerkCost, type TargetTime, targetReward } from "./perks-rules";

/** Counter key part of time stood as a target. */
const TARGET = "target";
/** Counter key of kills of our own target. */
const TARGET_KILL = "farmkill:target";
const DEFAULT_RATE = 5;

interface PerkRow extends TargetTime {
	mask: number;
	rate: number;
	/** A plain object: the rows are read lean. */
	seconds: Partial<Record<FarmPool, number>>;
	setAt: Date | null;
	/** Kills of our own target. */
	targetKills: number;
}

const EMPTY: PerkRow = {
	earnDay: "",
	earnedSeconds: 0,
	mask: 0,
	rate: DEFAULT_RATE,
	seconds: {},
	setAt: null,
	targetKills: 0,
	targetSeconds: 0,
};

type Session = EventCtx["session"] | null;

const isPool = (id: string): id is FarmPool =>
	(FARM_POOLS as readonly string[]).includes(id);

/** The bits a purchase switches on: its perk, or all of them. */
const bitsOf = (pool: FarmPool): number =>
	pool === "all" ? FARM_ALL_PERKS : 2 ** FARM_PERKS.indexOf(pool);

async function wallet(userId: ObjectId, at: Date, session: Session) {
	const doc = await ProfileModel.findOne(
		{ userId },
		{ gems: 1, plusUntil: 1 },
		{ session }
	).lean<{ gems?: number; plusUntil?: Date | null }>();
	return { gems: doc?.gems ?? 0, plus: isPlusActive(doc?.plusUntil, at) };
}

async function stateOf(
	userId: ObjectId,
	row: PerkRow,
	at: Date,
	session: Session
): Promise<FarmPerkState> {
	const { gems, plus } = await wallet(userId, at, session);
	return {
		earnedToday: row.earnDay === utcDay(at) ? row.earnedSeconds : 0,
		gems: Math.floor(gems),
		mask: row.mask,
		plus,
		pools: FARM_POOLS.map((id) => ({ id, seconds: row.seconds[id] ?? 0 })),
		rate: row.rate,
		targetKills: row.targetKills,
		targetSeconds: row.targetSeconds,
	};
}

/** The player's farm perks, for the menu and the display in game. */
export async function readFarmPerks(userId: ObjectId): Promise<FarmPerkState> {
	const row = await FarmPerkTimeModel.findOne({ userId }).lean<PerkRow>();
	return stateOf(userId, { ...EMPTY, ...row }, new Date(), null);
}

/** Who killed our own target most often, for the top 10 of `!farmshop`. */
export async function readFarmTop(): Promise<FarmTargetTopResponse> {
	const rows = await FarmPerkTimeModel.find(
		{ targetKills: { $gt: 0 } },
		{ steamId: 1, targetKills: 1 }
	)
		.sort({ targetKills: -1, _id: 1 })
		.limit(FARM_TARGET_TOP_SIZE)
		.lean<{ steamId: string; targetKills: number }[]>();
	const names = await namesOf(rows.map(({ steamId }) => steamId));
	return {
		items: rows.map(({ steamId, targetKills }) => ({
			kills: targetKills,
			name: names.get(steamId) || "Unknown player",
		})),
	};
}

/** The player's row, created on first use and locked for this transaction. */
async function lockRow(ctx: EventCtx, player: Player): Promise<PerkRow> {
	const row = await FarmPerkTimeModel.findOneAndUpdate(
		{ userId: player.userId },
		{
			$inc: { v: 1 },
			$setOnInsert: { steamId: player.steamId, userId: player.userId },
		},
		{ returnDocument: "after", session: ctx.session, upsert: true }
	).lean<PerkRow>();
	return { ...EMPTY, ...row };
}

async function save(
	ctx: EventCtx,
	userId: ObjectId,
	fields: Partial<PerkRow>
): Promise<void> {
	const set: Record<string, unknown> = { ...fields };
	await FarmPerkTimeModel.updateOne(
		{ userId },
		{ $set: set },
		{ session: ctx.session }
	);
}

/** How many times the farm time a target earns here: the Idle perk of Level 3. */
async function targetTimes({ receivedAt, server }: EventCtx): Promise<number> {
	const { boostLevel = 0 } = await serverBoostState(server, receivedAt);
	return boostLevel >= SERVER_BOOST_DROPS_LEVEL ? SERVER_BOOST_TARGET_TIMES : 1;
}

async function onFarmTime(ctx: EventCtx, entries: CounterEntryInput[]) {
	const known = entries.filter(
		({ parts: [id = "", ...rest] }) =>
			rest.length === 0 && (id === TARGET || isPool(id))
	);
	if (!playPaysNothing(ctx.server) || known.length === 0) {
		return { ignored: entries.map(({ key }) => key) };
	}
	const player = actor(ctx);
	const row = await lockRow(ctx, player);
	const { plus } = await wallet(player.userId, ctx.receivedAt, ctx.session);
	const seconds = { ...row.seconds };
	let stood = 0;
	for (const { delta, parts } of known) {
		const [id = ""] = parts;
		if (id === TARGET) {
			stood += delta;
		} else if (isPool(id) && !plus) {
			seconds[id] = Math.max(0, (seconds[id] ?? 0) - delta);
		}
	}
	const { paid, ...earned } = targetReward(
		row,
		stood,
		utcDay(ctx.receivedAt),
		stood > 0 ? await targetTimes(ctx) : 1
	);
	seconds.all = (seconds.all ?? 0) + paid;
	const next = { ...row, ...earned, seconds };
	await save(ctx, player.userId, { ...earned, seconds });
	if (paid > 0) {
		ctx.notice(player.steamId, FARM_PERK_TIME_NOTICE, {
			seconds: paid,
			state: await stateOf(player.userId, next, ctx.receivedAt, ctx.session),
		});
	}
	const ignored = entries
		.filter((entry) => !known.includes(entry))
		.map(({ key }) => key);
	return { ignored };
}

async function onFarmKill(ctx: EventCtx, entries: CounterEntryInput[]) {
	const known = entries.filter(({ key }) => key === TARGET_KILL);
	if (!playPaysNothing(ctx.server) || known.length === 0) {
		return { ignored: entries.map(({ key }) => key) };
	}
	const player = actor(ctx);
	const row = await lockRow(ctx, player);
	const kills = known.reduce((sum, { delta }) => sum + delta, 0);
	await save(ctx, player.userId, { targetKills: row.targetKills + kills });
	const ignored = entries
		.filter((entry) => !known.includes(entry))
		.map(({ key }) => key);
	return { ignored };
}

/** Register the farm perk handlers (called once by the farm domain). */
export function registerFarmPerks(): void {
	registerEvent(farmPerksBuy, async (ctx, { minutes, perk }) => {
		const player = actor(ctx);
		if (!playPaysNothing(ctx.server)) {
			return ctx.reject(
				"NOT_IDLE_SERVER",
				"Farm perks work on the Idle server"
			);
		}
		const { plus } = await wallet(player.userId, ctx.receivedAt, ctx.session);
		if (plus) {
			return ctx.reject("PLUS_INCLUDED", "Titan+ includes every farm perk");
		}
		const row = await lockRow(ctx, player);
		const costGems = farmPerkCost(perk, minutes);
		const balance = await debit(player.userId, "gems", costGems, {
			meta: { eventId: ctx.eventId, minutes, perk },
			reason: "farm.perks",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
			session: ctx.session,
		});
		ctx.hot(player.steamId, "wallet.gems", balance);
		const change = {
			// biome-ignore lint/suspicious/noBitwiseOperators: a set of perks
			mask: row.mask | bitsOf(perk),
			seconds: {
				...row.seconds,
				[perk]: (row.seconds[perk] ?? 0) + minutes * 60,
			},
		};
		await save(ctx, player.userId, change);
		return {
			costGems,
			state: await stateOf(
				player.userId,
				{ ...row, ...change },
				ctx.receivedAt,
				ctx.session
			),
		};
	});

	registerEvent(farmPerksSet, async (ctx, { mask, rate }) => {
		const player = actor(ctx);
		const row = await lockRow(ctx, player);
		if (!row.setAt || row.setAt <= ctx.occurredAt) {
			await save(ctx, player.userId, { mask, rate, setAt: ctx.occurredAt });
		}
		return {};
	});

	registerCounterPrefix("farmkill", onFarmKill);
	registerCounterPrefix("farmtime", onFarmTime);
}
