// The rewards for the first time a player gets 2, 3, 4 and 5 stars on an MvM
// mission (#1980), each once per mission whatever the team size, and one for 5
// stars on every mission of a map. The run's end pays them; the hourly job
// `mvm-star-times` pays what is still owed: runs from before these rewards, runs
// rated later, and runs that count again. `NovusStarReward` has what was paid.
import { missionWithMap } from "@hype/contracts/map-names";
import { countsForMapChest } from "@hype/contracts/mission-times";
import {
	type mongoose,
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	MVM_RATING,
	MVM_RECORD_REWARDS,
	type MvmRunReward,
	mvmRewardLines,
} from "@hype/game-contract";

import { Failures } from "../../../lib/failures";
import { notify } from "../../core/notifications";
import { missionNow } from "../../servers/map-pools/renames";
import {
	mapKey,
	missionNamed,
	missionRecords,
	missionsOfMap,
	type SavedAs,
} from "../../stats/mission-records";
import { siteCtxIn } from "../core/site-ctx";
import type { ObjectId } from "../core/types";
import { giveChest, type PaidPlayer } from "./mvm-record-rewards";
import { shortMissions } from "./mvm-short-missions";
import { NOT_AFK } from "./mvm-times";

interface StarRun extends SavedAs {
	sessionId: ObjectId;
	stars: number | null;
}

const REWARDED = [2, 3, 4, 5] as const;
const MOST = 5;

/** A stored mission id as it is now: the mission can have a new name since. */
const idNow = (id: string) => missionNow(id).toLowerCase();

/**
 * The missions of a map with rewards that a player can still play: the ones on
 * our lists. Null when they are too few for the chest of the whole map.
 */
async function missionsToDo(map: string): Promise<string[] | null> {
	const missions = missionsOfMap(await missionRecords(), map)
		.filter(countsForMapChest)
		.map(({ id }) => id);
	return missions.length >= MVM_RECORD_REWARDS.map.minMissions
		? missions
		: null;
}

/** Pays the stars a player gets for the first time with this run. */
async function payPlayer(
	run: StarRun & { stars: number },
	player: PaidPlayer,
	mission: { id: string; name: string },
	session: mongoose.ClientSession
): Promise<MvmRunReward[]> {
	const { steamId } = player;
	const map = mapKey(run.map);
	const had = await NovusStarRewardModel.find(
		{ map, steamId },
		{ _id: 0, mission: 1, star: 1 },
		{ session }
	).lean<{ mission: string; star: number }[]>();
	const has = (id: string, star: number) =>
		had.some((one) => idNow(one.mission) === id && one.star === star);
	const row = { map, paidAt: new Date(), sessionId: run.sessionId, steamId };
	const given: MvmRunReward[] = [];
	for (const star of REWARDED) {
		const chest = MVM_RECORD_REWARDS.stars[star];
		if (
			star > run.stars ||
			has(mission.id, star) ||
			// biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
			!(await giveChest(player, chest, mission.name))
		) {
			continue;
		}
		await NovusStarRewardModel.create(
			[{ ...row, chest, mission: mission.id, star }],
			{ session }
		);
		had.push({ mission: mission.id, star });
		given.push({ chest, kind: "star", star });
	}
	if (run.stars < MOST || has("", MOST)) {
		return given;
	}
	const missions = await missionsToDo(run.map);
	const { chest } = MVM_RECORD_REWARDS.map;
	if (
		missions?.every((id) => has(id, MOST)) &&
		(await giveChest(player, chest, mission.name))
	) {
		await NovusStarRewardModel.create(
			[{ ...row, chest, mission: "", star: MOST }],
			{ session }
		);
		given.push({ chest, kind: "map" });
	}
	return given;
}

/** Pays the first stars of a ranked run; what each player got for them. */
export async function payStars(
	run: StarRun,
	players: readonly PaidPlayer[],
	session: mongoose.ClientSession
): Promise<Map<string, MvmRunReward[]>> {
	const out = new Map<string, MvmRunReward[]>();
	const { stars } = run;
	if (stars === null || stars < REWARDED[0] || players.length === 0) {
		return out;
	}
	const { id, name } = await missionNamed(run);
	const mission = { id, name: missionWithMap({ map: run.map, name }) };
	for (const player of players) {
		out.set(
			player.steamId,
			// biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
			await payPlayer({ ...run, stars }, player, mission, session)
		);
	}
	return out;
}

/* ------------------------------ what is owed ------------------------------ */

interface OwedRow extends SavedAs {
	_id: ObjectId;
	sessionId: ObjectId;
	stars: number;
	steamId: string;
}

/** A ranked run whose stars pay its player: they played enough of its waves. */
export const PAYS_STARS = {
	...NOT_AFK,
	// `bonusXp` is left out on dev servers.
	bonusXp: { $exists: true },
	sessionId: { $type: "objectId" },
	stars: { $gte: REWARDED[0] },
	unranked: "",
	$expr: {
		$gte: [
			{ $ifNull: ["$wavesPlayed", 0] },
			{
				$multiply: [
					{ $ifNull: ["$waves", Number.MAX_SAFE_INTEGER] },
					MVM_RATING.minWaveShare,
				],
			},
		],
	},
};

