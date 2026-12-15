// Challenges (legacy titan/challenge/{function,pin,timer,menu}.sp):
// - `challenges` snapshot section (≤ 60 active challenges of live sets);
// - `challenges.pin`;
// - `challenge:<userChallengeId>` counters: progress capped at the goal,
//   completion + rewards + set bonus in the event transaction;
// - `GET /challenges/catalog` (enabled categories and sets).
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	ChallengeUserStateModel,
	type mongoose,
	PLUS_MONTH_MS,
	UserChallengeModel,
} from "@hype/db";
import {
	type ChallengeCatalog,
	type ChallengesSection,
	type challengesPin,
	MAX_GAME_CHALLENGES,
} from "@hype/game-contract";
import type { z } from "zod";

import { isLive, plusMonthsLabel, unlockTime } from "../../challenges/rules";
import { extendPlus, notifyPlusGift } from "../../commerce/plus";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
	SectionLoadCtx,
} from "../core/registry";
import { clampDelta, isObjectId, moduleCodes, unix } from "./caps";
import { filterOf } from "./law";
import { grantResolved, resolveRewards } from "./rewards";

type Id = mongoose.Types.ObjectId;

const XP_REASON = "challenge";

/* --------------------------------- section --------------------------------- */

interface ActiveRow {
	challenge: {
		_id: Id;
		filter?: unknown;
		lawModuleId?: Id | null;
		map?: string | null;
		name: string;
		parameters?: string | null;
		points: number;
		unlockAt?: Date | null;
	};
	row: { _id: Id; pinned: boolean; progress: number; setId: Id };
	set: {
		_id: Id;
		categoryId: Id;
		enabled: boolean;
		expiresAt?: Date | null;
		name: string;
		unlockAt?: Date | null;
	};
}

/** The user's progressable challenges in snapshot order (name, then id). */
async function activeRows(
	userId: Id,
	now: Date,
	session?: mongoose.ClientSession
): Promise<ActiveRow[]> {
	const opts = session ? { session } : {};
	const rows = await UserChallengeModel.find(
		{ status: "active", userId },
		{ challengeId: 1, pinned: 1, progress: 1, setId: 1 },
		opts
	).lean();
	if (rows.length === 0) {
		return [];
	}
	const [challenges, sets] = await Promise.all([
		ChallengeModel.find(
			{ _id: { $in: rows.map((r) => r.challengeId) } },
			{
				filter: 1,
				lawModuleId: 1,
				map: 1,
				name: 1,
				parameters: 1,
				points: 1,
				unlockAt: 1,
			},
			opts
		).lean(),
		ChallengeSetModel.find(
			{ _id: { $in: [...new Set(rows.map((r) => String(r.setId)))] } },
			{ categoryId: 1, enabled: 1, expiresAt: 1, name: 1, unlockAt: 1 },
			opts
		).lean(),
	]);
	const challengeById = new Map(challenges.map((c) => [String(c._id), c]));
	const setById = new Map(sets.map((s) => [String(s._id), s]));
	const out: ActiveRow[] = [];
	for (const row of rows) {
		const challenge = challengeById.get(String(row.challengeId));
		const set = setById.get(String(row.setId));
		if (
			challenge &&
			set &&
			unlockTime(challenge.unlockAt) <= now.getTime() &&
			isLive(set, now)
		) {
			out.push({
				challenge: challenge as ActiveRow["challenge"],
				row: {
					_id: row._id,
					pinned: row.pinned,
					progress: row.progress,
					setId: row.setId,
				},
				set: set as ActiveRow["set"],
			});
		}
	}
	out.sort(
		(a, b) =>
			a.challenge.name.localeCompare(b.challenge.name) ||
			String(a.row._id).localeCompare(String(b.row._id))
	);
	return out.slice(0, MAX_GAME_CHALLENGES);
}

export async function loadChallengesSection(
	ctx: SectionLoadCtx
): Promise<ChallengesSection> {
	if (!ctx.userId) {
		return { items: [] };
	}
	const rows = await activeRows(ctx.userId, new Date());
	const modules = await moduleCodes(rows.map((r) => r.challenge.lawModuleId));
	return {
		items: rows.map(({ challenge, row, set }) => ({
			categoryId: String(set.categoryId),
			challengeId: String(challenge._id),
			expiresAt: unix(set.expiresAt),
			filter: filterOf(challenge),
			goal: Math.max(0, Math.floor(challenge.points)),
			id: String(row._id),
			module: modules.get(String(challenge.lawModuleId)) ?? "",
			name: challenge.name,
			pinned: row.pinned,
			progress: Math.max(0, Math.floor(row.progress)),
			setId: String(set._id),
			setName: set.name,
		})),
	};
}

