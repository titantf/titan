// Numbers, names and targets of "Interested" (#1922) without zod: the notice
// and the lobby read them on every page (./interested.ts has the shapes).
import { PLACE_NAME_MAX } from "./law-fit";
import { seedingTarget } from "./servers-limits";

/**
 * Everybody gets the notice at this many players: what a server needs to
 * start a game, the same number the server queue waits for.
 */
export const INTERESTED_NEEDED = seedingTarget("", []);
/** A full MvM team: a mission, a record and an MvM map want this many. */
export const MVM_TEAM = 6;
/** Interest ends by itself after this many minutes. */
export const INTERESTED_MINUTES = 60;
export const INTERESTED_MS = INTERESTED_MINUTES * 60_000;
/** A player can be interested in this many things at once. */
export const INTERESTED_MAX = 10;
/** Most players the list names; the rest are only counted. */
export const INTERESTED_PEOPLE_MAX = 50;

/** The notification everybody gets. */
export const INTERESTED_NOTICE = "servers.interested";
/** The query parameter of its link: the target to join. */
export const INTERESTED_JOIN_PARAM = "join";

export type InterestedTarget =
	/**
	 * A contract, whichever kind: `contractId` is the id of its daily, group,
	 * market, side or class contract, campaign step or community goal.
	 */
	| { contractId: string; kind: "contract" }
	/** A map with whatever runs on it, lower case. */
	| { kind: "map"; map: string }
	/** `map` and `mission` (popfile name without ".pop"), lower case. */
	| { kind: "mission"; map: string; mission: string }
	/** `playlist` is a `playlistKey` (./playlists.ts). */
	| { kind: "mode"; playlist: string }
	/** The best time of a mission, to beat. */
	| { kind: "record"; map: string; mission: string }
	| { kind: "server"; serverId: string };

/** What a player can pick to play, in the order it is shown. */
export const PICK_KINDS = [
	"mode",
	"map",
	"mission",
	"contract",
	"record",
] as const;
export type PickKind = (typeof PICK_KINDS)[number];
/** Most tiles the empty list shows of one kind. */
export const PICK_TILES = 5;

const SERVER = /^server:([0-9a-f]{24})$/;
const CONTRACT = /^contract:([0-9a-f]{24})$/;
const MODE = /^mode:([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const MAP = /^map:([a-z0-9_][a-z0-9_.-]*)$/;
const MISSION =
	/^(mission|record):([a-z0-9_][a-z0-9_.-]*)\/([a-z0-9_][a-z0-9_.-]*)$/;
/** Longest string a target can be. */
export const INTERESTED_TARGET_MAX = "mission:/".length + 2 * PLACE_NAME_MAX;

/**
 * One string per target: "server:<id>", "mode:mvm-x1000", "map:<map>",
 * "mission:<map>/<mission>", "record:<map>/<mission>", "contract:<id>".
 */
export function interestedKey(target: InterestedTarget): string {
	switch (target.kind) {
		case "server":
			return `server:${target.serverId}`;
		case "mode":
			return `mode:${target.playlist}`;
		case "contract":
			return `contract:${target.contractId}`;
		case "map":
			return `map:${target.map}`.toLowerCase();
		default:
			return `${target.kind}:${target.map}/${target.mission}`.toLowerCase();
	}
}

/** What a target's string means, or null when it is none. */
export function parseInterested(key: string): InterestedTarget | null {
	if (key.length > INTERESTED_TARGET_MAX) {
		return null;
	}
	const serverId = SERVER.exec(key)?.[1];
	if (serverId) {
		return { kind: "server", serverId };
	}
	const playlist = MODE.exec(key)?.[1];
	if (playlist) {
		return { kind: "mode", playlist };
	}
	const contractId = CONTRACT.exec(key)?.[1];
	if (contractId) {
		return { contractId, kind: "contract" };
	}
	const only = MAP.exec(key)?.[1];
	if (only) {
		return { kind: "map", map: only };
	}
	const [, kind, map, mission] = MISSION.exec(key) ?? [];
	return map && mission
		? { kind: kind === "record" ? "record" : "mission", map, mission }
		: null;
}
