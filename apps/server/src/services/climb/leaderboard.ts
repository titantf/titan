// The Climb leaderboard: the best floor of each player on today's daily tower
// and of all time, with the class of that run. Rows carry the same public
// player card as every other board (stats/player-ref) and nothing more.
import type {
	ClimbBoard,
	ClimbBoardRow,
	ClimbClass,
	ClimbLeaderboard,
} from "@hype/contracts/climb";
import { CLIMB_BOARD_SIZE } from "@hype/contracts/climb";
import { dailyNumber } from "@hype/contracts/climb-engine";
import { ClimbBestModel, mongoose } from "@hype/db";

import { playerRef, profilesByUserIds } from "../stats/player-ref";
import { ALL_TIME } from "./runs";

interface BestLean {
	_id: mongoose.Types.ObjectId;
	cls: ClimbClass;
	floor: number;
	reachedAt: Date;
	userId: mongoose.Types.ObjectId;
}

const BEST_FIELDS = { cls: 1, floor: 1, reachedAt: 1, userId: 1 } as const;

/** Rows ahead of `best` on its board: a higher floor, or the same one sooner. */
async function rankOf(day: number, best: BestLean): Promise<number> {
	const ahead = await ClimbBestModel.countDocuments({
		$or: [
			{ floor: { $gt: best.floor } },
			{ floor: best.floor, reachedAt: { $lt: best.reachedAt } },
			{ _id: { $lt: best._id }, floor: best.floor, reachedAt: best.reachedAt },
		],
		day,
	});
	return ahead + 1;
}

async function board(
	day: number,
	viewerId: string | null
): Promise<ClimbBoard> {
	const viewer = viewerId ? new mongoose.Types.ObjectId(viewerId) : null;
	const [top, mine] = await Promise.all([
		ClimbBestModel.find({ day })
			.sort({ floor: -1, reachedAt: 1, _id: 1 })
			.limit(CLIMB_BOARD_SIZE)
			.select(BEST_FIELDS)
			.lean<BestLean[]>(),
		viewer
			? ClimbBestModel.findOne({ day, userId: viewer })
					.select(BEST_FIELDS)
					.lean<BestLean>()
			: null,
	]);
	const ids = [...top, ...(mine ? [mine] : [])].map((b) =>
		b.userId.toHexString()
	);
	const profiles = new Map(
		(await profilesByUserIds([...new Set(ids)])).map((p) => [
			p.userId.toHexString(),
			p,
		])
	);
	const rowOf = (best: BestLean, rank: number): ClimbBoardRow | null => {
		const profile = profiles.get(best.userId.toHexString());
		return profile
			? { cls: best.cls, floor: best.floor, player: playerRef(profile), rank }
			: null;
	};
	const rows = top
		.map((best, i) => rowOf(best, i + 1))
		.filter((row): row is ClimbBoardRow => row !== null);
	let me: ClimbBoardRow | null = null;
	if (mine) {
		const at = top.findIndex((b) => b._id.equals(mine._id));
		me = rowOf(mine, at >= 0 ? at + 1 : await rankOf(day, mine));
	}
	return { me, rows };
}

export async function climbLeaderboard(
	viewerId: string | null,
	now: Date = new Date()
): Promise<ClimbLeaderboard> {
	const day = dailyNumber(now);
	const [today, allTime] = await Promise.all([
		board(day, viewerId),
		board(ALL_TIME, viewerId),
	]);
	return { allTime, day, today };
}
