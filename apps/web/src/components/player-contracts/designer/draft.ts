// The Contract Designer's draft and its checks. The limits come from the
// shared rules (@hype/contracts/player-contract-rules); the server checks the
// same again and has the last word. Every target list of a task is a
// wildcard: empty is "any", else a group or a list of picks (#1003).
import {
	playerContractPaceProblem,
	playerContractStepsProblem,
	playerContractTakesPace,
} from "@hype/contracts/player-contract-pace";
import {
	isPlayerContractLawCode,
	PLAYER_CONTRACT_LIMITS as L,
	PLAYER_CONTRACT_LAW,
	type PlayerContractClass,
	type PlayerContractLawClass,
	type PlayerContractLawCode,
	type PlayerContractPaceDuring,
	type PlayerContractPaceId,
	type PlayerContractTeam,
	playerContractGoalRange,
	playerContractPaceRange,
} from "@hype/contracts/player-contract-rules";
import {
	killTypeOf,
	playerContractTakesKillTypes,
	weaponGroupOf,
	weaponOf,
} from "@hype/contracts/player-contract-targets";
import type {
	PlayerContractCreateInput,
	PlayerContractOptions,
	PlayerContractSummary,
	PlayerContractTask,
	PlayerContractTaskInput,
} from "@hype/contracts/player-contracts";

import { formatNumber } from "@/lib/format";

import { picksOf, type RewardPick } from "./reward-draft";

/** How many in one life, one round or a time, or (`during`) in both. */
export interface PaceDraft {
	count: string;
	during?: PlayerContractPaceDuring;
	within: PlayerContractPaceId;
}

export interface TaskDraft {
	/** Counts only once the task before it is done. */
	after: boolean;
	/** The contract is done without it (Workshop contracts only). */
	bonus: boolean;
	/** Whole dollars a bonus pays on top, as typed; empty: nothing extra. */
	bonusReward: string;
	classes: PlayerContractClass[];
	code: PlayerContractLawCode;
	gamemodes: string[];
	/** As typed: may be empty or out of range while editing. */
	goal: string;
	killTypes: string[];
	maps: string[];
	mapTypes: string[];
	/** Null: at any pace. Else the goal is how many times to do it. */
	pace: PaceDraft | null;
	/** Server ids (options.servers). */
	servers: string[];
	team: PlayerContractTeam | "";
	weaponGroups: string[];
	weapons: string[];
}

export interface Draft {
	description: string;
	durationDays: number;
	/** Reward items each player gets on top of the credits (#1496). */
	items: RewardPick[];
	name: string;
	/** Whole dollars, as typed; 0 or empty when only items are paid. */
	reward: string;
	runLimitHours: number;
	slots: string;
	tasks: TaskDraft[];
}

export const newTask = (code: PlayerContractLawCode = "kill"): TaskDraft => ({
	after: false,
	bonus: false,
	bonusReward: "",
	classes: [],
	code,
	gamemodes: [],
	goal: String(
		playerContractGoalRange(PLAYER_CONTRACT_LAW[code].class, 24).min
	),
	killTypes: [],
	maps: [],
	mapTypes: [],
	pace: null,
	servers: [],
	team: "",
	weaponGroups: [],
	weapons: [],
});

/**
 * Drop the picks the task's classes or objective can no longer use (kill
 * types only count on kill and assist objectives, a pace only on things that
 * are counted one by one).
 */
export function fitTargets(t: TaskDraft): TaskDraft {
	const usable = (classes: readonly PlayerContractClass[] = []) =>
		t.classes.length === 0 || classes.some((c) => t.classes.includes(c));
	return {
		...t,
		killTypes: playerContractTakesKillTypes(t.code)
			? t.killTypes.filter((id) => usable(killTypeOf(id)?.classes))
			: [],
		pace: playerContractTakesPace(t.code) ? t.pace : null,
		weaponGroups: t.weaponGroups.filter((id) =>
			usable(weaponGroupOf(id)?.classes)
		),
		weapons: t.weapons.filter((id) => usable(weaponOf(id)?.classes)),
	};
}

export const EMPTY_DRAFT: Draft = {
	description: "",
	durationDays: 7,
	items: [],
	name: "",
	reward: "20",
	runLimitHours: 24,
	slots: "5",
	tasks: [newTask()],
};

const WHOLE = /^\d{1,9}$/;

/** A whole number as typed; null when it is not one. */
export const wholeNumber = (s: string): number | null =>
	WHOLE.test(s.trim()) ? Number(s.trim()) : null;

