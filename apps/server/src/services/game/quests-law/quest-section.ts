// The `quests` snapshot section: what the game shows of a player's quests.
import { GameQuestStateModel } from "@hype/db";
import {
	LawFilterSchema,
	QUESTS,
	type QuestItem,
	type QuestsSection,
	QuestsSectionSchema,
} from "@hype/game-contract";

import { isPlusActive } from "../../core/badges";
import { type BattlepassStatus, battlepassStatus } from "./battlepass";
import {
	type ActiveQuest,
	isHard,
	loadActive,
	type QuestOwner,
	questLimit,
	questReward,
	rarityField,
	visible,
} from "./quest-rows";
import { MS, unix } from "./quest-values";

/**
 * The rule for the game. A quest without one counts everything; one that can't
 * be read is null, which the plugin never counts (titantf/titan#1881).
 */
const parseFilter = (raw: unknown) => {
	const parsed = LawFilterSchema.safeParse(raw ?? {});
	return parsed.success ? parsed.data : null;
};

/** What the section reads from the player's profile. */
export interface QuestProfile {
	plusUntil?: Date | null;
	stats?: { questsCompleted?: number | null } | null;
}

/** Reads of the section that another part of the same request makes too. */
interface SectionReads {
	active: Promise<ActiveQuest[]>;
	pass: Promise<BattlepassStatus>;
}

/** `quests` snapshot section (deterministic for a given stored state). */
export async function loadQuestsSection(
	owner: QuestOwner,
	profile: QuestProfile | null,
	now = new Date(),
	reads?: SectionReads
): Promise<QuestsSection> {
	const [active, state, bp] = await Promise.all([
		reads?.active ?? loadActive(owner),
		GameQuestStateModel.findOne({ userId: owner.userId }).lean(),
		reads?.pass ?? battlepassStatus(owner.userId, now),
	]);
	const member = isPlusActive(profile?.plusUntil, now);
	const shown = visible(active, member);
	const items: QuestItem[] = shown.map(({ code, pq, quest }) => {
		const goal = Math.max(1, Math.trunc(quest?.points ?? 1));
		return {
			code,
			description: quest?.description ?? "",
			expiresAt: unix(pq.expiresAt),
			filter: parseFilter(quest?.filter),
			goal,
			hard: isHard(quest),
			id: String(pq._id),
			pinned: pq.pinned ?? false,
			progress: Math.min(goal, Math.max(0, Math.trunc(pq.progress ?? 0))),
			questId: String(pq.questId),
			...rarityField(quest),
			receivedAt: unix(pq.receivedAt),
			reward: questReward(quest, bp),
		};
	});
	const lastDrop = state?.lastDropAt ?? null;
	const lastReplace = state?.lastReplaceAt ?? null;
	return QuestsSectionSchema.parse({
		completed: Math.max(0, Math.trunc(profile?.stats?.questsCompleted ?? 0)),
		items,
		lastCompletedAt: unix(state?.lastCompletedAt),
		max: questLimit(profile?.plusUntil, now),
		milestone: state?.milestone ?? 0,
		nextDropAt: lastDrop
			? Math.floor(lastDrop.getTime() / MS) + QUESTS.dropIntervalSeconds
			: null,
		replaceAvailableAt: lastReplace
			? Math.floor(lastReplace.getTime() / MS) + QUESTS.replaceCooldownSeconds
			: null,
	});
}
