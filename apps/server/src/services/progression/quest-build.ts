// What the editor of daily contracts saves (#1699): the picked objective as a
// law module with its filter (built by the contract designer), and the row of
// the quest around it. Errors read as sentences for staff.
import {
	DAILY_DROP_WEIGHT,
	type DailyRarity,
	type DailyScope,
	dailyGoalRange,
} from "@hype/contracts/daily-contract-rules";
import type {
	DailyContractInput,
	DailyTask,
} from "@hype/contracts/daily-contracts";
import { GameQuestDefModel, type mongoose, QuestModel } from "@hype/db";
import {
	GROUP_QUESTS,
	GROUP_SCOPES,
	LawFilterSchema,
	QUESTS,
	type QuestReward,
} from "@hype/game-contract";

import { isPersonalRule } from "../game/quests-law/group-defs";
import { isHard } from "../game/quests-law/quest-rows";
import { canBeDone } from "../game/quests-law/quest-text";
import { buildTasks } from "../player-contracts/law";
import { notFound, ProgressionAdminError, type QuestDoc } from "./admin";

type Id = mongoose.Types.ObjectId | string;

export interface StoredQuest extends QuestDoc {
	dropWeight?: number | null;
	editedAt?: Date | null;
	endsAt?: Date | null;
	filter?: unknown;
	pay?: QuestReward | null;
	plusOnly?: boolean | null;
	rarity?: string | null;
	scope?: string | null;
	/** Set on a sponsored quest (#174). */
	sponsor?: unknown;
	startsAt?: Date | null;
	task?: unknown;
	timeLimitHours?: number | null;
}

interface StoredDef {
	code: string;
	lawModuleId?: Id | null;
	retired?: boolean | null;
	type?: string | null;
}

/** A stored daily contract with its objective. */
export interface QuestBase {
	def: StoredDef | null;
	quest: StoredQuest;
}

/** A contract that is not removed; 404 otherwise. */
export async function questBase(
	id: string,
	session?: mongoose.ClientSession
): Promise<QuestBase> {
	const quest = await QuestModel.findOne({ _id: id, removedAt: null }, null, {
		session,
	}).lean<StoredQuest>();
	if (!quest) {
		throw notFound("Contract");
	}
	if (quest.sponsor) {
		throw new ProgressionAdminError(
			409,
			"SPONSORED_QUEST",
			"This is a sponsored quest. Change it on the Sponsored quests page, so its credits go back."
		);
	}
	const def = await GameQuestDefModel.findOne({ questId: id }, null, {
		session,
	}).lean<StoredDef>();
	return { def, quest };
}

interface Objective {
	code: string;
	filter: unknown;
	lawModuleId: Id | null;
	task: unknown;
	type: string;
	/** The objective in words: "Kills as Soldier in pl_upward". */
	words: string;
}

const NUMBERED = /^\d+\. /;

/** The words of a task without the number the designer puts before them. */
export const unnumbered = (name: string) => name.replace(NUMBERED, "");

const noObjective = () =>
	new ProgressionAdminError(400, "NO_OBJECTIVE", "Choose an objective.");

async function pickedObjective(
	task: DailyTask,
	goal: number
): Promise<Objective> {
	const [built] = await buildTasks([{ ...task, goal }], 0, "", dailyGoalRange);
	if (!built) {
		throw noObjective();
	}
	const { serverNames: _names, servers: _servers, ...data } = built.data;
	const [mode] = data.gamemodes;
	return {
		code: data.code,
		filter: built.filter,
		lawModuleId: built.lawModuleId,
		task: data,
		type: mode && data.gamemodes.length === 1 ? mode : "",
		words: unnumbered(built.description),
	};
}

