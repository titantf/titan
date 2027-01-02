// Which of a player's challenges can count on the calling server
// (titantf/titan#812). The game holds 96 challenges and live sets start on
// their own (#644), so most players hold several hundred: the snapshot keeps
// the ones this server can progress before those it never can
// (`keepForServer`).
import {
	GAME_MODES,
	type GameMode,
	gameModeTracks,
} from "@hype/contracts/game-modes";
import { gamemodeRuleMatches, mapRuleMatches } from "@hype/contracts/law-fit";
import type { LawFilter } from "@hype/game-contract";

import { NEWYEAR_SHOW } from "../../challenges/mode-modules";
import { type GameSlot, gamePriority } from "../../challenges/rules";
import { objectivesOf, type WithObjectives } from "./challenge-objectives";
import { filterOnce, type LawSource } from "./law";

const FREAK = "Freak Fortress x10";
const SAXTON = "Official VS Saxton Hale";

/**
 * Server tags whose boxes run more modes than the tag names. The MvM servers
 * play MvM maps, Attack on Teufort on cp_/pl_/koth_/ctf_ maps and Machine
 * Attacks (each map's config sets `sm_servertype`). The Freak Fortress server
 * says "VS Saxton Hale" too on a vsh_ map (titan-modes/names.sp, #5180).
 */
const TAG_MODES = new Map<string, readonly string[]>([
	["freakfortress", [FREAK, SAXTON]],
	["mvm", ["MvM", "Attack on Teufort", "Machine Attacks"]],
]);

const MVM_MAP = /^mvm_/i;
/** Maps of VS Saxton Hale; `vsh_dr_` is Deathrun. */
const SAXTON_MAP = /^vsh_(?!dr_)/i;

const NOT_ALNUM = /[^a-z0-9]/g;
const squash = (text: string) => text.toLowerCase().replace(NOT_ALNUM, "");

/**
 * The modes a tag names, by the tag's squashed text. Worked out once: the list
 * of what can be played asks for every map of every server (#5724).
 */
const MODES_BY_TAG = new Map<string, GameMode[]>();
for (const mode of GAME_MODES) {
	for (const key of new Set([squash(mode.id), squash(mode.name)])) {
		MODES_BY_TAG.set(key, [...(MODES_BY_TAG.get(key) ?? []), mode]);
	}
}

const AOT = "Attack on Teufort";

/**
 * An MvM server on a known map runs one side only (#1626): MvM or Machine
 * Attacks on an mvm_ map, Attack on Teufort on any other
 * (map-cfg/unload_gamemodes.cfg). Freak Fortress runs on every map of its
 * server, VS Saxton Hale on its own maps only (#7065).
 */
function runsOnMap(mode: GameMode, map: string): boolean {
	if (map === "" || mode.name === FREAK) {
		return true;
	}
	if (mode.name === SAXTON) {
		return SAXTON_MAP.test(map);
	}
	return (mode.name === AOT) !== MVM_MAP.test(map);
}

/**
 * The modes a server of these tags can run, on `map` when it is known; empty
 * when they name none.
 */
export function serverModes(tags: readonly string[], map = ""): GameMode[] {
	const out = new Set<GameMode>();
	for (const tag of tags) {
		const key = squash(tag);
		const named = TAG_MODES.get(key);
		const modes = named
			? GAME_MODES.filter(
					(mode) => named.includes(mode.name) && runsOnMap(mode, map)
				)
			: (MODES_BY_TAG.get(key) ?? []);
		for (const mode of modes) {
			out.add(mode);
		}
	}
	return [...out];
}

/** The game mode the 17 Dec pause (#776) wrote: no server plays it. */
export const PAUSED_GAMEMODE = "paused";

/** Is a step with this stored rule on hold? */
export function isStepOnHold(filter: unknown): boolean {
	const modes = (filter as { gamemodes?: { any?: unknown } } | null | undefined)
		?.gamemodes?.any;
	return Array.isArray(modes) && modes.includes(PAUSED_GAMEMODE);
}

/** Is the task on hold? Nobody can finish it until its rule is put back. */
export const isPausedRule = (filter: LawFilter): boolean =>
	isStepOnHold(filter);

/** The same as a query on the stored rule: pack steps that are on hold. */
export const STEP_ON_HOLD = { "filter.gamemodes.any": PAUSED_GAMEMODE };
/**
 * Pack steps players can finish. Only these count towards a pack, so a step
 * on hold never keeps its bonus from the players who did the rest.
 */
