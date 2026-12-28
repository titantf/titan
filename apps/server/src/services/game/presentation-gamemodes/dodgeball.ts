// Dodgeball (legacy titan/gamemode/dodgeball/*, §16 rows 101, 175–182, 233):
// server-side Elo of `dodgeball.kill`, personal-best speeds of
// `dodgeball.speed`, the `dodgeball` snapshot section, the `dodgeball`
// server section (world record) and the leaderboard / records reads.
//
// Ratings stay on `Profile.stats` (legacy columns already imported there):
// season 2 `srDodgeballS2` / `shDodgeballS2` / `speedDodgeballS2`, season 1
// `srDodgeball` / `speedDodgeball` (read-only history).
import { DODGEBALL_START_RATING } from "@hype/contracts/dodgeball-rating";
import { ProfileModel } from "@hype/db";
import {
	DODGEBALL_RULES,
	type DodgeballKillResult,
	type DodgeballLeaderboardResponse,
	type DodgeballRecordsResponse,
	type DodgeballSection,
	DodgeballSectionSchema,
	dodgeballElo,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { GameProfile } from "../core/types";
import { actor, playerBySteamId } from "./common";

const SR = "stats.srDodgeballS2";
const HIGH = "stats.shDodgeballS2";
const SPEED = "stats.speedDodgeballS2";

interface DodgeballStats {
	shDodgeballS2?: number;
	speedDodgeballS2?: number;
	srDodgeball?: number;
	srDodgeballS2?: number;
}

const int = (v: unknown): number =>
	typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;

async function statsOf(
	ctx: EventCtx,
	steamId: string
): Promise<{ high: number; speed: number; sr: number }> {
	const doc = await ProfileModel.findOne(
		{ steamId },
		{ [HIGH]: 1, [SPEED]: 1, [SR]: 1 },
		{ session: ctx.session }
	).lean<{ stats?: DodgeballStats }>();
	return {
		high: int(doc?.stats?.shDodgeballS2),
		speed: int(doc?.stats?.speedDodgeballS2),
		sr: int(doc?.stats?.srDodgeballS2),
	};
}

export async function applyDodgeballKill(
	ctx: EventCtx,
	p: { startingPlayers: number; victimSteamId: string }
): Promise<DodgeballKillResult> {
	const killer = actor(ctx);
	if (p.victimSteamId === killer.steamId) {
		ctx.reject("INVALID_TARGET", "A suicide does not change ratings");
	}
	if (p.startingPlayers < DODGEBALL_RULES.minStartingPlayers) {
		ctx.reject(
			"NOT_ENOUGH_PLAYERS",
			`Skill rating needs ${DODGEBALL_RULES.minStartingPlayers} players`
		);
	}
	const victim = await playerBySteamId(ctx, p.victimSteamId);
	// Sequential reads/writes in the event transaction: a concurrent kill that
	// touches the same profile hits a write conflict and is retried on fresh
	// ratings, so Elo never applies to a stale value.
	const k = await statsOf(ctx, killer.steamId);
	const v = await statsOf(ctx, victim.steamId);
	const elo = dodgeballElo(k.sr, v.sr);
	const seasonHigh = Math.max(k.high, elo.killer);
	await ProfileModel.updateOne(
		{ userId: killer.userId },
		{ $set: { [HIGH]: seasonHigh, [SR]: elo.killer } },
		{ session: ctx.session }
	);
	await ProfileModel.updateOne(
		{ userId: victim.userId },
		{ $set: { [SR]: elo.victim } },
		{ session: ctx.session }
	);
	ctx.touch(killer.steamId, "dodgeball");
	ctx.touch(victim.steamId, "dodgeball");
	return {
		diff: elo.diff,
		killer: { seasonHigh, sr: elo.killer },
		victim: { sr: elo.victim },
	};
}

export async function applyDodgeballSpeed(
	ctx: EventCtx,
	p: { mph: number }
): Promise<{
	personalBest: number;
	previousBest: number;
	worldRecord: boolean;
}> {
	const player = actor(ctx);
	const { speed } = await statsOf(ctx, player.steamId);
	if (p.mph <= speed) {
		return { personalBest: speed, previousBest: speed, worldRecord: false };
	}
	const best = await ProfileModel.findOne(
		{ [SPEED]: { $gt: 0 }, userId: { $ne: player.userId } },
		{ [SPEED]: 1 },
		{ session: ctx.session, sort: { [SPEED]: -1 } }
	).lean<{ stats?: DodgeballStats }>();
	await ProfileModel.updateOne(
		{ userId: player.userId },
		{ $max: { [SPEED]: p.mph } },
		{ session: ctx.session }
	);
	ctx.touch(player.steamId, "dodgeball");
	const worldRecord = p.mph > int(best?.stats?.speedDodgeballS2);
	if (worldRecord) {
		ctx.afterCommit(() => {
			recordsCache = null;
		});
	}
	return { personalBest: p.mph, previousBest: speed, worldRecord };
}

/* --------------------------------- section --------------------------------- */

export function dodgeballBody(profile: GameProfile | null): DodgeballSection {
	const stats = (profile?.stats ?? {}) as DodgeballStats;
	return DodgeballSectionSchema.parse({
		seasonHigh: int(stats.shDodgeballS2),
		sr: int(stats.srDodgeballS2),
		topSpeed: int(stats.speedDodgeballS2),
	});
}

/* ---------------------------------- reads ---------------------------------- */

export const LEADERBOARD_PAGE_SIZE = 6;
const CACHE_MS = 60_000;

const FIELDS = {
	1: { high: "srDodgeball", speed: "speedDodgeball", sr: "srDodgeball" },
	2: { high: "shDodgeballS2", speed: "speedDodgeballS2", sr: "srDodgeballS2" },
} as const;

type Metric = "sr" | "speed" | "high";

const leaderboardCache = new Map<
	string,
	{ at: number; value: DodgeballLeaderboardResponse }
>();

interface BoardDoc {
	_id: unknown;
	name?: string;
	stats?: Record<string, unknown>;
	steamId: string;
}

/** One page of the players with a value in `sortField`, the highest first. */
async function boardPage(
	sortField: string,
	fields: Record<string, 1>,
	skip: number
): Promise<BoardDoc[]> {
	if (sortField !== SR) {
		return ProfileModel.find({ [sortField]: { $gt: 0 } }, fields)
			.sort({ [sortField]: -1, _id: 1 })
			.skip(skip)
			.limit(LEADERBOARD_PAGE_SIZE)
			.lean<BoardDoc[]>();
	}
	// The start rating without a season high is no result: imported players who
	// never played have it. The index can only jump over that rating as a whole,
	// so the few players who came back to exactly it are read apart and put in
	// their place: they move the others at most `atStart.length` rows down.
	const atStart = await ProfileModel.find(
		{ [HIGH]: { $gt: 0 }, [SR]: DODGEBALL_START_RATING },
		fields
	).lean<BoardDoc[]>();
	const from = Math.max(0, skip - atStart.length);
	const others = await ProfileModel.find(
		{ [SR]: { $gt: 0, $ne: DODGEBALL_START_RATING } },
		fields
	)
		.sort({ [SR]: -1, _id: 1 })
		.skip(from)
		.limit(skip - from + LEADERBOARD_PAGE_SIZE)
		.lean<BoardDoc[]>();
	return [...others, ...atStart]
		.sort(
			(a, b) =>
				int(b.stats?.srDodgeballS2) - int(a.stats?.srDodgeballS2) ||
				(String(a._id) < String(b._id) ? -1 : 1)
		)
		.slice(skip - from, skip - from + LEADERBOARD_PAGE_SIZE);
}

/**
 * Top players by SR, record speed or season high (legacy top.sp, 6 per page).
 * Only players who set the value are ranked; cached for a minute.
 */
export async function dodgeballLeaderboard(q: {
	metric: Metric;
	page: number;
	season: number;
}): Promise<DodgeballLeaderboardResponse> {
	const season = q.season === 1 ? 1 : 2;
	const key = `${season}:${q.metric}:${q.page}`;
	const hit = leaderboardCache.get(key);
	if (hit && Date.now() - hit.at < CACHE_MS) {
		return hit.value;
	}
	const f = FIELDS[season];
	const sortField = `stats.${f[q.metric]}`;
	const docs = await boardPage(
		sortField,
		{
			name: 1,
			[`stats.${f.high}`]: 1,
			[`stats.${f.speed}`]: 1,
			[`stats.${f.sr}`]: 1,
			steamId: 1,
		},
		q.page * LEADERBOARD_PAGE_SIZE
	);
	const value: DodgeballLeaderboardResponse = {
		items: docs.map((d, i) => ({
			high: int(d.stats?.[f.high]),
			name: d.name ?? "",
			rank: q.page * LEADERBOARD_PAGE_SIZE + i + 1,
			speed: int(d.stats?.[f.speed]),
			sr: int(d.stats?.[f.sr]),
			steamId: d.steamId,
		})),
		metric: q.metric,
		page: q.page,
		pageSize: LEADERBOARD_PAGE_SIZE,
		season,
	};
	leaderboardCache.set(key, { at: Date.now(), value });
	return value;
}

let recordsCache: { at: number; value: DodgeballRecordsResponse } | null = null;

async function topBy(field: string) {
	const doc = await ProfileModel.findOne(
		{ [field]: { $gt: 0 } },
		{ name: 1, [field]: 1, steamId: 1 },
		{ sort: { [field]: -1, _id: 1 } }
	).lean<{ name?: string; stats?: DodgeballStats; steamId: string }>();
	if (!doc) {
		return null;
	}
	const key = field.slice("stats.".length) as keyof DodgeballStats;
	return {
		name: doc.name ?? "",
		steamId: doc.steamId,
		value: int(doc.stats?.[key]),
	};
}

/** Season 2 world record speed and top SR (legacy `SELECT speed_db_s2 … LIMIT 1`). */
export async function dodgeballRecords(): Promise<DodgeballRecordsResponse> {
	if (recordsCache && Date.now() - recordsCache.at < CACHE_MS) {
		return recordsCache.value;
	}
	const [speed, board] = await Promise.all([
		topBy(SPEED),
		dodgeballLeaderboard({ metric: "sr", page: 0, season: 2 }),
	]);
	const [sr] = board.items;
	const value: DodgeballRecordsResponse = {
		season: DODGEBALL_RULES.season,
		topSr: sr ? { name: sr.name, sr: sr.sr, steamId: sr.steamId } : null,
		worldRecord: speed && {
			mph: speed.value,
			name: speed.name,
			steamId: speed.steamId,
		},
	};
	recordsCache = { at: Date.now(), value };
	return value;
}

/** Test hook: forget cached reads. */
export function resetDodgeballCaches(): void {
	recordsCache = null;
	leaderboardCache.clear();
}