/** The credits a task pays as a bonus: 0 for a needed one, or nothing typed. */
export const bonusCentsOf = ({ bonus, bonusReward }: TaskDraft): number =>
	bonus ? (wholeNumber(bonusReward) ?? 0) * 100 : 0;

/**
 * What limits a goal: the hours a player gets, or a rule of its own for a
 * contract without a time limit (the daily ones, #1699).
 */
export type GoalLimit =
	| number
	| ((lawClass: PlayerContractLawClass) => { max: number; min: number });

/** A pace as the API has it; 0 stands for a number that is not one. */
const paceInput = ({ count, ...pace }: PaceDraft) => ({
	...pace,
	count: wholeNumber(count) ?? 0,
});

/** The problem with a task's pace in plain words (null: fine). */
export function paceProblem({ code, killTypes, pace }: TaskDraft) {
	return pace
		? playerContractPaceProblem({ code, killTypes, pace: paceInput(pace) })
		: null;
}

/** Goal range of a task under its limit, with the hint shown at the picker. */
export function goalLimits(task: TaskDraft, limit: GoalLimit) {
	const lawClass = PLAYER_CONTRACT_LAW[task.code].class;
	const free =
		typeof limit === "function"
			? limit(lawClass)
			: playerContractGoalRange(lawClass, limit);
	const range =
		task.pace && !paceProblem(task)
			? playerContractPaceRange(free, paceInput(task.pace).count)
			: free;
	return {
		...range,
		hint: `at least ${formatNumber(range.min)}, at most ${formatNumber(range.max)}`,
	};
}

/** The problem with a task's pace or goal in plain words (null: fine). */
export function goalProblem(task: TaskDraft, limit: GoalLimit): string | null {
	const pace = paceProblem(task);
	if (pace) {
		return pace;
	}
	const goal = wholeNumber(task.goal);
	const { max, min } = goalLimits(task, limit);
	if (goal === null) {
		return "Enter a whole number";
	}
	if (goal < min) {
		return `At least ${formatNumber(min)}`;
	}
	if (goal > max) {
		const most = `At most ${formatNumber(max)}`;
		return typeof limit === "function"
			? most
			: `${most} with a ${formatNumber(Math.round(limit))} hour limit`;
	}
	return null;
}

/** Problems that block sending, in plain words (empty: ready). */
export function draftProblems(draft: Draft): string[] {
	const out: string[] = [];
	const name = draft.name.trim();
	if (name.length < L.nameMin || name.length > L.nameMax) {
		out.push(`The name needs ${L.nameMin} to ${L.nameMax} characters.`);
	}
	if (draft.description.trim().length > L.descriptionMax) {
		out.push(`The description is over ${L.descriptionMax} characters.`);
	}
	draft.tasks.forEach((t, i) => {
		const problem = goalProblem(t, draft.runLimitHours);
		if (problem) {
			out.push(`Task ${i + 1}: ${problem.toLowerCase()}.`);
		}
	});
	const steps = playerContractStepsProblem(draft.tasks);
	if (steps) {
		out.push(steps);
	}
	return out;
}

/** The order and pace of a task as the API has them: nothing when free. */
const whenInput = ({ after, pace }: TaskDraft) => ({
	...(after ? { after } : {}),
	...(pace ? { pace: paceInput(pace) } : {}),
});

/** The bonus of a task as the API has it: nothing on a needed one. */
const bonusInput = (t: TaskDraft) => {
	const bonusCents = bonusCentsOf(t);
	return {
		...(t.bonus ? { bonus: true } : {}),
		...(bonusCents > 0 ? { bonusCents } : {}),
	};
};

/** The tasks without task `i`; the first one has none to wait for. */
export const withoutTask = (tasks: readonly TaskDraft[], i: number) =>
	tasks
		.filter((_, j) => j !== i)
		.map((t, j) => (j === 0 ? { ...t, after: false } : t));

/** A task as the board and the ConTracker preview show it. */
function previewTask(
	t: TaskDraft,
	serverName: (id: string) => string
): Omit<PlayerContractTask, "label" | "name"> {
	return {
		...bonusInput(t),
		classes: t.classes,
		code: t.code,
		gamemodes: t.gamemodes,
		goal: wholeNumber(t.goal) ?? 0,
		killTypes: t.killTypes,
		maps: t.maps,
		mapTypes: t.mapTypes,
		...whenInput(t),
		serverNames: t.servers.map(serverName),
		servers: t.servers,
		teams: t.team ? [t.team] : [],
		weaponGroups: t.weaponGroups,
		weapons: t.weapons,
	};
}

