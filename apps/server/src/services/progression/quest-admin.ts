// The daily contracts staff make on the website (#1699): add, edit, copy, turn
// on and off, remove, and the card as players will see it. A player who holds
// a contract keeps what it had when they got it (`PlayerQuest.held`), and
// removing one deletes nothing. Every change writes a staff log row.
import { isDeepStrictEqual } from "node:util";

import type { HubReward } from "@hype/contracts/contracts-hub";
import {
	dailyFrequency,
	dailyRarity,
	dailyScope,
} from "@hype/contracts/daily-contract-rules";
import type {
	DailyContractForEdit,
	DailyContractInput,
	DailyContractPreview,
} from "@hype/contracts/daily-contracts";
import type { AdminQuestDto } from "@hype/contracts/progression";
import {
	GameQuestDefModel,
	mongoose,
	PlayerQuestModel,
	QuestModel,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { withTransaction } from "@hype/db/lib/tx";

import {
	changedMeanwhile,
	type EditVersion,
	nextVersion,
	versionOf,
} from "../../lib/edit-version";
import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	activeCampaign,
	type BattlepassStatus,
} from "../game/quests-law/battlepass";
import { notOver } from "../game/quests-law/quest-expiry";
import {
	type HeldTerms,
	isHard,
	QUEST_STATUS,
	questReward,
} from "../game/quests-law/quest-rows";
import {
	canBeDone,
	playerQuest,
	plusWords,
} from "../game/quests-law/quest-text";
import { ProgressionAdminError, toQuestDto } from "./admin";
import { moduleDescriptions, questRewards, ruleOf } from "./hub/hub-parts";
import {
	assertGroupRoom,
	type BuiltQuest,
	buildQuest,
	type QuestBase,
	questBase,
	type StoredQuest,
} from "./quest-build";
import { storedTask } from "./quest-task";
import { questChanges, questWords } from "./quest-words";

type Session = mongoose.ClientSession;

const codeOf = (base: QuestBase) => base.def?.code ?? "";
const sideOf = (base: QuestBase) => ({ code: codeOf(base), quest: base.quest });
const nameOf = (quest: StoredQuest) =>
	`daily contract "${quest.description ?? ""}" (${quest._id})`;

/** Players who hold it now, not counting those who finished or swapped it. */
const holdersOf = (questId: string, session?: Session) =>
	PlayerQuestModel.countDocuments(
		{ ...notOver(new Date()), questId, status: QUEST_STATUS.active },
		{ session }
	);

/** Changes with every save, on or off, so the editor can tell (#6061). */
const contractVersion = ({ editedAt }: StoredQuest) =>
	versionOf({ updatedAt: editedAt });

/** Read in the transaction of the save: nothing changes it before that ends. */
function assertUnchanged(quest: StoredQuest, seen: EditVersion): void {
	if (
		seen !== undefined &&
		contractVersion(quest) !== versionOf({ updatedAt: seen })
	) {
		throw changedMeanwhile("contract");
	}
}

export async function dailyContractForEdit(
	id: string
): Promise<DailyContractForEdit> {
	const [base, holders] = await Promise.all([questBase(id), holdersOf(id)]);
	const { quest } = base;
	return {
		description: quest.description ?? "",
		enabled: quest.enabled !== false,
		endsAt: isoOrNull(quest.endsAt),
		frequency: dailyFrequency(quest.dropWeight),
		goal: quest.points ?? 0,
		hard: isHard(quest),
		holders,
		id: String(quest._id),
		pay: quest.pay ?? null,
		plusOnly: quest.plusOnly ?? false,
		rarity: dailyRarity(quest.rarity),
		scope: dailyScope(quest.scope),
		startsAt: isoOrNull(quest.startsAt),
		task: storedTask(codeOf(base), quest),
		timeLimitHours: quest.timeLimitHours ?? null,
		version: contractVersion(quest),
	};
}

