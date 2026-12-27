// Where a finished MvM run stands on its board (#1980): its place, whether it is
// a new best time of a player (PR) or of everyone (WR), and who was passed. The
// boards are those of the site: one mission, team size, x1000 setting and
// upgrade list, ranked runs only. A tie is no record and passes nobody.
import {
	type mongoose,
	NovusMissionCompletionModel,
	NovusWaveModel,
} from "@hype/db";
import { MVM_RECORD_REWARDS } from "@hype/game-contract";

import type { ObjectId } from "../core/types";
import { NOT_AFK, sameGroup, type TimeField } from "./mvm-times";

/** A run on a board: its team at the finish and its seconds. */
export interface BoardRun {
	/** The ones of the team it does not count for: they were AFK (#1985). */
	away?: string[];
	team: string[];
	time: number;
}

/** The runs a run is compared with: the ones finished before it. */
export const boardBefore = (
	field: TimeField,
	{ at, sessionId }: { at: Date; sessionId: ObjectId },
	session: mongoose.ClientSession
): Promise<BoardRun[]> =>
	NovusMissionCompletionModel.aggregate<BoardRun>([
		{
			$match: {
				...sameGroup(field),
				completedAt: { $lte: at },
				sessionId: { $ne: sessionId },
				time: { $gt: 0 },
				unranked: "",
			},
		},
		{
			$group: {
				_id: "$sessionId",
				away: {
					$addToSet: {
						$cond: [{ $eq: ["$afk", true] }, "$steamId", "$$REMOVE"],
					},
				},
				team: { $addToSet: "$steamId" },
				time: { $min: "$time" },
			},
		},
		{ $project: { _id: 0, away: 1, team: 1, time: 1 } },
	]).session(session);

export type RecordKind = "pr" | "wr";

/**
 * Whether a time is a new best: of everyone when it beats the best of other
 * players and the record was not the player's already, else of the player when it
 * is enough faster than their own. A first time is one of the player's too, but
 * not a new best (`first`).
 */
export function recordOf(
	seconds: number,
	{ others, own }: { others?: number; own?: number }
): RecordKind | "first" | null {
	if (
		others !== undefined &&
		seconds < others &&
		(own === undefined || own > others)
	) {
		return "wr";
	}
	if (own === undefined) {
		return "first";
	}
	return seconds <= own * (1 - MVM_RECORD_REWARDS.pr.minFaster) ? "pr" : null;
}

const lowest = (times: readonly number[]): number | undefined =>
	times.length > 0 ? Math.min(...times) : undefined;

const teamKey = (team: readonly string[]) => [...team].sort().join();

export interface Standing {
	/** The place of the run: one per team, as on the site. */
	place: number;
	players: Map<
		string,
		{
			/** The players who were ahead of this one, or who a new one beats. */
			passed: string[];
			record: ReturnType<typeof recordOf>;
			/** How much faster than the time it beat. */
			seconds?: number;
		}
	>;
}

export function standingOf(
	board: readonly BoardRun[],
	{ team, time }: BoardRun
): Standing {
	const bests = new Map<string, number>();
	for (const run of board) {
		for (const steamId of run.team.filter((id) => !run.away?.includes(id))) {
			bests.set(steamId, Math.min(run.time, bests.get(steamId) ?? run.time));
		}
	}
	const rivals = [...bests].filter(([steamId]) => !team.includes(steamId));
	const others = lowest(rivals.map(([, best]) => best));
	const ownTeam = teamKey(team);
	const ahead = new Set(
		board
			.filter((run) => run.time <= time)
			.map((run) => teamKey(run.team))
			.filter((key) => key !== ownTeam)
	);
	const players = team.map((steamId) => {
		const own = bests.get(steamId);
		const record = recordOf(time, { others, own });
		const beaten = record === "wr" ? others : own;
		return [
			steamId,
			{
				passed: rivals
					.filter(
						([, best]) => time < best && (own === undefined || best < own)
					)
					.map(([rival]) => rival),
				record,
				...(record && beaten !== undefined ? { seconds: beaten - time } : {}),
			},
		] as const;
	});
	return { place: ahead.size + 1, players: new Map(players) };
}

/**
 * The players a won wave is a new best time of, theirs or everyone's. Like a run
 * (`boardBefore`), it is compared with the waves played before it: a server that
 * was offline sends its waves after faster ones that were played later.
 */
export async function waveRecords(
	field: TimeField,
	won: { at: Date; seconds: number; team: readonly string[]; wave: number },
	session: mongoose.ClientSession
): Promise<Map<string, RecordKind>> {
	const ranked = {
		...sameGroup(field),
		...NOT_AFK,
		playedAt: { $lte: won.at },
		success: true,
		unranked: "",
		wave: won.wave,
	};
	const best = await NovusWaveModel.findOne(
		{ ...ranked, steamId: { $nin: [...won.team] } },
		{ _id: 0, time: 1 },
		{ session }
	)
		.sort({ time: 1 })
		.lean<{ time: number }>();
	const own = await NovusWaveModel.aggregate<{ _id: string; time: number }>([
		{ $match: { ...ranked, steamId: { $in: [...won.team] } } },
		{ $group: { _id: "$steamId", time: { $min: "$time" } } },
	]).session(session);
	const times = new Map(own.map((row) => [row._id, row.time]));
	const out = new Map<string, RecordKind>();
	for (const steamId of won.team) {
		const record = recordOf(won.seconds, {
			others: best?.time,
			own: times.get(steamId),
		});
		if (record === "pr" || record === "wr") {
			out.set(steamId, record);
		}
	}
	return out;
}
