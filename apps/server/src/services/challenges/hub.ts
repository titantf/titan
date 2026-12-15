// Challenges hub read model (load_challenges.php): every enabled, unlocked set
// grouped by enabled category, with the signed-in user's progress and the tab
// buckets each set belongs to.

import type { Hub, HubChallenge, HubSet } from "@hype/contracts/challenges";
import {
	ACTIVE_CHALLENGES_WARNING,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	MAX_ACTIVE_CHALLENGES,
	type mongoose,
	UserChallengeModel,
	type UserChallengeStatus,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { countActiveChallenges } from "./activation";
import {
	isExpired,
	percent,
	setBonus,
	setBuckets,
	unescapeNewlines,
	unlockTime,
} from "./rules";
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

interface ChallengeDoc {
	_id: Id;
	description?: string | null;
	name: string;
	points: number;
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

function challengeView(
	c: ChallengeDoc,
	row: RowDoc | undefined,
	rewards: Map<string, RewardView[]>,
	now: Date
): HubChallenge {
	const locked = unlockTime(c.unlockAt) >= now.getTime();
	if (locked) {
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
		status: (row?.status as UserChallengeStatus | undefined) ?? null,
		unlockAt: isoOrNull(c.unlockAt),
	};
}

interface HubContext {
	challengesBySet: Map<string, ChallengeDoc[]>;
	hosts: Map<string, UserView>;
	lockedBy: Map<string, string[]>;
	now: Date;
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
	expiresAt?: Date | null;
	name: string;
	plusMonths?: number | null;
	rewardRequirement: number;
	unlockAt?: Date | null;
}

function setView(set: SetDoc, ctx: HubContext): HubSet {
	const id = String(set._id);
	const list = [...(ctx.challengesBySet.get(id) ?? [])].sort(compareName);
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
		buckets: setBuckets(set, statuses, ctx.now),
		categoryId: String(set.categoryId),
		challenges,
		description: set.description ?? "",
		expired: isExpired(set, ctx.now),
		expiresAt: set.expiresAt ? set.expiresAt.toISOString() : null,
		hasCode: set.code !== "",
		host: set.authorId ? (ctx.hosts.get(String(set.authorId)) ?? null) : null,
		id,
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

	const [challenges, rows, requirements, setRewardMap, activeCount, hosts] =
		await Promise.all([
			ChallengeModel.find(
				{ setId: { $in: setIds } },
				{ description: 1, name: 1, points: 1, setId: 1, unlockAt: 1 }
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
		]);

	const [rewardMap, lockedBy] = await Promise.all([
		challengeRewards(
			challenges
				.filter((c) => unlockTime(c.unlockAt) < now.getTime())
				.map((c) => c._id)
		),
		lockedByMap(requirements, rows),
	]);
	const ctx: HubContext = {
		challengesBySet: groupBy(challenges, (c) => String(c.setId)),
		hosts,
		lockedBy,
		now,
		rewardMap,
		rowByChallenge: new Map(rows.map((r) => [String(r.challengeId), r])),
		setRewardMap,
	};
	const setsByCategory = groupBy(
		[...sets].sort(compareName).map((set) => setView(set, ctx)),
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