const NO_PASS: BattlepassStatus = { campaign: null, level: 0, xp: 0 };
/** Any battle pass that still has levels to earn. */
const OPEN_PASS: BattlepassStatus = {
	campaign: {
		_id: new mongoose.Types.ObjectId(),
		endsAt: new Date(0),
		maxLevel: 1,
		name: "",
		slug: "",
		startsAt: new Date(0),
	},
	level: 0,
	xp: 0,
};

const baseOf = (input: DailyContractInput, session?: Session) =>
	input.ruleFrom ? questBase(input.ruleFrom, session) : null;

/** The pass that runs now at its start (a season's pays differently), else any. */
async function openPass(): Promise<BattlepassStatus> {
	const campaign = await activeCampaign(new Date());
	return campaign ? { campaign, level: 0, xp: 0 } : OPEN_PASS;
}

/** The card players will get, with the same words, rule and rewards. */
export async function previewDailyContract(
	input: DailyContractInput
): Promise<DailyContractPreview> {
	const { def, quest } = await buildQuest(input, await baseOf(input));
	const shown = playerQuest(def.code, quest);
	const rewards = (pass: BattlepassStatus): HubReward[] =>
		questRewards(questReward(quest, pass));
	return {
		description: plusWords(shown.description, quest.plusOnly),
		goal: quest.points,
		hard: isHard(quest),
		rarity: quest.rarity,
		rewards: rewards(NO_PASS),
		rewardsWithPass: rewards(await openPass()),
		rule: ruleOf(def.code, shown.filter, await moduleDescriptions([def.code])),
	};
}

/** One of a group that is on counts against their limit (#196). */
async function checkGroupRoom(
	id: StoredQuest["_id"] | null,
	{ enabled, scope }: Pick<StoredQuest, "enabled" | "scope">,
	session: Session
): Promise<void> {
	if (enabled && dailyScope(scope) !== "player") {
		await assertGroupRoom(id, session);
	}
}

/** `retired` only ever goes away here: a contract that is on can drop. */
const saveDef = (
	questId: StoredQuest["_id"],
	built: BuiltQuest,
	session: Session
) =>
	GameQuestDefModel.updateOne(
		{ questId },
		{ $set: { ...built.def, ...(built.quest.enabled && { retired: false }) } },
		{ session, upsert: true }
	);

const termsOf = (code: string, quest: StoredQuest): HeldTerms => ({
	code,
	description: quest.description ?? "",
	filter: quest.filter ?? null,
	pay: quest.pay ?? null,
	...(quest.plusOnly && { plusOnly: true }),
	points: quest.points ?? 0,
	...(quest.rarity && { rarity: quest.rarity }),
	reward: quest.reward ?? 0,
});

/** What of the terms counts: a corrected word alone changes nothing. */
function countedTerms(terms: HeldTerms) {
	const { filter } = playerQuest(terms.code, {
		description: terms.description,
		filter: terms.filter,
	});
	return { ...terms, description: "", filter: filter ?? null };
}

/**
 * The players who hold the contract keep it as they got it. Those who kept
 * older terms already keep those.
 */
export async function keepTerms(
	base: QuestBase,
	session: Session
): Promise<void> {
	await PlayerQuestModel.updateMany(
		{ held: null, questId: base.quest._id, status: QUEST_STATUS.active },
		{ $set: { held: termsOf(codeOf(base), base.quest) } },
		{ session }
	);
}

/** Before a change of the goal, the objective or the reward: `keepTerms`. */
async function keepHeld(
	base: QuestBase,
	built: BuiltQuest,
	session: Session
): Promise<void> {
	const before = termsOf(codeOf(base), base.quest);
	const after = termsOf(built.def.code, { ...base.quest, ...built.quest });
	if (!isDeepStrictEqual(countedTerms(before), countedTerms(after))) {
		await keepTerms(base, session);
	}
}

