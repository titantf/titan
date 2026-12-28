// "Challenge now" (#1894), the rules without a database: which server a player
// gets, and what a server's live state means for a request that runs.
//
// - A server that has it on and has room comes first: nothing changes there.
// - Then an empty server. Only an empty one is ever changed: no player on it
//   or joining it, no event or raid on it or soon (`busy`), not kept for
//   somebody else. The game server checks that nobody is on it once more
//   right before the change (titan-server/challenge.sp).
// - Of several the one with the best ping for the player.
// - No free server: the player waits in line, the longest wait first.
import {
	type Place,
	type PlaceTarget,
	placeFits,
	placesOnMap,
} from "@hype/contracts/law-fit";

export interface ChallengeServer {
	/** An event or raid runs on it or starts soon: it is left alone. */
	busy: boolean;
	connectUrl: string;
	/** Nobody is on it or on the way to it, from the server queue neither. */
	empty: boolean;
	/** Seats nobody holds. */
	free: number;
	/** No seat is left, and nobody loads in who may be the player. */
	full: boolean;
	id: string;
	/** The map on now, as the server says it. */
	map: string;
	/** The maps it may play. */
	maps: readonly string[];
	/** The mission on now, without the map's name in front; "" for its own. */
	mission: string;
	/** The missions it may play by map, lower case; a map without is no MvM map. */
	missions: ReadonlyMap<string, readonly string[]>;
	/** The modes that run on a map there. */
	modesOn: (map: string) => readonly string[];
	name: string;
	/** SteamID64 of the people on it. */
	playing: ReadonlySet<string>;
}

export type Servers = ReadonlyMap<string, ChallengeServer>;

/** A server kept for somebody's request right now. */
export interface Held {
	/** The party it is kept for, if they are in one. */
	partyId: string | null;
	serverId: string;
}

export interface Choice {
	/** The map or mission has to change first: only ever on an empty server. */
	change: boolean;
	/** Keep it for this player alone. */
	hold: boolean;
	map: string;
	mission: string | null;
	serverId: string;
}

export interface Ask {
	/** People who come along, the player included. */
	party: number;
	partyId: string | null;
	pings: Readonly<Record<string, number>>;
	target: PlaceTarget;
	/** Server ids to leave alone for now. */
	tried: ReadonlySet<string>;
}

/** A mission as a server reports it: the map's name cut out. */
export function shownMission(map: string, mission: string): string {
	const name = map.toLowerCase();
	return mission.toLowerCase().replaceAll(`${name}_`, "").replaceAll(name, "");
}

/** A map as a server reports it: the mission's name cut out. */
function shownMap(map: string, mission: string): string {
	const name = map.toLowerCase();
	return mission === ""
		? name
		: name.replaceAll(`_${mission}`, "").replaceAll(mission, "");
}

/** Is this map on there, and this mission (null: any)? */
export function isOn(
	server: ChallengeServer,
	map: string,
	mission: string | null
): boolean {
	const live = server.map.toLowerCase();
	const liveMission = server.mission.toLowerCase();
	return (
		(live === map.toLowerCase() || live === shownMap(map, liveMission)) &&
		(mission === null || shownMission(map, mission) === liveMission)
	);
}

/** What is on there now, by its real names. */
export function placeNow(server: ChallengeServer): Place {
	const map =
		server.maps.find((name) => isOn(server, name, null)) ?? server.map;
	return {
		map,
		mission:
			server.missions
				.get(map.toLowerCase())
				?.find((mission) => isOn(server, map, mission)) ?? null,
		modes: server.modesOn(map),
	};
}

/** Does what is on there now count for the target? */
export const runsNow = (server: ChallengeServer, target: PlaceTarget) =>
	placeFits(target, placeNow(server));

/** The mission a target asks for by name, else null. */
const askedMission = (target: PlaceTarget, place: Place) =>
	placeFits(target, { ...place, mission: null }) ? null : place.mission;

