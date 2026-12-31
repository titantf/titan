// Whether a mission may go to Titan's game servers (#1490). A mission is
// player input that a server runs, and rafmod's keys can run scripts, load
// files and fire map inputs. So every key must be on the list of
// ./mission-rules, every value must look like what the key takes, and only the
// template files TF2 ships may be named. Run it before `exportPop` and
// `checkMission`: it also refuses a mission too big or too deep to walk.
import { childText, isKey, type KvNode } from "./keyvalues";
import { type Mission, SHIPPED_BASES } from "./mission";
import type { Check } from "./mission-checks";
import {
	type BlockKind,
	type RelayRule,
	ruleOf,
	type ValueRule,
	valueProblem,
} from "./mission-rules";
import { scheduleNodes } from "./pop-export";
import { templateLoops } from "./template-loops";

const MAX_DEPTH = 14;
const MAX_NODES = 20_000;
const MAX_WAVES = 100;
const MAX_WAVE_SPAWNS = 2000;
const MAX_TEMPLATES = 500;
/** Problems answered at once. */
const MAX_PROBLEMS = 50;
/** How much of a key or name a message repeats. */
const SHOWN = 60;

/** Why a key of this kind is refused, for the maker. */
const REASONS: readonly (readonly [RegExp, string])[] = [
	[/^precache|^preload|^customscriptsound/, "a mission cannot load files"],
	[/lua|script|^onwave/, "a mission cannot run scripts"],
	[/^customupgradesfile$/, "a mission cannot bring its own upgrades"],
	[/^customnavfile$/, "a mission cannot bring its own navigation file"],
	[/template/, "a mission cannot spawn things of its own into the map"],
	[/output$|^connections$|input/, "a mission cannot control the map"],
];
const NOT_LISTED = "it is not a key Titan's servers accept";

const problem = (where: string, detail: string): Check => ({
	detail,
	level: "error",
	message: `${where}: ${detail}`,
});

const SETTINGS = "Mission settings";

/** The template file TF2 ships under this name, as the game writes it. */
export const stockBase = (name: string): string | null =>
	SHIPPED_BASES.find((base) => base === name.trim().toLowerCase()) ?? null;

/** Why the mission is too big to check, or null. */
function sizeProblem(mission: Mission, nodes: readonly KvNode[]) {
	const spawns = mission.waves.reduce((sum, w) => sum + w.spawns.length, 0);
	if (mission.waves.length > MAX_WAVES) {
		return `a mission has ${MAX_WAVES} waves at most`;
	}
	if (spawns > MAX_WAVE_SPAWNS) {
		return `a mission has ${MAX_WAVE_SPAWNS} groups of robots at most`;
	}
	if (mission.templates.length > MAX_TEMPLATES) {
		return `a mission has ${MAX_TEMPLATES} templates at most`;
	}
	let count = 0;
	let level: KvNode[] = [...nodes];
	for (let depth = 1; level.length > 0; depth += 1) {
		count += level.length;
		if (depth > MAX_DEPTH) {
			return "blocks are nested too deep";
		}
		if (count > MAX_NODES) {
			return "the mission has too many lines";
		}
		level = level.flatMap(({ value }) =>
			typeof value === "string" ? [] : value
		);
	}
	return null;
}

/** What a message calls a block: the nth of its key in its parent. */
function nameOf(node: KvNode, nth: number, kind: BlockKind, where: string) {
	if (kind === "templates") {
		return `Template ${node.key}`;
	}
	if (kind === "schedule") {
		if (isKey(node, "Wave")) {
			return `Wave ${nth}`;
		}
		return isKey(node, "Mission") ? `Support mission ${nth}` : where;
	}
	if (kind !== "wave" || typeof node.value === "string") {
		return where;
	}
	const name = childText(node.value, "Name").trim().slice(0, SHOWN);
	return `${where}, ${name || `Spawn ${nth}`}`;
}

