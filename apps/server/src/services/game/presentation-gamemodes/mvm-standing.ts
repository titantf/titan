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
	/** When it was finished: of two equal times the earlier one is ahead. */
	at: Date;
	/** The ones of the team it does not count for: they were AFK (#1985). */
	away?: string[];
	/** Without who never played: they do not make it another team (#3179). */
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
				at: { $min: "$completedAt" },
				away: {
					$addToSet: {
						$cond: [{ $eq: ["$afk", true] }, "$steamId", "$$REMOVE"],
					},
				},
				team: {
					$addToSet: {
						$cond: [
							{ $and: [{ $eq: ["$afk", true] }, { $eq: ["$afkSec", 0] }] },
							"$$REMOVE",
							"$steamId",
						],
					},
				},
				time: { $min: "$time" },
			},
		},
		{ $project: { _id: 0, at: 1, away: 1, team: 1, time: 1 } },
	]).session(session);

export type RecordKind = "pr" | "wr";

/** A best time and when it was made. */
interface Best {
	at: Date;
	time: number;
}

/** Board order: faster, then first. */
const ahead = (a: Best, b: Best): boolean =>
	a.time < b.time || (a.time === b.time && a.at < b.at);

/**
 * Whether a time is a new best: of everyone when it beats the best of other
 * players and the record was not the player's already, else of the player when it
 * is enough faster than their own. A first time is one of the player's too, but
 * not a new best (`first`). `behind`: another player had the player's own time
 * before them, so an equal time was not the record.
 */
export function recordOf(
	seconds: number,
	{ behind, others, own }: { behind?: boolean; others?: number; own?: number }
): RecordKind | "first" | null {
	if (
		others !== undefined &&
		seconds < others &&
		(own === undefined || own > others || (own === others && behind))
	) {
		return "wr";
	}
	if (own === undefined) {
		return "first";
	}
	return seconds <= own * (1 - MVM_RECORD_REWARDS.pr.minFaster) ? "pr" : null;
}

const first = (bests: readonly Best[]): Best | undefined =>
	bests.reduce<Best | undefined>(
		(best, next) => (best && !ahead(next, best) ? best : next),
		undefined
	);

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
	{ team, time }: Omit<BoardRun, "at">
): Standing {
	const bests = new Map<string, Best>();
	for (const run of board) {
		for (const steamId of run.team.filter((id) => !run.away?.includes(id))) {
			const best = bests.get(steamId);
			if (!best || ahead(run, best)) {
				bests.set(steamId, run);
			}
		}
	}
	const rivals = [...bests].filter(([steamId]) => !team.includes(steamId));
	const others = first(rivals.map(([, best]) => best));
	const ownTeam = teamKey(team);
	const teamsAhead = new Set(
		board
			.filter((run) => run.time <= time)
			.map((run) => teamKey(run.team))
			.filter((key) => key !== ownTeam)
	);
	const players = team.map((steamId) => {
		const own = bests.get(steamId);
		const record = recordOf(time, {
			behind: Boolean(others && own && ahead(others, own)),
			others: others?.time,
			own: own?.time,
		});
		const beaten = record === "wr" ? others : own;
		return [
			steamId,
			{
				passed: rivals
					.filter(([, best]) => time < best.time && (!own || ahead(best, own)))
					.map(([rival]) => rival),
				record,
				...(record && beaten ? { seconds: beaten.time - time } : {}),
			},
		] as const;
	});
	return { place: teamsAhead.size + 1, players: new Map(players) };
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
	const ofOthers = { ...ranked, steamId: { $nin: [...won.team] } };
	const best = await NovusWaveModel.findOne(
		ofOthers,
		{ _id: 0, time: 1 },
		{ session }
	)
		.sort({ time: 1 })
		.lean<{ time: number }>();
	const rows = await NovusWaveModel.aggregate<Best & { _id: string }>([
		{ $match: { ...ranked, steamId: { $in: [...won.team] } } },
		{ $sort: { time: 1, playedAt: 1 } },
		{
			$group: {
				_id: "$steamId",
				at: { $first: "$playedAt" },
				time: { $first: "$time" },
			},
		},
	]).session(session);
	const bests = new Map(rows.map((row) => [row._id, row]));
	// Who was first matters only when one of the team has the same best time.
	const tie =
		best && rows.some((row) => row.time === best.time)
			? await NovusWaveModel.findOne(
					{ ...ofOthers, time: best.time },
					{ _id: 0, playedAt: 1 },
					{ session }
				)
					.sort({ playedAt: 1 })
					.lean<{ playedAt: Date }>()
			: null;
	const out = new Map<string, RecordKind>();
	for (const steamId of won.team) {
		const own = bests.get(steamId);
		const record = recordOf(won.seconds, {
			behind: Boolean(tie && own && tie.playedAt < own.at),
			others: best?.time,
			own: own?.time,
		});
		if (record === "pr" || record === "wr") {
			out.set(steamId, record);
		}
	}
	return out;
}
