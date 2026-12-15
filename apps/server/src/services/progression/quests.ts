// Work package: progression — quests (legacy quests.php + load_quest_reports.php).

import type {
	ActiveQuest,
	QuestSummary,
	ReportedQuest,
} from "@hype/contracts/progression";
import type { mongoose } from "@hype/db";

export type {
	ActiveQuest,
	QuestSummary,
	ReportedQuest,
} from "@hype/contracts/progression";

import {
	HARD_QUEST_REWARD,
	PlayerQuestModel,
	QuestModel,
	QuestReportModel,
} from "@hype/db";

interface QuestLean {
	_id: mongoose.Types.ObjectId;
	description?: string | null;
	enabled?: boolean | null;
	points?: number | null;
	reward?: number | null;
}

export const toQuestSummary = (q: QuestLean): QuestSummary => ({
	description: q.description ?? "",
	enabled: q.enabled ?? false,
	hard: q.reward === HARD_QUEST_REWARD,
	id: String(q._id),
	points: q.points ?? 0,
	reward: q.reward ?? 0,
});

/** Active quests (status 0) of a player, matched by user id or SteamID64. */
export async function activeQuests(
	userId: string | mongoose.Types.ObjectId,
	steamId: string | null
): Promise<ActiveQuest[]> {
	const owner = steamId ? [{ userId }, { steamId }] : [{ userId }];
	const rows = await PlayerQuestModel.find({ $or: owner, status: 0 })
		.sort({ createdAt: 1 })
		.limit(200)
		.populate<{ questId: QuestLean | null }>("questId")
		.lean();
	return rows.flatMap((row) =>
		row.questId
			? [{ ...toQuestSummary(row.questId), progress: row.progress ?? 0 }]
			: []
	);
}

/** All quests ordered by description (legacy: ORDER BY quest_description ASC). */
export async function allQuests(): Promise<QuestSummary[]> {
	const rows = await QuestModel.find({})
		.sort({ description: 1 })
		.limit(2000)
		.lean();
	return rows.map(toQuestSummary);
}

/** Quests with player reports, most reported first (then by description). */
export async function reportedQuests(): Promise<ReportedQuest[]> {
	const rows = await QuestReportModel.aggregate<
		QuestLean & { lastReportAt: Date | null; reports: number }
	>([
		{
			$group: {
				_id: "$questId",
				lastReportAt: { $max: "$createdAt" },
				reports: { $sum: 1 },
			},
		},
		{
			$lookup: {
				as: "quest",
				foreignField: "_id",
				from: QuestModel.collection.name,
				localField: "_id",
			},
		},
		{ $unwind: "$quest" },
		{
			$replaceWith: {
				$mergeObjects: [
					"$quest",
					{ lastReportAt: "$lastReportAt", reports: "$reports" },
				],
			},
		},
		{ $sort: { reports: -1, description: 1 } },
		{ $limit: 500 },
	]);
	return rows.map((r) => ({
		...toQuestSummary(r),
		lastReportAt: r.lastReportAt
			? new Date(r.lastReportAt).toISOString()
			: null,
		reports: r.reports,
	}));
}