/** Names go into a console command: nothing but a plain file name. */
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Every place on a server that fits the target. */
export const placesOf = (
	server: ChallengeServer,
	target: PlaceTarget
): Place[] =>
	server.maps
		.flatMap((map) =>
			placesOnMap(
				target,
				map,
				server.modesOn(map),
				server.missions.get(map.toLowerCase())
			)
		)
		.filter(({ map, mission }) => PLAIN_NAME.test(`${map}${mission ?? ""}`));

/** Can some server run it, once it is free? */
export const canRun = (servers: Servers, target: PlaceTarget): boolean =>
	[...servers.values()].some(
		(server) => runsNow(server, target) || placesOf(server, target).length > 0
	);

/** The nearest first; one without a ping counts as a middling one. */
function byPing(
	servers: Servers,
	pings: Ask["pings"]
): readonly ChallengeServer[] {
	const list = [...servers.values()];
	const known = list
		.flatMap((server) => pings[server.id] ?? [])
		.sort((a, b) => a - b);
	const middle = known[Math.floor(known.length / 2)] ?? 0;
	const ping = (server: ChallengeServer) => pings[server.id] ?? middle;
	return list.sort((a, b) => ping(a) - ping(b) || a.name.localeCompare(b.name));
}

/**
 * The server a player gets now, or null while none is free. `pick(n)` is a
 * number from 0 to n - 1: which of the fitting maps an empty server changes to.
 */
export function chooseServer(
	servers: Servers,
	{ party, partyId, pings, target, tried }: Ask,
	held: readonly Held[],
	pick: (count: number) => number
): Choice | null {
	const near = byPing(servers, pings);
	const keptFor = new Map(held.map((one) => [one.serverId, one.partyId]));
	const stay = (server: ChallengeServer, hold: boolean): Choice => {
		const now = placeNow(server);
		return {
			change: false,
			hold,
			map: now.map,
			mission: askedMission(target, now),
			serverId: server.id,
		};
	};
	const onNow = (server: ChallengeServer) => runsNow(server, target);

	// Their own party's server, then one where people play it already. Neither
	// is changed, so nothing is kept.
	const joinable = (server: ChallengeServer) => {
		const kept = keptFor.get(server.id);
		return kept === undefined
			? !server.empty && server.free >= party
			: kept !== null && kept === partyId && server.free > 0;
	};
	const running = near.find((server) => joinable(server) && onNow(server));
	if (running) {
		return stay(running, false);
	}
	const open = near.filter(
		(server) =>
			server.empty &&
			!server.busy &&
			server.free >= party &&
			!keptFor.has(server.id) &&
			!tried.has(server.id)
	);
	const already = open.find(onNow);
	if (already) {
		return stay(already, true);
	}
	for (const server of open) {
		const places = placesOf(server, target);
		const place = places[pick(places.length)] ?? places[0];
		if (place) {
			return {
				change: true,
				hold: true,
				map: place.map,
				mission: place.mission,
				serverId: server.id,
			};
		}
	}
	return null;
}

export interface Waiting extends Ask {
	id: string;
	joinedAt: Date;
}

/**
 * The server `id` gets when everybody who waited longer picks first, or null.
 * Those get theirs at their own next question, seconds later.
 */
export function chooseInLine(
	servers: Servers,
	waiting: readonly Waiting[],
	id: string,
	held: readonly Held[],
	pick: (count: number) => number
): Choice | null {
	const taken = [...held];
	const line = [...waiting].sort(
		(a, b) => a.joinedAt.getTime() - b.joinedAt.getTime()
	);
	for (const one of line) {
		const choice = chooseServer(servers, one, taken, pick);
		if (one.id === id) {
			return choice;
		}
		if (choice?.hold) {
			taken.push({ partyId: one.partyId, serverId: choice.serverId });
		}
	}
	return null;
}

/** Place in line of somebody who waits since `joinedAt`: 1 is next. */
export const placeInLine = (
	waiting: readonly Pick<Waiting, "joinedAt">[],
	joinedAt: Date
): number =>
	1 +
	waiting.filter((one) => one.joinedAt.getTime() < joinedAt.getTime()).length;

