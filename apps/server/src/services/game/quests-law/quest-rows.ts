// The active daily contracts (quests) of a player as rows: who owns them, their
// goal, which ones the game shows and what they pay. Shared by ./quests.ts
// (snapshot, drop check, counters, events) and ./quest-complete.ts.
import {
	DAILY_RARITY_RULES,
	type DailyRarity,
	dailyRarity,
} from "@hype/contracts/daily-contract-rules";
import {
	GameQuestDefModel,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
} from "@hype/db";
import { QUESTS, type QuestReward } from "@hype/game-contract";

import { isPlusActive } from "../../core/badges";
import type { QuestSponsorRow } from "../../sponsored-quests/offers";
import { isStepOnHold } from "../challenges-contracts/game-fit";
import type { ClientSession, ObjectId } from "../core/types";
import { type BattlepassStatus, battlepassOpen } from "./battlepass";
import { playerQuest, plusWords, sponsorWords } from "./quest-text";

export const QUEST_STATUS = {
	active: 0,
	completed: 1,
	expired: 4,
	replaced: 3,
	retired: 2,
} as const;

export interface QuestOwner {
	steamId: string;
	userId: ObjectId;
}

/** Legacy rows may carry only the SteamID64 (imported before the user signed in). */
export const ownerFilter = (o: QuestOwner) => ({
	$or: [{ userId: o.userId }, { steamId: o.steamId }],
});

/**
 * What a player's contract keeps when staff change it (`PlayerQuest.held`,
 * #1699): the terms it had when the player got it.
 */
export interface HeldTerms {
	/** Law module code. */
	code: string;
	description: string;
	filter: unknown;
	pay: QuestReward | null;
	/** Set when it was only for Titan+ members (#370). */
	plusOnly?: boolean;
	points: number;
	/** Set when it had a rarity (#193). */
	rarity?: string;
	reward: number;
}

/** A held contract as its player gets it: with the terms it kept, if any. */
export function heldQuest<
	T extends { description?: string | null; filter?: unknown },
>(
	held: HeldTerms | null | undefined,
	code: string,
	quest: T
): { code: string; quest: T } {
	if (!held) {
		return { code, quest: playerQuest(code, quest) };
	}
	const { code: kept, ...terms } = held;
	// One that became a Titan+ contract, or got a rarity, later stays a normal
	// one for them.
	const plusOnly = held.plusOnly ?? false;
	const rarity = held.rarity ?? null;
	return {
		code: kept,
		quest: playerQuest(kept, { ...quest, ...terms, plusOnly, rarity }),
	};
}

export interface QuestLean {
	_id: ObjectId;
	description?: string | null;
	filter?: unknown;
	pay?: QuestReward | null;
	plusOnly?: boolean | null;
	points?: number | null;
	rarity?: string | null;
	reward?: number | null;
	/** Who pays its credits (#174). Unset: a normal one. */
	sponsor?: QuestSponsorRow | null;
}

interface PlayerQuestLean {
	_id: ObjectId;
	/** The end of its time limit (#349). Unset: no limit. */
	expiresAt?: Date | null;
	held?: HeldTerms | null;
	pinned?: boolean | null;
	progress?: number | null;
	questId: ObjectId;
	receivedAt?: Date | null;
}

export interface ActiveQuest {
	code: string;
	def: { retired: boolean; type: string } | null;
	pq: PlayerQuestLean;
	quest: QuestLean | null;
}

/** The quest with the words players see: a Titan+ or sponsored one says so. */
export const named = (quest: QuestLean): QuestLean =>
	quest.plusOnly || quest.sponsor
		? {
				...quest,
				description: sponsorWords(
					plusWords(quest.description ?? "", quest.plusOnly),
					quest.sponsor
				),
			}
		: quest;

/**
 * Active quests of a player, oldest first (the snapshot / hot-path order). One
 * whose time ran out is here until the next drop check: ./quest-expiry.ts.
 */
export async function loadActive(
	owner: QuestOwner,
	session?: ClientSession
): Promise<ActiveQuest[]> {
	const rows = await PlayerQuestModel.find(
		{ ...ownerFilter(owner), status: QUEST_STATUS.active },
		{
			expiresAt: 1,
			held: 1,
			pinned: 1,
			progress: 1,
			questId: 1,
			receivedAt: 1,
		},
		{ session }
	)
		.sort({ receivedAt: 1, createdAt: 1, _id: 1 })
		.limit(50)
		.lean<PlayerQuestLean[]>();
	const questIds = [...new Set(rows.map((r) => String(r.questId)))];
	const [quests, defs] = await Promise.all([
		QuestModel.find(
			{ _id: { $in: questIds } },
			{
				description: 1,
				filter: 1,
				pay: 1,
				plusOnly: 1,
				points: 1,
				rarity: 1,
				reward: 1,
				sponsor: 1,
			},
			{ session }
		).lean<QuestLean[]>(),
		GameQuestDefModel.find(
			{ questId: { $in: questIds } },
			{ code: 1, questId: 1, retired: 1, type: 1 },
			{ session }
		).lean<
			{ code: string; questId: ObjectId; retired?: boolean; type?: string }[]
		>(),
	]);
	const questById = new Map(quests.map((q) => [String(q._id), q]));
	const defById = new Map(defs.map((d) => [String(d.questId), d]));
	return rows.map((pq) => {
		const def = defById.get(String(pq.questId));
		const stored = questById.get(String(pq.questId));
		const code = def?.code ?? "";
		const { code: counts, quest } = stored
			? heldQuest(pq.held, code, stored)
			: { code, quest: null };
		return {
			code: counts,
			def: def ? { retired: def.retired ?? false, type: def.type ?? "" } : null,
			pq,
			quest: quest && named(quest),
		};
	});
}

