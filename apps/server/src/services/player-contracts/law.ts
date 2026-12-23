// Titan Law for player contracts: the designer's options (the allowlisted law
// modules that exist in law_modules, the maps and gamemodes the server
// list knows, classes and teams) and the server-side build of every task:
// module from the allowlist, goal inside the class range, and a structured
// LawFilter limited to class, team, map and gamemode plus the wildcard
// targets of ./targets (weapons, weapon groups, map types, kill types; no
// legacy parameter strings, conditions, streaks or timers).
import {
	GAME_MODE_OBJECTIVES,
	GAME_MODES,
	gamemodeTracks,
} from "@hype/contracts/game-modes";
import {
	isPlayerContractLawCode,
	PLAYER_CONTRACT_LAW,
	type PlayerContractLawCode,
	type PlayerContractTaskInput,
	playerContractGoalRange,
	playerContractTaskName,
} from "@hype/contracts/player-contracts";
import { LawModuleModel, type mongoose } from "@hype/db";
import { type LawFilter, LawFilterSchema } from "@hype/game-contract";

import { knownGamemodes, knownMaps, knownServers } from "./catalog";
import { contractInvalid } from "./errors";
import { checkTargets, type TaskTargets, targetFilter } from "./targets";

type Id = mongoose.Types.ObjectId;

export interface LawOption {
	class: "amount" | "count";
	code: PlayerContractLawCode;
	description: string;
	label: string;
	moduleId: Id;
}

/**
 * Allowlisted modules present in law_modules. `special` is the old "Special
 * Parameters" help text of a module ("Optional" on kill and damage, "-" on
 * most), not a flag: the allowlist alone decides, and a player job never
 * sends a parameter string.
 */
export async function lawOptions(): Promise<LawOption[]> {
	const rows = await LawModuleModel.find(
		{ code: { $in: Object.keys(PLAYER_CONTRACT_LAW) } },
		{ code: 1, description: 1 }
	)
		.sort({ code: 1, _id: 1 })
		.lean();
	const seen = new Set<string>();
	const out: LawOption[] = [];
	for (const r of rows) {
		if (seen.has(r.code) || !isPlayerContractLawCode(r.code)) {
			continue;
		}
		seen.add(r.code);
		const entry = PLAYER_CONTRACT_LAW[r.code];
		out.push({
			class: entry.class,
			code: r.code,
			description: r.description ?? "",
			label: entry.label,
			moduleId: r._id,
		});
	}
	return out;
}

/**
 * Can a server in the list count this objective at all? One that exists in a
 * single game mode needs a server that runs the mode.
 */
export function isTracked(code: string, gamemodes: readonly string[]): boolean {
	const own = Object.hasOwn(GAME_MODE_OBJECTIVES, code)
		? GAME_MODE_OBJECTIVES[code]
		: undefined;
	if (!own) {
		return true;
	}
	const name = GAME_MODES.find((m) => m.id === own.mode)?.name;
	return name !== undefined && gamemodes.includes(name);
}

/**
 * The structured filter of a task: class, team, maps (exact names and map
 * type prefixes), gamemode, weapons and kill types. A target left empty is
 * "any" and adds nothing.
 */
export function taskFilter(t: PlayerContractTaskInput): LawFilter {
	const targets = targetFilter(t);
	const self: Record<string, unknown> = { ...targets.self };
	if (t.classes.length > 0) {
		self.classes = [...new Set(t.classes)];
	}
	if (t.teams.length === 1) {
		self.teams = t.teams;
	}
	const maps = [
		...t.maps.map((pattern) => ({
			caseSensitive: false,
			match: "exact",
			pattern,
		})),
		...targets.mapRules,
	];
	return LawFilterSchema.parse({
		v: 1,
		...(Object.keys(self).length > 0 ? { self } : {}),
		...(targets.killTypes ? { killTypes: targets.killTypes } : {}),
		...(maps.length > 0 ? { maps: { any: maps } } : {}),
		...(t.gamemodes.length > 0
			? { gamemodes: { any: t.gamemodes.map((g) => g.toLowerCase()) } }
			: {}),
	});
}

export interface BuiltTask {
	data: TaskTargets & {
		classes: string[];
		code: string;
		gamemodes: string[];
		maps: string[];
		teams: string[];
	};
	description: string;
	filter: LawFilter;
	goal: number;
	lawModuleId: Id;
}

/**
 * Validate the designer's tasks against the allowlist, goal ranges and
 * catalogs. `word` names one of them in the errors ("Contract 2: ...").
 */
export async function buildTasks(
	tasks: PlayerContractTaskInput[],
	runLimitHours: number,
	word = "Task"
): Promise<BuiltTask[]> {
	const [options, maps, gamemodes, servers] = await Promise.all([
		lawOptions(),
		knownMaps(),
		knownGamemodes(),
		knownServers(),
	]);
	const byCode = new Map(options.map((o) => [o.code, o]));
	const mapSet = new Map(maps.map((m) => [m.toLowerCase(), m]));
	const modeSet = new Map(gamemodes.map((g) => [g.toLowerCase(), g]));
	return tasks.map((input, i) => {
		const n = `${word} ${i + 1}`;
		const option = byCode.get(input.code);
		if (!(option && isTracked(option.code, gamemodes))) {
			throw contractInvalid(`${n}: this objective is not available.`, "code");
		}
		const range = playerContractGoalRange(option.class, runLimitHours);
		if (input.goal < range.min || input.goal > range.max) {
			throw contractInvalid(
				`${n}: the goal must be between ${range.min.toLocaleString("en-US")} and ${range.max.toLocaleString("en-US")}.`,
				"goal"
			);
		}
		const t: PlayerContractTaskInput = {
			...input,
			classes: [...new Set(input.classes)],
			gamemodes: [...new Set(input.gamemodes)].map((g) => {
				const known = modeSet.get(g.toLowerCase());
				if (!known) {
					throw contractInvalid(`${n}: unknown gamemode "${g}".`, "gamemodes");
				}
				return known;
			}),
			maps: [...new Set(input.maps)].map((m) => {
				const known = mapSet.get(m.toLowerCase());
				if (!known) {
					throw contractInvalid(`${n}: unknown map "${m}".`, "maps");
				}
				return known;
			}),
			teams: [...new Set(input.teams)],
		};
		const targets = checkTargets(n, t, servers);
		const named = { ...t, ...targets };
		const deaf = t.gamemodes.find((g) => !gamemodeTracks(g, t.code));
		if (deaf) {
			throw contractInvalid(
				`${n}: ${deaf} servers cannot count "${option.label}". Choose another objective or gamemode.`,
				"gamemodes"
			);
		}
		return {
			data: {
				...targets,
				classes: t.classes,
				code: t.code,
				gamemodes: t.gamemodes,
				maps: t.maps,
				teams: t.teams,
			},
			description: playerContractTaskName(i, named),
			filter: taskFilter(t),
			goal: t.goal,
			lawModuleId: option.moduleId,
		};
	});
}
