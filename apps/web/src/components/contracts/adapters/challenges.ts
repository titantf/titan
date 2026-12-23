import type {
	Hub,
	HubChallenge,
	HubSet,
	RewardView,
} from "@hype/contracts/challenges";

import { waitsForEvent } from "@/components/challenges/hub-search";

import type {
	ContractAction,
	ContractRewardLine,
	ContractStatus,
	UnifiedContract,
} from "../unified";
import { NO_ACTION, unifiedId } from "../unified";
import { contract } from "./shared";

const CHALLENGES_HREF = "/contracts/campaign";

/** A set's place, by the hub's buckets: done, on it, run out, or open. */
export function challengeSetStatus(set: HubSet): ContractStatus {
	const b = set.buckets;
	if (b.includes("completed")) {
		return "done";
	}
	if (b.includes("active")) {
		return "active";
	}
	if (b.includes("expired") || set.expired) {
		return "expired";
	}
	return "available";
}

const challengeDone = (c: HubChallenge) =>
	c.status === "completed" ||
	(c.points !== null && c.points > 0 && c.progress >= c.points);

function rewardLines(rewards: RewardView[]): ContractRewardLine[] {
	const seen = new Set<string>();
	const lines: ContractRewardLine[] = [];
	for (const r of rewards) {
		const key = `${r.itemId}:${r.quantity}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		lines.push({
			amount: r.type === "Display" ? 1 : Math.max(1, r.quantity),
			itemId: r.itemId,
			kind: "item",
			label: r.name,
			quality: r.quality || null,
		});
	}
	return lines;
}

/**
 * Accept and re-accept go to the Campaign tab for now (Engineering's action
 * route comes later); a set with unmet prerequisites says what to finish.
 */
function actionFor(set: HubSet, status: ContractStatus): ContractAction {
	if (status === "available") {
		if (waitsForEvent(set)) {
			return { kind: null, label: "Join the event server to unlock" };
		}
		if (set.lockedBy.length > 0) {
			return { kind: null, label: `Finish ${set.lockedBy.join(", ")} first` };
		}
		return {
			kind: "accept",
			label: set.buckets.includes("disabled") ? "Accept again" : "Accept",
		};
	}
	if (status === "active") {
		return { kind: "open", label: "Manage" };
	}
	return NO_ACTION;
}

/**
 * One challenge set as one contract. A set of one challenge shows that
 * challenge's own count; a bigger set counts finished challenges.
 */
export function fromHubSet(set: HubSet): UnifiedContract {
	const status = challengeSetStatus(set);
	const mine = status === "active" || status === "done";
	const unlocked = set.challenges.filter((c) => !c.locked);
	const counted = mine ? unlocked.filter((c) => c.owned) : unlocked;
	const [only] = counted;

	let objective: string;
	let progress = 0;
	let goal = 0;
	let unit: string | undefined;
	if (counted.length === 1 && only) {
		objective = only.description || only.name || set.name;
		goal = Math.max(0, only.points ?? 0);
		progress = mine ? only.progress : 0;
	} else if (counted.length === 0) {
		objective = set.description || set.name;
	} else {
		objective = set.description || `Finish ${counted.length} goals`;
		goal = counted.length;
		progress = mine ? counted.filter(challengeDone).length : 0;
		unit = "goals";
	}

	return contract({
		action: actionFor(set, status),
		detailHref: CHALLENGES_HREF,
		expiresAt: set.expiresAt,
		goal,
		id: unifiedId("challenge", set.id),
		objective,
		progress,
		rewards: rewardLines(
			set.rewards.length > 0 ? set.rewards : counted.flatMap((c) => c.rewards)
		),
		source: "challenge",
		status,
		title: set.name,
		...(unit ? { unit } : {}),
	});
}

export const fromChallengeHub = (hub: Hub): UnifiedContract[] =>
	hub.categories.flatMap((cat) => cat.sets.map(fromHubSet));
