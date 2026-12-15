// The challenge packs of the hub: every live pack, each as one card whose
// tasks are its challenges. The same read as the challenges hub
// (services/challenges/hub.ts), so both pages agree on progress, rewards and
// what is open. A pack the player has not started is on offer (start it
// here); a started one runs until its end date; a finished one is paid out
// (the game pays each challenge and the set bonus when it completes).

import type { HubChallenge, HubSet } from "@hype/contracts/challenges";
import type {
	HubContract,
	HubReward,
	HubTask,
} from "@hype/contracts/contracts-hub";
import {
	ChallengeModel,
	LawModuleModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";

import { buildHub as buildChallengeHub } from "../../challenges/hub";
import type { RewardView } from "../../challenges/views";
import { filterOf } from "../../game/challenges-contracts/law";
import { isoOf, moduleDescriptions, ruleOf } from "./hub-parts";

type Id = mongoose.Types.ObjectId;

/** Finished packs on the page, newest first (like the 20 recent runs). */
export const RECENT_PACKS = 20;

/** When each pack of the player was finished: its last completed challenge. */
async function finishedAt(userId: Id): Promise<Map<string, Date>> {
	const rows = await UserChallengeModel.aggregate<{ _id: Id; at: Date | null }>(
		[
			{ $match: { status: "completed", userId } },
			{ $group: { _id: "$setId", at: { $max: "$completedAt" } } },
		]
	);
	return new Map(
		rows.flatMap((r) => (r.at ? [[String(r._id), r.at] as const] : []))
	);
}

interface Rule {
	filter: unknown;
	module: string;
}

/** Module code and filter of each challenge, as the game counts it. */
async function challengeRules(ids: string[]): Promise<Map<string, Rule>> {
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await ChallengeModel.find(
		{ _id: { $in: ids } },
		{ filter: 1, lawModuleId: 1, map: 1, parameters: 1 }
	).lean();
	const moduleIds = [
		...new Set(rows.flatMap((r) => (r.lawModuleId ? [r.lawModuleId] : []))),
	];
	const modules = await LawModuleModel.find(
		{ _id: { $in: moduleIds } },
		{ code: 1 }
	).lean();
	const codes = new Map(modules.map((m) => [String(m._id), m.code]));
	return new Map(
		rows.map((r) => [
			String(r._id),
			{
				filter: filterOf(r),
				module: codes.get(String(r.lawModuleId)) ?? "",
			},
		])
	);
}

/** Item rewards of the pack and its challenges, one chip per item. */
function packRewards(set: HubSet, open: HubChallenge[]): HubReward[] {
	const byItem = new Map<string, HubReward>();
	const add = (view: RewardView) => {
		const amount = Math.max(0, Math.floor(view.quantity));
		if (amount <= 0) {
			return;
		}
		const key = view.itemId || `${view.quality}:${view.name}`;
		const seen = byItem.get(key);
		if (seen) {
			seen.amount += amount;
			return;
		}
		byItem.set(key, {
			amount,
			item: { image: view.image, name: view.name, quality: view.quality },
			kind: "item",
		});
	};
	for (const view of set.rewards) {
		add(view);
	}
	for (const challenge of open) {
		for (const view of challenge.rewards) {
			add(view);
		}
	}
	const rewards = [...byItem.values()];
	if (set.plusMonths > 0) {
		rewards.push({ amount: set.plusMonths, kind: "plus" });
	}
	return rewards;
}

/** A short description reads better on the bar than the challenge name. */
function taskLabel(c: HubChallenge): string {
	const line = (c.description ?? "").split("\n")[0]?.trim() ?? "";
	return line.length > 0 && line.length <= 90 ? line : (c.name ?? "");
}

type PackStatus = Extract<
	HubContract["status"],
	"offered" | "locked" | "active" | "rewarded"
>;

/** Null: not a card (ended, held behind a code, or nothing to show yet). */
function statusOf(set: HubSet): PackStatus | null {
	if (set.expired) {
		return null;
	}
	if (set.buckets.includes("completed")) {
		return "rewarded";
	}
	if (set.buckets.includes("active")) {
		return "active";
	}
	if (set.buckets.includes("available") || set.buckets.includes("disabled")) {
		return set.lockedBy.length > 0 ? "locked" : "offered";
	}
	return null;
}

function packCard(
	set: HubSet,
	status: PackStatus,
	tasks: HubTask[],
	open: HubChallenge[],
	doneAt: Date | null
): HubContract {
	const waiting = status === "offered" || status === "locked";
	return {
		author: set.host?.name ?? "",
		claimedAt: isoOf(doneAt),
		completedAt: isoOf(doneAt),
		deadline: status === "active" ? set.expiresAt : null,
		description: set.description,
		dropFeeCents: status === "active" ? 0 : null,
		graceEndsAt: null,
		hard: false,
		id: set.id,
		kind: "challenge",
		lastProgressAt: null,
		lateFeeCents: 0,
		level: 0,
		lockedReason:
			status === "locked" ? `Finish ${set.lockedBy.join(", ")} first` : null,
		mode: "tasks",
		name: set.name,
		offerEndsAt: waiting ? set.expiresAt : null,
		pinned: false,
		playedSeconds: null,
		reportedByMe: false,
		reports: 0,
		rewards: packRewards(set, open),
		score: 0,
		scoreGoal: 0,
		startedAt: null,
		status,
		tasks,
		tier: null,
		timeLimitSeconds: null,
	};
}

export async function heldChallenges(
	userId: Id,
	now: Date
): Promise<HubContract[]> {
	const [hub, done] = await Promise.all([
		buildChallengeHub(userId, now),
		finishedAt(userId),
	]);
	const all = hub.categories.flatMap((category) =>
		category.sets.flatMap((set) => {
			const status = statusOf(set);
			const open = set.challenges.filter((c) => !c.locked);
			return status && open.length > 0
				? [{ doneAt: done.get(set.id) ?? null, open, set, status }]
				: [];
		})
	);
	const recent = all
		.filter((p) => p.status === "rewarded")
		.sort((a, b) => (b.doneAt?.getTime() ?? 0) - (a.doneAt?.getTime() ?? 0))
		.slice(0, RECENT_PACKS);
	const packs = all.filter(
		(p) => p.status !== "rewarded" || recent.includes(p)
	);
	const rules = await challengeRules(
		packs.flatMap((p) => p.open.map((c) => c.id))
	);
	const descriptions = await moduleDescriptions(
		[...rules.values()].map((r) => r.module)
	);
	return packs.map(({ doneAt, open, set, status }) =>
		packCard(
			set,
			status,
			open.map((c): HubTask => {
				const rule = rules.get(c.id);
				const goal = Math.max(0, Math.floor(c.points ?? 0));
				return {
					goal,
					id: c.id,
					label: taskLabel(c),
					progress: Math.min(goal, Math.max(0, Math.floor(c.progress))),
					rule: ruleOf(rule?.module ?? "", rule?.filter ?? null, descriptions),
				};
			}),
			open,
			doneAt
		)
	);
}
