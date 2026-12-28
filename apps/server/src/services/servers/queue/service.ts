// The server queue (#510). An open page asks "check" every few seconds: that
// keeps the player's place, matches everybody who can go (./rules.ts) and
// tells the player where to connect. No job runs: a queue nobody looks at has
// nobody to connect.
import { randomUUID } from "node:crypto";
import { parseInterested } from "@hype/contracts/interested-limits";
import type {
	ServerQueueJoinInput,
	ServerQueueMatch,
	ServerQueueState,
} from "@hype/contracts/server-queue";
import {
	GameServerModel,
	mongoose,
	ServerQueueLockModel,
	ServerQueueModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError } from "../../../lib/http";
import { logEvent } from "../../../lib/request-log";
import { tellAfter } from "../interested/fill";
import { findPlace } from "../interested/places";
import { askReadyAgain, partyPlays, partyToPlay } from "../party/play";
import { dropOldPlaces, WAITING, writePlaces } from "../party/queue-rows";
import { tellReady } from "../party/ready-notice";
import {
	alreadyPlaying,
	matchEnd,
	planMatches,
	type QueueRow,
	type QueueServer,
	waitingInfo,
} from "./rules";
import { loadQueueServers, mostSeats, takesPlusSeat } from "./world";

type ObjectId = mongoose.Types.ObjectId;
type Servers = ReadonlyMap<string, QueueServer>;

/** A place is kept this long: TF2 may have to start first. */
export const QUEUE_RESERVE_MS = 240_000;
const LOCK_KEY = "match";

export interface QueuePlayer {
	steamId: string;
	userId: ObjectId;
}

interface StoredRow extends QueueRow {
	title: string;
}

const IDLE: ServerQueueState = {
	joinedAt: null,
	match: null,
	needed: 0,
	party: 0,
	state: "idle",
	title: "",
	waitingFor: "players",
};

const idOrNull = (id: unknown) => (id ? String(id) : null);

async function loadRows(
	session?: mongoose.ClientSession
): Promise<StoredRow[]> {
	const rows = await ServerQueueModel.find()
		.session(session ?? null)
		.lean();
	return rows.map((row) => ({
		joinedAt: row.joinedAt,
		matchId: row.matchId ?? null,
		partyId: idOrNull(row.partyId),
		partyLeader: row.partyLeader ?? null,
		reservedUntil: row.reservedUntil ?? null,
		seenAt: row.seenAt,
		serverId: idOrNull(row.serverId),
		serverIds: row.serverIds.map(String),
		steamId: row.steamId,
		title: row.title,
	}));
}

