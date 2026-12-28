// Deathrun times (#4164): finished runs, the start and finish of each map, and
// what titan-deathrun reads. The site's list is ../../stats/deathrun-records.ts.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { bareMap } from "@hype/contracts/server-rotation";
import {
	GameDeathrunAreaModel,
	GameDeathrunBestModel,
	GameDeathrunRunModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import { isAllServers } from "@hype/db/lib/server-scope";
import {
	cutText,
	DEATHRUN_LIMITS,
	DeathrunArea,
	type DeathrunBoardResponse,
	type DeathrunMapResponse,
	type DeathrunOwnResponse,
	type DeathrunRunResult,
	type DeathrunWeaponGroup,
} from "@hype/game-contract";

import { logStaffAction } from "../../admin/logs";
import type { EventCtx } from "../core/registry";
import { actorOf } from "../server-admin/bans";
import { staffRights } from "../server-admin/roles";
import { actor } from "./common";
import { DEATHRUN_AREAS } from "./deathrun-areas";

/** Which times are compared with each other. */
export interface DeathrunBoard {
	free: boolean;
	group: DeathrunWeaponGroup;
	map: string;
}

interface Best {
	finishedAt: Date;
	ms: number;
	steamId: string;
}

type Session = mongoose.ClientSession | undefined;

const NAME_MAX = 32;
/** The faster time first; of equal ones the earlier. */
export const FASTEST_FIRST: [string, 1 | -1][] = [
	["ms", 1],
	["finishedAt", 1],
	["_id", 1],
];

const mapKey = (map: string) => bareMap(map).toLowerCase();

/** A saved area, or null when it is none. */
const areaOf = (value: unknown): DeathrunArea | null =>
	DeathrunArea.safeParse(value).data ?? null;

/** The start and finish of a map: what staff set, else what it came with. */
export async function deathrunAreas(
	map: string,
	session?: Session
): Promise<{ finish: DeathrunArea | null; start: DeathrunArea | null }> {
	const key = mapKey(map);
	const own = await GameDeathrunAreaModel.findOne({ map: key }, null, {
		session,
	}).lean();
	const known = DEATHRUN_AREAS[key];
	return {
		finish: areaOf(own?.finish) ?? known?.finish ?? null,
		start: areaOf(own?.start) ?? known?.start ?? null,
	};
}

/** Place of a time: one behind everybody who is faster. */
export const deathrunRank = async (
	board: DeathrunBoard,
	ms: number,
	session?: Session
): Promise<number> =>
	1 +
	(await GameDeathrunBestModel.countDocuments(
		{ ...board, ms: { $lt: ms } },
		{ session }
	));

const namesOf = async (
	steamIds: string[],
	session?: Session
): Promise<Map<string, string>> => {
	const profiles = await ProfileModel.find(
		{ steamId: { $in: steamIds } },
		{ name: 1, steamId: 1 },
		{ session }
	).lean<{ name?: string; steamId: string }[]>();
	const names = new Map(
		profiles.map(({ name, steamId }) => [
			steamId,
			cutText(plainPlayerName(name), NAME_MAX),
		])
	);
	return new Map(steamIds.map((id) => [id, names.get(id) || id]));
};

const recordOf = async (board: DeathrunBoard, session?: Session) => {
	const best = await GameDeathrunBestModel.findOne(board, null, { session })
		.sort(FASTEST_FIRST)
		.lean<Best>();
	if (!best) {
		return null;
	}
	const { ms, steamId } = best;
	const names = await namesOf([steamId], session);
	return { ms, name: names.get(steamId) ?? steamId, steamId };
};

/** A finished run: saved, and the runner's best when it is faster. */
export async function applyDeathrunRun(
	ctx: EventCtx,
	run: DeathrunBoard & { ms: number }
): Promise<DeathrunRunResult> {
	const { session } = ctx;
	const player = actor(ctx);
	const areas = await deathrunAreas(run.map, session);
	if (!(areas.start && areas.finish)) {
		ctx.reject("NO_AREAS", "This map has no start and finish yet");
	}
	const board: DeathrunBoard = {
		free: run.free,
		group: run.group,
		map: mapKey(run.map),
	};
	const mine = { ...board, steamId: player.steamId };
	const before = await GameDeathrunBestModel.findOne(mine, null, {
		session,
	}).lean<Best>();
	const previousRecord = await recordOf(board, session);
	const personalRecord = !before || run.ms < before.ms;
	const saved = {
		finishedAt: ctx.occurredAt,
		ms: run.ms,
		serverId: ctx.server._id,
	};
	await GameDeathrunRunModel.create(
		[{ ...mine, ...saved, userId: player.userId }],
		{ session }
	);
	await GameDeathrunBestModel.updateOne(
		mine,
		{
			$inc: { finishes: 1 },
			$setOnInsert: { userId: player.userId },
			...(personalRecord ? { $set: saved } : {}),
		},
		{ session, upsert: true }
	);
	const best = personalRecord ? run.ms : before.ms;
	return {
		best,
		personalRecord,
		players: await GameDeathrunBestModel.countDocuments(board, { session }),
		previousBest: before?.ms ?? null,
		previousRecord,
		rank: await deathrunRank(board, best, session),
		record: !previousRecord || run.ms < previousRecord.ms,
	};
}

/** Staff set the start or finish of a map, or put the first one back. */
export async function applyDeathrunArea(
	ctx: EventCtx,
	p: { area: DeathrunArea | null; map: string; which: "finish" | "start" }
) {
	const { session } = ctx;
	const staff = actorOf(ctx, "");
	const rights = await staffRights(
		staff.steamId,
		staff.id,
		ctx.occurredAt,
		ctx.server
	);
	if (!(rights.root || rights.flags.includes("i"))) {
		ctx.reject("FORBIDDEN", "The actor may not change the maps");
	}
	if (!(rights.root || isAllServers(rights.servers))) {
		ctx.reject("OUTSIDE_STAFF_SCOPE", "An area is for every server");
	}
	const map = mapKey(p.map);
	await GameDeathrunAreaModel.updateOne(
		{ map },
		{
			$set: { setBy: staff.id, ...(p.area ? { [p.which]: p.area } : {}) },
			...(p.area ? {} : { $unset: { [p.which]: 1 } }),
		},
		{ session, upsert: true }
	);
	await logStaffAction(
		staff,
		p.area
			? `set the Deathrun ${p.which} of ${map} to ${p.area.join(" ")}`
			: `put the first Deathrun ${p.which} of ${map} back`,
		{ hostname: ctx.server.name, session }
	);
	return await deathrunAreas(map, session);
}

/* ---------------------------------- reads ---------------------------------- */

export async function deathrunMap(q: {
	group: DeathrunWeaponGroup;
	map: string;
}): Promise<DeathrunMapResponse> {
	const board = { group: q.group, map: mapKey(q.map) };
	const [areas, normal, free] = await Promise.all([
		deathrunAreas(board.map),
		recordOf({ ...board, free: false }),
		recordOf({ ...board, free: true }),
	]);
	return { ...areas, map: board.map, records: { free, normal } };
}

async function ownBest(board: DeathrunBoard, steamId: string) {
	const best = await GameDeathrunBestModel.findOne({
		...board,
		steamId,
	}).lean<Best>();
	return best && { ms: best.ms, rank: await deathrunRank(board, best.ms) };
}

export async function deathrunOwn(q: {
	group: DeathrunWeaponGroup;
	map: string;
	steamId: string;
}): Promise<DeathrunOwnResponse> {
	const board = { group: q.group, map: mapKey(q.map) };
	const [normal, free] = await Promise.all([
		ownBest({ ...board, free: false }, q.steamId),
		ownBest({ ...board, free: true }, q.steamId),
	]);
	return { free, normal };
}

/** The best runners of a map, and the place of one of them. */
export async function deathrunBoard(
	q: DeathrunBoard & { steamId?: string }
): Promise<DeathrunBoardResponse> {
	const board: DeathrunBoard = {
		free: q.free,
		group: q.group,
		map: mapKey(q.map),
	};
	const [rows, players, own] = await Promise.all([
		GameDeathrunBestModel.find(board)
			.sort(FASTEST_FIRST)
			.limit(DEATHRUN_LIMITS.boardRows)
			.lean<Best[]>(),
		GameDeathrunBestModel.countDocuments(board),
		q.steamId ? ownBest(board, q.steamId) : null,
	]);
	const names = await namesOf(rows.map(({ steamId }) => steamId));
	return {
		items: rows.map(({ finishedAt, ms, steamId }) => ({
			finishedAt: Math.floor(finishedAt.getTime() / 1000),
			ms,
			name: names.get(steamId) ?? steamId,
			rank: 1 + rows.filter((row) => row.ms < ms).length,
			steamId,
		})),
		own,
		players,
	};
}