/** A quest's goal, or 0 when it has none (it can't complete). */
export const goalOf = (q: QuestLean | null) =>
	Math.max(0, Math.trunc(q?.points ?? 0));

/** Progress at or over the goal, so the quest is due to complete. */
export const isFull = (a: ActiveQuest) =>
	goalOf(a.quest) > 0 && Math.trunc(a.pq.progress ?? 0) >= goalOf(a.quest);

/**
 * The daily contracts a player may hold at `at`: 8 while Titan+ runs, else 5
 * (#1548). It only stops new drops: the ones already held stay, can be
 * finished and pay, also after Titan+ ends.
 */
export const questLimit = (
	plusUntil: Date | null | undefined,
	at: Date
): number =>
	isPlusActive(plusUntil, at) ? QUESTS.maxActivePlus : QUESTS.maxActive;

/** Whether the player has Titan+ at `at`, read in the event's transaction. */
export async function hasPlusAt(
	owner: QuestOwner,
	at: Date,
	session?: ClientSession
): Promise<boolean> {
	const profile = await ProfileModel.findOne(
		{ userId: owner.userId },
		{ plusUntil: 1 },
		{ session }
	).lean<{ plusUntil?: Date | null }>();
	return isPlusActive(profile?.plusUntil, at);
}

export const isPlusOnly = (a: ActiveQuest): boolean =>
	a.quest?.plusOnly === true;

/** Its rule is on hold (#776): it counts in no mode until it is put back. */
export const isOnHold = (a: ActiveQuest): boolean =>
	isStepOnHold(a.quest?.filter);

/**
 * A Titan+ contract waits while its player has no Titan+ (#370): it keeps its
 * progress, counts nothing, takes no slot, and goes on once Titan+ is back.
 * One on hold waits the same way, for everyone, until its rule is back.
 */
export const isPaused = (a: ActiveQuest, member: boolean): boolean =>
	isOnHold(a) || (isPlusOnly(a) && !member);

/**
 * The held quests the game shows and progresses (at most the Titan+ limit).
 * The Titan+ ones come last: when they pause, the places of the others, which
 * the game's progress updates name, stay the same.
 */
export const visible = (active: ActiveQuest[], member: boolean) => {
	const shown = active.filter(
		(a) => (a.quest?.points ?? 0) > 0 && !isPaused(a, member)
	);
	return [
		...shown.filter((a) => !isPlusOnly(a)),
		...shown.filter(isPlusOnly),
	].slice(0, QUESTS.maxActivePlus);
};

/** The HARD flag. A rarity takes its place (#193), so one with both is not. */
export const isHard = (q: Pick<QuestLean, "rarity" | "reward"> | null) =>
	!dailyRarity(q?.rarity) && q?.reward === QUESTS.hardReward;

/** `rarity` for the game and the website; nothing for a quest without one. */
export function rarityField(q: Pick<QuestLean, "rarity"> | null): {
	rarity?: DailyRarity;
} {
	const rarity = dailyRarity(q?.rarity);
	return rarity ? { rarity } : {};
}

/**
 * What a quest pays: `usualReward`, times `QUESTS.plus.rewardFactor` for one
 * only Titan+ members get (#370), and times the factor of its rarity (#193). A
 * rarity counts from a Normal quest, whatever `reward` says.
 */
export function questReward(
	quest: Pick<QuestLean, "pay" | "plusOnly" | "rarity" | "reward"> | null,
	bp: BattlepassStatus
): QuestReward {
	const rarity = dailyRarity(quest?.rarity);
	const reward = usualReward(
		quest && rarity ? { ...quest, reward: QUESTS.normalReward } : quest,
		bp
	);
	const factor =
		(quest?.plusOnly ? QUESTS.plus.rewardFactor : 1) *
		(rarity ? DAILY_RARITY_RULES[rarity].rewardFactor : 1);
	const pay = (amount: number) => Math.ceil(amount * factor);
	return {
		battlepassXp: pay(reward.battlepassXp),
		gems: pay(reward.gems),
		xp: pay(reward.xp),
	};
}

/**
 * Completion reward (legacy `T_CompleteQuest`): with an open battle pass,
 * 250 XP + `reward` BP XP only when `reward > 0` (a reward-0 quest paid
 * nothing); without one, `reward == 5` pays the normal tier and EVERY other
 * value (0, 7, 10, 15 …) the HARD tier (`StrEqual(sReward, "5")`). One with a
 * reward of its own (`pay`, #1699) pays that to everyone; its battle pass XP
 * needs an open battle pass. A season's own pass (#532) runs all the time, so
 * it takes nothing away: the tier is paid as without a pass, plus `reward` BP XP.
 */
function usualReward(
	quest: Pick<QuestLean, "pay" | "reward"> | null,
	bp: BattlepassStatus
): QuestReward {
	if (quest?.pay) {
		const { battlepassXp, gems, xp } = quest.pay;
		return { battlepassXp: battlepassOpen(bp) ? battlepassXp : 0, gems, xp };
	}
	const reward = Math.trunc(quest?.reward ?? 0);
	const open = battlepassOpen(bp);
	const season = typeof bp.campaign?.seasonNumber === "number";
	if (open && !season) {
		return reward > 0
			? { battlepassXp: reward, gems: 0, xp: QUESTS.battlepass.xp }
			: { battlepassXp: 0, gems: 0, xp: 0 };
	}
	const tier = reward === QUESTS.normalReward ? QUESTS.normal : QUESTS.hard;
	return {
		battlepassXp: open ? Math.max(0, reward) : 0,
		gems: tier.gems,
		xp: tier.xp,
	};
}