export const STEP_IN_PLAY = {
	"filter.gamemodes.any": { $ne: PAUSED_GAMEMODE },
};

/**
 * Map rules that name only MvM maps (`mvm_ghost_town`) tie a task without a
 * mode rule to the MvM mode: those maps run on MvM servers alone.
 */
const mapModeRules = (filter: LawFilter): string[] => {
	const maps = filter.maps?.any ?? [];
	if (maps.length === 0 || !maps.every((m) => MVM_MAP.test(m.pattern))) {
		return [];
	}
	return ["MvM"];
};

/**
 * - `here`: the filter names a mode this server runs (or only its MvM maps);
 * - `anywhere`: no mode rule (or the server's modes are not known);
 * - `elsewhere`: neither the filter's modes nor the law code fit any mode
 *   this server runs, so it can never count here.
 */
export type GameFit = "here" | "anywhere" | "elsewhere";

export function gameFit(
	filter: LawFilter,
	code: string,
	modes: readonly GameMode[]
): GameFit {
	if (modes.length === 0) {
		return "anywhere";
	}
	const named = filter.gamemodes?.any ?? [];
	const any = named.length > 0 ? named : mapModeRules(filter);
	const none = filter.gamemodes?.none ?? [];
	const fits = modes.some(
		(mode) =>
			(any.length === 0 ||
				any.some((rule) => gamemodeRuleMatches(rule, mode.name))) &&
			!none.some((rule) => gamemodeRuleMatches(rule, mode.name)) &&
			(code === "" || gameModeTracks(mode, code))
	);
	if (!fits) {
		return "elsewhere";
	}
	return any.length > 0 ? "here" : "anywhere";
}

const FIT_RANK: Record<GameFit, number> = {
	anywhere: 1,
	elsewhere: 2,
	here: 0,
};
export const fitRank = (fit: GameFit) => FIT_RANK[fit];

const hasAny = (value: unknown): boolean => {
	if (Array.isArray(value)) {
		return value.length > 0;
	}
	if (value !== null && typeof value === "object") {
		return Object.values(value).some(hasAny);
	}
	return value !== undefined && value !== null;
};

/**
 * Does the task ask for a class, weapon, map, kill type or the like of the
 * player? Such a task can count in fewer rounds than a plain one, so it gives
 * way first when there is no room for both. "Alive" and the team are not
 * counted: nearly every legacy rule has them, nor the map rules when
 * `onThisMap` (they name the map being played).
 */
export function isNarrow(filter: LawFilter, onThisMap = false): boolean {
	const { self } = filter;
	return [
		self?.classes,
		self?.conditions,
		self?.weaponClasses,
		self?.weapons,
		onThisMap ? undefined : filter.maps?.any,
		filter.killTypes,
		filter.damageTypes,
		filter.crit,
		filter.counts,
		filter.placement,
	].some(hasAny);
}

/**
 * Can the task count on `map`? `null` when the map is not known or the task
 * names no map: then the mode decides. Waves are not read: a `none` rule
 * tied to one wave leaves the map in, as the plugin does.
 */
export function mapFit(filter: LawFilter, map: string): boolean | null {
	if (map === "") {
		return null;
	}
	const none = (filter.maps?.none ?? []).filter((r) => r.wave === undefined);
	if (none.some((rule) => mapRuleMatches(rule, map, false))) {
		return false;
	}
	const any = filter.maps?.any ?? [];
	if (any.length === 0) {
		return null;
	}
	return any.some((rule) => mapRuleMatches(rule, map, true));
}

/** The calling server's tags and the map the player is on ("" if unknown). */
export interface GameServerAt {
	map: string;
	/** The modes of the map, where the tags do not tell (./map-modes.ts). */
	modes?: readonly GameMode[];
	tags: readonly string[];
}

/** What `keepForServer` reads of an active challenge. */
export interface KeepRow {
	challenge: LawSource &
		WithObjectives & { lawModuleId?: unknown; name: string };
	row: { pinned: boolean };
	set: {
		_id: unknown;
		code?: string | null;
		eventId?: unknown;
		expiresAt?: Date | null;
		newPlayersOnly?: boolean | null;
		tournamentId?: unknown;
		unlockAt?: Date | null;
	};
}

/** How well a task fits the server and its map; lower is better. */
interface Fit {
	elsewhere: number;
	fit: number;
	narrow: number;
}

const byFit = (a: Fit, b: Fit) =>
	a.elsewhere - b.elsewhere || a.fit - b.fit || a.narrow - b.narrow;

