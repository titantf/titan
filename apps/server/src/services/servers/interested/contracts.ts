// The contracts a player or a party can want to play (titantf/titan#2202), by
// the id the website knows them by: a daily or group contract, a market, side
// or class contract, a campaign step, or the community's goal of the week.
// Where they count is read from the same rules the game counts them with.
import { toldTask } from "@hype/contracts/law-bots";
import {
	ChallengeModel,
	ChallengeSetModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityLawModel,
	GameQuestDefModel,
	LawModuleModel,
	mongoose,
	QuestModel,
} from "@hype/db";
import {
	GROUP_SCOPES,
	isUnreadableFilter,
	type LawFilter,
} from "@hype/game-contract";

import { weekName } from "../../challenges/community-goal";
import { shownNow } from "../../challenges/season-preview";
import {
	challengeLaw,
	taskLaw,
} from "../../game/challenges-contracts/bot-tasks";
import {
	lawModulesOf,
	OBJECTIVE_FIELDS,
	objectivesOf,
	type StoredObjective,
	type WithObjectives,
} from "../../game/challenges-contracts/challenge-objectives";
import {
	contractInfos,
	tasksByOwner,
} from "../../game/challenges-contracts/contract-info";
import { liveOfferGroups } from "../../game/challenges-contracts/contract-offers";
import { filterOf } from "../../game/challenges-contracts/law";
import { openGroupQuests } from "../../game/quests-law/group-defs";
import { openAt } from "../../game/quests-law/quest-pick";
import { canBeDone, playerQuest } from "../../game/quests-law/quest-text";
import { boardJobLocks } from "../../player-contracts/board";
import { taskRules } from "../../progression/hub/hub-tasks";
import { cached } from "../../stats/cache";

type Id = mongoose.Types.ObjectId;

/** Words and rules of a contract change rarely. */
const TTL_MS = 30_000;
/** Where all its contracts can be picked: this many at most of the market. */
const PICKED_MAX = 100;

export interface WantedContract {
	/** The rules of its tasks: it counts wherever one of them does. */
	filters: LawFilter[];
	/** Its page on the website. */
	href: string;
	/** Which kind of contract it is, in the site's words. */
	note: string;
	/** The one server it counts on; null: every server. */
	serverId: string | null;
	title: string;
}
type Wanted = [id: string, contract: WantedContract][];

const TAB = {
	class: { href: "/contracts/elite", note: "Elite contract" },
	job: { href: "/contracts/market", note: "Market contract" },
	side: { href: "/contracts/side", note: "Side Hustle" },
} as const;

/** The tab of a contract, searched for its name. */
const found = (tab: string, title: string) =>
	`${tab}?q=${encodeURIComponent(title)}`;

const readable = (filters: readonly LawFilter[]) =>
	filters.filter((filter) => !isUnreadableFilter(filter));

/** The codes of these law modules, by id. */
async function moduleCodes(
	ids: readonly (Id | null | undefined)[]
): Promise<Map<string, string>> {
	const rows = await LawModuleModel.find(
		{ _id: { $in: ids.filter(Boolean) } },
		{ code: 1 }
	).lean();
	return new Map(rows.map((row) => [String(row._id), row.code]));
}

/** Daily contracts, and the ones a server, a team or a party fills together. */
async function quests(ids: readonly Id[], now: Date): Promise<Wanted> {
	const [rows, defs] = await Promise.all([
		QuestModel.find(
			{ ...openAt(now), _id: { $in: ids } },
			{ description: 1, filter: 1, scope: 1 }
		).lean<
			{
				_id: Id;
				description?: string | null;
				filter?: unknown;
				scope?: string | null;
			}[]
		>(),
		GameQuestDefModel.find(
			{ questId: { $in: ids }, retired: { $ne: true } },
			{ code: 1, questId: 1 }
		).lean(),
	]);
	const codes = new Map(defs.map((def) => [String(def.questId), def.code]));
	return rows.flatMap((row): Wanted => {
		const id = String(row._id);
		const code = codes.get(id);
		if (!(code && canBeDone(code, row.filter))) {
			return [];
		}
		const quest = playerQuest(code, row);
		const title = quest.description ?? "";
		const group = GROUP_SCOPES.some((scope) => scope === row.scope);
		return [
			[
				id,
				{
					filters: readable([filterOf({ filter: quest.filter })]),
					href: group ? "/contracts/team" : found("/contracts/daily", title),
					note: group ? "Group contract" : "Daily contract",
					serverId: null,
					title,
				},
			],
		];
	});
}

