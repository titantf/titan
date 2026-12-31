// The places of the week (#1980): every Monday the best places of each MvM board
// with enough players get XP and a chest, by the ranked runs of the week that
// just ended (UTC). The job `mvm-records` pays them; `NovusRankReward` has what
// was paid, so a place is paid once. The numbers: MVM_RECORD_REWARDS.weekly.
import { missionWithMap } from "@hype/contracts/map-names";
import { mongoose, NovusRankRewardModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	ECONOMY_XP_BASE,
	MVM_RECORD_REWARDS,
	mvmRewardText,
	mvmWeeklyReward,
	placeText,
} from "@hype/game-contract";

import { Failures } from "../../../lib/failures";
import { notify } from "../../core/notifications";
import {
	missionId,
	missionNamed,
	type SavedAs,
} from "../../stats/mission-records";
import { addDays, weekPeriod, weekStartKey } from "../../titles/periods";
import { eligibleProfiles } from "../../titles/scores";
import { siteCtxIn } from "../core/site-ctx";
import type { ObjectId } from "../core/types";
import { boardNow, type Placed, placesOf, rankedBoards } from "./mvm-boards";
import { giveChest } from "./mvm-record-rewards";
import { shortMissions } from "./mvm-short-missions";

const { firstWeek, minPlayers, most } = MVM_RECORD_REWARDS.weekly;

interface Due extends Placed {
	board: string;
	mission: SavedAs;
	/** Players on the board this week. */
	players: number;
	week: string;
}

/**
 * The places of a week that pay, each player's best boards only. Missions that
 * are too short have none (#1993), and runs on dev servers take none.
 */
async function duePlaces(week: string): Promise<Due[]> {
	const out: Due[] = [];
	const short = await shortMissions();
	for (const [key, board] of await rankedBoards(weekPeriod(week))) {
		const placed = placesOf(board);
		if (placed.length < minPlayers || short.has(missionId(board))) {
			continue;
		}
		for (const row of placed) {
			if (mvmWeeklyReward(row.place)) {
				out.push({
					...row,
					board: key,
					mission: { map: board.map, popfile: board.popfile },
					players: placed.length,
					week,
				});
			}
		}
	}
	const boards = new Map<string, number>();
	return out
		.sort((a, b) => a.place - b.place || a.board.localeCompare(b.board))
		.filter(({ steamId }) => {
			const n = (boards.get(steamId) ?? 0) + 1;
			boards.set(steamId, n);
			return n <= most;
		});
}

/** Pays one place with its row and its notification. */
async function payPlace(due: Due, userId: ObjectId): Promise<boolean> {
	const reward = mvmWeeklyReward(due.place);
	const name = missionWithMap({
		map: due.mission.map,
		name: (await missionNamed(due.mission)).name,
	});
	const { board, place, players, run, steamId, week } = due;
	const _id = new mongoose.Types.ObjectId();
	return await withTransaction(async (session) => {
		const ctx = await siteCtxIn(
			{
				ledgerRef: { id: _id, type: "NovusRankReward" },
				type: "site.mvm.weekly",
				userId,
			},
			session
		);
		if (!(ctx && reward)) {
			return false;
		}
		const { rewards } = ctx;
		const { xp } = await rewards.grant(
			userId,
			[
				{
					baseMilliXp: Math.round(
						ECONOMY_XP_BASE.missionCompleted * 1000 * reward.xp
					),
					kind: "xp",
					reason: "mvmRecord",
				},
			],
			{ reason: "mvmRecord" }
		);
		const player = { dayPaid: false, rewards, steamId, userId };
		const got = await giveChest(player, reward.chest, name);
		const given = { ...(got ? { chest: reward.chest } : {}), xp };
		await NovusRankRewardModel.create(
			[
				{
					...given,
					_id,
					board,
					paidAt: new Date(),
					place,
					players,
					sessionId: run.sessionId,
					steamId,
					week,
				},
			],
			{ session }
		);
		await notify(
			{
				category: "items",
				href: `/missions/run/${String(run.sessionId)}`,
				message: `${placeText(place)} of ${players} players last week: ${mvmRewardText(given)}`,
				recipientId: userId,
				title: `Your place on ${name}`,
				type: "mvm.weekly",
			},
			session
		);
		return true;
	});
}

/**
 * Pays the places of the last whole week that were not paid yet. One that fails
 * is passed over and fails the job after the others, so staff hear of it before
 * the week is over; the next run tries it again (#6137).
 */
export async function payWeeklyRanks(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ weeklyRanks: number }> {
	const week = addDays(weekStartKey(now), -7);
	if (week < firstWeek) {
		return { weeklyRanks: 0 };
	}
	const [places, paid] = await Promise.all([
		duePlaces(week),
		NovusRankRewardModel.find({ week }, { _id: 0, board: 1, steamId: 1 }).lean<
			{ board: string; steamId: string }[]
		>(),
	]);
	// A run that counts again later moves the places: nobody is paid twice for a
	// board, and nobody for more boards than `most`.
	const boards = new Map<string, Set<string>>();
	for (const { board, steamId } of paid) {
		boards.set(
			steamId,
			(boards.get(steamId) ?? new Set<string>()).add(boardNow(board))
		);
	}
	const due = places.filter(({ board, steamId }) => {
		const own = boards.get(steamId) ?? new Set<string>();
		if (own.has(board) || own.size >= most) {
			return false;
		}
		boards.set(steamId, own.add(board));
		return true;
	});
	const profiles = await eligibleProfiles(
		[...new Set(due.map(({ steamId }) => steamId))],
		"steamId",
		now
	);
	const failures = new Failures();
	let weeklyRanks = 0;
	for (const place of due) {
		const profile = profiles.get(place.steamId);
		if (!profile || signal?.aborted) {
			continue;
		}
		const { board, steamId } = place;
		// biome-ignore lint/performance/noAwaitInLoops: one payment at a time, off the request path
		const given = await failures.run(
			{ action: "mvm.weekly_rank_failed", board, steamId, week },
			() => payPlace(place, profile.userId)
		);
		weeklyRanks += given ? 1 : 0;
	}
	failures.throwIfAny("places of the week could not be paid");
	return { weeklyRanks };
}