/** The draft's tasks for the live preview (server names from the options). */
export function previewTasks(
	draft: Draft,
	servers: PlayerContractOptions["servers"]
) {
	const names = new Map(servers.map((s) => [s.id, s.name]));
	return draft.tasks.map((t) => previewTask(t, (id) => names.get(id) ?? id));
}

/** A task of a draft as the API takes it. */
export const taskInput = (t: TaskDraft): PlayerContractTaskInput => ({
	classes: t.classes,
	code: t.code,
	gamemodes: t.gamemodes,
	goal: wholeNumber(t.goal) ?? 0,
	killTypes: t.killTypes,
	maps: t.maps,
	mapTypes: t.mapTypes,
	...whenInput(t),
	servers: t.servers,
	teams: t.team ? [t.team] : [],
	weaponGroups: t.weaponGroups,
	weapons: t.weapons,
});

/** The request body of a draft. */
export function toInput(draft: Draft): PlayerContractCreateInput {
	return {
		description: draft.description.trim(),
		durationDays: draft.durationDays,
		itemRewards: draft.items.map(({ item, quantity }) => ({
			itemId: item.id,
			quantity,
		})),
		name: draft.name.trim(),
		rewardCents: (wholeNumber(draft.reward) ?? 0) * 100,
		runLimitHours: draft.runLimitHours,
		slots: wholeNumber(draft.slots) ?? 0,
		tasks: draft.tasks.map((t) => ({
			...taskInput(t),
			...bonusInput(t),
		})),
	};
}

/** A saved task: one of a Workshop contract, or of an event campaign. */
type SavedTask = Omit<PlayerContractTaskInput, "code" | "servers"> & {
	bonus?: boolean;
	bonusCents?: number;
	code: string;
	servers?: string[];
};

/** A saved task as the designer edits it; null when its objective is gone. */
export function taskDraft(t: SavedTask): TaskDraft | null {
	const { code } = t;
	if (!isPlayerContractLawCode(code)) {
		return null;
	}
	return fitTargets({
		after: t.after === true,
		bonus: t.bonus === true,
		bonusReward: t.bonusCents ? String(Math.round(t.bonusCents / 100)) : "",
		classes: t.classes,
		code,
		gamemodes: t.gamemodes,
		goal: String(t.goal),
		killTypes: t.killTypes ?? [],
		maps: t.maps,
		mapTypes: t.mapTypes ?? [],
		pace: t.pace ? { ...t.pace, count: String(t.pace.count) } : null,
		servers: t.servers ?? [],
		team: t.teams.length === 1 ? (t.teams[0] ?? "") : "",
		weaponGroups: t.weaponGroups ?? [],
		weapons: t.weapons ?? [],
	});
}

type Offered = Pick<
	PlayerContractOptions,
	"gamemodes" | "maps" | "modules" | "servers"
>;

/** A task with only what is still offered; null when its objective is gone. */
function stillOffered(draft: TaskDraft, options: Offered): TaskDraft | null {
	const has = (list: readonly string[]) => (v: string) => list.includes(v);
	if (!options.modules.some((m) => m.code === draft.code)) {
		return null;
	}
	return {
		...draft,
		gamemodes: draft.gamemodes.filter(has(options.gamemodes)),
		maps: draft.maps.filter(has(options.maps)),
		servers: draft.servers.filter(has(options.servers.map((s) => s.id))),
	};
}

/** A copy of a saved task with only what the designer still offers. */
export function offeredTask(t: SavedTask, options: Offered): TaskDraft | null {
	const draft = taskDraft(t);
	return draft && stillOffered(draft, options);
}

/**
 * A draft kept while the page was closed, with only what the designer still
 * offers. The first task has none to wait for.
 */
export const keptDraft = (draft: Draft, options: Offered): Draft => ({
	...draft,
	tasks: draft.tasks
		.flatMap((t) => stillOffered(t, options) ?? [])
		.map((t, i) => (i === 0 ? { ...t, after: false } : t)),
});

/**
 * A draft that starts from an existing contract (Duplicate): its text, reward,
 * run limit and tasks, keeping only what the designer still offers.
 */
export function fromContract(
	pc: PlayerContractSummary,
	options: Offered
): Draft {
	const tasks = pc.tasks.flatMap((t) => offeredTask(t, options) ?? []);
	return {
		description: pc.description,
		durationDays: EMPTY_DRAFT.durationDays,
		items: picksOf(pc.itemRewards),
		name: pc.name,
		reward: String(Math.round(pc.rewardCents / 100)),
		runLimitHours: pc.runLimitHours,
		slots: String(pc.slots),
		tasks: tasks.slice(0, L.tasksMax),
	};
}