/** Market, side and class contracts; a player's own while it can be taken. */
async function staffContracts(ids: readonly Id[], now: Date): Promise<Wanted> {
	const infos = await contractInfos(ids, undefined, true);
	const open = [...infos.values()].filter((info) => !info.guildOnly);
	const [tasks, jobs] = await Promise.all([
		tasksByOwner({
			contractId: { $in: open.map(({ id }) => id) },
			runId: null,
		}),
		boardJobLocks(
			open.filter((info) => info.player).map(({ id }) => id),
			null,
			now
		),
	]);
	const { modules } = await taskRules([...tasks.values()].flat());
	return open
		.filter((info) => !info.player || jobs.has(String(info.id)))
		.map((info) => {
			const { href, note } = TAB[info.category];
			const rows = tasks.get(String(info.id)) ?? [];
			return [
				String(info.id),
				{
					filters: readable(
						rows.map(
							(task) =>
								taskLaw(task, modules.get(String(task.lawModuleId)) ?? "")
									.filter
						)
					),
					href: found(href, info.name),
					note,
					serverId: null,
					title: info.name,
				},
			];
		});
}

type StepRow = StoredObjective &
	WithObjectives & { _id: Id; description?: string | null; setId: Id };

/** Steps of the campaigns that are open, or open soon. */
async function campaignSteps(ids: readonly Id[], now: Date): Promise<Wanted> {
	const steps = await ChallengeModel.find(
		{ _id: { $in: ids } },
		{
			...OBJECTIVE_FIELDS,
			description: 1,
			filter: 1,
			lawModuleId: 1,
			map: 1,
			name: 1,
			parameters: 1,
			points: 1,
			setId: 1,
		}
	).lean<StepRow[]>();
	if (steps.length === 0) {
		return [];
	}
	const [sets, codes] = await Promise.all([
		ChallengeSetModel.find(
			{
				...shownNow(now),
				_id: { $in: steps.map((step) => step.setId) },
				enabled: true,
				tournamentId: null,
			},
			{ name: 1, serverId: 1 }
		).lean(),
		moduleCodes(steps.flatMap(lawModulesOf)),
	]);
	const setOf = new Map(sets.map((set) => [String(set._id), set]));
	return steps.flatMap((step): Wanted => {
		const set = setOf.get(String(step.setId));
		if (!set) {
			return [];
		}
		const lawOf = (goal: StoredObjective & { description?: string | null }) =>
			challengeLaw(goal, codes.get(String(goal.lawModuleId)) ?? "");
		const goals = objectivesOf(step);
		const title = lawOf(step).name;
		return [
			[
				String(step._id),
				{
					filters: readable(
						(goals.length > 0 ? goals : [step]).map(
							(goal) => lawOf(goal).filter
						)
					),
					href: found("/contracts/campaign", title),
					note: set.name,
					serverId: set.serverId ? String(set.serverId) : null,
					title,
				},
			],
		];
	});
}

/** The community's goal of this week. */
async function communityGoal(ids: readonly Id[], now: Date): Promise<Wanted> {
	const week = await CommunityChallengeWeekModel.findOne(
		{ _id: { $in: ids }, expiresAt: { $gte: now } },
		{ challengeId: 1, goal: 1 }
	).lean();
	if (!week) {
		return [];
	}
	const { challengeId } = week;
	const [goal, law] = await Promise.all([
		CommunityChallengeModel.findById(challengeId, {
			name: 1,
			points: 1,
		}).lean(),
		GameCommunityLawModel.findOne(
			{ challengeId },
			{ filter: 1, module: 1 }
		).lean(),
	]);
	if (!law) {
		return [];
	}
	const filter = filterOf({ filter: law.filter });
	return [
		[
			String(week._id),
			{
				filters: readable([filter]),
				href: "/contracts/community",
				note: "Community contract",
				serverId: null,
				title: toldTask({
					filter,
					module: law.module ?? "",
					text: weekName(goal, week.goal),
				}),
			},
		],
	];
}

/** The contracts with these ids that somebody can play now. */
async function readContracts(
	contractIds: readonly string[],
	now: Date
): Promise<Map<string, WantedContract>> {
	const ids = contractIds.map((id) => new mongoose.Types.ObjectId(id));
	const lists = await Promise.all([
		quests(ids, now),
		staffContracts(ids, now),
		campaignSteps(ids, now),
		communityGoal(ids, now),
	]);
	return new Map(
		lists.flat().filter(([, { filters, title }]) => filters.length > 0 && title)
	);
}

/** A contract by its id; null when nobody can play it now. */
export const findContract = (
	id: string,
	now: Date
): Promise<WantedContract | null> =>
	cached(
		`servers:interested:contract:${id}`,
		TTL_MS,
		async () => (await readContracts([id], now)).get(id) ?? null
	);

/**
 * The contracts everybody can play: the group contracts, the community's goal
 * and the market. A campaign step is wanted from its own page.
 */
export async function openContracts(
	now: Date
): Promise<Map<string, WantedContract>> {
	const [groups, week, offers] = await Promise.all([
		openGroupQuests(now),
		CommunityChallengeWeekModel.findOne(
			{ expiresAt: { $gte: now } },
			{ _id: 1 }
		)
			.sort({ week: -1 })
			.lean(),
		liveOfferGroups(now),
	]);
	return await readContracts(
		[
			...groups.map((group) => String(group.id)),
			...(week ? [String(week._id)] : []),
			...[...offers.keys()].slice(0, PICKED_MAX),
		],
		now
	);
}
