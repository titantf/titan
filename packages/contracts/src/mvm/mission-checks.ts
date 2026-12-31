// Live checks and the credits summary of a Mission Maker document (#919).
// Errors stop a mission from working on the server; warnings point at what
// is likely a mistake. A key the stock game does not know is a warning
// unless the mission is marked as needing rafmod, whose keys it adds.

import type { CheckField, CheckFix } from "./check-fix";
import { childText, type KvNode } from "./keyvalues";
import {
	type Mission,
	type MissionEntry,
	type Spawner,
	STOCK_BASES,
	type Wave,
	type WaveSpawn,
} from "./mission";
import {
	type Doubt,
	settingDoubts,
	squadDoubts,
	supportDoubts,
	waveDoubts,
} from "./mission-doubts";
import { type BlockKind, lowerSet, nonStockKeys } from "./stock-keys";
import { templateLoops } from "./template-loops";

/** The wave, squad or support mission a check is about, by id. */
export interface Place {
	entryId?: string;
	spawnId?: string;
	waveId?: string;
}

export interface Check extends Place {
	/** The message without the place, for the card it is shown on. */
	detail: string;
	/** The setting it is about; without one it is about the whole block. */
	field?: CheckField;
	/** What one tap can put right, where that is safe. */
	fix?: CheckFix;
	/** The key it is about, when that is one the editor has no field for. */
	key?: string;
	level: "error" | "warning";
	/** The whole message, place first. */
	message: string;
}

/** Where a block sits: its ids and what the message calls it. */
export interface Where extends Place {
	name: string;
}

export function checkAt(
	{ name, ...place }: Where,
	level: Check["level"],
	detail: string,
	about: Pick<Check, "field" | "fix" | "key"> = {}
): Check {
	return { ...place, ...about, detail, level, message: `${name}: ${detail}` };
}

const doubtsAt = (where: Where, doubts: readonly Doubt[]): Check[] =>
	doubts.map(({ detail, field, fix, level }) =>
		checkAt(where, level ?? "warning", detail, { field, fix })
	);

const missionError = (message: string, field: CheckField): Check => ({
	detail: message,
	field,
	level: "error",
	message,
});

/** The mission as a whole. */
export const SETTINGS: Where = { name: "Mission settings" };

export const waveWhere = (w: number, wave: Wave): Where => ({
	name: `Wave ${w + 1}`,
	waveId: wave.id,
});

export const spawnWhere = (w: number, wave: Wave, spawn: WaveSpawn): Where => ({
	name: `Wave ${w + 1}, ${spawnLabel(wave, spawn)}`,
	spawnId: spawn.id,
	waveId: wave.id,
});

export const entryWhere = (m: number, entry: MissionEntry): Where => ({
	entryId: entry.id,
	name: `Support mission ${m + 1}`,
});

// The game reads a wait of "10s" as 10, as one of Valve's missions has it.
const NUMBER = /^-?\d+(?:\.\d+)?s?$/;
const isNumberOrBlank = (value: string) =>
	value.trim() === "" || NUMBER.test(value.trim());

const SPAWN_NUMBERS = [
	["How many", "totalCount"],
	["Alive at once", "maxActive"],
	["Arrive together", "spawnCount"],
	["First wait", "waitBeforeStarting"],
	["Wait between groups", "waitBetweenSpawns"],
	["Credits", "totalCurrency"],
] as const;

const NUMBER_START = /^-?\d+(?:\.\d+)?/;

type NumberKey = "health" | "scale" | (typeof SPAWN_NUMBERS)[number][1];

/** Numbers a mission can do without: the game has its own for them. */
const CAN_BE_BLANK: ReadonlySet<NumberKey> = new Set<NumberKey>([
	"health",
	"scale",
	"totalCurrency",
	"waitBeforeStarting",
	"waitBetweenSpawns",
]);

/** "10abc" is 10, as the game reads it; other text can go if it may. */
function numberCheck(
	where: Where,
	name: string,
	field: NumberKey,
	value: string
): Check[] {
	if (isNumberOrBlank(value)) {
		return [];
	}
	const start = NUMBER_START.exec(value.trim())?.[0];
	const patch: Partial<Record<NumberKey, string>> = { [field]: start ?? "" };
	const label = start ? `Use ${start}` : "Leave it out";
	const fix: CheckFix =
		field === "health" || field === "scale"
			? { label, on: "robot", patch }
			: { label, on: "squad", patch };
	const canFix = start !== undefined || CAN_BE_BLANK.has(field);
	return [
		checkAt(where, "error", `${name} is not a number`, {
			field,
			fix: canFix ? fix : undefined,
		}),
	];
}

