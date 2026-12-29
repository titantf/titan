// Who is in the round, on the API's side (titantf/titan#1747). titan-law sends
// no event of a player who is out of the round (include/titan/law/round.inc).
// This refuses the progress when a server sends it all the same, such as an
// older plugin build.
//
// Refused is only what the API can be sure of: the mode has one team that plays
// the round (by the server's tags, else its map), and the player was on the
// other one since before the first point of the batch. A caught Slender player
// keeps what they did on RED, and so does a player whose team change came in
// the same batch as the points (#2966). Nothing is taken back: a refused key is in the
// event's audit and the section is sent again, so the game shows the true number.
import { GAME_MODES, type GameMode } from "@hype/contracts/game-modes";
import { ServerLiveModel } from "@hype/db";

import { wasElsewhere } from "../core/batch-teams";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import { countsOnOtherSide } from "../core/round-codes";
import { type GameServerAt, serverModes } from "./game-fit";
import { readLaw } from "./players-only";
import { playedMap } from "./session-map";

const SLENDER = "slender-fortress";
const MVM_MAP = /^mvm_/iu;
/** The modes that run Attack on Teufort on a map of another mode. */
const AOT_MODES = new Set(["attack-on-teufort", "mvm"]);
const BOWLING_MAP = /^bowl_/iu;
/** Freak Fortress plays VS Saxton Hale here (titan-modes/names.sp, #5180). */
const HALE_PREFIX = "vsh_";
const HALE_MODE = "official-vsh";
const TEAM = { blue: 3, red: 2 } as const;

/** A mode where one team plays the round. */
export interface RoundPlace {
	/** The team that does not play it. */
	other: "blue" | "red";
	slender: boolean;
}

/** The modes whose map prefix fits best ("vsh_dr_" before "vsh_"). */
export function modesOfMap(map: string): GameMode[] {
	const name = map.toLowerCase();
	const lengthOf = (mode: GameMode) =>
		Math.max(
			0,
			...mode.maps.filter((p) => name.startsWith(p)).map((p) => p.length)
		);
	const best = Math.max(...GAME_MODES.map(lengthOf));
	const hale = best === HALE_PREFIX.length && name.startsWith(HALE_PREFIX);
	return best === 0
		? []
		: GAME_MODES.filter(
				(mode) => lengthOf(mode) === best || (hale && mode.id === HALE_MODE)
			);
}

/**
 * Null where both teams play the round, or when the mode is not known. Also on a
 * normal map of an MvM server: Attack on Teufort has the players on RED or on BLU
 * there, and only the game server knows which (#3601).
 */
export function roundPlace({ map, tags }: GameServerAt): RoundPlace | null {
	if (BOWLING_MAP.test(map)) {
		return { other: "red", slender: false };
	}
	if (MVM_MAP.test(map)) {
		return { other: "blue", slender: false };
	}
	const tagged = serverModes(tags, map);
	const modes = tagged.length > 0 ? tagged : modesOfMap(map);
	if (modes.length === 0 || !modes.every((mode) => mode.redRound)) {
		return null;
	}
	if (map && modes.some((mode) => AOT_MODES.has(mode.id))) {
		return null;
	}
	return { other: "blue", slender: modes.every((mode) => mode.id === SLENDER) };
}

/** Where a counter batch was earned. */
export const counterRound = async (ctx: EventCtx): Promise<RoundPlace | null> =>
	roundPlace({ map: await playedMap(ctx), tags: ctx.server.tags });

/** Was the player on `team` for the whole window, by the server's own list? */
export async function onTeamSince(
	ctx: EventCtx,
	team: "blue" | "red",
	window: Pick<CounterWindow, "from" | "to">
): Promise<boolean> {
	if (!ctx.steamId) {
		return false;
	}
	const told = ctx.teamReports?.get(ctx.steamId) ?? [];
	if (wasElsewhere(told, TEAM[team], window)) {
		return false;
	}
	const live = await ServerLiveModel.findOne(
		{ "playerList.steamId": ctx.steamId, serverId: ctx.server._id },
		{ playerList: 1 }
	).lean();
	const row = live?.playerList.find((p) => p.steamId === ctx.steamId);
	const since = row?.teamAt ?? row?.stamp?.at;
	return (
		row?.team === TEAM[team] &&
		row.stamp?.source === "plugin" &&
		since instanceof Date &&
		since.getTime() < window.from.getTime()
	);
}

/** The law of a counter: its module's code and its rule. */
export interface EntryLaw {
	code: string;
	filter: unknown;
}

/** The entries of a counter batch that may count (see the top of this file). */
export async function refuseOutsideRound(
	ctx: EventCtx,
	section: "cards" | "challenges" | "community" | "contracts" | "quests",
	entries: CounterEntryInput[],
	window: CounterWindow,
	lawOf: (entry: CounterEntryInput) => EntryLaw | undefined
): Promise<{ allowed: CounterEntryInput[]; refused: string[] }> {
	const place =
		ctx.origin === "site" || entries.length === 0
			? null
			: await counterRound(ctx);
	const outside = new Set(
		entries.filter((entry) => {
			const law = place && lawOf(entry);
			return (
				law &&
				!countsOnOtherSide(
					{ code: law.code, teams: readLaw(law.filter)?.self?.teams },
					place
				)
			);
		})
	);
	if (
		!place ||
		outside.size === 0 ||
		!(await onTeamSince(ctx, place.other, window))
	) {
		return { allowed: entries, refused: [] };
	}
	const refused = [...outside].map((entry) => entry.key);
	ctx.audit({ [`${section}OutsideRound`]: refused });
	if (ctx.steamId) {
		ctx.touch(ctx.steamId, section);
	}
	return { allowed: entries.filter((e) => !outside.has(e)), refused };
}
