// One report of the game can pay XP for several things at once (kills, assists,
// a round). XP under the same rules is paid as one amount: one write to the
// score, the season, the day and the history instead of one for each reason.
import type { Reward } from "./rewards";

export type XpReward = Extract<Reward, { kind: "xp" }>;

export interface XpRun {
	kind: "xpRun";
	parts: XpReward[];
	/** The first part: the others follow the same rules. */
	rules: XpReward;
}

/** An exact amount is rounded on its own, so it never joins another one. */
const sameRules = (a: XpReward, b: XpReward): boolean =>
	!(a.exact || b.exact) &&
	Boolean(a.noLevelRewards) === Boolean(b.noLevelRewards) &&
	Boolean(a.ownedItem) === Boolean(b.ownedItem);

/** The rewards in their order, neighbouring XP under the same rules joined. */
export function joinXp(
	rewards: readonly Reward[]
): (Exclude<Reward, XpReward> | XpRun)[] {
	const out: (Exclude<Reward, XpReward> | XpRun)[] = [];
	for (const reward of rewards) {
		if (reward.kind !== "xp") {
			out.push(reward);
			continue;
		}
		const last = out.at(-1);
		if (last?.kind === "xpRun" && sameRules(last.rules, reward)) {
			last.parts.push(reward);
		} else {
			out.push({ kind: "xpRun", parts: [reward], rules: reward });
		}
	}
	return out;
}