/** The objective a contract has already, as it is stored. */
function keptObjective(base: QuestBase | null): Objective {
	const def = base?.def;
	if (!(base && def?.code)) {
		throw noObjective();
	}
	const { quest } = base;
	return {
		code: def.code,
		filter: quest.filter ?? null,
		lawModuleId: def.lawModuleId ?? null,
		task: quest.task ?? null,
		type: def.type ?? "",
		words: quest.description ?? "",
	};
}

/** The legacy reward value; one of the same difficulty stays as it was. */
function rewardOf(hard: boolean, base: QuestBase | null): number {
	const before = base?.quest.reward ?? 0;
	if (base && before > 0 && isHard({ reward: before }) === hard) {
		return before;
	}
	return hard ? QUESTS.hardReward : QUESTS.normalReward;
}

export interface BuiltQuest {
	def: { code: string; lawModuleId: Id | null; type: string };
	quest: {
		description: string;
		dropWeight: number;
		enabled: boolean;
		endsAt: Date | null;
		filter: unknown;
		pay: QuestReward | null;
		plusOnly: boolean;
		points: number;
		rarity: DailyRarity | null;
		reward: number;
		scope: DailyScope;
		startsAt: Date | null;
		task: unknown;
		timeLimitHours: number | null;
	};
}

const groupError = (code: string, message: string) =>
	new ProgressionAdminError(400, code, message);

/** Whether a group contract may be on next to the others (#196). */
export async function assertGroupRoom(
	id: Id | null,
	session?: mongoose.ClientSession
): Promise<void> {
	const others = await QuestModel.countDocuments(
		{
			...(id && { _id: { $ne: id } }),
			enabled: true,
			removedAt: null,
			scope: { $in: [...GROUP_SCOPES] },
		},
		{ session }
	);
	if (others >= GROUP_QUESTS.maxActive) {
		throw groupError(
			"GROUP_LIMIT",
			`At most ${GROUP_QUESTS.maxActive} group contracts can be on. Turn one off first.`
		);
	}
}

/** What a group cannot fill together: a rule that follows one player's life. */
function assertGroupRule(input: DailyContractInput, filter: unknown): void {
	if (input.scope === "player") {
		return;
	}
	if (input.plusOnly) {
		throw groupError(
			"GROUP_PLUS",
			"A group contract is for everyone, not only for Titan+ members."
		);
	}
	if (input.rarity) {
		throw groupError(
			"GROUP_RARITY",
			"A group contract does not drop, so it has no rarity."
		);
	}
	const rule = LawFilterSchema.safeParse(filter ?? {});
	if (!rule.success || isPersonalRule(rule.data)) {
		throw groupError(
			"GROUP_RULE",
			"A group cannot fill an objective with a streak or a time limit. Choose another one."
		);
	}
}

/** `base`: the contract being edited or copied; null for a new one. */
export async function buildQuest(
	input: DailyContractInput,
	base: QuestBase | null
): Promise<BuiltQuest> {
	const objective = input.task
		? await pickedObjective(input.task, input.goal)
		: keptObjective(base);
	if (input.enabled && !canBeDone(objective.code, objective.filter)) {
		throw new ProgressionAdminError(
			400,
			"NOT_DOABLE",
			"Nobody can finish this objective in its game mode. Choose another one."
		);
	}
	assertGroupRule(input, objective.filter);
	return {
		def: {
			code: objective.code,
			lawModuleId: objective.lawModuleId,
			type: objective.type,
		},
		quest: {
			description: input.description || objective.words,
			dropWeight: DAILY_DROP_WEIGHT[input.frequency],
			enabled: input.enabled,
			endsAt: input.endsAt,
			filter: objective.filter,
			pay: input.pay,
			plusOnly: input.plusOnly,
			points: input.goal,
			rarity: input.rarity,
			// A rarity takes the place of Hard, so it is stored as a Normal one.
			reward: rewardOf(input.hard && !input.rarity, base),
			scope: input.scope,
			startsAt: input.startsAt,
			task: objective.task,
			timeLimitHours: input.timeLimitHours,
		},
	};
}
