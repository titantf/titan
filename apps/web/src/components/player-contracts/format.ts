// Shared wording of the Player Jobs pages: task sentences, statuses, run
// limits and the ConTracker text block as titan-contracts prints it.
import type {
	PlayerContractStatus,
	PlayerContractTaskShape,
} from "@hype/contracts/player-contract-rules";
import {
	playerContractLawLabel,
	playerContractTaskName,
} from "@hype/contracts/player-contract-rules";

import { formatNumber } from "@/lib/format";

/** Whole-dollar rewards: "$20", "$1,000". */
export const dollars = (cents: number): string =>
	`$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export const STATUS_LABEL: Record<PlayerContractStatus, string> = {
	cancelled: "Cancelled",
	ended: "Ended",
	live: "Live",
	pending: "Waiting for review",
	rejected: "Not approved",
	taken_down: "Taken down",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "2 hours", "1 day", "3 days". */
export function runLimitLabel(hours: number): string {
	if (hours % 24 === 0) {
		const d = hours / 24;
		return `${d} day${d === 1 ? "" : "s"}`;
	}
	return `${hours} hour${hours === 1 ? "" : "s"}`;
}

type TaskLike = PlayerContractTaskShape & { goal: number };

/** "Get 50 kills as Soldier on RED in pl_upward". */
export function taskSentence(t: TaskLike): string {
	const parts = [
		`Get ${formatNumber(t.goal)} ${playerContractLawLabel(t.code).toLowerCase()}`,
	];
	if (t.classes.length > 0) {
		parts.push(`as ${t.classes.map(cap).join(" or ")}`);
	}
	if (t.teams.length === 1) {
		parts.push(`on ${t.teams[0] === "red" ? "RED" : "BLU"}`);
	}
	parts.push(t.maps.length > 0 ? `in ${t.maps.join(" or ")}` : "on any map");
	if (t.gamemodes.length > 0) {
		parts.push(`(${t.gamemodes.join(" or ")})`);
	}
	return parts.join(" ");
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

/**
 * The Active Contract text of the in-game ConTracker for a fresh run
 * (titan-contracts/contracker.sp). The game prints the author after a long
 * dash; the site writes "by" (no long dashes in site text).
 */
export function contrackerText(input: {
	author: string;
	description: string;
	name: string;
	rewardCents: number;
	runLimitHours: number;
	tasks: TaskLike[];
}): string {
	return [
		input.name || "Untitled job",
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
		`      ∟ ${creditsLabel(input.rewardCents)}`,
	].join("\n");
}
