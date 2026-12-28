// The steps of "Challenge now" (#1894), see ./service.ts: a server is picked,
// kept, told to change, and the player arrives.
import { randomBytes, randomInt } from "node:crypto";
import type { ChallengeState } from "@hype/contracts/challenge-now";
import { playedMapName } from "@hype/contracts/map-names";
import { ChallengeNowModel, mongoose, RconCommandModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { logEvent } from "../../../lib/request-log";
import { queueRconCommand } from "../game";
import { ownSteamIds } from "../live-state/read";
import { loadLive } from "../live-state/store";
import { tellReady } from "../party/ready-notice";
import { bringParty } from "./party";
import {
	dropCommand,
	type Fields,
	IDLE,
	later,
	loadHeld,
	loadLine,
	logStep,
	matchOf,
	type ObjectId,
	type Row,
	stateOf,
	step,
	WAITING,
} from "./rows";
import {
	type Answer,
	type Choice,
	COMMAND_MS,
	changeStep,
	chooseInLine,
	FAILURES_MAX,
	loadCommand,
	placeInLine,
	playingIt,
	readAnswer,
	readyStep,
} from "./rules";
import type { World, WorldServer } from "./world";

/** A ready server is kept this long: TF2 may have to start first. */
export const RESERVE_MS = 240_000;
/** Downloading and loading a map ends sooner than this. */
const HOLD_MS = 420_000;
const BUSY_AGAIN_MS = 30_000;
const FAILED_AGAIN_MS = 600_000;
/** Servers tried in one question, when others get there first. */
const CLAIMS_MAX = 5;

/** Nobody on it and nobody joining, read again now. */
async function isEmptyNow(serverId: ObjectId, now: Date): Promise<boolean> {
	const doc = (await loadLive([serverId])).get(String(serverId));
	return (
		doc !== undefined &&
		doc.players === 0 &&
		doc.connecting === 0 &&
		ownSteamIds(doc, now).steamIds.length === 0
	);
}

/** Leaves this server alone for a while and goes back in line. */
const setAside = (row: Row, now: Date, ms: number, more: Fields = {}) =>
	step(row, {
		...WAITING,
		...more,
		tried: [
			...row.tried.filter(({ until }) => until.getTime() > now.getTime()),
			{ serverId: String(row.serverId), until: later(now, ms) },
		] as Row["tried"],
	});

/** Tells the kept server to change. Null: another page took the step. */
async function send(row: Row, now: Date): Promise<Row | null> {
	const serverId = row.serverId as ObjectId;
	if (!(await isEmptyNow(serverId, now))) {
		logStep(row, "busy", { by: "site" });
		return await setAside(row, now, BUSY_AGAIN_MS);
	}
	// The step first: two pages never send it twice.
	const commandId = new mongoose.Types.ObjectId();
	const next = await step(row, { commandId, sentAt: now });
	if (next) {
		await queueRconCommand({
			command: loadCommand(
				row.matchId ?? "",
				later(now, COMMAND_MS),
				row.map,
				row.mission ?? null
			),
			id: commandId,
			issuerJob: "challenge_now",
			serverId,
		});
		logStep(next, "sent");
	}
	return next;
}

/** Seats the party of a player whose server is ready, and tells them. */
async function seatParty(
	row: Row,
	server: WorldServer,
	reservedUntil: Date,
	now: Date
): Promise<void> {
	if (!(row.partyId && row.serverId)) {
		return;
	}
	// Not told is no reason to stop: they still see the server listed.
	await bringParty(
		{
			matchId: row.matchId ?? "",
			partyId: row.partyId,
			reservedUntil,
			serverId: row.serverId,
			steamId: row.steamId,
			title: row.title,
			userId: row.userId,
		},
		server,
		now
	).catch((error: unknown) =>
		logEvent("warn", { action: "servers.challenge.party_failed" }, error)
	);
}

/** The player is on a server that plays it already: the party goes there. */
async function partyFollows(
	row: Row,
	server: WorldServer,
	now: Date
): Promise<void> {
	// Once ready, the party has its places.
	if (!row.partyId || row.state === "ready") {
		return;
	}
	const until = later(now, RESERVE_MS);
	// The step first: two pages never tell the party twice.
	const next = await step(row, {
		matchId: randomBytes(6).toString("hex"),
		reservedUntil: until,
		serverId: new mongoose.Types.ObjectId(server.id),
		state: "ready",
	});
	if (next) {
		await seatParty(next, server, until, now);
	}
}

/** The server is ready: the player connects, the party hears of it. */
async function ready(
	row: Row,
	server: WorldServer,
	now: Date
): Promise<Row | null> {
	const until = later(now, RESERVE_MS);
	const next = await step(row, {
		failures: 0,
		holdUntil: row.heldServerId ? until : null,
		reservedUntil: until,
		state: "ready",
	});
	if (next) {
		logStep(next, "ready", {
			seconds: Math.round((now.getTime() - row.joinedAt.getTime()) / 1000),
		});
		await tellReady(
			{ ...server, map: playedMapName(server.map) },
			[next],
			until,
			now
		);
		await seatParty(next, server, until, now);
	}
	return next;
}

/** Keeps the chosen server. "taken": somebody else was faster. */
async function take(
	row: Row,
	choice: Choice,
	now: Date
): Promise<Row | "taken" | null> {
	const serverId = new mongoose.Types.ObjectId(choice.serverId);
	try {
		return await step(row, {
			...WAITING,
			...(choice.hold
				? { heldServerId: serverId, holdUntil: later(now, HOLD_MS) }
				: {}),
			map: choice.map,
			matchId: randomBytes(6).toString("hex"),
			mission: choice.mission,
			serverId,
			state: "changing",
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return "taken";
		}
		throw error;
	}
}

interface Moved {
	line?: number;
	row: Row | null;
}

/** Picks a server for somebody in line; there may be none. */
async function claim(first: Row, world: World, now: Date): Promise<Moved> {
	let row = first;
	for (let tries = 0; tries < CLAIMS_MAX; tries += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each try follows from the one before
		const [waiting, held] = await Promise.all([loadLine(row, now), loadHeld()]);
		const choice = chooseInLine(
			world,
			waiting,
			String(row._id),
			held,
			(count) => (count > 1 ? randomInt(count) : 0)
		);
		const server = world.get(choice?.serverId ?? "");
		if (!(choice && server)) {
			return { line: placeInLine(waiting, row.joinedAt), row };
		}
		const mine = await take(row, choice, now);
		if (mine === "taken") {
			continue;
		}
		if (!mine) {
			return { row: null };
		}
		logStep(mine, "picked", { change: choice.change, party: mine.party });
		if (!choice.change) {
			return { row: await ready(mine, server, now) };
		}
		const sent = await send(mine, now);
		if (sent?.state !== "waiting") {
			return { row: sent };
		}
		row = sent;
	}
	const waiting = await loadLine(row, now);
	return { line: placeInLine(waiting, row.joinedAt), row };
}

/** The request is over: said once. */
export async function finish(
	row: Row,
	state: "arrived" | "expired" | "failed",
	server: WorldServer | undefined,
	now: Date
): Promise<ChallengeState> {
	await ChallengeNowModel.deleteOne({ _id: row._id });
	await dropCommand(row);
	logStep(row, state, {
		seconds: Math.round((now.getTime() - row.joinedAt.getTime()) / 1000),
	});
	return {
		...stateOf(row, new Map()),
		match: state === "failed" ? null : matchOf(row, server),
		server: server?.name ?? "",
		state,
	};
}

async function answerOf(row: Row): Promise<Answer | null> {
	if (!row.commandId) {
		return null;
	}
	const command = await RconCommandModel.findById(row.commandId)
		.select("response")
		.lean();
	return command?.response ? readAnswer(command.response) : null;
}

/** How the server gets on with the change. */
async function followChange(
	row: Row,
	server: WorldServer | undefined,
	now: Date
): Promise<Row | "failed" | null> {
	if (!row.heldServerId) {
		// Its time ran out while the page was closed.
		return await step(row, WAITING);
	}
	const answer = await answerOf(row);
	const next = changeStep(
		{
			answer,
			map: row.map,
			mission: row.mission ?? null,
			sentAt: row.sentAt ?? null,
			since: later(row.holdUntil as Date, -HOLD_MS),
		},
		server,
		now
	);
	if (next === "loaded" && server) {
		return await ready(row, server, now);
	}
	if (next === "send") {
		return await send(row, now);
	}
	if (next === "busy") {
		logStep(row, "busy", { by: "game" });
		return await setAside(row, now, BUSY_AGAIN_MS);
	}
	if (next === "failed") {
		logStep(row, "not_loaded", { answer, failures: row.failures + 1 });
		if (row.failures + 1 >= FAILURES_MAX) {
			return "failed";
		}
		await dropCommand(row);
		return await setAside(row, now, FAILED_AGAIN_MS, {
			failures: row.failures + 1,
		});
	}
	return row;
}

/** One question of an open page, for a row that is there. */
export async function advance(
	first: Row,
	world: World,
	now: Date
): Promise<ChallengeState> {
	const there = playingIt(world, first.target, first.steamId);
	if (there) {
		await partyFollows(first, there, now);
		return await finish(first, "arrived", there, now);
	}
	let row: Row | null = first;
	const server = world.get(String(row.serverId));
	if (row.state === "changing") {
		const next = await followChange(row, server, now);
		if (next === "failed") {
			return await finish(row, "failed", server, now);
		}
		row = next;
	} else if (row.state === "ready") {
		const next = readyStep(
			{
				map: row.map,
				mission: row.mission ?? null,
				reservedUntil: row.reservedUntil ?? null,
				steamId: row.steamId,
			},
			server,
			now
		);
		if (next === "arrived" || next === "expired") {
			return await finish(row, next, server, now);
		}
		if (next === "lost") {
			logStep(row, "lost");
			row = await step(row, WAITING);
		}
	}
	let line = 0;
	if (row?.state === "waiting") {
		const moved = await claim(row, world, now);
		line = moved.line ?? 0;
		({ row } = moved);
	}
	// Another page of the player took this step: show what it left.
	const shown =
		row ?? (await ChallengeNowModel.findById(first._id).lean<Row | null>());
	return shown
		? stateOf(shown, world, line || Number(shown.state === "waiting"))
		: IDLE;
}
