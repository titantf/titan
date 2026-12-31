// The hub's sentences: rewards as text, the pace line and the wording of
// each card state. Kept apart from the components so the words can be read
// (and tested) in one place.

import type { Pace, PaceVerdict } from "@hype/contracts/contract-time";

import { formatAbout, formatSpan } from "@hype/contracts/contract-time";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";
import type { HubContract, HubReward } from "./types";

const UNITS: Record<
	Exclude<HubReward["kind"], "credits" | "item" | "plus">,
	string
> = {
	battlepassXp: "pass XP",
	gems: "gems",
	luckycoins: "lucky coins",
	xp: "XP",
};

/** "1 month of Titan Plus", "1 year of Titan Plus", "18 months of Titan Plus". */
export function plusText(months: number): string {
	if (months > 0 && months % 12 === 0) {
		return `${countLabel(months / 12, "year")} of Titan+`;
	}
	return `${countLabel(months, "month")} of Titan+`;
}

/**
 * A time span for a line of card text: "7 d 15 h", "3 d", with no-break
 * spaces so a number never parts from its unit when the line wraps.
 */
export const spanText = (ms: number): string =>
	formatSpan(ms).replaceAll(" ", "\u00a0");

/** "$45.00", "1,500 XP", "Rare Key", "2 × Rare Key", "1 year of Titan Plus". */
export function rewardText(reward: HubReward): string {
	if (reward.kind === "credits") {
		return formatCredits(reward.amount);
	}
	if (reward.kind === "plus") {
		return plusText(reward.amount);
	}
	if (reward.kind === "item") {
		const name = [reward.item?.quality, reward.item?.name]
			.filter(Boolean)
			.join(" ");
		return reward.amount > 1 ? `${reward.amount} × ${name}` : name;
	}
	return `${formatNumber(reward.amount)} ${UNITS[reward.kind]}`;
}

/** "$45.00 credits, 1,500 XP and Rare Key", for the claim message. */
export function rewardsLine(rewards: readonly HubReward[]): string {
	const parts = rewards.map((r) =>
		r.kind === "credits"
			? formatCredits(r.amount, { unit: true })
			: rewardText(r)
	);
	return parts.length <= 1
		? (parts[0] ?? "")
		: `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export interface PaceLine {
	/** Where the estimate comes from, for the hover title. */
	detail: string | null;
	text: string;
	verdict: PaceVerdict | null;
}

export const VERDICT_WORDS: Record<PaceVerdict, string> = {
	behind: "Behind pace",
	"on-pace": "On pace",
	tight: "Cutting it close",
};

/** The estimate as the card writes it. Null: the card says nothing. */
export function paceLine(pace: Pace, whose = "your"): PaceLine | null {
	if (pace.kind === "none") {
		if (pace.reason === "early") {
			return { detail: null, text: "Too early to estimate", verdict: null };
		}
		return pace.reason === "stalled"
			? {
					detail: null,
					text: "No estimate: no progress for 2 days",
					verdict: null,
				}
			: null;
	}
	const about = formatAbout(pace.secondsLeft);
	const upper = about.charAt(0).toUpperCase() + about.slice(1);
	const percent = Math.round(pace.fraction * 100);
	const took = formatSpan(pace.measuredSeconds * 1000);
	return pace.basis === "play"
		? {
				detail: `${percent}% done in ${took} of play.`,
				text: `${upper} of play left at ${whose} pace`,
				verdict: pace.verdict,
			}
		: {
				detail: `${percent}% done in ${took} since it started, time away included.`,
				text: `${upper} left at ${whose} pace, time away included`,
				verdict: pace.verdict,
			};
}

/** Why a closed contract closed, and what it cost. */
export function endedLine(c: HubContract): string {
	switch (c.status) {
		case "abandoned":
			return "Dropped. It did not pay out.";
		case "overdue":
			return c.lateFeeCents > 0
				? `Ended late. A late fee of ${formatCredits(c.lateFeeCents, { unit: true })} was charged.`
				: "Ended late. Nothing was charged.";
		case "expired":
			return "The timer ran out. Nothing was charged.";
		case "offered":
			return "Left the board.";
		default:
			return c.graceEndsAt === null
				? "The timer ran out. Nothing was charged."
				: `Ended late. The late fee is ${formatCredits(c.lateFeeCents, { unit: true })}.`;
	}
}

/** A Workshop contract finished after its time limit: the claim pays nothing. */
export const finishedUnpaid = (
	c: Pick<HubContract, "completedAt" | "deadline" | "lateUnpaid">
): boolean =>
	c.lateUnpaid === true &&
	c.completedAt !== null &&
	c.deadline !== null &&
	Date.parse(c.completedAt) > Date.parse(c.deadline);

/**
 * What dropping costs, said before the player confirms. `late`: the time limit
 * is over, so the fee is a fixed one (`contractAbandonFeeCents`). It can pass
 * while the page is open, when `dropFeeCents` is still the one from before.
 * `instead`: what a player who cannot pay it can do.
 */
export function dropWords(
	c: HubContract,
	credits: number,
	late: boolean
): { canPay: boolean; description: string; fee: number; instead: string } {
	const fee = (late ? c.dropFees?.overdueCents : null) ?? c.dropFeeCents ?? 0;
	const trend = late
		? "The time limit is over, so the fee is fixed now and no longer gets smaller."
		: "The fee gets smaller as the timer runs down, but goes up once the time limit is over.";
	const finish =
		late && c.lateUnpaid
			? "You can also finish the contract: then no late fee is charged, but a Workshop contract finished late pays nothing."
			: "You can also finish the contract: it pays out when you claim it.";
	const instead = `${trend} ${finish}`;
	if (fee <= 0) {
		return {
			canPay: true,
			description:
				"Dropping is free. Your progress on this contract is lost and it does not pay out.",
			fee,
			instead,
		};
	}
	return {
		canPay: credits >= fee,
		description: `Dropping takes ${formatCredits(fee, { unit: true })} from your balance now. Your progress on this contract is lost and it does not pay out. ${trend}`,
		fee,
		instead,
	};
}

export const questSlots = (used: number, max: number): string =>
	`${used} of ${countLabel(max, "daily slot")} used`;
