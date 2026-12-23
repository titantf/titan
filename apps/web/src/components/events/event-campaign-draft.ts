// The contract campaign in the event form (#1495) while it is being made, and
// its way to and from the API. Pure, no React. The server checks it all again
// (services/events/campaign.ts).
import type { RewardView } from "@hype/contracts/challenges";
import type {
	EventCampaignForEdit,
	EventCampaignInput,
} from "@hype/contracts/event-campaign";
import { EVENT_CAMPAIGN_LIMITS as L } from "@hype/contracts/event-campaign-limits";
import type { PastEventContracts } from "@hype/contracts/events";
import {
	type PlayerContractLawCode,
	playerContractTaskName,
} from "@hype/contracts/player-contract-rules";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import type { PickedReward } from "@/components/challenges/factory/reward-items";

import {
	goalProblem,
	newTask,
	offeredTask,
	type TaskDraft,
	taskDraft,
	taskInput,
} from "@/components/player-contracts/designer/draft";
import type {
	HeldCopies,
	RewardPick,
} from "@/components/player-contracts/designer/reward-draft";
import type { ContractTemplate } from "@/components/player-contracts/designer/templates";

import { eventLength } from "./event-form-values";

export interface ContractDraft {
	/** Names the row while the form is open. */
	key: string;
	/** "": the words of the task. */
	name: string;
	rewards: PickedReward[];
	/** null: made another way, so the designer cannot show it. */
	task: TaskDraft | null;
}

export interface CampaignDraft {
	contracts: ContractDraft[];
	description: string;
	/** Contracts to finish for the campaign reward. 0: all of them. */
	finishCount: number;
	finishRewards: PickedReward[];
	/** The contracts and rewards can no longer change. */
	fixed: boolean;
	/** The host's own items that the saved campaign holds. */
	held: readonly HeldCopies[];
	image: string;
	/** Fixed because someone else gives the rewards. */
	locked: boolean;
	/** "": the title of the event. */
	name: string;
	/** How many players can earn the rewards, when the host gives them. */
	players: number;
}

export const EMPTY_CAMPAIGN: CampaignDraft = {
	contracts: [],
	description: "",
	finishCount: 0,
	finishRewards: [],
	fixed: false,
	held: [],
	image: "",
	locked: false,
	name: "",
	players: 1,
};

/** A campaign without contracts is none. */
export const hasContracts = (
	draft: CampaignDraft | null
): draft is CampaignDraft => !!draft && draft.contracts.length > 0;

const HOUR_MS = 3_600_000;
/** An all-day event runs from 00:00 to 23:59. */
const ALL_DAY_MS = 24 * HOUR_MS - 60_000;
/** "1. " in front of a generated task name. */
const TASK_NUMBER = /^\d+\. /;

let made = 0;
const newKey = (): string => {
	made += 1;
	return `new-${made}`;
};

export const newContract = (
	task: TaskDraft,
	{ name = "", rewards = [] }: Partial<Omit<ContractDraft, "key" | "task">> = {}
): ContractDraft => ({ key: newKey(), name, rewards, task });

/** A blank contract on an objective that is open, or null when none is. */
export function blankContract(
	modules: PlayerContractOptions["modules"]
): ContractDraft | null {
	const start = newTask();
	if (modules.some((m) => m.code === start.code)) {
		return newContract(start);
	}
	const first = modules[0]?.code;
	return first ? newContract(newTask(first as PlayerContractLawCode)) : null;
}

/** What players see: the contract's own name, else the words of its task. */
export const contractTitle = ({ name, task }: ContractDraft): string =>
	name.trim() ||
	(task
		? playerContractTaskName(0, taskInput(task)).replace(TASK_NUMBER, "")
		: "Contract");