/** Every `extra` list in the mission with the kind of block it sits in. */
export function extras(
	mission: Mission
): { extra: KvNode[]; kind: BlockKind; where: Where }[] {
	const out: { extra: KvNode[]; kind: BlockKind; where: Where }[] = [
		{
			extra: mission.extra,
			kind: "schedule",
			where: SETTINGS,
		},
	];
	const spawner = (s: Spawner | null, where: Where) => {
		if (s?.kind === "bot") {
			out.push({ extra: s.extra, kind: "bot", where });
		} else if (s?.kind === "tank") {
			out.push({ extra: s.extra, kind: "tank", where });
		}
	};
	for (const [w, wave] of mission.waves.entries()) {
		out.push({ extra: wave.extra, kind: "wave", where: waveWhere(w, wave) });
		for (const spawn of wave.spawns) {
			const where = spawnWhere(w, wave, spawn);
			out.push({ extra: spawn.extra, kind: "waveSpawn", where });
			spawner(spawn.spawner, where);
		}
	}
	for (const [m, entry] of mission.missions.entries()) {
		const where = entryWhere(m, entry);
		out.push({ extra: entry.extra, kind: "mission", where });
		spawner(entry.spawner, where);
	}
	return out;
}

/** "Spawn 2" or the WaveSpawn's own name. */
export function spawnLabel(wave: Wave, spawn: WaveSpawn): string {
	return spawn.name.trim() || `Spawn ${wave.spawns.indexOf(spawn) + 1}`;
}

/** The names the mission's own templates and its spawners' templates use. */
function templateNames(mission: Mission): Set<string> {
	return new Set(mission.templates.map((node) => node.key.toLowerCase()));
}

/** The names TF2's own robot files give their templates. */
const STOCK_TEMPLATE = /^T_TFBot_/i;

function botChecks(
	spawner: Spawner | null,
	where: Where,
	mission: Mission
): Check[] {
	if (spawner?.kind !== "bot") {
		return [];
	}
	const checks: Check[] = [];
	const template = spawner.template.trim();
	if (!(spawner.botClass || template)) {
		checks.push(
			checkAt(where, "error", "pick a class or a template", {
				field: "spawner",
			})
		);
	}
	const known = templateNames(mission);
	if (
		template &&
		mission.bases.length === 0 &&
		!known.has(template.toLowerCase())
	) {
		checks.push(
			checkAt(
				where,
				"error",
				`template ${template} is not in this mission's templates`,
				{
					field: "spawner",
					fix: STOCK_TEMPLATE.test(template)
						? {
								label: "Read TF2's robot files",
								on: "mission",
								patch: { bases: [...STOCK_BASES] },
							}
						: undefined,
				}
			)
		);
	}
	return [
		...checks,
		...numberCheck(where, "Health", "health", spawner.health),
		...numberCheck(where, "Size", "scale", spawner.scale),
	];
}

/** What sends something without a robot or tank of ours: Rafmod's spawners. */
const OTHER_SPAWNERS = lowerSet([
	"BotNPC",
	"HalloweenBoss",
	"PointTemplate",
	"SentryGun",
	"Tank",
	"Template",
	"TFBot",
]);

const sendsOther = (extra: readonly KvNode[]) =>
	extra.some(({ key }) => OTHER_SPAWNERS.has(key.toLowerCase()));

/** The spawn point nearly every map has. */
const USUAL_POINT = "spawnbot";

/** The most robots a server has room for. */
const MAX_ALIVE = 22;

/** The room for robots, which a mission with Rafmod can set itself. */
function roomFor({ extra }: Mission): number {
	const own = Number(childText(extra, "RobotLimit"));
	return own > 0 ? own : MAX_ALIVE;
}

/** How many come, how many of them at once, and in groups of how many. */
function countChecks(spawn: WaveSpawn, where: Where, room: number): Check[] {
	const checks: Check[] = [];
	const group = Number(spawn.spawnCount || 1);
	const maxActive = Number(spawn.maxActive || 999);
	if (group > room) {
		const fits = Math.min(room, maxActive);
		checks.push(
			checkAt(
				where,
				"error",
				`more arrive together than a server has room for (${room}), so nothing spawns`,
				{
					field: "spawnCount",
					fix:
						Number.isInteger(fits) && fits > 0
							? {
									label: `${fits} at a time`,
									on: "squad",
									patch: { spawnCount: `${fits}` },
								}
							: undefined,
				}
			)
		);
	} else if (group > maxActive) {
		checks.push(
			checkAt(
				where,
				"error",
				"more arrive together than may be alive at once, so nothing spawns",
				{
					field: "maxActive",
					fix: Number.isInteger(group)
						? {
								label: `Allow ${group} at once`,
								on: "squad",
								patch: { maxActive: `${group}` },
							}
						: undefined,
				}
			)
		);
	}
	const total = Number(spawn.totalCount || 0);
	if (total > 0 && group > 0 && total % group !== 0) {
		const whole = Math.ceil(total / group) * group;
		checks.push(
			checkAt(
				where,
				"warning",
				"the total does not divide by how many arrive together, so the last group is smaller",
				{
					field: "totalCount",
					fix: Number.isInteger(whole)
						? {
								label: `Send ${whole}`,
								on: "squad",
								patch: { totalCount: `${whole}` },
							}
						: undefined,
				}
			)
		);
	}
	return checks;
}

