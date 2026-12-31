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
	MAX_ACTIVE_CHALLENGES,
	type mongoose,
	UserChallengeModel,
	type UserChallengeStatus,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { timedPart } from "../../lib/request-log";
import { challengeLaw } from "../game/challenges-contracts/bot-tasks";
import {
	hubObjectives,
	lawModulesOf,
} from "../game/challenges-contracts/challenge-objectives";
import { rewardAllowance } from "../game/challenges-contracts/reward-limit";
import { dropSpent } from "../item-rewards/campaign";
import { countActiveChallenges } from "./activation";
import { shownSteps } from "./campaign-steps";
import { fixedSetIds } from "./fixed-rewards";
import { packArt } from "./mvm-pack-art";
import { packsBefore, prerequisitesOf } from "./pack-prerequisites";
import {
	type ChallengeDoc,
	type EventDoc,
	type PackReads,
	startPackReads,
} from "./pack-reads";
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
import { type SetDoc, storedPacks } from "./stored-packs";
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
	completedAt?: Date | null;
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

/** The LAW modules the steps count with: code by id, public text by code. */
async function modulesOf(steps: ChallengeDoc[], reads: PackReads) {
	const rows = await reads.modules(steps.flatMap(lawModulesOf));
	return {
		descriptions: new Map(rows.map((r) => [r.code, r.description ?? ""])),
		modules: new Map(rows.map((r) => [String(r._id), r.code])),
	};
}

/** What the packs pay this player, without the rewards that have run out. */
async function payoutsOf(
	setIds: Id[],
	sets: SetDoc[],
	steps: ChallengeDoc[],
	fixed: ReadonlySet<string>,
	reads: PackReads
) {
	const [setRewardMap, rewardMap] = await Promise.all([
		setRewards(setIds, fixed, reads.setRewards),
		challengeRewards(
			steps
				.filter((c) => Number.isFinite(unlockTime(c.unlockAt)))
				.map((c) => c._id),
			new Set(
				steps
					.filter((c) => fixed.has(String(c.setId)))
					.map((c) => String(c._id))
			),
			reads.stepRewards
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

/**
 * A finished step is full, also when staff changed its amount since (#6287):
 * its row keeps the number it was finished with.
 */
const progressOf = (c: ChallengeDoc, row: RowDoc | undefined): number =>
	row?.status === "completed" ? c.points : (row?.progress ?? 0);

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
		progress: progressOf(c, row),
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
				progress += progressOf(c, row);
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
	/** Public description by module code. */
	descriptions: Map<string, string>;
	/** Set id → when the player last completed a challenge of it. */
	finishedAt: Map<string, Date>;
	/** By challenge id. */
	laws: Map<string, StepLaw>;
}

/** When each pack of the player was finished: its last completed challenge. */
function finishedAtOf(rows: readonly RowDoc[]): Map<string, Date> {
	const finished = new Map<string, Date>();
	for (const { completedAt, setId, status } of rows) {
		const key = String(setId);
		const last = finished.get(key);
		const later = completedAt && !(last && last >= completedAt);
		if (status === "completed" && later) {
			finished.set(key, completedAt);
		}
	}
	return finished;
}

/**
 * The packs by group and the content they were made from, so the contracts hub
 * (progression/hub/hub-challenges.ts) reads nothing twice (#1459) and nothing
 * it does not show (#3182).
 */
export async function readPacks(
	userId: Id | string,
	now: Date
): Promise<{ categories: Hub["categories"]; content: HubContent }> {
	// What the packs hold is read for the packs of last time, at once (#3182).
	const reads = startPackReads();
	// What the player has needs only their id: it does not wait for the packs.
	const [packs, rows, art] = await Promise.all([
		timedPart("packsStored", storedPacks(now, reads)),
		UserChallengeModel.find(
			{ userId },
			{
				challengeId: 1,
				completedAt: 1,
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
		// A pack without its picture still shows, with its group's.
		packArt().catch(() => new Map<string, string>()),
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
		modulesOf(stored, reads),
		timedPart("packsRewards", payoutsOf(setIds, sets, stored, fixed, reads)),
		prerequisitesOf(requirements, rows, reads),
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

	return {
		categories: categories.map((c) => ({
			banner: c.banner ?? "",
			description: unescapeNewlines(contractWords(c.description ?? "")),
			id: String(c._id),
			name: contractWords(c.name),
			sets: setsByCategory.get(String(c._id)) ?? [],
		})),
		content: {
			after: packsBefore(requirements, required.names),
			descriptions: law.descriptions,
			finishedAt: finishedAtOf(rows),
			laws,
		},
	};
}

export async function buildHub(
	userId: Id | string,
	now = new Date()
): Promise<Hub> {
	const [{ categories }, activeCount, rewardLimit] = await Promise.all([
		readPacks(userId, now),
		countActiveChallenges(userId, now),
		rewardAllowance(userId, now),
	]);
	return {
		activeCount,
		activeLimit: MAX_ACTIVE_CHALLENGES,
		activeWarning: ACTIVE_CHALLENGES_WARNING,
		categories,
		now: now.toISOString(),
		...(rewardLimit && { rewardLimit }),
	};
}