/** Saved rewards as picks; `held`: the copies of them the host gave. */
const pickedRewards = (
	rewards: readonly RewardView[],
	held: readonly HeldCopies[] = []
): RewardPick[] =>
	rewards.map((r) => ({
		item: {
			available: held.find((h) => h.itemId === r.itemId)?.copies ?? 0,
			id: r.itemId,
			image: r.image,
			legacyItemId: r.legacyItemId,
			name: r.name,
			quality: r.quality,
			type: r.type,
		},
		quantity: r.quantity,
	}));

/** The saved campaign of an event as the form edits it; null: it has none. */
export function campaignDraft(
	saved: EventCampaignForEdit | null | undefined
): CampaignDraft | null {
	if (!saved) {
		return null;
	}
	const contracts = saved.contracts.map((c) => ({
		key: c.id,
		name: c.name,
		rewards: pickedRewards(c.rewards, saved.held),
		task: c.task && taskDraft(c.task),
	}));
	return {
		contracts,
		description: saved.description,
		finishCount: saved.finish.count,
		finishRewards: pickedRewards(saved.finish.rewards, saved.held),
		fixed:
			saved.started ||
			saved.rewardsLocked ||
			contracts.some((c) => c.task === null),
		held: saved.held,
		image: saved.image,
		locked: saved.rewardsLocked,
		name: saved.name,
		players: Math.max(1, saved.players),
	};
}

/** Every reward of the campaign in one list, each item once. */
export function campaignPicks(draft: CampaignDraft): RewardPick[] {
	const byItem = new Map<string, RewardPick>();
	for (const { item, quantity } of [
		...draft.contracts.flatMap((c) => c.rewards),
		...draft.finishRewards,
	]) {
		const now = byItem.get(item.id)?.quantity ?? 0;
		byItem.set(item.id, { item, quantity: now + quantity });
	}
	return [...byItem.values()];
}

/** Hours a player has for the contracts: as long as the event runs. */
export function campaignHours(
	values: { endAt: string; startAt: string },
	zone: string
): number {
	const length = eventLength(values, zone);
	return Math.max(1, (length || ALL_DAY_MS) / HOUR_MS);
}

const tooManyRewards = (rewards: PickedReward[]): string | null =>
	rewards.length > L.rewardsMax ? `At most ${L.rewardsMax} reward items` : null;

/** Why this contract cannot be saved, in plain words (null: it can). */
export const contractProblem = (
	{ rewards, task }: ContractDraft,
	hours: number
): string | null =>
	(task && goalProblem(task, hours)) ?? tooManyRewards(rewards);

/** The first thing to put right before the event can be saved (null: none). */
export function campaignProblem(
	draft: CampaignDraft | null,
	{ hours, serverIp }: { hours: number; serverIp: string }
): string | null {
	if (!hasContracts(draft)) {
		return null;
	}
	if (!serverIp.trim()) {
		return "Choose the titan.tf server of the event in step 2. The contracts count there only.";
	}
	if (draft.image && !draft.image.startsWith("https://")) {
		return "The campaign picture needs an https:// address.";
	}
	if (draft.fixed) {
		return null;
	}
	for (const [i, contract] of draft.contracts.entries()) {
		const problem = contractProblem(contract, hours);
		if (problem) {
			return `Contract ${i + 1}: ${problem.toLowerCase()}.`;
		}
	}
	const many = tooManyRewards(draft.finishRewards);
	return many && `The campaign: ${many.toLowerCase()}.`;
}

const rewardInput = (rewards: PickedReward[]) =>
	rewards.map((r) => ({ itemId: r.item.id, quantity: r.quantity }));

const samePlan = (a: CampaignDraft, b: CampaignDraft) =>
	a.contracts === b.contracts &&
	a.finishCount === b.finishCount &&
	a.finishRewards === b.finishRewards &&
	a.players === b.players;

/**
 * What to send. undefined: nothing changed, so the server keeps what it has.
 * null: the campaign was taken off, or its last contract was. The contracts
 * and rewards go along only when they changed.
 */
