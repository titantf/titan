// How a challenge of an ended theme becomes a job (#1411), as pure rules: the
// most a job may ask of each goal (an evening of play, so it fits the job's
// time limit), the texts with the new number, what it pays, and which
// challenges cannot become a job because their goal only counts in an event
// or in a mode Titan does not run. ./theme-jobs.ts writes the jobs.
import { namedModes } from "@hype/contracts/law-fit";
import { contractWords } from "@hype/contracts/law-words";
import type { LawFilter } from "@hype/game-contract";

interface ThemeGoal {
	/** The most a job asks for. */
	cap: number;
	/** What is counted: one of them, and several. */
	units: readonly [one: string, many: string];
}

const goal = (cap: number, one: string, many = `${one}s`): ThemeGoal => ({
	cap,
	units: [one, many],
});

/** Goals a job can ask for, by LAW code. A code not listed is never a job. */
export const THEME_GOALS: Readonly<Record<string, ThemeGoal>> = {
	absorb_damage: goal(15_000, "damage taken", "damage taken"),
	assist: goal(100, "assist"),
	assist_crit: goal(30, "crit assist"),
	boss_damage: goal(20_000, "boss damage", "boss damage"),
	capture_block: goal(12, "blocked capture"),
	capture_flag: goal(8, "captured flag"),
	capture_point: goal(25, "captured point"),
	collect_gargoyle: goal(5, "gargoyle"),
	collect_money: goal(10_000, "credit collected", "credits collected"),
	collect_soul: goal(60, "soul"),
	collect_tombstone: goal(5, "tombstone"),
	complete_ma_episode: goal(2, "episode"),
	complete_mission: goal(3, "mission"),
	complete_quest: goal(5, "daily contract"),
	damage: goal(60_000, "damage", "damage"),
	damage_skeleton: goal(15_000, "skeleton damage", "skeleton damage"),
	damage_supplydrop: goal(5000, "supply drop damage", "supply drop damage"),
	damage_tank: goal(30_000, "tank damage", "tank damage"),
	defeat_boss: goal(5, "boss", "bosses"),
	defeat_hhh: goal(3, "boss", "bosses"),
	defeat_merasmus: goal(3, "boss", "bosses"),
	defeat_monoculus: goal(3, "boss", "bosses"),
	deflect: goal(40, "reflected projectile"),
	deploy_banner: goal(20, "banner"),
	deploy_ubercharge: goal(20, "ÜberCharge"),
	destroy_building: goal(30, "building"),
	destroy_tank: goal(5, "tank"),
	direct_projectile: goal(60, "direct hit"),
	dominate: goal(8, "domination"),
	extinguish: goal(15, "teammate put out", "teammates put out"),
	headshot_damage: goal(10_000, "headshot damage", "headshot damage"),
	heal: goal(20_000, "health", "health"),
	ignite: goal(80, "enemy set on fire", "enemies set on fire"),
	kill: goal(300, "kill"),
	kill_airborne: goal(25, "airborne kill"),
	kill_all: goal(300, "kill"),
	kill_bomb_carrier: goal(20, "bomb carrier"),
	kill_capper: goal(30, "kill"),
	kill_crit: goal(80, "crit kill"),
	kill_environment: goal(5, "environment kill"),
	kill_minicrit: goal(60, "mini-crit kill"),
	kill_sentry: goal(80, "sentry kill"),
	kill_skeleton: goal(60, "skeleton"),
	pickup_crumpkin: goal(20, "pumpkin"),
	play_round: goal(20, "round"),
	play_time: goal(240, "minute"),
	play_wave: goal(20, "wave"),
	pumpkin_grab: goal(20, "pumpkin"),
	reset_bomb: goal(8, "bomb reset"),
	resist_damage: goal(10_000, "damage resisted", "damage resisted"),
	revive_player: goal(20, "revive"),
	rocket_jump_land: goal(60, "rocket jump"),
	sap_building: goal(30, "building sapped", "buildings sapped"),
	sf_escape: goal(4, "escape"),
	sf_finditem: goal(20, "page"),
	sticky_jump_land: goal(60, "sticky jump"),
	stomp: goal(8, "stomp"),
	stun: goal(20, "stun"),
	teleport: goal(40, "teleport"),
	top_damage: goal(10, "round in the top three", "rounds in the top three"),
	use_powerup: goal(20, "power-up"),
	win_round: goal(10, "round"),
	win_wave: goal(14, "wave"),
	xp: goal(10_000, "XP", "XP"),
};

/** The most kills of real players a job asks for: robots fall much faster. */
const HUMAN_KILLS_CAP = 60;
const KILL_CODES = new Set(["kill", "kill_all"]);

