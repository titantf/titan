// What a draft costs: the lines of the designer's receipt, each with the rule
// it breaks. The author pays the reward and every bonus for every completion
// up front, and the fee counts on that total (#1795); the server checks it all
// again.
import {
	PLAYER_CONTRACT_LIMITS as L,
	playerContractBonusCents,
	playerContractCost,
} from "@hype/contracts/player-contract-rules";

import { formatCredits } from "@/lib/format";

import { bonusCentsOf, type Draft, type TaskDraft, wholeNumber } from "./draft";
import {
	copiesPerPlayer,
	isHeld,
	itemsLabel,
	itemsProblem,
	type RewardPick,
	type RewardStock,
} from "./reward-draft";

export interface ReceiptLine {
	label: string;
	problem: string | null;
	value: string;
}

/** The item lines of the receipt: what each player gets, what is held now. */
function itemLines(
	items: RewardPick[],
	slots: number,
	stock: RewardStock
): ReceiptLine[] {
	if (items.length === 0) {
		return [];
	}
	const each = copiesPerPlayer(items);
	return [
		{
			label: "Items per completion",
			problem: itemsProblem(items, slots, stock),
			value: itemsLabel(each),
		},
		...(isHeld(stock)
			? [
					{
						label: "Taken from your inventory",
						problem: null,
						value: itemsLabel(each * slots),
					},
				]
			: []),
	];
}

const creditsText = (cents: number): string =>
	formatCredits(cents, { unit: true });

/** The credits of each bonus, on top of the reward of one completion. */
const bonusLines = (tasks: readonly TaskDraft[]): ReceiptLine[] =>
	tasks.flatMap((t, i) => {
		const cents = bonusCentsOf(t);
		return t.bonus
			? {
					label: `Bonus, task ${i + 1}`,
					problem: null,
					value: cents > 0 ? `+ ${creditsText(cents)}` : "Nothing extra",
				}
			: [];
	});

/** What is wrong with the reward of one completion, its bonuses included. */
function rewardProblemOf(
	tooLow: boolean,
	rewardCents: number,
	bonusCents: number
): string | null {
	if (tooLow) {
		return `Whole dollars from ${creditsText(L.rewardMinCents)}, or add items`;
	}
	if (rewardCents > L.rewardMaxCents) {
		return `Over the ${creditsText(L.rewardMaxCents)} limit per completion`;
	}
	if (rewardCents + bonusCents > L.rewardMaxCents) {
		return `With the bonuses over the ${creditsText(L.rewardMaxCents)} limit per completion`;
	}
	return null;
}

/**
 * Receipt of the draft: (reward + every bonus) x completions = pool, + fee,
 * = total, balance after.
 */
export function receipt(
	draft: Draft,
	balanceCents: number | null,
	todayFundedCents: number,
	stock: RewardStock = null
) {
	const typed = wholeNumber(draft.reward);
	const dollars = typed ?? (draft.reward.trim() === "" ? 0 : null);
	const onlyItems = dollars === 0 && draft.items.length > 0;
	const slots = wholeNumber(draft.slots);
	const rewardCents = (dollars ?? 0) * 100;
	const bonusCents = playerContractBonusCents(
		draft.tasks.map((t) => ({ bonus: t.bonus, bonusCents: bonusCentsOf(t) }))
	);
	const cost = playerContractCost(rewardCents, slots ?? 0, bonusCents);
	const tooLow =
		!onlyItems && (dollars === null || rewardCents < L.rewardMinCents);
	const rewardProblem = rewardProblemOf(tooLow, rewardCents, bonusCents);
	let slotsProblem: string | null = null;
	if (slots === null || slots < L.slotsMin || slots > L.slotsMax) {
		slotsProblem = `${L.slotsMin} to ${L.slotsMax} completions`;
	}
	let poolProblem: string | null = null;
	if (cost.poolCents > L.poolMaxCents) {
		poolProblem = `Over the ${creditsText(L.poolMaxCents)} limit per contract`;
	} else if (todayFundedCents + cost.poolCents > L.dailyFundedMaxCents) {
		poolProblem = `Over your ${creditsText(L.dailyFundedMaxCents)} a day limit (${creditsText(Math.max(0, L.dailyFundedMaxCents - todayFundedCents))} left today)`;
	}
	const after = balanceCents === null ? null : balanceCents - cost.totalCents;
	const lines: ReceiptLine[] = [
		{
			label: "Reward per completion",
			problem: rewardProblem,
			value: creditsText(rewardCents),
		},
		...bonusLines(draft.tasks),
		{
			label: "Completions",
			problem: slotsProblem,
			value: `× ${slots ?? 0}`,
		},
		...itemLines(draft.items, slots ?? 0, stock),
		{
			label: "Pool (escrow)",
			problem: poolProblem,
			value: creditsText(cost.poolCents),
		},
		{
			label: `Listing fee (${L.feePercent}%, at least ${creditsText(L.feeMinCents)})`,
			problem: null,
			value: `+ ${creditsText(cost.feeCents)}`,
		},
		{ label: "Total", problem: null, value: creditsText(cost.totalCents) },
		{
			label: "Balance after",
			problem:
				after !== null && after < 0
					? `Not enough credits: you have ${creditsText(balanceCents ?? 0)}`
					: null,
			value: after === null ? "Sign in" : creditsText(after),
		},
	];
	return {
		cost,
		lines,
		ok: lines.every((l) => l.problem === null),
		rewardCents,
	};
}
