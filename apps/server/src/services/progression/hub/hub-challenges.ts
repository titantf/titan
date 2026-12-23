// The challenge packs of the hub: every live pack, each as one card whose
// tasks are its challenges. The same read as the challenges hub
// (services/challenges/hub.ts), so both pages agree on progress, rewards and
// what is open. Live packs start on their own (event packs once their code is
// redeemed, the campaign of an event once the player is on its server), so a
// pack is running until its end date, locked behind the packs to finish first
// or the event to join, or paid out (the game pays each challenge and the set
// bonus when it completes). Nothing here starts or drops a pack.

import {
	bannerImage,
	type HubChallenge,
	type HubSet,
} from "@hype/contracts/challenges";
import type {
	HubContract,
	HubPack,
	HubReward,
	HubTask,
} from "@hype/contracts/contracts-hub";
import { compareStepNames, readsInOrder } from "@hype/contracts/step-order";
import {
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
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

/** Item rewards, one chip per item; Plus months last. */
function itemRewards(views: RewardView[], plusMonths = 0): HubReward[] {
	const byItem = new Map<string, HubReward>();
	for (const view of views) {
		const amount = Math.max(0, Math.floor(view.quantity));
		if (amount <= 0) {
			continue;
		}
		const key = view.itemId || `${view.quality}:${view.name}`;
		const seen = byItem.get(key);
		if (seen) {
			seen.amount += amount;
			continue;
		}
		byItem.set(key, {
			amount,
			item: { image: view.image, name: view.name, quality: view.quality },
			kind: "item",
		});
	}
	const rewards = [...byItem.values()];
	if (plusMonths > 0) {
		rewards.push({ amount: plusMonths, kind: "plus" });
	}
	return rewards;
}

/** Everything the pack pays: its bonus and every open step. */
const packRewards = (set: HubSet, open: HubChallenge[]): HubReward[] =>
	itemRewards(
		[...set.rewards, ...open.flatMap((c) => c.rewards)],
		set.plusMonths
	);

/** Packs to finish first, in the order staff added them. */
async function prerequisites(setIds: string[]): Promise<Map<string, string[]>> {
	if (setIds.length === 0) {
		return new Map();
	}
	const rows = await ChallengeRequirementModel.find(
		{ setId: { $in: setIds } },
		{ requiredSetId: 1, setId: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	const sets = await ChallengeSetModel.find(
		{ _id: { $in: [...new Set(rows.map((r) => String(r.requiredSetId)))] } },
		{ name: 1 }
	).lean();
	const names = new Map(sets.map((s) => [String(s._id), s.name]));
	const out = new Map<string, string[]>();
	for (const row of rows) {
		const name = names.get(String(row.requiredSetId));
		if (!name) {
			continue;
		}
		const list = out.get(String(row.setId)) ?? [];
		if (!list.includes(name)) {
			list.push(name);
		}
		out.set(String(row.setId), list);
	}
	return out;
}

/**
 * The steps of a pack in reading order: "Wave 2" before "Wave 10", "Stage V"
 * before "Stage IX", then the steps still locked, soonest first. A step that
 * never unlocks is left out.
 */
export function packSteps(challenges: HubChallenge[]): HubChallenge[] {
	const open = challenges
		.filter((c) => !c.locked)
		.sort((a, b) => compareStepNames(a.name ?? "", b.name ?? ""));
	const later = challenges
		.filter((c) => c.locked && c.unlockAt !== null)
		.sort(
			(a, b) =>
				(a.unlockAt ?? "").localeCompare(b.unlockAt ?? "") ||
				compareStepNames(a.name ?? "", b.name ?? "")
		);
	return [...open, ...later];
}

/** The steps of a pack: the campaign of an event has an order of its own. */
const stepsOf = (set: HubSet) =>
	set.event
		? set.challenges.filter((c) => !c.locked)
		: packSteps(set.challenges);

/** A sequence: numbered names, or steps that open on later dates. */
const inOrder = (steps: HubChallenge[]) =>
	steps.some((c) => c.locked) || readsInOrder(steps.map((c) => c.name ?? ""));

const goalOf = (c: HubChallenge) => Math.max(0, Math.floor(c.points ?? 0));

type PackStatus = Extract<
	HubContract["status"],
	"locked" | "active" | "rewarded"
>;

/**
 * Null: not a card (ended, an event pack whose code is not redeemed, or
 * nothing to show yet). A live pack runs without being started; the campaign
 * of an event is locked until the player joins the event's server (#1495).
 */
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
		return set.lockedBy.length > 0 ? "locked" : "active";
	}
	return set.event ? "locked" : null;
}

const lockedReason = (set: HubSet) =>
	set.event
		? "Join the event server to unlock"
		: `Finish ${set.lockedBy.join(", ")} first`;

interface PackInfo {
	after: string[];
	group: { banner: string; name: string };
	/** What each locked step will ask, by challenge id. */
	previews: Map<string, HubTask["rule"]>;
	steps: HubChallenge[];
	tasks: HubTask[];
}

function packOf(set: HubSet, info: PackInfo): HubPack {
	const bonus = set.bonusAvailable;
	const done = info.tasks.filter((t) => t.goal > 0 && t.progress >= t.goal);
	return {
		after: info.after.map((name) => ({
			done: !set.lockedBy.includes(name),
			name,
		})),
		bonus: bonus
			? {
					completed: done.length,
					rewards: itemRewards(set.rewards, set.plusMonths),
					target: bonus.target,
				}
			: null,
		event: set.hasCode || Boolean(set.event),
		eventId: set.event?.id ?? null,
		group: set.event?.title || info.group.name,
		image: set.image || bannerImage(info.group.banner),
		ordered: inOrder(info.steps),
		steps: info.steps.map((c) => {
			const rule = c.locked ? info.previews.get(c.id) : undefined;
			return {
				detail: (c.description ?? "").trim(),
				name: c.name,
				preview: rule ? { goal: goalOf(c), rule } : null,
				rewards: itemRewards(c.rewards),
				taskId: c.locked ? null : c.id,
				unlockAt: c.locked ? c.unlockAt : null,
			};
		}),
	};
}

function packCard(
	set: HubSet,
	status: PackStatus,
	info: PackInfo,
	doneAt: Date | null
): HubContract {
	const waiting = status === "locked";
	const open = info.steps.filter((c) => !c.locked);
	return {
		author: set.host?.name ?? "",
		claimedAt: isoOf(doneAt),
		completedAt: isoOf(doneAt),
		deadline: status === "active" ? set.expiresAt : null,
		description: set.description,
		dropFeeCents: null,
		graceEndsAt: null,
		hard: false,
		id: set.id,
		kind: "challenge",
		lastProgressAt: null,
		lateFeeCents: 0,
		level: 0,
		lockedReason: status === "locked" ? lockedReason(set) : null,
		mode: "tasks",
		name: set.name,
		offerEndsAt: waiting ? set.expiresAt : null,
		pack: packOf(set, info),
		pinned: false,
		playedSeconds: null,
		reportedByMe: false,
		reports: 0,
		rewards: packRewards(set, open),
		score: 0,
		scoreGoal: 0,
		startedAt: null,
		status,
		tasks: info.tasks,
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
			const steps = stepsOf(set);
			const open = steps.filter((c) => !c.locked);
			return status && open.length > 0
				? [
						{
							doneAt: done.get(set.id) ?? null,
							group: category,
							open,
							set,
							status,
							steps,
						},
					]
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
	const [rules, after] = await Promise.all([
		challengeRules(packs.flatMap((p) => p.steps.map((c) => c.id))),
		prerequisites(packs.map((p) => p.set.id)),
	]);
	const descriptions = await moduleDescriptions(
		[...rules.values()].map((r) => r.module)
	);
	const ruleFor = (c: HubChallenge) => {
		const rule = rules.get(c.id);
		return ruleOf(rule?.module ?? "", rule?.filter ?? null, descriptions);
	};
	return packs.map(({ doneAt, group, open, set, status, steps }) =>
		packCard(
			set,
			status,
			{
				after: after.get(set.id) ?? [],
				group,
				previews: new Map(
					steps.filter((c) => c.locked).map((c) => [c.id, ruleFor(c)])
				),
				steps,
				tasks: open.map((c): HubTask => {
					const goal = goalOf(c);
					return {
						goal,
						id: c.id,
						label: c.name,
						progress: Math.min(goal, Math.max(0, Math.floor(c.progress))),
						rule: ruleFor(c),
					};
				}),
			},
			doneAt
		)
	);
}
