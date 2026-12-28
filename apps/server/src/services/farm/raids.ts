// Robot raids on guild land: opened for every row of plots at the start of a
// UTC day, fought as Farm defence runs (./defence-runs.ts) by the members of
// the guilds on the row, and settled once the day is over. The rules are in
// @hype/contracts/farm-raid-rules.
//
// Every run that counts writes the raid's row, so runs that finish at once
// follow each other: the one that reaches the goal marks the reward of
// everyone before it, and those after it find the goal reached.
import type { DefenceRaidResult } from "@hype/contracts/farm-defence";
import {
	defenceDay,
	defenceDayEndsAt,
} from "@hype/contracts/farm-defence-rules";
import { guildCrop } from "@hype/contracts/farm-guild-land-rules";
import {
	RAID,
	raidDamage,
	raidGoal,
	raidRowOf,
} from "@hype/contracts/farm-raid-rules";
import { DAY_MS, utcWeek } from "@hype/contracts/utc-day";
import {
	FarmGuildPlotModel,
	FarmRaidDefenderModel,
	FarmRaidModel,
	GuildModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import type { GuildLean } from "../guilds/dto";
import { notifyAll } from "../guilds/guards";
import type { FarmCtx } from "./context";
import { dayClosed, raidClosed, raidElsewhere } from "./defence-errors";
import { FARM_ERRORS } from "./errors";
import { guildOfPlayer } from "./guild-land-state";
import {
	GUILD_LAND_PAGE,
	type GuildPlot,
	guildPlotOf,
	isGuildCropRipe,
	saveGuildPlot,
	tellOfficers,
} from "./guild-plots";
import type { ObjectId, Session } from "./plot";

export interface Raid {
	_id: ObjectId;
	closesAt: Date;
	day: number;
	goal: number;
	guildIds: ObjectId[];
	heldAt?: Date | null;
	row: number;
	settledAt?: Date | null;
	waves: number;
	week: string;
}

export interface RaidDefender {
	_id: ObjectId;
	paidCents: number;
	raidId: ObjectId;
	seedsPaid: boolean;
	waves: number;
}

/** Raids settled in one run of the job. */
const JOB_BATCH = 20;

/**
 * Opens today's raid on every row where a guild owned land when the day
 * began. Land bought during the day has its first raid the day after.
 */
async function openRaids(now: Date): Promise<number> {
	const day = defenceDay(now);
	const endsAt = defenceDayEndsAt(now);
	const startsAt = new Date(endsAt.getTime() - DAY_MS);
	const [plots, open] = await Promise.all([
		FarmGuildPlotModel.find({
			boughtAt: { $lt: startsAt },
			paidUntil: { $gt: now },
		})
			.sort({ number: 1 })
			.lean<GuildPlot[]>(),
		FarmRaidModel.find({ day }, "row").lean<Pick<Raid, "row">[]>(),
	]);
	const known = new Set(open.map((raid) => raid.row));
	const guildsByRow = new Map<number, ObjectId[]>();
	for (const plot of plots) {
		const row = raidRowOf(plot.number);
		if (!known.has(row)) {
			guildsByRow.set(row, [...(guildsByRow.get(row) ?? []), plot.guildId]);
		}
	}
	if (guildsByRow.size === 0) {
		return 0;
	}
	// The unique day and row make a second server's insert a no-op.
	const { upsertedCount } = await FarmRaidModel.bulkWrite(
		Array.from(guildsByRow, ([row, guildIds]) => ({
			updateOne: {
				filter: { day, row },
				update: {
					$setOnInsert: {
						closesAt: new Date(endsAt.getTime() + RAID.graceMs),
						goal: raidGoal(guildIds.length),
						guildIds,
						waves: 0,
						week: utcWeek(startsAt),
					},
				},
				upsert: true,
			},
		}))
	);
	return upsertedCount;
}

/** The raid a player may defend at `now`, and for which guild. */
export async function raidToDefend(
	userId: ObjectId,
	day: number,
	now: Date
): Promise<{ guildId: ObjectId; raid: Raid }> {
	if (day !== defenceDay(now)) {
		throw dayClosed(day);
	}
	const mine = await guildOfPlayer(userId);
	if (!mine) {
		throw FARM_ERRORS.noGuild();
	}
	const plot = await guildPlotOf(mine.guild._id, now);
	if (!plot) {
		throw FARM_ERRORS.noGuildLand();
	}
	const [raid, defended] = await Promise.all([
		FarmRaidModel.findOne({ day, row: raidRowOf(plot.number) }).lean<Raid>(),
		FarmRaidDefenderModel.findOne({ day, userId }).lean<RaidDefender>(),
	]);
	// Land bought after the day began has its first raid tomorrow.
	if (!raid?.guildIds.some((id) => id.equals(mine.guild._id))) {
		throw raidClosed();
	}
	if (defended && !defended.raidId.equals(raid._id)) {
		throw raidElsewhere();
	}
	return { guildId: mine.guild._id, raid };
}

/** Marks the reward of everyone who defended the row, and tells the others. */
async function holdRow(
	ctx: FarmCtx,
	raid: Raid,
	lastDefender: ObjectId
): Promise<void> {
	await FarmRaidModel.updateOne(
		{ _id: raid._id },
		{ $set: { heldAt: ctx.now } },
		{ session: ctx.session }
	);
	const earned = { raidId: raid._id, waves: { $gte: RAID.minWaves } };
	await FarmRaidDefenderModel.updateMany(
		earned,
		{ $set: { rewardAt: ctx.now } },
		{ session: ctx.session }
	);
	const others = await FarmRaidDefenderModel.find(
		{ ...earned, userId: { $ne: lastDefender } },
		"guildId userId",
		{ session: ctx.session }
	).lean<{ guildId: ObjectId; userId: ObjectId }[]>();
	const guilds = await GuildModel.find(
		{ _id: { $in: others.map((defender) => defender.guildId) } },
		"tag",
		{ session: ctx.session }
	).lean<Pick<GuildLean, "_id" | "tag">[]>();
	const tags = new Map(guilds.map(({ _id, tag }) => [String(_id), tag]));
	await notifyAll(
		others.flatMap(({ guildId, userId }) => {
			const tag = tags.get(String(guildId));
			return tag
				? [
						{
							href: GUILD_LAND_PAGE,
							message: `The robots did not get through row ${raid.row}. Collect your reward on the Guild land page.`,
							recipientId: userId,
							tag,
							title: "Your row held the raid",
							type: "guild.raid_held",
						},
					]
				: [];
		}),
		ctx.session
	);
}

const outcome = (
	raid: Pick<Raid, "goal" | "heldAt" | "row" | "waves">,
	added: number
): DefenceRaidResult => ({
	added,
	goal: raid.goal,
	held: Boolean(raid.heldAt),
	row: raid.row,
	waves: raid.waves,
});

/**
 * Counts a finished run in its raid: only what it adds to the player's best
 * of the day. Null when the raid was over before the run came in.
 */
export async function countRaidRun(
	ctx: FarmCtx,
	run: { guildId: ObjectId; raidId: ObjectId; userId: ObjectId },
	waves: number
): Promise<DefenceRaidResult | null> {
	const { guildId, raidId, userId } = run;
	const { now, session } = ctx;
	const raid = await FarmRaidModel.findOne(
		{ _id: raidId, closesAt: { $gt: now }, settledAt: null },
		null,
		{ session }
	).lean<Raid>();
	if (!raid) {
		return null;
	}
	const { day, row, week } = raid;
	const mine = await FarmRaidDefenderModel.findOne({ day, userId }, null, {
		session,
	}).lean<RaidDefender>();
	if (mine && !mine.raidId.equals(raidId)) {
		return null;
	}
	const added = waves - (mine?.waves ?? 0);
	if (added <= 0) {
		return outcome(raid, 0);
	}
	const after = await FarmRaidModel.findOneAndUpdate(
		{ _id: raidId, settledAt: null },
		{ $inc: { waves: added } },
		{ returnDocument: "after", session }
	).lean<Raid>();
	if (!after) {
		throw FARM_ERRORS.busy();
	}
	await FarmRaidDefenderModel.updateOne(
		{ day, userId },
		{
			$set: {
				waves,
				...(after.heldAt && waves >= RAID.minWaves
					? { rewardAt: after.heldAt }
					: {}),
			},
			$setOnInsert: { guildId, raidId, row, week },
		},
		{ session, upsert: true }
	);
	if (!after.heldAt && after.waves >= after.goal) {
		await holdRow(ctx, after, userId);
		return outcome({ ...after, heldAt: now }, added);
	}
	return outcome(after, added);
}

/**
 * Damages the crop of one guild on a lost row and tells its officers. Land
 * the guild bought after the day began was not in the raid (`openRaids`).
 */
async function trample(
	guildId: ObjectId,
	raid: Raid,
	now: Date,
	session: Session
): Promise<void> {
	const plot = await guildPlotOf(guildId, now, session);
	const crop = plot?.crop;
	const dayEnd = raid.closesAt.getTime() - RAID.graceMs;
	if (
		!(plot && crop) ||
		isGuildCropRipe(crop) ||
		crop.plantedAt.getTime() >= dayEnd ||
		plot.boughtAt.getTime() >= dayEnd - DAY_MS
	) {
		return;
	}
	const lost = raidDamage(crop.water);
	if (lost === 0) {
		return;
	}
	await saveGuildPlot(plot, { $inc: { "crop.water": -lost } }, session);
	await tellOfficers(
		plot,
		{
			message: `Row ${raid.row} held ${raid.waves} of ${raid.goal} waves. The robots trampled ${RAID.damagePercent}% of your ${guildCrop(crop.cropId).name}. What each member poured still pays.`,
			title: "Robots got to your guild's crop",
			type: "guild.raid_lost",
		},
		session
	);
}

/** Closes one raid of a day that is over; a lost one damages the crops. */
async function settleRaid(id: ObjectId, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const raid = await FarmRaidModel.findOneAndUpdate(
			{ _id: id, settledAt: null },
			{ $set: { settledAt: now } },
			{ returnDocument: "after", session }
		).lean<Raid>();
		if (!raid) {
			return false;
		}
		if (!raid.heldAt) {
			for (const guildId of raid.guildIds) {
				// biome-ignore lint/performance/noAwaitInLoops: one session runs one operation at a time
				await trample(guildId, raid, now, session);
			}
		}
		return true;
	});
}

/**
 * The job: settle the raids of a day that is over, open today's. A raid that
 * fails stops neither; the call throws at the end, and the next run tries it.
 */
export async function runFarmRaids(
	now: Date
): Promise<{ opened: number; settled: number }> {
	const over = await FarmRaidModel.find(
		{ closesAt: { $lte: now }, settledAt: null },
		"_id"
	)
		.limit(JOB_BATCH)
		.lean<Pick<Raid, "_id">[]>();
	const failures = new Failures();
	let settled = 0;
	for (const { _id } of over) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction for each row, at most four a day
		const done = await failures.run(
			{ action: "farm.raid_settle_failed", raidId: String(_id) },
			() => settleRaid(_id, now)
		);
		settled += done ? 1 : 0;
	}
	const opened = await openRaids(now);
	failures.throwIfAny("farm raids could not be settled");
	return { opened, settled };
}