export function createDailyContract(
	input: DailyContractInput,
	actor: StaffActor
): Promise<AdminQuestDto> {
	return withTransaction(async (session) => {
		const base = await baseOf(input, session);
		const built = await buildQuest(input, base);
		await checkGroupRoom(null, built.quest, session);
		const quest = { ...built.quest, _id: new mongoose.Types.ObjectId() };
		await QuestModel.create([{ ...quest, editedAt: new Date() }], { session });
		await saveDef(quest._id, built, session);
		const copied = base ? ` as a copy of ${nameOf(base.quest)}` : "";
		await logStaffAction(
			actor,
			`added the ${nameOf(quest)}${copied}: ${questWords({ code: built.def.code, quest })}`,
			{ session }
		);
		return toQuestDto(quest);
	});
}

export function updateDailyContract(
	id: string,
	input: DailyContractInput,
	actor: StaffActor
): Promise<AdminQuestDto> {
	return withTransaction(async (session) => {
		const base = await questBase(id, session);
		assertUnchanged(base.quest, input.version);
		const built = await buildQuest(input, base);
		await checkGroupRoom(base.quest._id, built.quest, session);
		await keepHeld(base, built, session);
		const quest: StoredQuest = { ...base.quest, ...built.quest };
		await QuestModel.updateOne(
			{ _id: id },
			{
				$set: { ...built.quest, editedAt: nextVersion(base.quest.editedAt) },
			},
			{ runValidators: true, session }
		);
		await saveDef(base.quest._id, built, session);
		await logStaffAction(
			actor,
			`changed the ${nameOf(base.quest)}: ${questChanges(sideOf(base), { code: built.def.code, quest })}`,
			{ session }
		);
		return toQuestDto(quest);
	});
}

/** A contract nobody could get or finish is not turned on. */
function assertCanDrop(base: QuestBase): void {
	const { def, quest } = base;
	const counts =
		def?.code && (quest.points ?? 0) > 0 && canBeDone(def.code, quest.filter);
	if (!counts) {
		throw new ProgressionAdminError(
			409,
			"NO_OBJECTIVE",
			"This contract has no objective the game can count. Edit it and choose one."
		);
	}
	if (quest.endsAt && quest.endsAt <= new Date()) {
		throw new ProgressionAdminError(
			409,
			"ENDED",
			"This contract has ended. Edit it and set a later end date."
		);
	}
}

export function setDailyContractEnabled(
	id: string,
	enabled: boolean,
	actor: StaffActor
): Promise<AdminQuestDto> {
	return withTransaction(async (session) => {
		const base = await questBase(id, session);
		if (enabled) {
			assertCanDrop(base);
			await checkGroupRoom(base.quest._id, { ...base.quest, enabled }, session);
			await GameQuestDefModel.updateOne(
				{ questId: id },
				{ $set: { retired: false } },
				{ session }
			);
		}
		await QuestModel.updateOne(
			{ _id: id },
			{ $set: { editedAt: nextVersion(base.quest.editedAt), enabled } },
			{ session }
		);
		await logStaffAction(
			actor,
			`turned ${enabled ? "on" : "off"} the ${nameOf(base.quest)}`,
			{ session }
		);
		return toQuestDto({ ...base.quest, enabled });
	});
}

/**
 * Out of the pool and out of every list for good. The row stays: players who
 * hold the contract finish it, and finished ones and reports keep its name.
 */
export function removeDailyContract(
	id: string,
	actor: StaffActor
): Promise<{ id: string }> {
	return withTransaction(async (session) => {
		const { quest } = await questBase(id, session);
		const holders = await holdersOf(id, session);
		const now = new Date();
		await QuestModel.updateOne(
			{ _id: id },
			{ $set: { editedAt: now, enabled: false, removedAt: now } },
			{ session }
		);
		await logStaffAction(
			actor,
			`removed the ${nameOf(quest)}: ${holders} ${holders === 1 ? "player keeps" : "players keep"} it until it is finished`,
			{ session }
		);
		return { id };
	});
}
