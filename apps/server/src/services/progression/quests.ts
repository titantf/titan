// Work package: progression — quests (legacy quests.php + load_quest_reports.php).

import type {
	ActiveQuest,
	QuestSummary,
	ReportedQuest,
} from "@hype/contracts/progression";
import type { QuestSponsor } from "@hype/contracts/quest-sponsor";
import type { mongoose } from "@hype/db";

export type {
	ActiveQuest,
	QuestSummary,
	ReportedQuest,
} from "@hype/contracts/progression";

import {
	GameQuestDefModel,
	PlayerQuestModel,
	QuestModel,
	QuestReportModel,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { isStepOnHold } from "../game/challenges-contracts/game-fit";
import { notOver } from "../game/quests-law/quest-expiry";
import {
	type HeldTerms,
	heldQuest,
	isHard,
	rarityField,
} from "../game/quests-law/quest-rows";

interface QuestLean {
	_id: mongoose.Types.ObjectId;
	description?: string | null;
	enabled?: boolean | null;
	endsAt?: Date | null;
	filter?: unknown;
	plusOnly?: boolean | null;
	points?: number | null;
	rarity?: string | null;
	reward?: number | null;
	scope?: string | null;
	sponsor?: QuestSponsor | null;
	startsAt?: Date | null;
}

const GROUP_SCOPES = ["party", "server", "team"] as const;

/** Nothing for a contract of one player, like rows from before #196. */
function scopeOf({ scope }: QuestLean): Pick<QuestSummary, "scope"> {
	const group = GROUP_SCOPES.find((known) => known === scope);
	return group ? { scope: group } : {};
}

export const toQuestSummary = (q: QuestLean): QuestSummary => ({
	description: q.description ?? "",
	enabled: q.enabled ?? false,
	hard: isHard(q),
	id: String(q._id),
	points: q.points ?? 0,
	reward: q.reward ?? 0,
	...(q.plusOnly && { plusOnly: true }),
	...rarityField(q),
	...scopeOf(q),
	...(q.sponsor && {
		sponsor: {
			cents: q.sponsor.cents,
			href: q.sponsor.href,
			name: q.sponsor.name,
		},
	}),
	...((q.startsAt || q.endsAt) && {
		endsAt: isoOrNull(q.endsAt),
		startsAt: isoOrNull(q.startsAt),
	}),
});

/**
 * Active quests (status 0) of a player, matched by user id or SteamID64, with
 * the same text as in the game: it says who counts (titantf/titan#1607). One
 * that staff changed since keeps what the player got (#1699). One whose rule is
 * on hold is left out, as in the game.
 */
export async function activeQuests(
	userId: string | mongoose.Types.ObjectId,
	steamId: string | null
): Promise<ActiveQuest[]> {
	const owner = steamId ? [{ userId }, { steamId }] : [{ userId }];
	const rows = await PlayerQuestModel.find({
		...notOver(new Date()),
		$or: owner,
		status: 0,
	})
		.sort({ createdAt: 1 })
		.limit(200)
		.populate<{ questId: QuestLean | null }>("questId")
		.lean();
	const quests = rows.flatMap((row) =>
		row.questId && !isStepOnHold((row.held ?? row.questId).filter)
			? [
					{
						held: row.held as HeldTerms | null | undefined,
						progress: row.progress ?? 0,
						quest: row.questId,
					},
				]
			: []
	);
	const defs = await GameQuestDefModel.find(
		{ questId: { $in: quests.map((q) => q.quest._id) } },
		{ code: 1, questId: 1 }
	).lean();
	const codes = new Map(defs.map((d) => [String(d.questId), d.code]));
	return quests.map(({ held, progress, quest }) => ({
		...toQuestSummary(
			heldQuest(held, codes.get(String(quest._id)) ?? "", quest).quest
		),
		progress,
	}));
}

/** All quests ordered by description (legacy: ORDER BY quest_description ASC). */
export async function allQuests(): Promise<QuestSummary[]> {
	const rows = await QuestModel.find({ removedAt: null })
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
		{ $match: { "quest.removedAt": null } },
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
