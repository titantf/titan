/**
 * Player contracts (paid jobs players design in the Workshop, /api/player-contracts):
 * every limit the server enforces and the designer shows, in one place. Zod
 * free and import free, so client bundles can read the limits directly.
 *
 * The server re-checks every value; the web reads them only to show live
 * limits and the cost summary.
 */

/** Gates, money, slots, text and timing limits. Money is in cents. */
export const PLAYER_CONTRACT_LIMITS = {
	/** Author gates: level, account age (oldest known join date). */
	authorMinAccountDays: 14,
	authorMinLevel: 10,
	/** Completer gates. */
	completerMinAccountDays: 7,
	completerMinLevel: 5,
	/** Funded pool per author per UTC day (sum of pools created that day). */
	dailyFundedMaxCents: 2_000_000,
	descriptionMax: 300,
	durationMaxDays: 14,
	durationMinDays: 1,
	/** Listing fee: 10% of the pool, at least $1. Burned (credit sink). */
	feeMinCents: 100,
	feePercent: 10,
	/** Maps and gamemodes a task filter may name. */
	filterMaxGamemodes: 5,
	filterMaxMaps: 5,
	/** Open = pending review or live. */
	maxOpenPerAuthor: 3,
	nameMax: 60,
	nameMin: 3,
	/** One completer is paid at most this often per author per rolling window. */
	payoutsPerCompleterPerAuthor: 3,
	payoutWindowDays: 7,
	poolMaxCents: 1_000_000,
	/** Pending contracts without a review are rejected (full refund) after this. */
	reviewTimeoutHours: 72,
	/** Reward per completion: whole dollars from $1 to $1,000. */
	rewardMaxCents: 100_000,
	rewardMinCents: 100,
	/** Per-run time limit, whole hours (1 hour to 3 days). */
	runLimitMaxHours: 72,
	runLimitMinHours: 1,
	slotsMax: 25,
	slotsMin: 1,
	tasksMax: 5,
	tasksMin: 1,
	/** Approved contracts an author needs (and no takedown in the window) to skip review. */
	trustedApprovedCount: 3,
	trustedTakedownFreeDays: 90,
} as const;

export const PLAYER_CONTRACT_STATUSES = [
	"pending",
	"live",
	"ended",
	"cancelled",
	"rejected",
	"taken_down",
] as const;
export type PlayerContractStatus = (typeof PLAYER_CONTRACT_STATUSES)[number];

/** Board sort orders. */
export const PLAYER_CONTRACT_SORTS = [
	"newest",
	"reward",
	"slots",
	"ending",
] as const;
export type PlayerContractSort = (typeof PLAYER_CONTRACT_SORTS)[number];

/** Admin queue tabs. */
export const PLAYER_CONTRACT_QUEUES = [
	"pending",
	"live",
	"reported",
	"ended",
] as const;
export type PlayerContractQueue = (typeof PLAYER_CONTRACT_QUEUES)[number];

/** The nine classes a task may be limited to (same ids as the LawFilter). */
export const PLAYER_CONTRACT_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;
export type PlayerContractClass = (typeof PLAYER_CONTRACT_CLASSES)[number];

export const PLAYER_CONTRACT_TEAMS = ["red", "blue"] as const;
export type PlayerContractTeam = (typeof PLAYER_CONTRACT_TEAMS)[number];

/**
 * Goal limits per law class. `count` codes count occurrences, `amount` codes
 * add a magnitude (damage, healing). `perMinute` is the server's progress
 * plausibility cap of the class: a goal above `perMinute` x the run time limit
 * in minutes could never be reached, so the designer caps it there too.
 */
export const PLAYER_CONTRACT_GOALS = {
	amount: { max: 1_000_000, min: 2000, perMinute: 50_000 },
	count: { max: 10_000, min: 10, perMinute: 120 },
} as const;
export type PlayerContractLawClass = keyof typeof PLAYER_CONTRACT_GOALS;

/**
 * Titan Law modules a player contract may use, with their class and the
 * label the generated task name uses. Not here on purpose: dead and dynamic
 * codes, every `finish_job*`, `take_job` and other contract, challenge,
 * quest or mission meta codes, `spend_credits`, `play_time`, codes an idle
 * player progresses (play or win a round or wave, distance), economy codes
 * (money, gems, XP). A module's `special` text (its old parameter help,
 * "Optional" on kill and damage) does not exclude it.
 */