/* ----------------------------------- pin ----------------------------------- */

export async function applyPin(
	ctx: EventCtx,
	payload: z.infer<(typeof challengesPin)["payload"]>
) {
	const updated = await UserChallengeModel.findOneAndUpdate(
		{ _id: payload.userChallengeId, status: "active", userId: ctx.userId },
		{ $set: { pinned: payload.pinned } },
		{ projection: { pinned: 1 }, returnDocument: "after", session: ctx.session }
	).lean();
	if (!updated) {
		ctx.reject("NOT_FOUND", "No such active challenge");
	}
	ctx.touch(ctx.steamId as string, "challenges");
	return { pinned: updated.pinned, userChallengeId: payload.userChallengeId };
}

/* --------------------------------- counters -------------------------------- */

/** Legacy set-bonus rule (T_CheckChallengeSet): requirement 0 = all, n = exactly n completed. */
export function setBonusReached(
	requirement: number,
	completed: number,
	total: number
): boolean {
	if (requirement < 0) {
		return false;
	}
	return requirement === 0 ? completed === total : completed === requirement;
}

/**
 * The Titan Plus months of a set bonus, paid once per user and set (the
 * marker on the user's challenge state). Returns the reward line for the
 * notice, null when nothing was paid.
 */
async function payPlusBonus(
	ctx: EventCtx,
	userId: Id,
	set: { _id: Id; name: string },
	months: number
): Promise<{ label: string; quality: string } | null> {
	if (months <= 0) {
		return null;
	}
	const marked = await ChallengeUserStateModel.updateOne(
		{ plusSetIds: { $ne: set._id }, userId },
		{ $addToSet: { plusSetIds: set._id } },
		{ session: ctx.session }
	);
	if (marked.modifiedCount !== 1) {
		return null;
	}
	const label = plusMonthsLabel(months);
	const until = await extendPlus(userId, months * PLUS_MONTH_MS, ctx.session);
	await notifyPlusGift(
		userId,
		until,
		`Completing the ${set.name} challenge pack gave you ${label}.`,
		ctx.session
	);
	return { label, quality: "Unique" };
}

async function completeChallenge(
	ctx: EventCtx,
	userId: Id,
	entry: ActiveRow
): Promise<void> {
	const { challenge, row, set } = entry;
	// Serialise completions of one user (set-bonus counts must see each other).
	await ChallengeUserStateModel.updateOne(
		{ userId },
		{ $inc: { version: 1 }, $setOnInsert: { userId } },
		{ session: ctx.session, upsert: true }
	);
	const claimed = await UserChallengeModel.updateOne(
		{ _id: row._id, status: "active" },
		{
			$set: {
				completedAt: ctx.occurredAt,
				progress: challenge.points,
				status: "completed",
			},
		},
		{ session: ctx.session }
	);
	if (claimed.modifiedCount !== 1) {
		return;
	}
	const rewardRows = await ChallengeRewardModel.find(
		{ challengeId: challenge._id },
		{ itemId: 1, quantity: 1 },
		{ session: ctx.session }
	).lean();
	const rewards = await resolveRewards(rewardRows, ctx.session);
	const granted = await grantResolved(ctx, userId, rewards, {
		reason: "challenges.completed",
		xpReason: XP_REASON,
	});

	const [completed, total, setDoc] = await Promise.all([
		UserChallengeModel.countDocuments(
			{ setId: set._id, status: "completed", userId },
			{ session: ctx.session }
		),
		ChallengeModel.countDocuments({ setId: set._id }, { session: ctx.session }),
		ChallengeSetModel.findById(
			set._id,
			{ plusMonths: 1, rewardRequirement: 1 },
			{
				session: ctx.session,
			}
		).lean(),
	]);
	let bonus: {
		name: string;
		rewards: { label: string; quality: string }[];
	} | null = null;
	if (setBonusReached(setDoc?.rewardRequirement ?? -1, completed, total)) {
		const setRows = await ChallengeSetRewardModel.find(
			{ setId: set._id },
			{ itemId: 1, quantity: 1 },
			{ session: ctx.session }
		).lean();
		const setRewards = await resolveRewards(setRows, ctx.session);
		const setGranted = await grantResolved(ctx, userId, setRewards, {
			reason: "challenges.setCompleted",
			xpReason: XP_REASON,
		});
		const plus = await payPlusBonus(ctx, userId, set, setDoc?.plusMonths ?? 0);
		bonus = {
			name: set.name,
			rewards: [
				...setRewards
					.filter((r) => !setGranted.skipped.includes(r.view.label))
					.map((r) => ({ label: r.view.label, quality: r.view.quality })),
				...(plus ? [plus] : []),
			],
		};
	}
	ctx.notice(ctx.steamId, "challenges.completed", {
		name: challenge.name,
		rewards: rewards
			.filter((r) => !granted.skipped.includes(r.view.label))
			.map((r) => ({ label: r.view.label, quality: r.view.quality })),
		set: bonus,
		setName: set.name,
		userChallengeId: String(row._id),
	});
}

