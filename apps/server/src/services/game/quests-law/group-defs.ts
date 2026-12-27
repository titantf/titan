// Group contracts (titantf/titan#196): which ones are open, and whose shared
// counter a player's points belong to. Counting: ./group-counters.ts, adding up
// and paying: ./group-fold.ts and ./group-pay.ts.
import { GameQuestDefModel, PartyModel, QuestModel } from "@hype/db";
import {
	GROUP_QUESTS,
	GROUP_SCOPES,
	GROUP_TEAMS,
	type GroupScope,
	type GroupTeam,
	groupDay,
	groupDayEnd,
	groupMinPart,
	type LawFilter,
	LawFilterSchema,
	type QuestReward,
} from "@hype/game-contract";

import type { ClientSession, ObjectId } from "../core/types";
import { openAt } from "./quest-pick";
import { goalOf, isHard } from "./quest-rows";
import { canBeDone, playerQuest } from "./quest-text";

/**
 * A game server sends points every few seconds. What was on its way when
 * someone else filled the contract still counts to a player's own part.
 */
export const GROUP_GRACE_MS = 60_000;

const isGroupScope = (scope: unknown): scope is GroupScope =>
	GROUP_SCOPES.some((known) => known === scope);

export interface GroupDef {
	/** Law module code. */
	code: string;
	description: string;
	filter: LawFilter;
	goal: number;
	hard: boolean;
	id: ObjectId;
	minPart: number;
	/** A reward of its own (#1699), else the usual one for `reward`. */
	pay: QuestReward | null;
	/** `Quest.reward` (10 = HARD). */
	reward: number;
	scope: GroupScope;
}

interface GroupQuestRow {
	_id: ObjectId;
	description?: string | null;
	filter?: unknown;
	pay?: QuestReward | null;
	points?: number | null;
	reward?: number | null;
	scope?: string | null;
}

const FIELDS = {
	description: 1,
	filter: 1,
	pay: 1,
	points: 1,
	reward: 1,
	scope: 1,
} as const;

/** Conditions over time belong to one player, so a group cannot fill them. */
export const isPersonalRule = (filter: LawFilter): boolean =>
	Boolean(filter.startTimer || filter.streak || filter.timer);

/** The contract as it counts; null when nobody can do it. */
function defOf(row: GroupQuestRow, code: string): GroupDef | null {
	const { scope } = row;
	const quest = playerQuest(code, row);
	const filter = LawFilterSchema.safeParse(quest.filter ?? {});
	const goal = goalOf(quest);
	if (
		!(isGroupScope(scope) && filter.success && goal > 0) ||
		isPersonalRule(filter.data) ||
		!canBeDone(code, row.filter)
	) {
		return null;
	}
	return {
		code,
		description: quest.description ?? "",
		filter: filter.data,
		goal,
		hard: isHard(quest),
		id: row._id,
		minPart: groupMinPart(scope, goal),
		pay: quest.pay ?? null,
		reward: quest.reward ?? 0,
		scope,
	};
}

/** The group contracts open at `at`: server, then team, then party. */
export async function openGroupQuests(at: Date): Promise<GroupDef[]> {
	const rows = await QuestModel.find(
		{ ...openAt(at), scope: { $in: [...GROUP_SCOPES] } },
		FIELDS
	)
		.sort({ _id: 1 })
		.limit(GROUP_QUESTS.maxActive)
		.lean<GroupQuestRow[]>();
	if (rows.length === 0) {
		return [];
	}
	const codes = await GameQuestDefModel.find(
		{ questId: { $in: rows.map((row) => row._id) }, retired: { $ne: true } },
		{ code: 1, questId: 1 }
	).lean();
	const codeOf = new Map(codes.map((d) => [String(d.questId), d.code]));
	const place = (def: GroupDef) => GROUP_SCOPES.indexOf(def.scope);
	return rows
		.flatMap((row) => {
			const code = codeOf.get(String(row._id));
			return (code && defOf(row, code)) || [];
		})
		.sort((a, b) => place(a) - place(b));
}

/** The words, goal and reward a run starts with. Null: the contract is gone. */
export async function termsOf(
	questId: string,
	scope: GroupScope,
	session: ClientSession
) {
	const row = await QuestModel.findOne({ _id: questId }, FIELDS)
		.session(session)
		.lean<GroupQuestRow | null>();
	const def = await GameQuestDefModel.findOne({ questId }, { code: 1 })
		.session(session)
		.lean();
	if (!(row && def)) {
		return null;
	}
	const quest = playerQuest(def.code, row);
	const goal = Math.max(1, goalOf(quest));
	return {
		description: quest.description ?? "",
		goal,
		minPart: groupMinPart(scope, goal),
		pay: quest.pay ?? null,
		questId: row._id,
		reward: quest.reward ?? 0,
	};
}

/* ----------------------------------- runs ----------------------------------- */

/** One shared counter: its unique key and when it stops. */
export interface RunRef {
	endsAt: Date;
	key: string;
}

export function serverRun(
	questId: ObjectId | string,
	serverId: ObjectId | string,
	at: Date
): RunRef {
	const day = groupDay(at);
	return {
		endsAt: groupDayEnd(day),
		key: `server:${questId}:${serverId}:${day}`,
	};
}

export function teamRun(
	questId: ObjectId | string,
	serverId: ObjectId | string,
	team: GroupTeam,
	at: Date
): RunRef {
	const day = groupDay(at);
	return {
		endsAt: groupDayEnd(day),
		key: `team:${questId}:${serverId}:${team}:${day}`,
	};
}

/** The player's party and the day its shared counters belong to. */
export interface GroupParty {
	day: number;
	endsAt: Date;
	id: ObjectId;
}

export async function groupPartyOf(
	userId: ObjectId,
	at: Date
): Promise<GroupParty | null> {
	const party = await PartyModel.exists({ "members.userId": userId });
	const day = groupDay(at);
	return party ? { day, endsAt: groupDayEnd(day), id: party._id } : null;
}

export const partyRun = (
	questId: ObjectId | string,
	{ day, endsAt, id }: GroupParty
): RunRef => ({ endsAt, key: `party:${questId}:${id}:${day}` });

/** What a run key says: whose it is, which quest and which UTC day. */
export function readRunKey(key: string): {
	day: number;
	placeId: string;
	questId: string;
	scope: GroupScope;
	team: GroupTeam | null;
} {
	const [scope, questId = "", placeId = "", team] = key.split(":");
	const known = isGroupScope(scope) ? scope : "server";
	return {
		day: Number(key.slice(key.lastIndexOf(":") + 1)),
		placeId,
		questId,
		scope: known,
		team:
			known === "team"
				? (GROUP_TEAMS.find((side) => side === team) ?? null)
				: null,
	};
}
