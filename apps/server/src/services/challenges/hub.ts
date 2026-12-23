// Challenges hub read model (load_challenges.php): every enabled, unlocked set
// grouped by enabled category, with the signed-in user's progress and the tab
// buckets each set belongs to.

import type { Hub, HubChallenge, HubSet } from "@hype/contracts/challenges";
import { compareStepNames } from "@hype/contracts/step-order";
import {
	ACTIVE_CHALLENGES_WARNING,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	EventModel,
	MAX_ACTIVE_CHALLENGES,
	type mongoose,
	UserChallengeModel,
	type UserChallengeStatus,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { dropSpent } from "../item-rewards/campaign";
import { countActiveChallenges } from "./activation";
import { packArt } from "./mvm-pack-art";
import {
	isExpired,
	percent,
	setBonus,
	setBuckets,
	unescapeNewlines,
	unlockTime,
} from "./rules";
import { stepRules } from "./step-rules";
import {
	challengeRewards,
	type RewardView,
	setRewards,
	type UserView,
	userViews,
} from "./views";

type Id = mongoose.Types.ObjectId;

export type {
	Hub,
	HubBonus,
	HubCategory,
	HubChallenge,
	HubSet,
} from "@hype/contracts/challenges";

const compareName = (a: { name: string }, b: { name: string }) =>
	a.name < b.name ? -1 : Number(a.name > b.name); // legacy ORDER BY BIN(name)

const comparePosition = (a: ChallengeDoc, b: ChallengeDoc) =>
	(a.position ?? 0) - (b.position ?? 0) || compareName(a, b);

interface ChallengeDoc {
	_id: Id;
	description?: string | null;
	/** Titan Law filter and the legacy columns it is read from (step rules). */
	filter?: unknown;
	map?: string | null;
	name: string;
	parameters?: string | null;
	points: number;
	/** The order of an event campaign. */
	position?: number | null;
	setId: Id;
	/** Absent or null on 189 challenges of the legacy import. */
	unlockAt?: Date | null;
}

interface RowDoc {
	challengeId: Id;
	pinned: boolean;
	progress: number;
	setId: Id;
	status: string;
}

interface RequirementDoc {
	requiredSetId: Id;
	setId: Id;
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

/** Set id → names of prerequisite sets the user has not finished. */
async function lockedByMap(
	requirements: RequirementDoc[],
	rows: RowDoc[]
): Promise<Map<string, string[]>> {
	const requiredSetIds = [
		...new Set(requirements.map((r) => String(r.requiredSetId))),
	];
	if (requiredSetIds.length === 0) {
		return new Map();
	}
	const [requiredChallenges, requiredSets] = await Promise.all([
		ChallengeModel.find(
			{ setId: { $in: requiredSetIds } },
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
	return lockedBy;
}

/** Still locked, with a date it opens on: it can be previewed. */
const datedLater = (c: Pick<ChallengeDoc, "unlockAt">, now: Date) =>
	Number.isFinite(unlockTime(c.unlockAt)) &&
	unlockTime(c.unlockAt) >= now.getTime();

function challengeView(
	c: ChallengeDoc,
	row: RowDoc | undefined,
	rewards: Map<string, RewardView[]>,
	now: Date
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
		description: unescapeNewlines(c.description ?? ""),
		id: String(c._id),
		locked,
		name: c.name,
		owned: Boolean(row),
		pinned: row?.pinned ?? false,
		points: c.points,
		progress: row?.progress ?? 0,
		rewards: rewards.get(String(c._id)) ?? [],
		rules: stepRules(c),
		status: (row?.status as UserChallengeStatus | undefined) ?? null,
		unlockAt: isoOrNull(c.unlockAt),
	};
}

interface EventDoc {
	_id: Id;
	banner?: string | null;
	title: string;
}

interface HubContext {
	challengesBySet: Map<string, ChallengeDoc[]>;
	events: Map<string, EventDoc>;
	hosts: Map<string, UserView>;
	lockedBy: Map<string, string[]>;
	now: Date;
	/** Picture of a Machine Attacks pack, by season key (#1557). */
	packArt: Map<string, string>;
	rewardMap: Map<string, RewardView[]>;
	rowByChallenge: Map<string, RowDoc>;
	setRewardMap: Map<string, RewardView[]>;
}

interface SetDoc {
	_id: Id;
	authorId?: Id | null;
	categoryId: Id;
	code: string;
	description?: string | null;
	enabled: boolean;
	/** The event it is the campaign of (#1495). */
	eventId?: Id | null;
	expiresAt?: Date | null;
	image?: string | null;
	name: string;
	plusMonths?: number | null;
	rewardRequirement: number;
	/** The host who gives their own items as the rewards (#1496). */
	rewardsFrom?: Id | null;
	seasonKey?: string | null;
	unlockAt?: Date | null;
}

function setView(set: SetDoc, ctx: HubContext): HubSet {
	const id = String(set._id);
	const event = ctx.events.get(String(set.eventId));
	const list = [...(ctx.challengesBySet.get(id) ?? [])].sort(
		set.eventId ? comparePosition : compareName
	);
	const statuses: UserChallengeStatus[] = [];
	let points = 0;
	let progress = 0;
	const challenges = list.map((c) => {
		const row = ctx.rowByChallenge.get(String(c._id));
		const view = challengeView(c, row, ctx.rewardMap, ctx.now);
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
		buckets: setBuckets(set, statuses, ctx.now, list.length),
		categoryId: String(set.categoryId),
		challenges,
		description: set.description ?? "",
		event: set.eventId
			? { id: String(set.eventId), title: event?.title ?? "" }
			: null,
		expired: isExpired(set, ctx.now),
		expiresAt: set.expiresAt ? set.expiresAt.toISOString() : null,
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
		plusMonths,
		progressPercent: percent(progress, points),
		rewards,
	};
}

export async function buildHub(
	userId: Id | string,
	now = new Date()
): Promise<Hub> {
	const categories = await ChallengeCategoryModel.find({ enabled: true })
		.sort({ legacyId: 1, name: 1 })
		.lean();
	const sets = await ChallengeSetModel.find({
		categoryId: { $in: categories.map((c) => c._id) },
		enabled: true,
		unlockAt: { $lte: now },
	}).lean<SetDoc[]>();
	const setIds = sets.map((s) => s._id);

	const [
		challenges,
		rows,
		requirements,
		setRewardMap,
		activeCount,
		hosts,
		events,
	] = await Promise.all([
		ChallengeModel.find(
			{ setId: { $in: setIds } },
			{
				description: 1,
				filter: 1,
				map: 1,
				name: 1,
				parameters: 1,
				points: 1,
				position: 1,
				setId: 1,
				unlockAt: 1,
			}
		).lean<ChallengeDoc[]>(),
		UserChallengeModel.find(
			{ userId },
			{ challengeId: 1, pinned: 1, progress: 1, setId: 1, status: 1 }
		).lean<RowDoc[]>(),
		ChallengeRequirementModel.find(
			{ setId: { $in: setIds } },
			{ requiredSetId: 1, setId: 1 }
		).lean<RequirementDoc[]>(),
		setRewards(setIds),
		countActiveChallenges(userId, now),
		userViews(sets.map((s) => s.authorId)),
		EventModel.find(
			{ _id: { $in: sets.flatMap((s) => (s.eventId ? [s.eventId] : [])) } },
			{ banner: 1, title: 1 }
		).lean<EventDoc[]>(),
	]);

	const [rewardMap, lockedBy, art] = await Promise.all([
		challengeRewards(
			challenges
				.filter((c) => Number.isFinite(unlockTime(c.unlockAt)))
				.map((c) => c._id)
		),
		lockedByMap(requirements, rows),
		// A pack without its picture still shows, with its group's.
		packArt().catch(() => new Map<string, string>()),
	]);
	// Items a host gave run out: a reward nobody can earn any more is not shown.
	const held = new Set(
		sets.filter((s) => s.rewardsFrom).map((s) => String(s._id))
	);
	await dropSpent(
		[rewardMap, setRewardMap],
		[
			...held,
			...challenges
				.filter((c) => held.has(String(c.setId)))
				.map((c) => String(c._id)),
		]
	);
	const ctx: HubContext = {
		challengesBySet: groupBy(challenges, (c) => String(c.setId)),
		events: new Map(events.map((e) => [String(e._id), e])),
		hosts,
		lockedBy,
		now,
		packArt: art,
		rewardMap,
		rowByChallenge: new Map(rows.map((r) => [String(r.challengeId), r])),
		setRewardMap,
	};
	const setsByCategory = groupBy(
		// In reading order: "Ep 2" before "Ep 10".
		[...sets]
			.sort((a, b) => compareStepNames(a.name, b.name) || compareName(a, b))
			.map((set) => setView(set, ctx)),
		(s) => s.categoryId
	);

	return {
		activeCount,
		activeLimit: MAX_ACTIVE_CHALLENGES,
		activeWarning: ACTIVE_CHALLENGES_WARNING,
		categories: categories.map((c) => ({
			banner: c.banner ?? "",
			description: unescapeNewlines(c.description ?? ""),
			id: String(c._id),
			name: c.name,
			sets: setsByCategory.get(String(c._id)) ?? [],
		})),
		now: now.toISOString(),
	};
}
