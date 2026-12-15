// Builders for the made-up hub data: tasks, rewards and a blank contract.
import type { HubContract, HubReward, HubTask, LawFilter } from "./types";

const MODULES: Record<string, { amount?: boolean; text: string }> = {
	assist: { text: "Assist an Elimination" },
	capture_block: { text: "Block a capture" },
	capture_flag: { text: "Capture the intelligence" },
	capture_point: { text: "Capture a control point" },
	damage: { amount: true, text: "Deal damage" },
	deflect: { text: "Reflect a projectile" },
	deploy_ubercharge: { text: "Use an ÜberCharge" },
	destroy_building: { text: "Destroy a building" },
	destroy_tank: { text: "Destroy a tank" },
	heal: { amount: true, text: "Heal health" },
	kill: { text: "Kill a player" },
	kill_sentry: { text: "Kill with a sentry gun" },
	kill_skeleton: { text: "Kill skeletons" },
	play_round: { text: "Play a round to the end" },
	play_time: { amount: true, text: "Play Time (mins)" },
	push_payload: { amount: true, text: "Push the payload cart" },
	win_round: { text: "Win Rounds" },
};

let seq = 0;
/** Task ids restart with every sample, so server and browser agree. */
export const resetTaskIds = () => {
	seq = 0;
};

export function task(
	module: string,
	progress: number,
	goal: number,
	filter: LawFilter | null = null,
	label: string | null = null
): HubTask {
	seq += 1;
	return {
		goal,
		id: `task-${seq}`,
		label,
		progress,
		rule: {
			filter,
			module,
			moduleClass: MODULES[module]?.amount ? "amount" : "count",
			moduleDescription: MODULES[module]?.text ?? "",
		},
	};
}

export const credits = (cents: number): HubReward => ({
	amount: cents,
	kind: "credits",
});
export const xp = (amount: number): HubReward => ({ amount, kind: "xp" });
export const gems = (amount: number): HubReward => ({ amount, kind: "gems" });
export const item = (
	name: string,
	image: string,
	quality: string
): HubReward => ({
	amount: 1,
	item: { image: `images/items/${image}.png`, name, quality },
	kind: "item",
});

export const BLANK: Omit<HubContract, "id" | "kind" | "tasks"> = {
	author: "",
	claimedAt: null,
	completedAt: null,
	deadline: null,
	description: "",
	dropFeeCents: null,
	graceEndsAt: null,
	hard: false,
	lastProgressAt: null,
	lateFeeCents: 0,
	level: 0,
	lockedReason: null,
	mode: "tasks",
	name: "",
	offerEndsAt: null,
	pinned: false,
	playedSeconds: null,
	reportedByMe: false,
	reports: 0,
	rewards: [],
	score: 0,
	scoreGoal: 0,
	startedAt: null,
	status: "active",
	tier: null,
	timeLimitSeconds: null,
};

export const PAYLOAD: LawFilter = {
	maps: { any: [{ match: "contains", pattern: "pl_" }] },
};
