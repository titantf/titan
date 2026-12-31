// Shared wording of the Workshop contracts pages: task sentences, statuses, run
// limits and the ConTracker text block as titan-contracts prints it.
import type { RewardView } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import { compactNumber } from "@hype/contracts/number-format";
import {
	type PlayerContractStatus,
	type PlayerContractTaskShape,
	playerContractLawLabel,
	playerContractPaceWords,
	playerContractTargetWords,
	playerContractTaskName,
} from "@hype/contracts/player-contract-rules";

import { formatCredits, formatNumber } from "@/lib/format";

/** Whole-dollar rewards: "$20", "$1,000", "$12.5K". */
export const dollars = (cents: number): string =>
	`$${compactNumber(Math.round(cents) / 100)}`;

export const STATUS_LABEL: Record<PlayerContractStatus, string> = {
	cancelled: "Cancelled",
	ended: "Ended",
	live: "Live",
	pending: "Waiting for review",
	rejected: "Not approved",
	taken_down: "Taken down",
};

/**
 * When a contract leaves the board: only while it is on it. One that was
 * cancelled, taken down or paid out early keeps its planned end in `endsAt`.
 */
export const boardEnd = (job: {
	endsAt: string | null;
	status: PlayerContractStatus;
}): string | null => (job.status === "live" ? job.endsAt : null);

/** What the author is told about runs that are not over; null without any. */
export function openRunsText(job: {
	activeRuns: number;
	status: PlayerContractStatus;
}): string | null {
	const { activeRuns: runs } = job;
	if (runs === 0) {
		return null;
	}
	if (job.status === "live") {
		return `${runs} player${runs === 1 ? " is" : "s are"} working on it now, so it cannot be cancelled.`;
	}
	return runs === 1
		? "1 player still has an open run. What is left goes back to the author once it is turned in or closed."
		: `${runs} players still have an open run. What is left goes back to the author once these are turned in or closed.`;
}

/** "2 hours", "1 day", "3 days". */
export function runLimitLabel(hours: number): string {
	if (hours % 24 === 0) {
		const d = hours / 24;
		return `${d} day${d === 1 ? "" : "s"}`;
	}
	return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/** What a player who may take the contract is told: how, or that it is full. */
export const takeText = (job: { runLimitHours: number; slotsLeft: number }) =>
	job.slotsLeft > 0
		? {
				text: `Join any server, open the ConTracker and pick it from the limited contracts. Finish within ${runLimitLabel(job.runLimitHours)} and turn it in.`,
				title: "You can take this contract",
			}
		: {
				text: "Every slot is taken. One opens again when a player drops the contract or runs out of time.",
				title: "No slot is free right now",
			};

type TaskLike = PlayerContractTaskShape & { goal: number };

/**
 * "Get 50 kills as Soldier with Rocket launchers on RED in pl_upward or any
 * Payload map". Targets left at "any" add nothing, except the map. With a
 * pace: "Get 5 kills in one life 10 times as Soldier on any map". A task that
 * waits for the one before it starts with "Then get", a bonus with "Bonus:".
 */
export function taskSentence(t: TaskLike): string {
	const anyMap = t.maps.length === 0 && (t.mapTypes ?? []).length === 0;
	const what = playerContractLawLabel(t.code).toLowerCase();
	const times = t.goal === 1 ? "once" : `${formatNumber(t.goal)} times`;
	const start = t.after ? "Then get" : "Get";
	const get = t.bonus ? `Bonus: ${start.toLowerCase()}` : start;
	return [
		t.pace
			? `${get} ${formatNumber(t.pace.count)} ${what} ${playerContractPaceWords(t.pace)} ${times}`
			: `${get} ${formatNumber(t.goal)} ${what}`,
		...playerContractTargetWords(t),
		...(anyMap ? ["on any map"] : []),
	].join(" ");
}

/** Legacy TimeToString of the time limit: "1d 0h 0m". */
function timeToString(seconds: number): string {
	const d = Math.floor(seconds / 86_400);
	const h = Math.floor((seconds % 86_400) / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

/** Reward label as the game prints the credits display item ("20 Credits"). */
export function creditsLabel(rewardCents: number): string {
	const n = Math.floor(rewardCents / 100);
	return n > 1 ? `${formatNumber(n)} Credits` : "Credits";
}

/** A bonus on a fresh run as the ConTracker lists it, once it pays credits. */
function bonusLabel(bonusCents: number): string {
	const pays = bonusCents === 100 ? "1 Credit" : creditsLabel(bonusCents);
	return `Bonus not done: ${pays}`;
}

interface Reward {
	itemRewards: readonly RewardView[];
	rewardCents: number;
}

/** "$20 credits", "2 Rare Party Hats" or "$20 credits and 2 Rare Party Hats". */
export function rewardText({ itemRewards, rewardCents }: Reward): string {
	const parts = [
		...(rewardCents > 0 || itemRewards.length === 0
			? [`${dollars(rewardCents)} credits`]
			: []),
		...itemRewards.map((r) => plainText(r.label)),
	];
	return parts.length > 1
		? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
		: (parts[0] ?? "");
}

/** "$20.00 credits", "6 items" or both with "and": what is held or came back. */
export function heldText(cents: number, items: number): string {
	const counted = `${formatNumber(items)} item${items === 1 ? "" : "s"}`;
	const credits = formatCredits(cents, { unit: true });
	if (items === 0) {
		return credits;
	}
	return cents > 0 ? `${credits} and ${counted}` : counted;
}

/**
 * The Active Contract text of the in-game ConTracker for a fresh run
 * (titan-contracts/contracker.sp). The game prints the author after a long
 * dash; the site writes "by" (no long dashes in site text).
 */
export function contrackerText(input: {
	author: string;
	description: string;
	itemRewards: readonly RewardView[];
	name: string;
	rewardCents: number;
	runLimitHours: number;
	tasks: (TaskLike & { bonusCents?: number })[];
}): string {
	const rewards = [
		...(input.rewardCents > 0 || input.itemRewards.length === 0
			? [creditsLabel(input.rewardCents)]
			: []),
		...input.itemRewards.map((r) => plainText(r.label)),
		...input.tasks.flatMap((t) =>
			t.bonusCents ? [bonusLabel(t.bonusCents)] : []
		),
	];
	return [
		input.name || "Untitled contract",
		...(input.description ? [input.description] : []),
		`by ${input.author}`,
		"",
		"Contract Details",
		`    (${timeToString(input.runLimitHours * 3600)})`,
		"",
		"    Objectives",
		...input.tasks.map(
			(t, i) =>
				`      ∟ ${playerContractTaskName(i, t)} 0/${formatNumber(t.goal)}`
		),
		"",
		"    Rewards",
		...rewards.map((label) => `      ∟ ${label}`),
	].join("\n");
}
