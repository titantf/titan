// The Contract Designer's draft and its checks. The limits come from the
// shared rules (@hype/contracts/player-contract-rules); the server checks the
// same again and has the last word.
import type {
	PlayerContractClass,
	PlayerContractLawCode,
	PlayerContractTeam,
} from "@hype/contracts/player-contract-rules";
import {
	PLAYER_CONTRACT_LIMITS as L,
	PLAYER_CONTRACT_LAW,
	playerContractCost,
	playerContractGoalRange,
} from "@hype/contracts/player-contract-rules";
import type { PlayerContractCreateInput } from "@hype/contracts/player-contracts";

import { formatCredits, formatNumber } from "@/lib/format";

export interface TaskDraft {
	class: PlayerContractClass | "";
	code: PlayerContractLawCode;
	gamemode: string;
	/** As typed: may be empty or out of range while editing. */
	goal: string;
	map: string;
	team: PlayerContractTeam | "";
}

export interface Draft {
	description: string;
	durationDays: number;
	name: string;
	/** Whole dollars, as typed. */
	reward: string;
	runLimitHours: number;
	slots: string;
	tasks: TaskDraft[];
}

export const newTask = (code: PlayerContractLawCode = "kill"): TaskDraft => ({
	class: "",
	code,
	gamemode: "",
	goal: String(
		playerContractGoalRange(PLAYER_CONTRACT_LAW[code].class, 24).min
	),
	map: "",
	team: "",
});

export const EMPTY_DRAFT: Draft = {
	description: "",
	durationDays: 7,
	name: "",
	reward: "20",
	runLimitHours: 24,
	slots: "5",
	tasks: [newTask()],
};

const WHOLE = /^\d{1,9}$/u;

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
		return `At most ${formatNumber(max)} with a ${runLimitHours} hour limit`;
	}
	return null;
}

export interface ReceiptLine {
	label: string;
	problem: string | null;
	value: string;
}

/** Receipt of the draft: reward x completions = pool, + fee, = total, balance after. */
export function receipt(
	draft: Draft,
	balanceCents: number | null,
	todayFundedCents: number
) {
	const dollars = int(draft.reward);
	const slots = int(draft.slots);
	const rewardCents = (dollars ?? 0) * 100;
	const cost = playerContractCost(rewardCents, slots ?? 0);
	let rewardProblem: string | null = null;
	if (dollars === null || rewardCents < L.rewardMinCents) {
		rewardProblem = `Whole dollars from ${formatCredits(L.rewardMinCents)}`;
	} else if (rewardCents > L.rewardMaxCents) {
		rewardProblem = `Over the ${formatCredits(L.rewardMaxCents)} limit per completion`;
	}
	let slotsProblem: string | null = null;
	if (slots === null || slots < L.slotsMin || slots > L.slotsMax) {
		slotsProblem = `${L.slotsMin} to ${L.slotsMax} completions`;
	}
	let poolProblem: string | null = null;
	if (cost.poolCents > L.poolMaxCents) {
		poolProblem = `Over the ${formatCredits(L.poolMaxCents)} limit per job`;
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

/** The request body of a draft. */
export function toInput(draft: Draft): PlayerContractCreateInput {
	return {
		description: draft.description.trim(),
		durationDays: draft.durationDays,
		name: draft.name.trim(),
		rewardCents: (int(draft.reward) ?? 0) * 100,
		runLimitHours: draft.runLimitHours,
		slots: int(draft.slots) ?? 0,
		tasks: draft.tasks.map((t) => ({
			classes: t.class ? [t.class] : [],
			code: t.code,
			gamemodes: t.gamemode ? [t.gamemode] : [],
			goal: int(t.goal) ?? 0,
			maps: t.map ? [t.map] : [],
			teams: t.team ? [t.team] : [],
		})),
	};
}