/** Each player's best ranked run of each mission: the most stars, the first of them. */
const bestStars = () =>
	NovusMissionCompletionModel.aggregate<OwedRow>([
		{ $match: PAYS_STARS },
		{ $sort: { stars: -1, completedAt: 1 } },
		{
			$group: {
				_id: { map: "$map", popfile: "$popfile", steamId: "$steamId" },
				run: { $first: "$$ROOT" },
			},
		},
		{ $replaceRoot: { newRoot: "$run" } },
		{
			$project: {
				map: 1,
				popfile: 1,
				sessionId: 1,
				stars: 1,
				steamId: 1,
			},
		},
	]);

/** Pays one run's owed stars to its player; what they got. */
async function payOwed(row: OwedRow): Promise<MvmRunReward[]> {
	return await withTransaction(async (session) => {
		const profile = await ProfileModel.findOne(
			{ steamId: row.steamId },
			{ userId: 1 },
			{ session }
		).lean<{ userId?: ObjectId }>();
		const ctx = profile?.userId
			? await siteCtxIn(
					{
						ledgerRef: { id: row._id, type: "NovusMissionCompletion" },
						type: "site.mvm.stars",
						userId: profile.userId,
					},
					session
				)
			: null;
		if (!(ctx && profile?.userId)) {
			return [];
		}
		const player: PaidPlayer = {
			dayPaid: false,
			rewards: ctx.rewards,
			steamId: row.steamId,
			userId: profile.userId,
		};
		const paid = await payStars(row, [player], session);
		const rewards = paid.get(row.steamId) ?? [];
		if (rewards.length > 0) {
			await NovusMissionCompletionModel.updateOne(
				{ _id: row._id },
				{ $push: { rewards: { $each: rewards } } },
				{ session }
			);
			const { name } = await missionNamed(row);
			await notify(
				{
					category: "items",
					href: `/leaderboards/missions/run/${String(row.sessionId)}`,
					message: mvmRewardLines(rewards).join(". "),
					recipientId: profile.userId,
					title: `Stars on ${missionWithMap({ map: row.map, name })}`,
					type: "mvm.stars",
				},
				session
			);
		}
		return rewards;
	});
}

/**
 * Says of each run once if its player is owed the chest of the whole map: they
 * have 5 stars on every mission of it, and the last open one stopped counting
 * after their last run (#3770). `most` has the stars each player was paid for.
 */
async function mapChestsOwed(
	most: ReadonlyMap<string, number>
): Promise<(row: OwedRow) => Promise<boolean>> {
	const paid = await NovusStarRewardModel.find(
		{ mission: "", star: MOST },
		{ _id: 0, map: 1, steamId: 1 }
	).lean<{ map: string; steamId: string }[]>();
	const done = new Set(paid.map(({ map, steamId }) => `${steamId}:${map}`));
	const toDo = new Map<string, string[] | null>();
	return async ({ map, stars, steamId }) => {
		const name = mapKey(map);
		const key = `${steamId}:${name}`;
		if (stars < MOST || done.has(key)) {
			return false;
		}
		if (!toDo.has(name)) {
			toDo.set(name, await missionsToDo(map));
		}
		const owed =
			toDo
				.get(name)
				?.every((id) => (most.get(`${steamId}:${id}`) ?? 0) >= MOST) ?? false;
		if (owed) {
			done.add(key);
		}
		return owed;
	};
}

/**
 * Pays the stars nobody was rewarded for yet; none of a mission that is too short
 * (#1993). A run that fails is passed over, and the next hour tries it again (#4065).
 */
export async function payOwedStars(): Promise<{ starRewards: number }> {
	const rows = await bestStars();
	const paid = await NovusStarRewardModel.aggregate<{
		_id: { mission: string; steamId: string };
		star: number;
	}>([
		{ $match: { mission: { $ne: "" } } },
		{
			$group: {
				_id: { mission: "$mission", steamId: "$steamId" },
				star: { $max: "$star" },
			},
		},
	]);
	const most = new Map<string, number>();
	for (const { _id, star } of paid) {
		const key = `${_id.steamId}:${idNow(_id.mission)}`;
		most.set(key, Math.max(star, most.get(key) ?? 0));
	}
	const short = await shortMissions();
	const mapChestOwed = await mapChestsOwed(most);
	const failures = new Failures();
	let starRewards = 0;
	for (const row of rows) {
		// biome-ignore lint/performance/noAwaitInLoops: one run after the other, off the request path
		const { id } = await missionNamed(row);
		if (short.has(id)) {
			continue;
		}
		if (
			(most.get(`${row.steamId}:${id}`) ?? 0) < row.stars ||
			(await mapChestOwed(row))
		) {
			const { steamId } = row;
			const given = await failures.run(
				{ action: "mvm.stars_failed", run: String(row._id), steamId },
				() => payOwed(row)
			);
			starRewards += given?.length ?? 0;
		}
	}
	failures.throwIfAny("runs did not get the chests for their stars");
	return { starRewards };
}
