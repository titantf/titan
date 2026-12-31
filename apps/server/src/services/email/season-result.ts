// The season result email (templates/recap.ts seasonResult): once a season is
// frozen (the season-rollover job writes the final standings and badges about
// ten minutes after the end), every player in the standings with recap mail on
// gets their rank, level, XP and badges.
//
// When: between 09:00 and 20:00 in the player's own time zone, on the first
// days after the freeze. One mail per player and season (idempotency key
// `season-result:<userId>:<season>`).
import { SeasonBadgeModel, SeasonModel, SeasonStandingModel } from "@hype/db";

import { Failures } from "../../lib/failures";
import { emailSendConfig } from "./config";
import { enqueueEmail } from "./outbox";
import {
	inSendHours,
	openRecapPlayers,
	type RecapPlayer,
} from "./recap-players";
import type { SeasonBlockData } from "./templates/recap";

/** Results older than this are no news: a season is only mailed this long. */
export const SEASON_RESULT_DAYS = 3;
const DAY_MS = 86_400_000;

interface FrozenSeason {
	name: string;
	number: number;
	players?: number;
}

interface StandingLean {
	level: number;
	rank: number;
	userId: { toString: () => string };
	xp: number;
}

export interface SeasonResultRunStats {
	due: number;
	queued: number;
	skipped: number;
}

export interface SeasonResultRunOptions {
	enqueue?: typeof enqueueEmail;
	now?: Date;
	signal?: AbortSignal;
}

const keyOf = (userId: string, season: number) =>
	`season-result:${userId}:${season}`;

/** The badge labels of these players in `season`, in the order they were given. */
async function badgesOf(
	season: number,
	userIds: readonly string[]
): Promise<Map<string, string[]>> {
	const rows = await SeasonBadgeModel.find({
		season,
		userId: { $in: userIds },
	})
		.select({ label: 1, userId: 1 })
		.sort({ _id: 1 })
		.lean<{ label: string; userId: { toString: () => string } }[]>();
	const badges = new Map<string, string[]>();
	for (const row of rows) {
		const id = String(row.userId);
		badges.set(id, [...(badges.get(id) ?? []), row.label]);
	}
	return badges;
}

/** The mail's data for every due player in the standings of `season`. */
async function resultsOf(
	season: FrozenSeason,
	players: readonly RecapPlayer[]
): Promise<{ data: SeasonBlockData; userId: string }[]> {
	const userIds = players.map((p) => p.userId);
	const [standings, badges] = await Promise.all([
		SeasonStandingModel.find({
			season: season.number,
			userId: { $in: userIds },
		})
			.select({ level: 1, rank: 1, userId: 1, xp: 1 })
			.lean<StandingLean[]>(),
		badgesOf(season.number, userIds),
	]);
	return standings.map((s) => ({
		data: {
			badges: (badges.get(String(s.userId)) ?? []).slice(0, 10),
			level: s.level,
			name: season.name,
			number: season.number,
			players: Math.max(season.players ?? 0, s.rank),
			rank: s.rank,
			xp: Math.floor(s.xp),
		},
		userId: String(s.userId),
	}));
}

/** Queue the season result emails that are due. */
export async function sendSeasonResultEmails(
	options: SeasonResultRunOptions = {}
): Promise<SeasonResultRunStats> {
	const now = options.now ?? new Date();
	const enqueue = options.enqueue ?? enqueueEmail;
	const stats: SeasonResultRunStats = { due: 0, queued: 0, skipped: 0 };
	if (!emailSendConfig()) {
		return stats;
	}
	// `frozenAt` is set last, once every standing and badge is written.
	const season = await SeasonModel.findOne({
		frozenAt: {
			$gte: new Date(now.getTime() - SEASON_RESULT_DAYS * DAY_MS),
			$lte: now,
		},
		status: "frozen",
	})
		.select({ name: 1, number: 1, players: 1 })
		.sort({ number: -1 })
		.lean<FrozenSeason>();
	if (!season) {
		return stats;
	}
	const players = (
		await openRecapPlayers((id) => keyOf(id, season.number), now)
	).filter((p) => inSendHours(now, p.timezone));
	if (players.length === 0) {
		return stats;
	}
	const failures = new Failures();
	for (const { data, userId } of await resultsOf(season, players)) {
		if (options.signal?.aborted) {
			break;
		}
		stats.due += 1;
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps the job light and lets the abort signal stop it between players
		const result = await failures.run(
			{ action: "email.season_result_failed", userId },
			() =>
				enqueue({
					data,
					idempotencyKey: keyOf(userId, season.number),
					kind: "season-result",
					userId,
				})
		);
		stats[result?.status === "queued" ? "queued" : "skipped"] += 1;
	}
	failures.throwIfAny("season results could not be queued");
	return stats;
}
