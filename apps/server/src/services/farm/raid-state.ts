// Raids as players see them: today's on every row, the player's own part and
// the weekly guild leaderboard. Reads, and the reward a player collects.
import { type FarmCropId, farmWeeklyPay } from "@hype/contracts/farm-catalog";
import {
	defenceDay,
	defenceDayEndsAt,
} from "@hype/contracts/farm-defence-rules";
import type { GuildLandOwner } from "@hype/contracts/farm-guild-land";
import type {
	FarmRaids,
	RaidCollected,
	RaidGuildRow,
} from "@hype/contracts/farm-raid";
import { RAID, raidRowOf } from "@hype/contracts/farm-raid-rules";
import { DAY_MS, utcWeek } from "@hype/contracts/utc-day";
import { FarmRaidDefenderModel, FarmRaidModel, mongoose } from "@hype/db";
import { applyDeltas } from "@hype/db/lib/wallet";

import { FARM_ERRORS } from "./errors";
import { type FarmOptions, webTx } from "./farm";
import { guildOfPlayer, landOwners } from "./guild-land-state";
import { guildPlotOf } from "./guild-plots";
import {
	loadPlot,
	type ObjectId,
	type Session,
	savePlot,
	toObjectId,
} from "./plot";
import type { Raid, RaidDefender } from "./raids";
import { rollSeed } from "./rolls";
import { claimWeeklyCredits, paidThisWeek } from "./weekly-pay";

/** Guilds counted for a week's leaderboard: far more than there are plots. */
const WEEK_GUILDS_MAX = 100;
/** Most rewards collected at once. */
const REWARDS_MAX = 50;

interface WeekLean {
	_id: ObjectId;
	defenders: number;
	waves: number;
}

/** A week's guilds by waves held, most first. */
const guildsOfWeek = (week: string, most: number): Promise<WeekLean[]> =>
	FarmRaidDefenderModel.aggregate<WeekLean>([
		{ $match: { waves: { $gt: 0 }, week } },
		{
			$group: {
				_id: "$guildId",
				players: { $addToSet: "$userId" },
				waves: { $sum: "$waves" },
			},
		},
		{ $project: { defenders: { $size: "$players" }, waves: 1 } },
		{ $sort: { waves: -1, _id: 1 } },
		{ $limit: most },
	]);

/** Ranks the guilds that still exist. */
const ranked = (
	rows: readonly WeekLean[],
	owners: ReadonlyMap<string, GuildLandOwner>
): RaidGuildRow[] =>
	rows
		.flatMap(({ _id, defenders, waves }) => {
			const guild = owners.get(String(_id));
			return guild ? [{ defenders, guild, waves }] : [];
		})
		.map((row, i) => ({ ...row, rank: i + 1 }));

async function openRewards(
	userId: ObjectId,
	session?: Session
): Promise<RaidDefender[]> {
	return await FarmRaidDefenderModel.find(
		{ rewardAt: { $ne: null }, rewarded: false, userId },
		null,
		session ? { session } : {}
	)
		.sort({ rewardAt: 1, _id: 1 })
		.limit(REWARDS_MAX)
		.lean<RaidDefender[]>();
}

const centsLeft = (row: RaidDefender): number =>
	Math.max(0, RAID.rewardCents - row.paidCents);

const sumRewards = (rows: readonly RaidDefender[]) => ({
	cents: rows.reduce((sum, row) => sum + centsLeft(row), 0),
	seeds: rows.filter((row) => !row.seedsPaid).length * RAID.rewardSeeds,
});

/** The player's guild, its land and what they did in today's raid. */
async function playerPart(userId: ObjectId, day: number, now: Date) {
	const [mine, defended, rewards, paidCents] = await Promise.all([
		guildOfPlayer(userId),
		FarmRaidDefenderModel.findOne({ day, userId }).lean<RaidDefender>(),
		openRewards(userId),
		paidThisWeek(userId, now),
	]);
	const plot = mine ? await guildPlotOf(mine.guild._id, now) : null;
	const due = sumRewards(rewards);
	return {
		defended,
		guildId: mine ? String(mine.guild._id) : null,
		reward: { ...due, payCents: farmWeeklyPay(paidCents, due.cents) },
		row: plot ? raidRowOf(plot.number) : null,
	};
}

