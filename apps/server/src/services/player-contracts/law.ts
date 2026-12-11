// Titan Law for player contracts: the designer's options (the allowlisted law
// modules that exist in law_modules, the maps and gamemodes the server
// list knows, classes and teams) and the server-side build of every task:
// module from the allowlist, goal inside the class range, and a structured
// LawFilter limited to class, team, map and gamemode (no legacy parameter
// strings, conditions, streaks or timers).
import type {
	PlayerContractLawCode,
	PlayerContractTaskInput,
} from "@hype/contracts/player-contracts";
import {
	isPlayerContractLawCode,
	PLAYER_CONTRACT_LAW,
	playerContractGoalRange,
	playerContractTaskName,
} from "@hype/contracts/player-contracts";
import type { mongoose } from "@hype/db";
import { LawModuleModel } from "@hype/db";
import type { LawFilter } from "@hype/game-contract";
import { LawFilterSchema } from "@hype/game-contract";

import { knownGamemodes, knownMaps } from "./catalog";
import { contractInvalid } from "./errors";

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

/** The structured filter of a task (only class, team, map and gamemode). */
export function taskFilter(t: PlayerContractTaskInput): LawFilter {
	const self: Record<string, unknown> = {};
	if (t.classes.length > 0) {
		self.classes = [...new Set(t.classes)];
	}
	if (t.teams.length === 1) {
		self.teams = t.teams;
	}
	return LawFilterSchema.parse({
		v: 1,
		...(Object.keys(self).length > 0 ? { self } : {}),
		...(t.maps.length > 0
			? {
					maps: {
						any: t.maps.map((pattern) => ({
							caseSensitive: false,
							match: "exact",
							pattern,
						})),
					},
				}
			: {}),
		...(t.gamemodes.length > 0
			? { gamemodes: { any: t.gamemodes.map((g) => g.toLowerCase()) } }
			: {}),
	});
}

export interface BuiltTask {
	data: {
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

/** Validate the designer's tasks against the allowlist, goal ranges and catalogs. */
export async function buildTasks(
	tasks: PlayerContractTaskInput[],
	runLimitHours: number
): Promise<BuiltTask[]> {
	const [options, maps, gamemodes] = await Promise.all([
		lawOptions(),
		knownMaps(),
		knownGamemodes(),
	]);
	const byCode = new Map(options.map((o) => [o.code, o]));
	const mapSet = new Map(maps.map((m) => [m.toLowerCase(), m]));
	const modeSet = new Map(gamemodes.map((g) => [g.toLowerCase(), g]));
	return tasks.map((input, i) => {
		const n = `Task ${i + 1}`;
		const option = byCode.get(input.code);
		if (!option) {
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
		return {
			data: {
				classes: t.classes,
				code: t.code,
				gamemodes: t.gamemodes,
				maps: t.maps,
				teams: t.teams,
			},
			description: playerContractTaskName(i, t),
			filter: taskFilter(t),
			goal: t.goal,
			lawModuleId: option.moduleId,
		};
	});
}