export function campaignInput(
	draft: CampaignDraft | null,
	saved: CampaignDraft | null,
	title: string
): EventCampaignInput | null | undefined {
	if (draft === saved) {
		return;
	}
	if (!hasContracts(draft)) {
		return saved ? null : undefined;
	}
	const text = {
		description: draft.description.trim(),
		image: draft.image.trim(),
		name: (draft.name.trim() || title.trim()).slice(0, L.nameMax),
	};
	if (draft.fixed || (saved && samePlan(draft, saved))) {
		return text;
	}
	const contracts = draft.contracts.flatMap(({ name, rewards, task }) =>
		task
			? {
					name: name.trim(),
					rewards: rewardInput(rewards),
					task: taskInput(task),
				}
			: []
	);
	return {
		...text,
		plan: {
			contracts,
			finish: {
				count: draft.finishCount < contracts.length ? draft.finishCount : 0,
				rewards: rewardInput(draft.finishRewards),
			},
			players: campaignPicks(draft).length > 0 ? draft.players : 0,
		},
	};
}

/**
 * The campaign with more contracts in it, up to the limit. Its empty fields
 * are filled from `from`: a template, or the campaign of a past event.
 */
export function withContracts(
	draft: CampaignDraft | null,
	contracts: ContractDraft[],
	from: Partial<Omit<CampaignDraft, "contracts" | "fixed">> = {}
): CampaignDraft {
	const now = draft ?? EMPTY_CAMPAIGN;
	const paid = now.finishRewards.length > 0;
	return {
		...now,
		contracts: [...now.contracts, ...contracts].slice(0, L.contractsMax),
		description: now.description || (from.description ?? ""),
		finishCount: paid ? now.finishCount : (from.finishCount ?? 0),
		finishRewards: paid ? now.finishRewards : (from.finishRewards ?? []),
		image: now.image || (from.image ?? ""),
		name: now.name || (from.name ?? ""),
	};
}

/** The tasks of a starter template, each as a contract of its own. */
export const withTemplate = (
	draft: CampaignDraft | null,
	{ draft: start, name }: ContractTemplate
): CampaignDraft =>
	withContracts(
		draft,
		start.tasks.map((task) => newContract(task)),
		{ description: start.description, name }
	);

/**
 * The contracts of a past event as new ones: those of its own campaign, and
 * the tasks of the Workshop contracts older events were linked to. Only what
 * the designer still offers, and rewards only for who may give them.
 */
export function withPastEvent(
	draft: CampaignDraft | null,
	event: PastEventContracts,
	options: PlayerContractOptions,
	rewards: boolean
): CampaignDraft {
	const old = campaignDraft(event.campaign);
	const own = (event.campaign?.contracts ?? []).flatMap((c) => {
		const task = c.task && offeredTask(c.task, options);
		return task
			? newContract(task, {
					name: c.name,
					rewards: rewards ? pickedRewards(c.rewards) : [],
				})
			: [];
	});
	const linked = event.contracts.flatMap((pc) =>
		pc.tasks.flatMap((t) => {
			const task = offeredTask({ ...t, servers: [] }, options);
			// A contract of one task keeps its name; the parts of a longer one
			// say what they ask for.
			return task
				? newContract(task, { name: pc.tasks.length === 1 ? pc.name : "" })
				: [];
		})
	);
	return withContracts(
		draft,
		[...own, ...linked],
		old
			? {
					description: old.description,
					finishCount: rewards ? old.finishCount : 0,
					finishRewards: rewards ? old.finishRewards : [],
					image: old.image,
					name: old.name,
				}
			: {}
	);
}

/** The list with the contract at `index` one place up (-1) or down (1). */
export function movedContract(
	contracts: ContractDraft[],
	index: number,
	by: -1 | 1
): ContractDraft[] {
	const next = [...contracts];
	const [contract] = next.splice(index, 1);
	if (contract) {
		next.splice(index + by, 0, contract);
	}
	return next;
}