/** `challenge:<userChallengeId>` handler. */
export async function applyChallengeCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const userId = ctx.userId as Id;
	const steamId = ctx.steamId as string;
	const ignored: string[] = [];
	const rows = await activeRows(userId, ctx.occurredAt, ctx.session);
	const byId = new Map(rows.map((r, i) => [String(r.row._id), { i, r }]));
	const modules = await moduleCodes(
		rows.map((r) => r.challenge.lawModuleId),
		ctx.session
	);
	let touched = false;
	const hot: [string, number][] = [];
	for (const entry of entries) {
		const [id] = entry.parts;
		const found =
			entry.parts.length === 1 && isObjectId(id) ? byId.get(id) : undefined;
		if (!found) {
			ignored.push(entry.key);
			continue;
		}
		const { i, r } = found;
		const module = modules.get(String(r.challenge.lawModuleId)) ?? "";
		const delta = clampDelta(ctx, entry.key, entry.delta, module, window);
		const goal = Math.max(0, Math.floor(r.challenge.points));
		const next = Math.min(goal, Math.floor(r.row.progress) + delta);
		if (next >= goal) {
			// biome-ignore lint/performance/noAwaitInLoops: completions are ordered in one transaction
			await completeChallenge(ctx, userId, r);
			touched = true;
			continue;
		}
		await UserChallengeModel.updateOne(
			{ _id: r.row._id, status: "active" },
			{ $set: { progress: next } },
			{ session: ctx.session }
		);
		r.row.progress = next;
		hot.push([`challenges.items.${i}.progress`, next]);
	}
	if (touched) {
		// A completed item leaves the list: indexes shift, refetch the section.
		ctx.touch(steamId, "challenges");
	} else {
		for (const [path, value] of hot) {
			ctx.hot(steamId, path, value);
		}
	}
	return { ignored };
}

/* ---------------------------------- reads ---------------------------------- */

let catalogCache: { at: number; body: ChallengeCatalog } | null = null;
const CATALOG_TTL_MS = 60_000;

export function clearCatalogCache(): void {
	catalogCache = null;
}

/** Enabled categories and sets (legacy menu.sp category/set queries). */
export async function challengeCatalog(): Promise<ChallengeCatalog> {
	if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
		return catalogCache.body;
	}
	const [categories, sets] = await Promise.all([
		ChallengeCategoryModel.find(
			{ enabled: true },
			{ description: 1, name: 1 }
		).lean(),
		ChallengeSetModel.find(
			{ enabled: true },
			{ categoryId: 1, description: 1, name: 1 }
		).lean(),
	]);
	const byName = <T extends { _id: unknown; name: string }>(a: T, b: T) =>
		a.name.localeCompare(b.name) || String(a._id).localeCompare(String(b._id));
	const body: ChallengeCatalog = {
		categories: categories.sort(byName).map((c) => ({
			description: c.description ?? "",
			id: String(c._id),
			name: c.name,
		})),
		sets: sets.sort(byName).map((s) => ({
			categoryId: String(s.categoryId),
			description: s.description ?? "",
			id: String(s._id),
			name: s.name,
		})),
	};
	catalogCache = { at: Date.now(), body };
	return body;
}
