// Which of a player's challenges can count on the calling server
// (titantf/titan#812). The game holds 60 challenges and live sets start on
// their own (#644), so most players hold several hundred: the snapshot keeps
// the ones this server can progress before those it never can
// (`keepForServer`).
import {
	GAME_MODES,
	type GameMode,
	gameModeTracks,
} from "@hype/contracts/game-modes";
import type { LawFilter, MapRule } from "@hype/game-contract";

import { type GameSlot, gamePriority } from "../../challenges/rules";
import { filterOf, type LawSource } from "./law";

/**
 * Server tags whose boxes run more modes than the tag names. The MvM servers
 * play MvM maps, Attack on Teufort on cp_/pl_/koth_/ctf_ maps and Machine
 * Attacks (each map's config sets `sm_servertype`).
 */
const TAG_MODES = new Map<string, readonly string[]>([
	["mvm", ["MvM", "Attack on Teufort", "Machine Attacks"]],
]);

const NOT_ALNUM = /[^a-z0-9]/g;
const squash = (text: string) => text.toLowerCase().replace(NOT_ALNUM, "");

/** The modes a server of these tags can run; empty when they name none. */
export function serverModes(tags: readonly string[]): GameMode[] {
	const out = new Set<GameMode>();
	for (const tag of tags) {
		const key = squash(tag);
		const named = TAG_MODES.get(key) ?? [];
		for (const mode of GAME_MODES) {
			if (
				named.includes(mode.name) ||
				squash(mode.id) === key ||
				squash(mode.name) === key
			) {
				out.add(mode);
			}
		}
	}
	return [...out];
}

/**
 * One gamemode rule against a mode name, as the plugin reads it
 * (Law_GamemodeRuleMatches): `#` is dropped, a `*` anywhere means "contains",
 * case does not matter.
 */
export function gamemodeRuleMatches(rule: string, name: string): boolean {
	const contains = rule.includes("*");
	const match = rule.replaceAll("#", "").replaceAll("*", "").trim();
	if (match === "") {
		return contains;
	}
	const have = name.toLowerCase();
	const want = match.toLowerCase();
	return contains ? have.includes(want) : have === want;
}

const MVM_MAP = /^mvm_/i;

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
 * One map rule against the map being played, as the plugin reads it
 * (Objective_IsLocal): "contains" or the whole name, any case unless the
 * rule says so; an exact rule may also name a mission of the map
 * (`mvm_decoy_advanced` on mvm_decoy) when `missions` is set.
 */
export function mapRuleMatches(
	rule: MapRule,
	map: string,
	missions: boolean
): boolean {
	const have = rule.caseSensitive ? map : map.toLowerCase();
	const want = rule.caseSensitive ? rule.pattern : rule.pattern.toLowerCase();
	if (rule.match === "contains") {
		return have.includes(want);
	}
	return have === want || (missions && want.startsWith(`${have}_`));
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
	tags: readonly string[];
}

/** What `keepForServer` reads of an active challenge. */
export interface KeepRow {
	challenge: LawSource & { lawModuleId?: unknown; name: string };
	row: { pinned: boolean };
	set: {
		_id: unknown;
		code?: string | null;
		eventId?: unknown;
		expiresAt?: Date | null;
		unlockAt?: Date | null;
	};
}

interface Ranked<T> {
	elsewhere: number;
	fit: number;
	narrow: number;
	row: T;
	/** Its place among its set's tasks (by name). */
	turn: number;
}

/** The event part of `gamePriority` alone (pinned is compared first). */
const eventOf = ({ set }: KeepRow): GameSlot => ({
	code: set.code,
	eventId: set.eventId,
	pinned: false,
});

const slotOf = ({ row, set }: KeepRow): GameSlot => ({
	code: set.code,
	eventId: set.eventId,
	expiresAt: set.expiresAt,
	pinned: row.pinned,
	unlockAt: set.unlockAt,
});

/**
 * Live sets start on their own (#644), so a player can hold more than the
 * game takes (#812: Night of the Attack's Win Waves was cut for nearly every
 * player by the name order). Keep, in order: pinned ones; then any that can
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
	const modes = serverModes(tags);
	const perSet = new Map<string, number>();
	const ranked: Ranked<T>[] = [];
	for (const row of [...rows].sort(byName)) {
		const set = String(row.set._id);
		const turn = perSet.get(set) ?? 0;
		perSet.set(set, turn + 1);
		const filter = filterOf(row.challenge);
		const code = modules.get(String(row.challenge.lawModuleId)) ?? "";
		const onMap = mapFit(filter, map);
		let fit = gameFit(filter, code, modes);
		if (onMap === false) {
			fit = "elsewhere";
		} else if (onMap === true && fit === "anywhere") {
			fit = "here";
		}
		ranked.push({
			elsewhere: fit === "elsewhere" ? 1 : 0,
			fit: fitRank(fit),
			narrow: isNarrow(filter, onMap === true) ? 1 : 0,
			row,
			turn,
		});
	}
	const order = (a: Ranked<T>, b: Ranked<T>) =>
		Number(b.row.row.pinned) - Number(a.row.row.pinned) ||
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
