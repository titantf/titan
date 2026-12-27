// Challenges hub read model (load_challenges.php): every enabled, unlocked set
// grouped by enabled category, with the signed-in user's progress and the tab
// buckets each set belongs to. A season pack shows a week before it opens,
// locked and in no tab bucket, so the page can count down to it (#1684). A set
// without a step is left out; one whose steps are all on hold has ended
// (./campaign-steps.ts, #2000).

import type { RewardSpan } from "@hype/contracts/challenge-reward-limit";
import type { Hub, HubChallenge, HubSet } from "@hype/contracts/challenges";
import { contractWords } from "@hype/contracts/law-words";
import { compareStepNames } from "@hype/contracts/step-order";
import {
	ACTIVE_CHALLENGES_WARNING,
	ChallengeModel,
	ChallengeSetModel,
	MAX_ACTIVE_CHALLENGES,
	type mongoose,
	UserChallengeModel,
	type UserChallengeStatus,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { challengeLaw } from "../game/challenges-contracts/bot-tasks";
import { moduleCodes } from "../game/challenges-contracts/caps";
import {
	hubObjectives,
	lawModulesOf,
} from "../game/challenges-contracts/challenge-objectives";
import { STEP_IN_PLAY } from "../game/challenges-contracts/game-fit";
import { rewardAllowance } from "../game/challenges-contracts/reward-limit";
import { dropSpent } from "../item-rewards/campaign";
import { moduleDescriptions } from "../progression/hub/hub-parts";
import { countActiveChallenges } from "./activation";
import { shownSteps } from "./campaign-steps";
import { fixedSetIds } from "./fixed-rewards";
import { packArt } from "./mvm-pack-art";
import {
	comparePosition,
	isExpired,
	needsGems,
	opensView,
	percent,
	setBonus,
	setBuckets,
	unescapeNewlines,
	unlockTime,
} from "./rules";
import { stepRules } from "./step-rules";
import {
	type ChallengeDoc,
	type EventDoc,
	type RequirementDoc,
	type SetDoc,
	storedPacks,
} from "./stored-packs";
import {
	challengeRewards,
	type RewardView,
	setRewards,
	type UserView,
} from "./views";

type Id = mongoose.Types.ObjectId;

export type {
	Hub,
	HubBonus,
	HubCategory,
	HubChallenge,
	HubSet,
} from "@hype/contracts/challenges";

interface RowDoc {
	challengeId: Id;
	/** Unlocked with gems (fixed-rewards.ts). */
	fixedRewards?: boolean | null;
	/** Points per objective of a challenge with several (#248). */
	objectiveProgress?: number[] | null;
	pinned: boolean;
	progress: number;
	receivedAt?: Date | null;
	/** Finished over the reward limit (#219). */
	rewardLimited?: RewardSpan | null;
	setId: Id;
	status: string;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
	const out = new Map<string, T[]>();
	for (const item of items) {
		const k = key(item);
		const list = out.get(k);
		if (list) {
			list.push(item);
		} else {
			out.set(k, [item]);
		}
	}
	return out;
}

interface Prerequisites {
	/** Set id → names of prerequisite sets the user has not finished. */
	lockedBy: Map<string, string[]>;
	/** Name of every prerequisite set by its id. */
	names: Map<string, string>;
}

async function prerequisitesOf(
	requirements: RequirementDoc[],
	rows: RowDoc[]
): Promise<Prerequisites> {
	const requiredSetIds = [
		...new Set(requirements.map((r) => String(r.requiredSetId))),
	];
	if (requiredSetIds.length === 0) {
		return { lockedBy: new Map(), names: new Map() };
	}
	const [requiredChallenges, requiredSets] = await Promise.all([
		ChallengeModel.find(
			{ ...STEP_IN_PLAY, setId: { $in: requiredSetIds } },
			{ setId: 1 }
		).lean(),
		ChallengeSetModel.find(
			{ _id: { $in: requiredSetIds } },
			{ name: 1 }
		).lean(),
	]);
	const completedIds = new Set(
		rows
			.filter((r) => r.status === "completed")
			.map((r) => String(r.challengeId))
	);
	const unfinished = new Set(
		requiredChallenges
			.filter((c) => !completedIds.has(String(c._id)))
			.map((c) => String(c.setId))
	);
	const names = new Map(requiredSets.map((s) => [String(s._id), s.name]));
	const lockedBy = new Map<string, string[]>();
	for (const r of requirements) {
		const required = String(r.requiredSetId);
		if (unfinished.has(required)) {
			const list = lockedBy.get(String(r.setId)) ?? [];
			list.push(names.get(required) ?? "Unknown set");
			lockedBy.set(String(r.setId), list);
		}
	}
	return { lockedBy, names };
}

/** Set id → every pack to finish first, in the order staff added them. */
function packsBefore(
	requirements: RequirementDoc[],
	names: Map<string, string>
): Map<string, string[]> {
	const out = new Map<string, string[]>();
	const added = [...requirements].sort((a, b) =>
		String(a._id).localeCompare(String(b._id))
	);
	for (const r of added) {
		const name = names.get(String(r.requiredSetId));
		if (!name) {
			continue;
		}
		const list = out.get(String(r.setId)) ?? [];
		if (!list.includes(name)) {
			list.push(name);
		}
		out.set(String(r.setId), list);
	}
	return out;
}

/** The LAW modules the steps count with; their descriptions when asked for. */
async function modulesOf(steps: ChallengeDoc[], described: boolean) {
	const modules = await moduleCodes(steps.flatMap(lawModulesOf));
	const descriptions = described
		? await moduleDescriptions([...modules.values()])
		: new Map<string, string>();
	return { descriptions, modules };
}

/** What the packs pay this player, without the rewards that have run out. */
async function payoutsOf(
	setIds: Id[],
	sets: SetDoc[],
	steps: ChallengeDoc[],
	fixed: ReadonlySet<string>
) {
	const [setRewardMap, rewardMap] = await Promise.all([
		setRewards(setIds, fixed),
		challengeRewards(
			steps
				.filter((c) => Number.isFinite(unlockTime(c.unlockAt)))
				.map((c) => c._id),
			new Set(
				steps
					.filter((c) => fixed.has(String(c.setId)))
					.map((c) => String(c._id))
			)
		),
	]);
	// Items a host gave run out: a reward nobody can earn any more is not shown.
	const held = new Set(
		sets.filter((s) => s.rewardsFrom).map((s) => String(s._id))
	);
	await dropSpent(
		[rewardMap, setRewardMap],
		[
			...held,
			...steps
				.filter((c) => held.has(String(c.setId)))
				.map((c) => String(c._id)),
		]
	);
	return { rewardMap, setRewardMap };
}

/** Still locked, with a date it opens on: it can be previewed. */
const datedLater = (c: Pick<ChallengeDoc, "unlockAt">, now: Date) =>
	Number.isFinite(unlockTime(c.unlockAt)) &&
	unlockTime(c.unlockAt) >= now.getTime();

function challengeView(
	c: ChallengeDoc,
	row: RowDoc | undefined,
	{ modules, now, rewardMap }: HubContext
): HubChallenge {
	const locked = unlockTime(c.unlockAt) >= now.getTime();
	// A step with an opening date shows what it asks and pays before it
	// opens; one with no date stays hidden.
	if (locked && !datedLater(c, now)) {
		return {
			description: null,
			id: String(c._id),
			locked,
			name: null,
			owned: Boolean(row),
			pinned: row?.pinned ?? false,
			points: null,
			progress: row?.progress ?? 0,
			rewards: [],
			status: (row?.status as UserChallengeStatus | undefined) ?? null,
			unlockAt: isoOrNull(c.unlockAt),
		};
	}
	return {
		...hubObjectives(
			c,
			row?.objectiveProgress,
			modules,
			row?.status === "completed"
		),
		description: unescapeNewlines(c.description ?? ""),
		id: String(c._id),
		locked,
		name: c.name,
		...opensView(c.opensAfterHours, row?.receivedAt, now),
		owned: Boolean(row),
		pinned: row?.pinned ?? false,
		points: c.points,
		progress: row?.progress ?? 0,
		...(row?.rewardLimited && { rewardLimited: row.rewardLimited }),
		rewards: rewardMap.get(String(c._id)) ?? [],
		rules: stepRules(c),
		status: (row?.status as UserChallengeStatus | undefined) ?? null,
		unlockAt: isoOrNull(c.unlockAt),
	};
}

interface HubContext {
	challengesBySet: Map<string, ChallengeDoc[]>;
	/** Sets none of whose steps can be played any more. */
	ended: Set<string>;
	events: Map<string, EventDoc>;
	hosts: Map<string, UserView>;
	lockedBy: Map<string, string[]>;
	/** LAW module codes by module id. */
	modules: Map<string, string>;
	now: Date;
	/** Picture of a Machine Attacks pack, by season key (#1557). */
	packArt: Map<string, string>;
	rewardMap: Map<string, RewardView[]>;
	rowByChallenge: Map<string, RowDoc>;
	setRewardMap: Map<string, RewardView[]>;
}

function setView(set: SetDoc, ctx: HubContext): HubSet {
	const id = String(set._id);
	const window = { ...set, ended: ctx.ended.has(id) };
	const event = ctx.events.get(String(set.eventId));
	const list = [...(ctx.challengesBySet.get(id) ?? [])].sort(comparePosition);
	const statuses: UserChallengeStatus[] = [];
	let points = 0;
	let progress = 0;
	const challenges = list.map((c) => {
		const row = ctx.rowByChallenge.get(String(c._id));
		const view = challengeView(c, row, ctx);
		if (row) {
			statuses.push(row.status as UserChallengeStatus);
			if (!view.locked) {
				points += c.points;
				progress += row.progress;
			}
		}
		return view;
	});
	const rewards = ctx.setRewardMap.get(id) ?? [];
	const plusMonths = Math.max(0, set.plusMonths ?? 0);
	// The Plus months count as a bonus reward: a pack that pays only Plus
	// still shows its bonus row.
	const bonusRewards = rewards.length + (plusMonths > 0 ? 1 : 0);
	const completed = statuses.filter((s) => s === "completed").length;
	// A player who has the pack never sees a price.
	const price =
		statuses.length === 0 && !window.ended && needsGems(set, ctx.now);
	return {
		bonusAvailable: setBonus(
			set.rewardRequirement,
			bonusRewards,
			list.length,
			0
		),
		bonusMine: setBonus(
			set.rewardRequirement,
			bonusRewards,
			statuses.length,
			completed
		),
		buckets: setBuckets(window, statuses, ctx.now, list.length),
		categoryId: String(set.categoryId),
		challenges,
		description: contractWords(set.description ?? ""),
		event: set.eventId
			? { id: String(set.eventId), title: event?.title ?? "" }
			: null,
		expired: isExpired(window, ctx.now),
		expiresAt: set.expiresAt ? set.expiresAt.toISOString() : null,
		...(price
			? { freeAt: isoOrNull(set.freeAt), gemPrice: set.gemPrice ?? 0 }
			: {}),
		hasCode: set.code !== "",
		host: set.authorId ? (ctx.hosts.get(String(set.authorId)) ?? null) : null,
		id,
		image:
			set.image ||
			event?.banner ||
			ctx.packArt.get(set.seasonKey ?? "") ||
			null,
		lockedBy: ctx.lockedBy.get(id) ?? [],
		name: set.name,
		...(set.newPlayersOnly && { newPlayersOnly: true }),
		...(list.some((c) => typeof c.position === "number") && { ownOrder: true }),
		plusMonths,
		progressPercent: percent(progress, points),
		rewards,
		unlockAt: isoOrNull(set.unlockAt),
	};
}

/** Module code and filter of a step, as the game counts it. */
interface StepLaw {
	filter: unknown;
	module: string;
}

/** What the reads of the hub know about its packs besides the hub itself. */
interface HubContent {
	/** Set id → names of the packs to finish first. */
	after: Map<string, string[]>;
	/** Public description by module code; empty unless `described`. */
	descriptions: Map<string, string>;
	/** By challenge id. */
	laws: Map<string, StepLaw>;
}

/**
 * The hub and the content it was made from, for the contracts hub
 * (progression/hub/hub-challenges.ts), so that page reads nothing twice
 * (#1459). `described` also reads the texts of the modules.
 */
export async function readHub(
	userId: Id | string,
	now: Date,
	described = false
): Promise<{ content: HubContent; hub: Hub }> {
	// What the player has needs only their id: it does not wait for the packs.
	const [packs, rows, activeCount, art, rewardLimit] = await Promise.all([
		storedPacks(now),
		UserChallengeModel.find(
			{ userId },
			{
				challengeId: 1,
				fixedRewards: 1,
				objectiveProgress: 1,
				pinned: 1,
				progress: 1,
				receivedAt: 1,
				rewardLimited: 1,
				setId: 1,
				status: 1,
			}
		).lean<RowDoc[]>(),
		countActiveChallenges(userId, now),
		// A pack without its picture still shows, with its group's.
		packArt().catch(() => new Map<string, string>()),
		rewardAllowance(userId, now),
	]);
	const { allSteps, categories, enabled, events, hosts, requirements } = packs;
	const setIds = enabled.map((s) => s._id);

	const ended = new Set<string>();
	const stored: ChallengeDoc[] = [];
	const listed = new Set<string>();
	for (const [setId, steps] of groupBy(allSteps, (c) => String(c.setId))) {
		const shown = shownSteps(steps);
		stored.push(...shown.steps);
		listed.add(setId);
		if (shown.ended) {
			ended.add(setId);
		}
	}
	const sets = enabled.filter((s) => listed.has(String(s._id)));

	// What this player gets: a pack unlocked with gems pays no random item.
	const fixed = fixedSetIds(sets, rows, now);
	const [law, payouts, required] = await Promise.all([
		modulesOf(stored, described),
		payoutsOf(setIds, sets, stored, fixed),
		prerequisitesOf(requirements, rows),
	]);

	// Names and texts say who counts, as the game shows them (#1607).
	const laws = new Map<string, StepLaw>();
	const challenges = stored.map((c): ChallengeDoc => {
		const module = law.modules.get(String(c.lawModuleId)) ?? "";
		const { description, filter, name } = challengeLaw(c, module);
		laws.set(String(c._id), { filter, module });
		return { ...c, description, name };
	});
	const ctx: HubContext = {
		challengesBySet: groupBy(challenges, (c) => String(c.setId)),
		ended,
		events: new Map(events.map((e) => [String(e._id), e])),
		hosts,
		lockedBy: required.lockedBy,
		modules: law.modules,
		now,
		packArt: art,
		rewardMap: payouts.rewardMap,
		rowByChallenge: new Map(rows.map((r) => [String(r.challengeId), r])),
		setRewardMap: payouts.setRewardMap,
	};
	const setsByCategory = groupBy(
		// In reading order: "Ep 2" before "Ep 10".
		[...sets]
			.sort((a, b) => compareStepNames(a.name, b.name) || comparePosition(a, b))
			.map((set) => setView(set, ctx)),
		(s) => s.categoryId
	);

	const hub: Hub = {
		activeCount,
		activeLimit: MAX_ACTIVE_CHALLENGES,
		activeWarning: ACTIVE_CHALLENGES_WARNING,
		categories: categories.map((c) => ({
			banner: c.banner ?? "",
			description: unescapeNewlines(contractWords(c.description ?? "")),
			id: String(c._id),
			name: contractWords(c.name),
			sets: setsByCategory.get(String(c._id)) ?? [],
		})),
		now: now.toISOString(),
		...(rewardLimit && { rewardLimit }),
	};
	return {
		content: {
			after: packsBefore(requirements, required.names),
			descriptions: law.descriptions,
			laws,
		},
		hub,
	};
}

export async function buildHub(
	userId: Id | string,
	now = new Date()
): Promise<Hub> {
	return (await readHub(userId, now)).hub;
}
