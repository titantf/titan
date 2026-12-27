/**
 * Which contract objectives a game server can count in which game mode. The
 * list is the one the servers read (titan-modes, configs/titan/modes/*.ini):
 * a new mode is a new file there plus `bun run game:modes`.
 */
import {
	GAME_MODE_PLAYER_LAW,
	GAME_MODE_STAFF_LAW,
} from "./game-mode-objectives.generated";
import { GAME_MODE_LIST, GAME_MODE_SETS } from "./game-modes.generated";

export interface GameMode {
	id: string;
	/** Standard LAW codes that can progress in it, sets included. */
	law: ReadonlySet<string>;
	/** How the names of its maps start. */
	maps: readonly string[];
	/** Its `sm_servertype`, as contracts name it. */
	name: string;
	/**
	 * RED plays the round and BLU is one side against it: a boss, robots or who
	 * waits (the set `redround`, #1747). There BLU counts only for a contract that
	 * names BLU.
	 */
	redRound: boolean;
	/** Other `sm_servertype` values of it; `*` stands for any text. */
	servertypes: readonly string[];
}

export interface GameModeObjective {
	class: "amount" | "count";
	description: string;
	label: string;
	/** `GameMode.id`. */
	mode: string;
}

const words = (text: string) => text.split(" ").filter(Boolean);

export const GAME_MODES: readonly GameMode[] = GAME_MODE_LIST.map((m) => ({
	id: m.id,
	law: new Set([
		...words(m.law),
		...words(m.sets).flatMap((set) => words(GAME_MODE_SETS[set] ?? "")),
	]),
	maps: words(m.maps),
	name: m.name,
	redRound: words(m.sets).includes("redround"),
	servertypes: m.servertypes.split("|").filter(Boolean),
}));

/** Objectives that exist in one mode alone, by code. */
export const GAME_MODE_OBJECTIVES: Readonly<Record<string, GameModeObjective>> =
	{ ...GAME_MODE_PLAYER_LAW, ...GAME_MODE_STAFF_LAW };

/**
 * Modes where a dead player stays dead for the round, by name (the set
 * `lastlife` of the mode files): the only ones where `outlive` counts (#1491).
 */
export const LAST_LIFE_MODES: readonly string[] = GAME_MODES.filter((m) =>
	m.law.has("outlive")
).map((m) => m.name);

/** Standard codes that depend on the mode; every other one counts everywhere. */
const MODE_CODES = new Set(GAME_MODES.flatMap((m) => [...m.law]));

/** A name against a pattern, the way the game compares them (`*x*` = contains x). */
function matches(pattern: string, name: string): boolean {
	const p = pattern.toLowerCase();
	const n = name.toLowerCase();
	return p.includes("*") ? n.includes(p.replaceAll("*", "")) : n === p;
}

/** The mode a gamemode name or a filter like `*mvm*` stands for, or null. */
export function gameModeByName(name: string): GameMode | null {
	const wanted = name.trim();
	if (wanted === "") {
		return null;
	}
	return (
		GAME_MODES.find((m) => m.name.toLowerCase() === wanted.toLowerCase()) ??
		GAME_MODES.find(
			(m) =>
				m.servertypes.some((s) => matches(s, wanted)) || matches(wanted, m.name)
		) ??
		null
	);
}

/** The modes a rule names that no server runs: a task of one never counts. */
export function gamemodesWithoutServer(
	rules: readonly string[] | undefined
): string[] {
	return (rules ?? []).filter(
		(rule) => gameModeByName(rule.replaceAll("#", "")) === null
	);
}

/** Can `code` progress in this mode? */
export function gameModeTracks(mode: GameMode, code: string): boolean {
	const own = Object.hasOwn(GAME_MODE_OBJECTIVES, code)
		? GAME_MODE_OBJECTIVES[code]
		: undefined;
	if (own) {
		return own.mode === mode.id;
	}
	return mode.law.has(code) || !MODE_CODES.has(code);
}

/** Can `code` progress in the mode of this name? A name no file knows says yes. */
export function gamemodeTracks(name: string, code: string): boolean {
	const mode = gameModeByName(name);
	return mode === null || gameModeTracks(mode, code);
}
