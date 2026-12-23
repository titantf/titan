// The Contract Designer's draft and its checks. The limits come from the
// shared rules (@hype/contracts/player-contract-rules); the server checks the
// same again and has the last word. Every target list of a task is a
// wildcard: empty is "any", else a group or a list of picks (#1003).
import {
	isPlayerContractLawCode,
	PLAYER_CONTRACT_LIMITS as L,
	PLAYER_CONTRACT_LAW,
	type PlayerContractClass,
	type PlayerContractLawCode,
	type PlayerContractTeam,
	playerContractCost,
	playerContractGoalRange,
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

import { formatCredits, formatNumber } from "@/lib/format";

import {
	copiesPerPlayer,
	isHeld,
	itemsLabel,
	itemsProblem,
	picksOf,
	type RewardPick,
	type RewardStock,
} from "./reward-draft";

export interface TaskDraft {
	classes: PlayerContractClass[];
	code: PlayerContractLawCode;
	gamemodes: string[];
	/** As typed: may be empty or out of range while editing. */
	goal: string;
	killTypes: string[];
	maps: string[];
	mapTypes: string[];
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
	classes: [],
	code,
	gamemodes: [],
	goal: String(
		playerContractGoalRange(PLAYER_CONTRACT_LAW[code].class, 24).min
	),
	killTypes: [],
	maps: [],
	mapTypes: [],
	servers: [],
	team: "",
	weaponGroups: [],
	weapons: [],
});

/**
 * Drop the picks the task's classes or objective can no longer use (kill
 * types only count on kill and assist objectives).
 */
