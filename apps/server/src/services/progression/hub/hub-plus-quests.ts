// The daily contracts of Titan+ (#370) as a player without it sees them:
// locked, with what they ask and pay. First the ones they hold from when they
// had Titan+, which wait with their progress, then the ones members can get
// now. A member sees none of these: theirs are in ./hub-quests.ts.
import type { HubContract } from "@hype/contracts/contracts-hub";
import { GameQuestDefModel, QuestModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { isPlusActive } from "../../core/badges";
import { isOver } from "../../game/quests-law/quest-expiry";
import { droppableAt } from "../../game/quests-law/quest-pick";
import {
	type ActiveQuest,
	goalOf,
	heldQuest,
	isFull,
	isHard,
	isOnHold,
	isPlusOnly,
	loadActive,
	named,
	type QuestLean,
	type QuestOwner,
	questReward,
	rarityField,
} from "../../game/quests-law/quest-rows";
import { canBeDone } from "../../game/quests-law/quest-text";
import { moduleDescriptions, questCard } from "./hub-parts";
import { type HubShared, hubShared, visitorPass } from "./hub-shared";

/** Cards on offer to members that others see: enough to know what they get. */
const SHOWN = 12;

interface LockedQuest {
	code: string;
	/** When a held one with a time limit goes away, paused or not (#349). */
	deadline: Date | null;
	id: string;
	lockedReason: string;
	progress: number;
	quest: QuestLean;
	startedAt: Date | null;
}

const number = (n: number) => n.toLocaleString("en-US");

/** The Titan+ contracts the player holds and cannot go on with. */
async function pausedQuests(
	reading: Promise<ActiveQuest[]>,
	now: Date
): Promise<LockedQuest[]> {
	const active = await reading;
	return active.flatMap((a) => {
		const { code, pq, quest } = a;
		// One at its goal is paid at the next check, also without Titan+.
		// One on hold would not go on with Titan+ either, so it is not shown.
		const waits = isPlusOnly(a) && !isOnHold(a);
		if (!(quest && waits) || isFull(a) || isOver(pq, now)) {
			return [];
		}
		const progress = Math.max(0, Math.trunc(pq.progress ?? 0));
		return [
			{
				code,
				deadline: pq.expiresAt ?? null,
				id: String(pq._id),
				lockedReason: `Paused at ${number(progress)} of ${number(goalOf(quest))}. It goes on when you have Titan+ again.`,
				progress,
				quest,
				startedAt: pq.receivedAt ?? null,
			},
		];
	});
}

/** The Titan+ contracts that can drop for a member now. */
async function plusPool(now: Date): Promise<LockedQuest[]> {
	const rows = await QuestModel.find(
		{ ...droppableAt(now), plusOnly: true },
		{
			description: 1,
			filter: 1,
			pay: 1,
			plusOnly: 1,
			points: 1,
			rarity: 1,
			reward: 1,
		}
	)
		.sort({ reward: 1, _id: 1 })
		.limit(100)
		.lean<QuestLean[]>();
	if (rows.length === 0) {
		return [];
	}
	const defs = await GameQuestDefModel.find(
		{ questId: { $in: rows.map((q) => q._id) }, retired: { $ne: true } },
		{ code: 1, questId: 1 }
	).lean();
	const codes = new Map(defs.map((d) => [String(d.questId), d.code]));
	return rows.flatMap((row) => {
		const id = String(row._id);
		const code = codes.get(id);
		if (!(code && canBeDone(code, row.filter))) {
			return [];
		}
		return [
			{
				code,
				deadline: null,
				id,
				lockedReason: "Only for Titan+ members",
				progress: 0,
				quest: named(heldQuest(null, code, row).quest),
				startedAt: null,
			},
		];
	});
}

/**
 * `owner` null: a visitor, or a player no game server knows yet. `reads`: what
 * ./hub-quests.ts reads of this player too.
 */
export async function lockedPlusQuests(
	owner: QuestOwner | null,
	plusUntil: Date | null | undefined,
	now: Date,
	reads: Pick<HubShared, "pass"> & { active?: Promise<ActiveQuest[]> } = {
		pass: hubShared(owner?.userId ?? null, now).pass,
	}
): Promise<HubContract[]> {
	if (isPlusActive(plusUntil, now)) {
		return [];
	}
	const [paused, pool, pass] = await Promise.all([
		owner ? pausedQuests(reads.active ?? loadActive(owner), now) : [],
		plusPool(now),
		owner ? reads.pass() : visitorPass(now),
	]);
	const holds = new Set(paused.map((p) => String(p.quest._id)));
	const offers = pool.filter((p) => !holds.has(p.id)).slice(0, SHOWN);
	const locked = [...paused, ...offers];
	if (locked.length === 0) {
		return [];
	}
	const descriptions = await moduleDescriptions(locked.map((q) => q.code));
	return locked.map((q) =>
		questCard(
			{
				code: q.code,
				description: q.quest.description ?? "",
				filter: q.quest.filter,
				goal: Math.max(1, goalOf(q.quest)),
				hard: isHard(q.quest),
				id: q.id,
				pinned: false,
				progress: q.progress,
				questId: String(q.quest._id),
				...rarityField(q.quest),
				reward: questReward(q.quest, pass),
			},
			descriptions,
			{
				deadline: isoOrNull(q.deadline),
				lockedReason: q.lockedReason,
				plusOnly: true,
				startedAt: isoOrNull(q.startedAt),
				status: "locked",
			}
		)
	);
}