export const PLAYER_CONTRACT_LAW = {
	absorb_damage: { class: "amount", label: "Damage absorbed" },
	assist: { class: "count", label: "Assists" },
	boss_damage: { class: "amount", label: "Boss damage" },
	capture_block: { class: "count", label: "Captures blocked" },
	capture_flag: { class: "count", label: "Flag captures" },
	capture_point: { class: "count", label: "Point captures" },
	damage: { class: "amount", label: "Damage" },
	damage_tank: { class: "amount", label: "Tank damage" },
	deflect: { class: "count", label: "Deflects" },
	deploy_ubercharge: { class: "count", label: "Ubercharges" },
	destroy_building: { class: "count", label: "Buildings destroyed" },
	destroy_tank: { class: "count", label: "Tanks destroyed" },
	direct_projectile: { class: "count", label: "Direct hits" },
	dominate: { class: "count", label: "Dominations" },
	escort_score: { class: "amount", label: "Escort score" },
	extinguish: { class: "count", label: "Teammates extinguished" },
	headshot_damage: { class: "amount", label: "Headshot damage" },
	heal: { class: "amount", label: "Healing" },
	heal_building: { class: "amount", label: "Building repairs" },
	ignite: { class: "count", label: "Ignites" },
	kill: { class: "count", label: "Kills" },
	kill_airborne: { class: "count", label: "Airborne kills" },
	kill_bomb_carrier: { class: "count", label: "Bomb carrier kills" },
	kill_capper: { class: "count", label: "Capper kills" },
	kill_crit: { class: "count", label: "Critical kills" },
	kill_deliver_bomb: { class: "count", label: "Bomb deliverer kills" },
	kill_minicrit: { class: "count", label: "Mini-crit kills" },
	kill_rocketjump: { class: "count", label: "Kills while rocket jumping" },
	kill_sentry: { class: "count", label: "Sentry kills" },
	kill_skeleton: { class: "count", label: "Skeleton kills" },
	push_payload: { class: "amount", label: "Payload pushed" },
	reset_bomb: { class: "count", label: "Bomb resets" },
	resist_damage: { class: "amount", label: "Damage resisted" },
	revive_player: { class: "count", label: "Revives" },
	rocket_jump: { class: "count", label: "Rocket jumps" },
	sap_building: { class: "count", label: "Buildings sapped" },
	shield_damage: { class: "amount", label: "Shield damage" },
	sticky_jump: { class: "count", label: "Sticky jumps" },
	stun: { class: "count", label: "Stuns" },
	teleport: { class: "count", label: "Teleports" },
} as const satisfies Record<
	string,
	{ class: PlayerContractLawClass; label: string }
>;
export type PlayerContractLawCode = keyof typeof PLAYER_CONTRACT_LAW;

export const PLAYER_CONTRACT_LAW_CODES = Object.keys(
	PLAYER_CONTRACT_LAW
).sort() as PlayerContractLawCode[];

export const isPlayerContractLawCode = (
	code: string
): code is PlayerContractLawCode => Object.hasOwn(PLAYER_CONTRACT_LAW, code);

/** Goal range of a law class for a run time limit in hours. */
export function playerContractGoalRange(
	lawClass: PlayerContractLawClass,
	runLimitHours: number
): { max: number; min: number } {
	const g = PLAYER_CONTRACT_GOALS[lawClass];
	const reachable = Math.floor(g.perMinute * 60 * Math.max(0, runLimitHours));
	return { max: Math.max(g.min, Math.min(g.max, reachable)), min: g.min };
}

/** Pool, listing fee and total an author pays for `slots` completions of `rewardCents`. */
export function playerContractCost(
	rewardCents: number,
	slots: number
): { feeCents: number; poolCents: number; totalCents: number } {
	const poolCents = rewardCents * slots;
	const feeCents = Math.max(
		PLAYER_CONTRACT_LIMITS.feeMinCents,
		Math.round((poolCents * PLAYER_CONTRACT_LIMITS.feePercent) / 100)
	);
	return { feeCents, poolCents, totalCents: poolCents + feeCents };
}

/** The parts of a task its generated name is built from. */
export interface PlayerContractTaskShape {
	classes: readonly string[];
	code: string;
	gamemodes: readonly string[];
	maps: readonly string[];
	teams: readonly string[];
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Label of a law code ("Kills"); unknown codes as they are. */
export const playerContractLawLabel = (code: string): string =>
	isPlayerContractLawCode(code) ? PLAYER_CONTRACT_LAW[code].label : code;

/**
 * The task name the game shows, generated by the server (players never type
 * it): "1. Kills as Soldier on RED in pl_upward (Deathmatch)". The number
 * keeps the designer's order (the ConTracker sorts tasks by name).
 */
export function playerContractTaskName(
	index: number,
	t: PlayerContractTaskShape
): string {
	const parts = [`${index + 1}. ${playerContractLawLabel(t.code)}`];
	if (t.classes.length > 0) {
		parts.push(`as ${t.classes.map(capitalize).join(" or ")}`);
	}
	if (t.teams.length === 1) {
		parts.push(`on ${t.teams[0] === "red" ? "RED" : "BLU"}`);
	}
	if (t.maps.length > 0) {
		parts.push(`in ${t.maps.join(" or ")}`);
	}
	if (t.gamemodes.length > 0) {
		parts.push(`(${t.gamemodes.join(" or ")})`);
	}
	return parts.join(" ").slice(0, 200);
}