export function fitTargets(t: TaskDraft): TaskDraft {
	const usable = (classes: readonly PlayerContractClass[] = []) =>
		t.classes.length === 0 || classes.some((c) => t.classes.includes(c));
	return {
		...t,
		killTypes: playerContractTakesKillTypes(t.code)
			? t.killTypes.filter((id) => usable(killTypeOf(id)?.classes))
			: [],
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

const int = (s: string): number | null =>
	WHOLE.test(s.trim()) ? Number(s.trim()) : null;

/** Goal range of a task for the draft's run limit, with the hint shown at the picker. */
export function goalLimits(task: TaskDraft, runLimitHours: number) {
	const range = playerContractGoalRange(
		PLAYER_CONTRACT_LAW[task.code].class,
		runLimitHours
	);
	return {
		...range,
		hint: `at least ${formatNumber(range.min)}, at most ${formatNumber(range.max)}`,
	};
}

/** The problem with a task's goal in plain words (null: fine). */
export function goalProblem(
	task: TaskDraft,
	runLimitHours: number
): string | null {
	const goal = int(task.goal);
	const { max, min } = goalLimits(task, runLimitHours);
	if (goal === null) {
		return "Enter a whole number";
	}
	if (goal < min) {
		return `At least ${formatNumber(min)}`;
	}
	if (goal > max) {
		return `At most ${formatNumber(max)} with a ${formatNumber(Math.round(runLimitHours))} hour limit`;
	}
	return null;
}

export interface ReceiptLine {
	label: string;
	problem: string | null;
	value: string;
}

/** The item lines of the receipt: what each player gets, what is held now. */
function itemLines(
	items: RewardPick[],
	slots: number,
	stock: RewardStock
): ReceiptLine[] {
	if (items.length === 0) {
		return [];
	}
	const each = copiesPerPlayer(items);
	return [
		{
			label: "Items per completion",
			problem: itemsProblem(items, slots, stock),
			value: itemsLabel(each),
		},
		...(isHeld(stock)
			? [
					{
						label: "Taken from your inventory",
						problem: null,
						value: itemsLabel(each * slots),
					},
				]
			: []),
	];
}

/** Receipt of the draft: reward x completions = pool, + fee, = total, balance after. */
export function receipt(
	draft: Draft,
	balanceCents: number | null,
	todayFundedCents: number,
	stock: RewardStock = null
) {
	const typed = int(draft.reward);
	const dollars = typed ?? (draft.reward.trim() === "" ? 0 : null);
	const onlyItems = dollars === 0 && draft.items.length > 0;
	const slots = int(draft.slots);
	const rewardCents = (dollars ?? 0) * 100;
	const cost = playerContractCost(rewardCents, slots ?? 0);
	let rewardProblem: string | null = null;
	if (!onlyItems && (dollars === null || rewardCents < L.rewardMinCents)) {
		rewardProblem = `Whole dollars from ${formatCredits(L.rewardMinCents)}, or add items`;
	} else if (rewardCents > L.rewardMaxCents) {
		rewardProblem = `Over the ${formatCredits(L.rewardMaxCents)} limit per completion`;
	}
	let slotsProblem: string | null = null;
	if (slots === null || slots < L.slotsMin || slots > L.slotsMax) {
		slotsProblem = `${L.slotsMin} to ${L.slotsMax} completions`;
	}
	let poolProblem: string | null = null;
	if (cost.poolCents > L.poolMaxCents) {
		poolProblem = `Over the ${formatCredits(L.poolMaxCents)} limit per contract`;
	} else if (todayFundedCents + cost.poolCents > L.dailyFundedMaxCents) {
		poolProblem = `Over your ${formatCredits(L.dailyFundedMaxCents)} a day limit (${formatCredits(Math.max(0, L.dailyFundedMaxCents - todayFundedCents))} left today)`;
	}
	const after = balanceCents === null ? null : balanceCents - cost.totalCents;
	const lines: ReceiptLine[] = [
		{
			label: "Reward per completion",
			problem: rewardProblem,
			value: formatCredits(rewardCents),
		},
		{
			label: "Completions",
			problem: slotsProblem,
			value: `x ${slots ?? 0}`,
		},
		...itemLines(draft.items, slots ?? 0, stock),
		{
			label: "Pool (escrow)",
			problem: poolProblem,
			value: formatCredits(cost.poolCents),
		},
		{
			label: `Listing fee (${L.feePercent}%, at least ${formatCredits(L.feeMinCents)})`,
			problem: null,
			value: `+ ${formatCredits(cost.feeCents)}`,
		},
		{ label: "Total", problem: null, value: formatCredits(cost.totalCents) },
		{
			label: "Balance after",
			problem:
				after !== null && after < 0
					? `Not enough credits: you have ${formatCredits(balanceCents ?? 0)}`
					: null,
			value: after === null ? "Sign in" : formatCredits(after),
		},
	];
	return {
		cost,
		lines,
		ok: lines.every((l) => l.problem === null),
		rewardCents,
	};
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
	return out;
}

/** A task as the board and the ConTracker preview show it. */
function previewTask(
	t: TaskDraft,
	serverName: (id: string) => string
): Omit<PlayerContractTask, "label" | "name"> {
	return {
		classes: t.classes,
		code: t.code,
		gamemodes: t.gamemodes,
		goal: int(t.goal) ?? 0,
		killTypes: t.killTypes,
		maps: t.maps,
		mapTypes: t.mapTypes,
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
	goal: int(t.goal) ?? 0,
	killTypes: t.killTypes,
	maps: t.maps,
	mapTypes: t.mapTypes,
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
		rewardCents: (int(draft.reward) ?? 0) * 100,
		runLimitHours: draft.runLimitHours,
		slots: int(draft.slots) ?? 0,
		tasks: draft.tasks.map(taskInput),
	};
}

/** A saved task: one of a Workshop contract, or of an event campaign. */
type SavedTask = Omit<PlayerContractTaskInput, "code" | "servers"> & {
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
		classes: t.classes,
		code,
		gamemodes: t.gamemodes,
		goal: String(t.goal),
		killTypes: t.killTypes ?? [],
		maps: t.maps,
		mapTypes: t.mapTypes ?? [],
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

/** A copy of a saved task with only what the designer still offers. */
export function offeredTask(t: SavedTask, options: Offered): TaskDraft | null {
	const has = (list: readonly string[]) => (v: string) => list.includes(v);
	const draft = taskDraft(t);
	if (!(draft && options.modules.some((m) => m.code === draft.code))) {
		return null;
	}
	return {
		...draft,
		gamemodes: draft.gamemodes.filter(has(options.gamemodes)),
		maps: draft.maps.filter(has(options.maps)),
		servers: draft.servers.filter(has(options.servers.map((s) => s.id))),
	};
}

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
