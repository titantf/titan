/**
 * Daily and weekly contracts, as the web shows them. Engineering's API
 * (eng/daily-contracts) returns these shapes.
 */

export type ContractDifficulty = "easy" | "medium" | "hard" | "elite";

export interface ContractReward {
	credits: number;
	passXp: number;
	xp: number;
}

export interface ContractCardData {
	completedAt: string | null;
	difficulty: ContractDifficulty;
	/** Target count. */
	goal: number;
	id: string;
	map?: string | null;
	/** "Deal 5,000 damage as Soldier" */
	objective: string;
	/** Current count. */
	progress: number;
	/** Daily only, and the day's reroll is not used yet. */
	rerollable: boolean;
	reward: ContractReward;
	/** "soldier" and so on; optional. */
	tf2Class?: string | null;
	/** "Rocket Science" */
	title: string;
	/** "damage", "kills"; optional. */
	unit?: string;
}

export interface ContractSetData {
	bonus: { reward: ContractReward; claimed: boolean };
	contracts: ContractCardData[];
	kind: "daily" | "weekly";
	/** Daily: 0 or 1. Weekly: 0. */
	rerollsLeft: number;
	/** ISO time the set is replaced. */
	resetsAt: string;
}
