// Which Campaign challenges a player can progress now, in the order of the
// `challenges` section: the snapshot and the counters of ./challenges.ts both
// read them here, so a counter's index is the one the server was sent.
import {
	GamePlayerRevModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import { MAX_GAME_CHALLENGES } from "@hype/game-contract";

import { isLive, unlockTime } from "../../challenges/rules";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import { type ActiveRow, ROW_FIELDS } from "./active-row";
import { isObjectId } from "./caps";
import { campaignDefinitions } from "./definitions";
import { type GameServerAt, isStepOnHold, keepForServer } from "./game-fit";
import { modesOnMap } from "./map-modes";
import { counterMap } from "./session-map";

type Id = mongoose.Types.ObjectId;

const HOUR_MS = 3_600_000;
/** How long after a Campaign opened or ended a game may show the old list. */
const OLD_LIST_MS = 12 * HOUR_MS;
/** A rev starts with the Unix seconds of its write (`GamePlayerRevModel`). */
const REV_SECONDS = 10;

export interface ActiveRows {
	/** When a challenge of the player opens or its set ends, in epoch ms. */
	edges: number[];
	/** How many of `rows`, from the first on, are in the game's list. */
	listed: number;
	/** LAW module codes by module id. */
	modules: Map<string, string>;
	rows: ActiveRow[];
}

interface RowsAsked {
	/** Rows to have too when the game's list has no place for them. */
	also?: readonly string[];
	/** Only these rows. */
	only?: readonly string[];
	session?: mongoose.ClientSession;
	/**
	 * When the points were made that came in at `now`. A campaign that ended in
	 * between has no place in the game's list, but its rows count.
	 */
	since?: Date;
}

/** The campaign of an event counts on the event's server only (#1495). */
const countsOn = (
	set: { eventId?: Id | null; serverId?: Id | null },
	serverId: unknown
) => !set.eventId || String(set.serverId) === String(serverId);

/**
 * The user's progressable challenges on this server, with its tags and map,
 * in snapshot order (name, then id).
 */
export async function activeRows(
	userId: Id,
	now: Date,
	server: GameServerAt & { id: unknown },
	{ also = [], only, session, since = now }: RowsAsked = {}
): Promise<ActiveRows> {
	const opts = session ? { session } : {};
	const rows = await UserChallengeModel.find(
		{ ...(only && { _id: { $in: only } }), status: "active", userId },
		ROW_FIELDS,
		opts
	).lean();
	if (rows.length === 0) {
		return { edges: [], listed: 0, modules: new Map(), rows: [] };
	}
	// The same for the list and the counters, and for every player (#4613).
	const { challenges, modules, places, sets } = await campaignDefinitions();
	const out: ActiveRow[] = [];
	const dated = new Set<{ expiresAt?: Date | null; unlockAt?: Date | null }>();
	for (const row of rows) {
		const challenge = challenges.get(String(row.challengeId));
		const set = sets.get(String(row.setId));
		for (const found of [challenge, set]) {
			if (found) {
				dated.add(found);
			}
		}
		if (
			challenge &&
			set &&
			// Nobody can finish it: the game never lists it (#2000).
			!isStepOnHold(challenge.filter) &&
			unlockTime(challenge.unlockAt) <= now.getTime() &&
			(isLive(set, now) || isLive(set, since)) &&
			countsOn(set, server.id)
		) {
			out.push({
				challenge,
				row: {
					_id: row._id,
					fixedRewards: row.fixedRewards,
					objectiveProgress: row.objectiveProgress,
					pinned: row.pinned,
					progress: row.progress,
					receivedAt: row.receivedAt,
					setId: row.setId,
				},
				set,
			});
		}
	}
	const placeOf = ({ challenge }: ActiveRow) => places.get(challenge) ?? 0;
	const byName = (a: ActiveRow, b: ActiveRow) =>
		placeOf(a) - placeOf(b) ||
		String(a.row._id).localeCompare(String(b.row._id));
	const live = out.filter((r) => isLive(r.set, now));
	const kept =
		live.length > MAX_GAME_CHALLENGES
			? keepForServer(
					live,
					modules,
					{ ...server, modes: await modesOnMap(server) },
					byName,
					MAX_GAME_CHALLENGES
				)
			: live;
	const inList = new Set(kept);
	const extra = out.filter(
		(r) =>
			!inList.has(r) &&
			(!isLive(r.set, now) || also.includes(String(r.row._id)))
	);
	const edges = [...dated]
		.flatMap(({ expiresAt, unlockAt }) => [unlockAt, expiresAt])
		.flatMap((at) => (at ? [new Date(at).getTime()] : []));
	return {
		edges,
		listed: kept.length,
		modules,
		rows: [...kept.sort(byName), ...extra],
	};
}

/** Just before the second of `at`: a rev written in that second is newer. */
const beforeSecond = (at: Date) => Math.floor(at.getTime() / 1000) * 1000 - 1;

/**
 * The rows counters add to. They may name rows the list has no place for, and
 * those count too: what the server counted itself (a website play, minutes
 * with a pet, #2046), and what the game counted with the list of the map
 * before (#727). A website play has no list at all.
 *
 * A game sends its points up to 15 seconds after they were made: those from
 * before the end of a campaign count when they come in after it. What the
 * server counted itself has its own exact moment.
 */
export async function counterRows(
	ctx: EventCtx,
	entries: readonly CounterEntryInput[],
	window: CounterWindow
): Promise<ActiveRows & { map: string }> {
	const named = entries.map(({ parts }) => parts[0]).filter(isObjectId);
	const { changedAt, map } = await counterMap(ctx);
	const active = await activeRows(
		ctx.userId as Id,
		ctx.occurredAt,
		{ id: ctx.server._id, map, tags: ctx.server.tags },
		{
			also: named,
			session: ctx.session,
			...(ctx.origin === "site" && { only: named }),
			...(!window.verified && { since: window.from }),
		}
	);
	// A new map brings a new list, as a Campaign that opens does.
	const edges = changedAt
		? [...active.edges, beforeSecond(changedAt)]
		: active.edges;
	return { ...active, edges, map };
}

/**
 * Whether the game may still show the list from before a Campaign opened or
 * ended, or from the map before. Nothing is written when one ends, so the game
 * keeps its old list and an index of the new one names another challenge there.
 */
export async function listMoved(
	ctx: EventCtx,
	edges: readonly number[]
): Promise<boolean> {
	const received = ctx.receivedAt.getTime();
	const occurred = ctx.occurredAt.getTime();
	const since = Math.min(occurred, received - OLD_LIST_MS);
	const passed = edges.filter((at) => at > since && at <= received);
	if (passed.length === 0) {
		return false;
	}
	const last = Math.max(...passed);
	if (last > occurred) {
		return true;
	}
	const found = await GamePlayerRevModel.findOne(
		{ steamId: ctx.steamId as string },
		{ "revs.challenges": 1 },
		{ session: ctx.session }
	).lean<{ revs?: { challenges?: string } }>();
	const rev = found?.revs?.challenges ?? "";
	// The game fetches the list again after every new rev.
	return Number(rev.slice(0, REV_SECONDS)) * 1000 <= last;
}