function fitOf(
	law: LawSource & { lawModuleId?: unknown },
	modules: ReadonlyMap<string, string>,
	modes: readonly GameMode[],
	map: string
): Fit {
	const filter = filterOnce(law);
	const code = modules.get(String(law.lawModuleId)) ?? "";
	const onMap = mapFit(filter, map);
	let fit = gameFit(filter, code, modes);
	if (onMap === false) {
		fit = "elsewhere";
	} else if (onMap === true && fit === "anywhere") {
		fit = "here";
	}
	return {
		elsewhere: fit === "elsewhere" ? 1 : 0,
		fit: fitRank(fit),
		narrow: isNarrow(filter, onMap === true) ? 1 : 0,
	};
}

interface Ranked<T> extends Fit {
	/** 0 for a task that counts at a few set moments only (`hasSetMoments`). */
	moments: number;
	row: T;
	/** Its place among its set's tasks (by name). */
	turn: number;
}

/**
 * Does the task count at a few set moments only? A New Year show (#1684) comes
 * once an hour on one day and counts in every mode: cut from the list for the
 * tasks made for this mode, the player would miss it, and those can wait.
 */
const hasSetMoments = (
	laws: readonly { lawModuleId?: unknown }[],
	modules: ReadonlyMap<string, string>
): boolean =>
	laws.some((law) => modules.get(String(law.lawModuleId)) === NEWYEAR_SHOW);

/** The event part of `gamePriority` alone (pinned is compared first). */
const eventOf = ({ set }: KeepRow): GameSlot => ({
	code: set.code,
	eventId: set.eventId,
	pinned: false,
	tournamentId: set.tournamentId,
});

const slotOf = ({ row, set }: KeepRow): GameSlot => ({
	code: set.code,
	eventId: set.eventId,
	expiresAt: set.expiresAt,
	pinned: row.pinned,
	tournamentId: set.tournamentId,
	unlockAt: set.unlockAt,
});

/**
 * Live sets start on their own (#644), so a player can hold more than the
 * game takes (#812: Night of the Attack's Win Waves was cut for nearly every
 * player by the name order). Keep, in order: pinned ones; the ones of a set
 * moment (`hasSetMoments`); then any that can
 * count on this server before those that never can; event sets; ones made
 * for this server's mode before ones for every mode; plain tasks before ones
 * that ask for a class, weapon or map; the soonest-ending and newest sets;
 * and then each set's first task before any set's second, so one set's names
 * can't take all the room.
 *
 * `server.map` is the map the player is on ("" when not known). The game
 * asks for the list again on every map, so a task whose map rules name this
 * map is made for here and its map rule does not make it narrow, and one
 * whose map rules leave this map out can't count here (#812: the Machine
 * Attacks and mission giant tasks were cut on their own maps by hundreds of
 * tasks for other maps).
 */
export function keepForServer<T extends KeepRow>(
	rows: readonly T[],
	modules: ReadonlyMap<string, string>,
	server: GameServerAt,
	byName: (a: T, b: T) => number,
	max: number
): T[] {
	const { map, tags } = server;
	const modes = server.modes ?? serverModes(tags, map);
	const perSet = new Map<string, number>();
	const ranked: Ranked<T>[] = [];
	for (const row of [...rows].sort(byName)) {
		const set = String(row.set._id);
		const turn = perSet.get(set) ?? 0;
		perSet.set(set, turn + 1);
		// With several objectives (#248): as well as the best of them fits.
		const objectives = objectivesOf(row.challenge);
		const fits = objectives
			.map((objective) => fitOf(objective, modules, modes, map))
			.sort(byFit);
		const fit = fits[0] ?? fitOf(row.challenge, modules, modes, map);
		// A new player's First steps (#2089) are never cut either.
		const moments =
			row.set.newPlayersOnly ||
			hasSetMoments([row.challenge, ...objectives], modules)
				? 0
				: 1;
		ranked.push({ ...fit, moments, row, turn });
	}
	const order = (a: Ranked<T>, b: Ranked<T>) =>
		Number(b.row.row.pinned) - Number(a.row.row.pinned) ||
		a.moments - b.moments ||
		a.elsewhere - b.elsewhere ||
		gamePriority(eventOf(a.row), eventOf(b.row)) ||
		a.fit - b.fit ||
		a.narrow - b.narrow ||
		gamePriority(slotOf(a.row), slotOf(b.row)) ||
		a.turn - b.turn ||
		byName(a.row, b.row);
	const kept = ranked.sort(order).slice(0, max);
	return kept.map((r) => r.row);
}