/** Goals that only count during a holiday, by LAW code. */
const HOLIDAY_GOALS = new Set([
	"collect_gargoyle",
	"collect_soul",
	"collect_tombstone",
	"damage_skeleton",
	"defeat_hhh",
	"defeat_merasmus",
	"defeat_monoculus",
	"kill_skeleton",
	"pickup_crumpkin",
	"pumpkin_grab",
]);
/** Ghost Town drops its souls all year (season-pack.ts GHOST_TOWN). */
const GHOST_TOWN = /ghost_town/iu;
const HALLOWEEN = /hallow|_event\b|_event_|helltower|necropolis|spooky/iu;
const CHRISTMAS = /christmas|xmas|smissmas/iu;

/** Modes Titan's servers run (sm_servertype); a goal in another never counts. */
const RUNNING_MODES =
	/mvm|mann vs|machine attacks|slender fortress|freak fortress|saxton hale/iu;

const mapsOf = (filter: LawFilter) =>
	(filter.maps?.any ?? []).map((rule) => rule.pattern).join(" ");

/** The holiday a goal is limited to, or undefined when it counts all year. */
export function holidayOf(
	code: string,
	filter: LawFilter
): "christmas" | "halloween" | undefined {
	const maps = mapsOf(filter);
	if (CHRISTMAS.test(maps)) {
		return "christmas";
	}
	const seasonal = HOLIDAY_GOALS.has(code) && !GHOST_TOWN.test(maps);
	return seasonal || HALLOWEEN.test(maps) ? "halloween" : undefined;
}

/** Why a challenge cannot become a job, or null when it can. */
export function whyNotAJob(code: string, filter: LawFilter): string | null {
	if (!THEME_GOALS[code]) {
		return `no job goal for "${code}"`;
	}
	const modes = namedModes(filter.gamemodes?.any); // none for "*", every mode
	if (modes.length > 0 && !modes.some((mode) => RUNNING_MODES.test(mode))) {
		return `only counts in ${modes.join(", ")}`;
	}
	return null;
}

/** What a job pays by how much of an evening's goal it asks for. */
const PAY = [
	{ level: 1, rewards: { credits: 1, xp: 300 }, upTo: 0.12 },
	{ level: 1, rewards: { credits: 2, xp: 800 }, upTo: 0.4 },
	{ level: 2, rewards: { credits: 5, xp: 2500 }, upTo: 1 },
] as const;
const DAY_SECONDS = 86_400;

const grouped = (n: number) => n.toLocaleString("en-US");
/** The ways a text writes a goal: "2,020", "2020", and minutes as hours. */
const written = (n: number, code: string): string[] => [
	grouped(n),
	String(n),
	...(code === "play_time" && n >= 60 && n % 60 === 0
		? [`${n / 60} hours`]
		: []),
];

/** `text` with the old goal replaced, or null when it does not name it. */
export function renumber(
	text: string,
	from: number,
	to: number,
	code: string
): string | null {
	const next = written(to, code);
	for (const [i, old] of written(from, code).entries()) {
		const found = new RegExp(`(?<![\\d,.])${old}(?![\\d]|[,.]\\d)`, "u");
		if (found.test(text)) {
			const fallback = `${grouped(to)} minutes`;
			return text.replace(found, i === 2 ? (next[2] ?? fallback) : grouped(to));
		}
	}
	return null;
}

export interface ThemeChallenge {
	code: string;
	description: string;
	filter: LawFilter;
	name: string;
	points: number;
}

export interface ThemeJobPlan {
	event?: "christmas" | "halloween";
	goal: number;
	level: number;
	name: string;
	rewards: { credits: number; xp: number };
	/** The goal line on the card. */
	task: string;
	timeLimitSeconds: number;
}

const TASK_MAX = 200;

/** The job of a challenge `whyNotAJob` lets through. */
export function planThemeJob(challenge: ThemeChallenge): ThemeJobPlan {
	const { code, description, filter, points } = challenge;
	const { cap: most, units } = THEME_GOALS[code] as ThemeGoal;
	const humans = filter.target?.kind === "human" && KILL_CODES.has(code);
	const cap = humans ? HUMAN_KILLS_CAP : most;
	const asked = Math.max(1, Math.round(points));
	const wanted = Math.min(asked, cap);
	const pay = PAY.find((step) => wanted / cap <= step.upTo) ?? PAY[2];
	const original = challenge.name.trim();
	const renamed = renumber(original, asked, wanted, code);
	const name = renamed ?? original;
	const unit = units[wanted === 1 ? 0 : 1];
	const counted = renamed ?? `${name}: ${grouped(wanted)} ${unit}`;
	const line = description.trim().replaceAll(/\s+/gu, " ");
	// The staff's own words, unless they name a goal the job does not ask for.
	const kept = wanted === asked ? line : renumber(line, asked, wanted, code);
	return {
		event: holidayOf(code, filter),
		goal: wanted,
		level: pay.level,
		name: contractWords(name),
		rewards: { ...pay.rewards },
		task: contractWords(kept || counted).slice(0, TASK_MAX),
		timeLimitSeconds: pay.level * DAY_SECONDS,
	};
}
