// What the game shows of a challenge on top of its own fields: what it pays
// and when it opens, and of a new player's First steps (titantf/titan#2089)
// which step it is. The plugin puts the current one of those on the side panel.
import { ChallengeModel } from "@hype/db";
import type { ChallengesSection } from "@hype/game-contract";

import { comparePosition } from "../../challenges/rules";
import { challengeRewards } from "../../challenges/views";
import { dropSpent } from "../../item-rewards/campaign";
import { type ActiveRow, opensAtOf } from "./active-row";
import { STEP_IN_PLAY } from "./game-fit";

type FirstStep = Pick<
	ChallengesSection["items"][number],
	"firstStep" | "firstSteps" | "opensAt" | "reward" | "task"
>;

/** The steps of each set in play, in order: challenge ids by set id. */
async function stepsOf(setIds: string[]): Promise<Map<string, string[]>> {
	const steps = await ChallengeModel.find(
		{ ...STEP_IN_PLAY, setId: { $in: setIds } },
		{ name: 1, position: 1, setId: 1 }
	).lean();
	const bySet = new Map<string, string[]>();
	for (const step of steps.sort(comparePosition)) {
		const id = String(step.setId);
		bySet.set(id, [...(bySet.get(id) ?? []), String(step._id)]);
	}
	return bySet;
}

/** What each challenge pays this player, as the Campaign page shows it. */
async function rewardsOf(rows: readonly ActiveRow[]) {
	const idOf = ({ challenge }: ActiveRow) => String(challenge._id);
	const rewards = await challengeRewards(
		rows.map(({ challenge }) => challenge._id),
		new Set(rows.filter(({ row }) => row.fixedRewards).map(idOf))
	);
	// Items a host gave run out: then it pays nothing any more.
	await dropSpent(
		[rewards],
		rows.filter(({ set }) => set.rewardsFrom).map(idOf)
	);
	return rewards;
}

/** The extra fields by user challenge id. */
export async function stepViews(
	rows: readonly ActiveRow[]
): Promise<Map<string, FirstStep>> {
	const out = new Map<string, FirstStep>();
	const rewards = await rewardsOf(rows);
	for (const entry of rows) {
		const opensAt = Math.ceil(opensAtOf(entry) / 1000);
		const pays = rewards.get(String(entry.challenge._id)) ?? [];
		out.set(String(entry.row._id), {
			...(opensAt > 0 && { opensAt }),
			...(pays.length > 0 && { reward: pays.map((r) => r.label).join(", ") }),
		});
	}
	const first = rows.filter(({ set }) => set.newPlayersOnly);
	if (first.length === 0) {
		return out;
	}
	const steps = await stepsOf([
		...new Set(first.map(({ set }) => String(set._id))),
	]);
	for (const { challenge, row, set } of first) {
		const list = steps.get(String(set._id)) ?? [];
		const id = String(row._id);
		out.set(id, {
			...out.get(id),
			firstStep: list.indexOf(String(challenge._id)) + 1,
			firstSteps: list.length,
			...(challenge.description && { task: challenge.description }),
		});
	}
	return out;
}