function spawnChecks(
	spawn: WaveSpawn,
	where: Where,
	mission: Mission
): Check[] {
	const checks: Check[] = [];
	if (!(spawn.spawner || sendsOther(spawn.extra))) {
		checks.push(
			checkAt(where, "error", "add a robot or a tank to spawn", {
				field: "spawner",
			})
		);
	}
	const needsWhere = spawn.spawner && spawn.spawner.kind !== "tank";
	if (needsWhere && spawn.where.every((w) => !w.trim())) {
		checks.push(
			checkAt(where, "error", "pick at least one spawn point", {
				field: "where",
				fix: {
					label: `Use ${USUAL_POINT}`,
					on: "squad",
					patch: { where: [USUAL_POINT] },
				},
			})
		);
	}
	return [
		...checks,
		...SPAWN_NUMBERS.flatMap(([label, field]) =>
			numberCheck(where, label, field, spawn[field])
		),
		...countChecks(spawn, where, roomFor(mission)),
		...botChecks(spawn.spawner, where, mission),
	];
}

const NEEDS_RAFMOD: CheckFix = {
	label: "Needs Rafmod",
	on: "mission",
	patch: { needsRafmod: true },
};

/** The same checks, errors first. */
export function errorsFirst(checks: readonly Check[]): Check[] {
	const rank = (check: Check) => (check.level === "error" ? 0 : 1);
	return [...checks].sort((a, b) => rank(a) - rank(b));
}

/** Everything that is wrong or doubtful in the mission, errors first. */
export function checkMission(mission: Mission): Check[] {
	const checks: Check[] = [];
	if (!mission.map.trim()) {
		checks.push(missionError("Pick the map the mission is for", "map"));
	}
	if (mission.waves.length === 0) {
		checks.push(missionError("Add at least one wave", "waves"));
	}
	checks.push(
		...templateLoops(mission.templates).map((detail) =>
			checkAt(SETTINGS, "error", detail)
		)
	);
	for (const { detail } of settingDoubts(mission)) {
		checks.push(checkAt(SETTINGS, "warning", detail, { field: "extra" }));
	}
	for (const [w, wave] of mission.waves.entries()) {
		const hasOther = sendsOther(wave.extra);
		if (wave.spawns.length === 0 && !hasOther) {
			checks.push(checkAt(waveWhere(w, wave), "error", "sends nothing yet"));
		}
		checks.push(...doubtsAt(waveWhere(w, wave), waveDoubts(wave, hasOther)));
		for (const spawn of wave.spawns) {
			const where = spawnWhere(w, wave, spawn);
			checks.push(
				...spawnChecks(spawn, where, mission),
				...doubtsAt(where, squadDoubts(wave, spawn, mission))
			);
		}
	}
	for (const [m, entry] of mission.missions.entries()) {
		const where = entryWhere(m, entry);
		if (!(entry.spawner || sendsOther(entry.extra))) {
			checks.push(
				checkAt(where, "error", "add a robot to send", { field: "spawner" })
			);
		}
		checks.push(
			...botChecks(entry.spawner, where, mission),
			...doubtsAt(where, supportDoubts(entry, mission))
		);
	}
	if (!mission.needsRafmod) {
		for (const { extra, kind, where } of extras(mission)) {
			for (const key of nonStockKeys(kind, extra)) {
				checks.push(
					checkAt(
						where,
						"warning",
						`${key} is not one of the game's own settings, so a server without Rafmod may not load the mission`,
						{ field: "extra", fix: NEEDS_RAFMOD, key }
					)
				);
			}
		}
	}
	return errorsFirst(checks);
}

/** Whether any block holds a key only rafmod reads. */
export function usesNonStockKeys(mission: Mission): boolean {
	return extras(mission).some(
		({ extra, kind }) => nonStockKeys(kind, extra).length > 0
	);
}

export interface WaveSummary {
	credits: number;
	robots: number;
	tanks: number;
}

const amount = (value: string) => {
	const n = Number(value);
	return Number.isFinite(n) ? n : 0;
};

/** Robots, tanks and credits of each wave, for the summary. */
export function summarizeWave(wave: Wave): WaveSummary {
	let credits = 0;
	let robots = 0;
	let tanks = 0;
	for (const spawn of wave.spawns) {
		credits += amount(spawn.totalCurrency);
		const count = amount(spawn.totalCount || "1");
		if (spawn.spawner?.kind === "tank") {
			tanks += count;
		} else if (spawn.support === "off") {
			robots += count;
		}
	}
	return { credits, robots, tanks };
}