export async function farmRaids(
	viewerId: ObjectId | null,
	now: Date
): Promise<FarmRaids> {
	const day = defenceDay(now);
	const [raids, week, last, viewer] = await Promise.all([
		FarmRaidModel.find({ day }).sort({ row: 1 }).lean<Raid[]>(),
		guildsOfWeek(utcWeek(now), WEEK_GUILDS_MAX),
		// The best guild of last week may be gone since: a few to pick from.
		guildsOfWeek(utcWeek(new Date(now.getTime() - 7 * DAY_MS)), 5),
		viewerId ? playerPart(viewerId, day, now) : null,
	]);
	const owners = await landOwners([
		...raids.flatMap(({ guildIds }) => guildIds),
		...week.map((row) => row._id),
		...last.map((row) => row._id),
	]);
	const board = ranked(week, owners);
	const ownRow = viewer?.row ?? null;
	const rowRaid = raids.find(({ row }) => row === ownRow);
	// Land bought after the day began has its first raid tomorrow.
	const raid = rowRaid?.guildIds.some((id) => String(id) === viewer?.guildId)
		? rowRaid
		: undefined;
	const defended = viewer?.defended;
	return {
		day,
		endsAt: defenceDayEndsAt(now).toISOString(),
		me:
			ownRow === null || (rowRaid && !raid)
				? null
				: {
						canDefend: Boolean(
							raid && (!defended || defended.raidId.equals(raid._id))
						),
						row: ownRow,
						waves:
							raid && defended?.raidId.equals(raid._id) ? defended.waves : 0,
					},
		reward: viewer?.reward ?? { cents: 0, payCents: 0, seeds: 0 },
		rows: raids.map(({ goal, guildIds, heldAt, row, waves }) => ({
			goal,
			guilds: guildIds.flatMap((id) => owners.get(String(id)) ?? []),
			held: Boolean(heldAt),
			row,
			waves,
		})),
		week: {
			last: ranked(last, owners)[0] ?? null,
			mine: board.find((row) => row.guild.id === viewer?.guildId) ?? null,
			rows: board.slice(0, RAID.boardSize),
		},
	};
}

/** Splits what is paid now over the rewards, oldest first. */
async function markRewards(
	rows: readonly RaidDefender[],
	creditsCents: number,
	session: Session
): Promise<void> {
	let left = creditsCents;
	for (const row of rows) {
		const owed = centsLeft(row);
		const cents = Math.min(left, owed);
		left -= cents;
		if (cents === 0 && owed > 0 && row.seedsPaid) {
			// The week's limit is reached: this reward goes on waiting as it is.
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one session runs one operation at a time
		const marked = await FarmRaidDefenderModel.updateOne(
			{
				_id: row._id,
				paidCents: row.paidCents,
				rewarded: false,
				seedsPaid: row.seedsPaid,
			},
			{
				$inc: { paidCents: cents },
				$set: { rewarded: cents === owed, seedsPaid: true },
			},
			{ session }
		);
		if (marked.modifiedCount !== 1) {
			throw FARM_ERRORS.busy();
		}
	}
}

/**
 * Collects the rewards of raids the player helped to hold (`farm.raid`): the
 * seeds, and credits up to the week's limit. What the limit holds back goes
 * on waiting.
 */
export async function collectRaidRewards(
	userId: string,
	options: FarmOptions = {}
): Promise<RaidCollected> {
	const now = options.now ?? new Date();
	const id = toObjectId(userId);
	const paid = await webTx({ ...options, now }, async (ctx) => {
		const rows = await openRewards(id, ctx.session);
		const due = sumRewards(rows);
		const creditsCents =
			due.cents > 0
				? await claimWeeklyCredits(id, due.cents, now, ctx.session)
				: 0;
		if (creditsCents === null) {
			throw FARM_ERRORS.busy();
		}
		if (creditsCents === 0 && due.seeds === 0) {
			throw FARM_ERRORS.guildNothingToCollect();
		}
		await markRewards(rows, creditsCents, ctx.session);
		if (creditsCents > 0) {
			await applyDeltas(
				id,
				{ credits: creditsCents },
				{
					meta: { source: ctx.source },
					reason: "farm.raid",
					ref: { id: new mongoose.Types.ObjectId(), type: "FarmRaidReward" },
					session: ctx.session,
				}
			);
		}
		const seeds: FarmCropId[] = Array.from({ length: due.seeds }, () =>
			rollSeed(ctx.rng)
		);
		if (seeds.length > 0) {
			const farm = await loadPlot(id, ctx.session, now);
			const bag: Record<string, number> = {};
			for (const seed of seeds) {
				bag[`seeds.${seed}`] = (bag[`seeds.${seed}`] ?? 0) + 1;
			}
			await savePlot(farm, { $inc: bag }, ctx.session);
		}
		return { creditsCents, seeds };
	});
	return { ...paid, state: await farmRaids(id, now) };
}