/** The document every matching writes, made once. */
async function ensureLock(): Promise<void> {
	try {
		await ServerQueueLockModel.updateOne(
			{ key: LOCK_KEY },
			{ $setOnInsert: { version: 0 } },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

/** Who plays on another server of ours reads it there. */
async function tellMatched(
	servers: Servers,
	rows: readonly StoredRow[],
	made: readonly { serverId: string; steamIds: readonly string[] }[],
	now: Date
): Promise<void> {
	const titles = new Map(rows.map(({ steamId, title }) => [steamId, title]));
	const until = new Date(now.getTime() + QUEUE_RESERVE_MS);
	await Promise.all(
		made.map(async ({ serverId, steamIds }) => {
			const server = servers.get(serverId);
			if (server) {
				const going = steamIds.map((steamId) => ({
					steamId,
					title: titles.get(steamId) ?? "",
				}));
				await tellReady(server, going, until, now);
			}
		})
	);
}

/** Gives everybody who can go a place on a server. One matching at a time. */
async function matchWaiting(servers: Servers, now: Date): Promise<void> {
	// Most checks match nobody: they read once and take no lock.
	const before = await loadRows();
	if (planMatches(servers, before, now).length === 0) {
		return;
	}
	await ensureLock();
	const made = await withTransaction(
		async (session) => {
			await ServerQueueLockModel.updateOne(
				{ key: LOCK_KEY },
				{ $inc: { version: 1 } },
				{ session }
			);
			const matches = planMatches(servers, await loadRows(session), now).map(
				(match) => ({ ...match, matchId: randomUUID() })
			);
			for (const { matchId, serverId, steamIds } of matches) {
				const playing = servers.get(serverId)?.playing;
				// The party comes to them: they are where they wanted to be.
				// biome-ignore lint/performance/noAwaitInLoops: one session runs one write at a time
				await ServerQueueModel.deleteMany(
					{
						matchId: null,
						steamId: { $in: steamIds.filter((id) => playing?.has(id)) },
					},
					{ session }
				);
				await ServerQueueModel.updateMany(
					{ matchId: null, steamId: { $in: steamIds } },
					{
						$set: {
							matchId,
							reservedUntil: new Date(now.getTime() + QUEUE_RESERVE_MS),
							serverId: new mongoose.Types.ObjectId(serverId),
						},
					},
					{ session }
				);
			}
			return matches;
		},
		{ maxRetries: 20 }
	);
	if (made.length > 0) {
		const going = new Set(made.flatMap(({ steamIds }) => steamIds));
		await askReadyAgain([
			...new Set(
				before.flatMap((row) =>
					row.partyId && going.has(row.steamId) ? row.partyId : []
				)
			),
		]);
		await tellMatched(servers, before, made, now);
		logEvent("info", {
			action: "servers.queue.match",
			matches: made.map(({ matchId, serverId, steamIds }) => ({
				matchId,
				players: steamIds.length,
				serverId,
			})),
		});
	}
}

const matchOf = (
	row: StoredRow,
	server: QueueServer | null | undefined
): ServerQueueMatch => ({
	connectUrl: server?.connectUrl ?? "",
	id: row.matchId ?? "",
	map: server?.map ?? "",
	reservedUntil: (row.reservedUntil ?? row.seenAt).toISOString(),
	server: server?.name ?? row.title,
});

/** How `steamId` stands in the queue. Reads only. */
function stateOf(
	rows: readonly StoredRow[],
	servers: Servers,
	steamId: string,
	now: Date
): ServerQueueState {
	const found = rows.find((one) => one.steamId === steamId);
	if (!found) {
		return IDLE;
	}
	// They ask right now, so they count, however long their page was closed.
	const row = { ...found, seenAt: now };
	const base = {
		...IDLE,
		joinedAt: row.joinedAt.toISOString(),
		title: row.title,
	};
	const server = servers.get(row.serverId ?? "");
	if (row.matchId && server) {
		return {
			...base,
			match: matchOf(row, server),
			party: 1,
			state: "matched",
		};
	}
	const everyone = rows.map((one) => (one === found ? row : one));
	return {
		...base,
		...waitingInfo(servers, everyone, steamId, now),
		state: "waiting",
	};
}

export async function readQueue(
	player: QueuePlayer,
	now = new Date()
): Promise<ServerQueueState> {
	if (!(await ServerQueueModel.exists({ userId: player.userId }))) {
		return IDLE;
	}
	const [rows, servers] = await Promise.all([
		loadRows(),
		loadQueueServers(now),
	]);
	return stateOf(rows, servers, player.steamId, now);
}

/** Takes the player out: on their server, or too late. Said once. */
async function finish(
	player: QueuePlayer,
	row: StoredRow,
	state: "arrived" | "expired",
	server: QueueServer | null | undefined,
	now: Date
): Promise<ServerQueueState> {
	await ServerQueueModel.deleteOne({
		matchId: row.matchId,
		userId: player.userId,
	});
	logEvent("info", {
		action: `servers.queue.${state}`,
		matchId: row.matchId,
		serverId: server?.id ?? row.serverId,
		waitedSeconds: Math.round((now.getTime() - row.joinedAt.getTime()) / 1000),
	});
	return { ...IDLE, match: matchOf(row, server), state, title: row.title };
}

/**
 * Back to waiting, at the old place: the server went down or filled up. A
 * party goes back together.
 */
async function requeue(player: QueuePlayer, row: StoredRow): Promise<void> {
	await ServerQueueModel.updateMany(
		{
			matchId: row.matchId,
			...(row.partyId ? { partyId: row.partyId } : { userId: player.userId }),
		},
		{ $set: WAITING }
	);
	logEvent("info", {
		// The same request may match them again and take over `action`.
		action: "servers.queue.requeue",
		lostMatchId: row.matchId,
		lostServerId: row.serverId,
	});
}

/** The open page's question: keeps the place, matches, answers. */
export async function checkQueue(
	player: QueuePlayer,
	now = new Date()
): Promise<ServerQueueState> {
	const { steamId, userId } = player;
	const seen = await ServerQueueModel.updateOne(
		{ userId },
		{ $set: { seenAt: now } }
	);
	if (seen.matchedCount === 0) {
		return IDLE;
	}
	const servers = await loadQueueServers(now);
	const row = (await loadRows()).find((one) => one.steamId === steamId);
	if (!row) {
		return IDLE;
	}
	if (row.partyId) {
		// One open page keeps the places of the whole party.
		await ServerQueueModel.updateMany(
			{ partyId: row.partyId },
			{ $set: { seenAt: now } }
		);
	}
	const joined = alreadyPlaying(row, servers);
	if (joined) {
		return await finish(player, row, "arrived", joined, now);
	}
	if (row.matchId) {
		const server = servers.get(row.serverId ?? "");
		const plus = server?.plusOnly ? await takesPlusSeat(userId, now) : false;
		const end = matchEnd(row, servers, now, plus);
		if (end === "arrived" || end === "expired") {
			return await finish(player, row, end, server, now);
		}
		if (end === "lost") {
			await requeue(player, row);
		}
	}
	await matchWaiting(servers, now);
	return stateOf(await loadRows(), servers, steamId, now);
}

/** The servers and the name: those that were sent, else those of the target. */
async function wantedServers(
	{ serverIds, target, title }: ServerQueueJoinInput,
	now: Date
): Promise<{ ids: string[]; key: string | null; title: string }> {
	const key = target ?? null;
	if (serverIds.length > 0 && title) {
		return { ids: serverIds, key, title };
	}
	const wanted = parseInterested(target ?? "");
	const place = wanted && (await findPlace(wanted, now));
	return {
		ids: place?.servers.map((server) => server.id) ?? [],
		key,
		title: place?.title ?? "",
	};
}

/**
 * Joins the queue, or changes what the player queues for. A party's leader
 * takes everybody along who is there.
 */
export async function joinQueue(
	player: QueuePlayer,
	input: ServerQueueJoinInput,
	now = new Date()
): Promise<ServerQueueState> {
	const { ids, key, title } = await wantedServers(input, now);
	const [listed, party] = await Promise.all([
		GameServerModel.find({ _id: { $in: ids }, enabled: true })
			.select("_id")
			.lean(),
		partyToPlay(player, now),
	]);
	if (listed.length === 0) {
		throw new HttpError(
			409,
			"QUEUE_NO_SERVER",
			"No server has this right now. Pick something else."
		);
	}
	const people = party?.members ?? [player];
	if (people.length > 1) {
		const seats = await mostSeats(listed.map((server) => String(server._id)));
		if (people.length > seats) {
			throw new HttpError(
				409,
				"PARTY_TOO_BIG",
				`These servers have ${seats} places open to everybody and your party has ${people.length} players.`
			);
		}
	}
	await withTransaction(
		async (session) => {
			if (party) {
				await dropOldPlaces(party.id, people, session);
			}
			await writePlaces(
				people,
				party,
				{
					joinedAt: now,
					seenAt: now,
					serverIds: listed.map((server) => server._id),
					target: key,
					title,
				},
				session
			);
		},
		{ maxRetries: 20 }
	);
	await partyPlays(party, key, now);
	await tellAfter(key, now);
	return await checkQueue(player, now);
}

/**
 * Leaves the queue, or gives a kept place back ("Not now"). A party waits
 * together: its leader takes everybody out.
 */
export async function leaveQueue({
	steamId,
	userId,
}: QueuePlayer): Promise<void> {
	const own = await ServerQueueModel.findOne({ userId }).lean();
	const waitsInParty = own?.partyId && !own.matchId;
	if (waitsInParty && own.partyLeader !== steamId) {
		throw new HttpError(
			409,
			"PARTY_LEADER_PICKS",
			"Your party's leader can leave the queue for everybody. You can leave the party."
		);
	}
	const row = await ServerQueueModel.findOneAndDelete({ userId }).lean();
	if (waitsInParty) {
		await ServerQueueModel.deleteMany({ matchId: null, partyId: own.partyId });
	}
	if (row) {
		logEvent("info", {
			action: "servers.queue.leave",
			matchId: row.matchId ?? null,
		});
	}
}