/* --------------------------- the server's answer --------------------------- */

/** What the game server says to `sm_challenge_load` (challenge.sp). */
export const ANSWERS = [
	"changing",
	"busy",
	"fetching",
	"expired",
	"refused",
] as const;
export type Answer = (typeof ANSWERS)[number];

const ANSWER_RE = /\[challenge\] \w+ (\w+)/;

/** An answer that is none of these means the server cannot do it. */
export function readAnswer(response: string): Answer {
	const word = ANSWER_RE.exec(response)?.[1];
	return ANSWERS.find((answer) => answer === word) ?? "refused";
}

/** The command: a request id, when it is too late, the map and the mission. */
export const loadCommand = (
	id: string,
	expires: Date,
	map: string,
	mission: string | null
): string =>
	`sm_challenge_load ${id} ${Math.floor(expires.getTime() / 1000)} ${map} ${mission ?? "-"}`;

/* ------------------------------ a running step ----------------------------- */

/** The server takes the command within this, or it is not run any more. */
export const COMMAND_MS = 30_000;
/** Map and mission are loaded within this after the command went out. */
export const LOAD_MS = 120_000;
/** A map that is not on the server is asked for again this often. */
export const FETCH_AGAIN_MS = 10_000;
/** A server gets this long to download a map. */
export const FETCH_MS = 240_000;
/** This many servers in a row that do not load it, and the request ends. */
export const FAILURES_MAX = 3;

export interface Change {
	/** Null: the server has not answered yet. */
	answer: Answer | null;
	map: string;
	mission: string | null;
	/** When the last command went out; null: not yet. */
	sentAt: Date | null;
	/** When this server was picked. */
	since: Date;
}

/**
 * loaded: map and mission are on. wait. send: ask (again). busy: somebody
 * joined first. failed: it does not load there.
 */
export type ChangeStep = "busy" | "failed" | "loaded" | "send" | "wait";

export function changeStep(
	{ answer, map, mission, sentAt, since }: Change,
	server: ChallengeServer | undefined,
	now: Date
): ChangeStep {
	if (server && isOn(server, map, mission)) {
		return "loaded";
	}
	const age = now.getTime() - since.getTime();
	const waited = sentAt ? now.getTime() - sentAt.getTime() : age;
	if (answer === "busy") {
		return "busy";
	}
	if (answer === "refused" || answer === "expired") {
		return "failed";
	}
	if (answer === "fetching") {
		if (age > FETCH_MS) {
			return "failed";
		}
		return waited >= FETCH_AGAIN_MS ? "send" : "wait";
	}
	if (answer === null) {
		// Never sent: the site stopped in between.
		if (!sentAt) {
			return age >= FETCH_AGAIN_MS ? "send" : "wait";
		}
		return waited > COMMAND_MS + FETCH_AGAIN_MS ? "failed" : "wait";
	}
	return waited > LOAD_MS ? "failed" : "wait";
}

/** arrived, expired, or lost: the server went down, filled up or moved on. */
export type ReadyStep = "arrived" | "expired" | "lost" | "wait";

export function readyStep(
	{
		map,
		mission,
		reservedUntil,
		steamId,
	}: {
		map: string;
		mission: string | null;
		reservedUntil: Date | null;
		steamId: string;
	},
	server: ChallengeServer | undefined,
	now: Date
): ReadyStep {
	if (server?.playing.has(steamId)) {
		return "arrived";
	}
	if (!reservedUntil || reservedUntil.getTime() <= now.getTime()) {
		return "expired";
	}
	return server && !server.full && isOn(server, map, mission) ? "wait" : "lost";
}

/** The server where the player plays what they asked for already. */
export const playingIt = <S extends ChallengeServer>(
	servers: ReadonlyMap<string, S>,
	target: PlaceTarget,
	steamId: string
): S | null =>
	[...servers.values()].find(
		(server) => server.playing.has(steamId) && runsNow(server, target)
	) ?? null;
