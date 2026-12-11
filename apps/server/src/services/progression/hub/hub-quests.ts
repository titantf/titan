// The quests of the hub: the player's active Titan Law quests (the same
// read as the game's `quests` snapshot section, so the site and the HUD show
// the same quests, rewards and drop timer) with the report counts.
import type {
	ContractsHub,
	HubContract,
	HubReward,
} from "@hype/contracts/contracts-hub";
import { mongoose, QuestReportModel } from "@hype/db";
import type { QuestItem } from "@hype/game-contract";
import { QUESTS } from "@hype/game-contract";
import type { QuestOwner } from "../../game/quests-law/quests";
import { loadQuestsSection } from "../../game/quests-law/quests";
import { isoOf, moduleDescriptions, ruleOf } from "./hub-parts";

const fromUnix = (s: number | null) => (s === null ? null : new Date(s * 1000));

function questRewards(item: QuestItem): HubReward[] {
	const out: HubReward[] = [];
	if (item.reward.xp > 0) {
		out.push({ amount: item.reward.xp, kind: "xp" });
	}
	if (item.reward.gems > 0) {
		out.push({ amount: item.reward.gems, kind: "gems" });
	}
	if (item.reward.battlepassXp > 0) {
		out.push({ amount: item.reward.battlepassXp, kind: "battlepassXp" });
	}
	return out;
}

/** Reports per quest, and the quests this player reported. */
async function reportCounts(questIds: string[], owner: QuestOwner) {
	if (questIds.length === 0) {
		return { mine: new Set<string>(), total: new Map<string, number>() };
	}
	const ids = questIds.map((id) => new mongoose.Types.ObjectId(id));
	const [totals, mine] = await Promise.all([
		QuestReportModel.aggregate<{ _id: unknown; n: number }>([
			{ $match: { questId: { $in: ids } } },
			{ $group: { _id: "$questId", n: { $sum: 1 } } },
		]),
		QuestReportModel.find(
			{
				$or: [{ userId: owner.userId }, { steamId: owner.steamId }],
				questId: { $in: ids },
			},
			{ questId: 1 }
		).lean(),
	]);
	return {
		mine: new Set(mine.map((r) => String(r.questId))),
		total: new Map(totals.map((t) => [String(t._id), t.n])),
	};
}

/** When the next quest drops (null: every slot is full, or it drops at the next check). */
function nextDrop(
	held: number,
	nextDropAt: number | null,
	now: Date
): string | null {
	if (held >= QUESTS.maxActive || nextDropAt === null) {
		return null;
	}
	const at = fromUnix(nextDropAt);
	return at && at > now ? at.toISOString() : null;
}

export async function heldQuests(
	owner: QuestOwner,
	now: Date
): Promise<{ cards: HubContract[]; quests: ContractsHub["quests"] }> {
	const section = await loadQuestsSection(owner, null, now);
	const [descriptions, reports] = await Promise.all([
		moduleDescriptions(section.items.map((q) => q.code)),
		reportCounts(
			section.items.map((q) => q.questId),
			owner
		),
	]);
	const cards = section.items.map(
		(q): HubContract => ({
			author: "",
			claimedAt: null,
			completedAt: null,
			deadline: null,
			description: "",
			dropFeeCents: null,
			graceEndsAt: null,
			hard: q.hard,
			id: q.id,
			kind: "quest",
			lastProgressAt: null,
			lateFeeCents: 0,
			level: 0,
			lockedReason: null,
			mode: "tasks",
			name: "",
			offerEndsAt: null,
			pinned: q.pinned,
			playedSeconds: null,
			reportedByMe: reports.mine.has(q.questId),
			reports: reports.total.get(q.questId) ?? 0,
			rewards: questRewards(q),
			score: 0,
			scoreGoal: 0,
			startedAt: isoOf(fromUnix(q.receivedAt)),
			status: "active",
			tasks: [
				{
					goal: q.goal,
					id: q.questId,
					label: q.description.trim() ? q.description : null,
					progress: q.progress,
					rule: ruleOf(q.code, q.filter, descriptions),
				},
			],
			tier: null,
			timeLimitSeconds: null,
		})
	);
	return {
		cards,
		quests: {
			max: QUESTS.maxActive,
			nextDropAt: nextDrop(cards.length, section.nextDropAt, now),
		},
	};
}