/** Whether an output only triggers `target`, as Valve's missions write it. */
function isRelay(node: KvNode, target: string): boolean {
	const nodes = typeof node.value === "string" ? [] : node.value;
	return (
		nodes.length === 2 &&
		childText(nodes, "Target").toLowerCase() === target &&
		childText(nodes, "Action").toLowerCase() === "trigger"
	);
}

/** The one relay of the map each of these outputs may trigger. */
const RELAYS: Readonly<Record<RelayRule, string>> = {
	deadRelay: "boss_dead_relay",
	deployRelay: "boss_deploy_relay",
	doneRelay: "wave_finished_relay",
	startRelay: "wave_start_relay",
};

const isRelayRule = (rule: ValueRule): rule is RelayRule =>
	typeof rule === "string" && rule in RELAYS;

/** Why a key without a rule is refused in a block of this kind. */
function refusal(kind: BlockKind, key: string): string {
	const shown = key.slice(0, SHOWN);
	if (kind === "characterAttributes" || kind === "itemAttributes") {
		return `the attribute "${shown}" is not one Titan's servers accept`;
	}
	if (kind === "templates" || kind === "events") {
		return `"${shown}" is not a name a block can have`;
	}
	const why = REASONS.find(([pattern]) => pattern.test(key.toLowerCase()))?.[1];
	return `${shown} is not allowed: ${why ?? NOT_LISTED}`;
}

/** Why this key is refused in a block of this kind, or null. */
function nodeProblem(
	node: KvNode,
	kind: BlockKind,
	rule: ValueRule | null
): string | null {
	if (!rule) {
		return refusal(kind, node.key);
	}
	const key = node.key.slice(0, SHOWN);
	if (isRelayRule(rule)) {
		return isRelay(node, RELAYS[rule])
			? null
			: `${key} may only trigger ${RELAYS[rule]}: a mission cannot control the map`;
	}
	if (typeof rule === "object" && "block" in rule) {
		return typeof node.value === "string" ? `${key} must be a block` : null;
	}
	if (typeof node.value !== "string") {
		return `${key} must be a value, not a block`;
	}
	const wrong = valueProblem(rule, node.value);
	return wrong ? `${key} ${wrong}` : null;
}

/** Checks a block's keys and values, then the blocks inside it. */
function walk(
	kind: BlockKind,
	nodes: readonly KvNode[],
	where: string,
	found: Check[]
): void {
	const seen = new Map<string, number>();
	for (const node of nodes) {
		if (found.length >= MAX_PROBLEMS) {
			return;
		}
		const lower = node.key.toLowerCase();
		const nth = (seen.get(lower) ?? 0) + 1;
		seen.set(lower, nth);
		const rule = ruleOf(kind, node.key);
		const wrong = nodeProblem(node, kind, rule);
		if (wrong) {
			found.push(problem(where, wrong));
		} else if (
			rule &&
			typeof rule === "object" &&
			"block" in rule &&
			typeof node.value !== "string"
		) {
			walk(rule.block, node.value, nameOf(node, nth, kind, where), found);
		}
	}
}

/**
 * Everything that keeps the mission off Titan's servers, as errors; empty when
 * it may go to review.
 */
export function missionSafetyChecks(mission: Mission): Check[] {
	const nodes = scheduleNodes(mission);
	const size = sizeProblem(mission, nodes);
	if (size) {
		return [problem(SETTINGS, size)];
	}
	const found = mission.bases
		.filter((base) => !stockBase(base))
		.slice(0, MAX_PROBLEMS)
		.map((base) =>
			problem(
				SETTINGS,
				`the template file ${base.slice(0, SHOWN)} is not allowed: only ${SHIPPED_BASES.join(", ")}. Open the mission again together with that file to put its robots in`
			)
		);
	for (const loop of templateLoops(mission.templates)) {
		if (found.length < MAX_PROBLEMS) {
			found.push(problem(SETTINGS, loop));
		}
	}
	walk("schedule", nodes, SETTINGS, found);
	return found;
}
