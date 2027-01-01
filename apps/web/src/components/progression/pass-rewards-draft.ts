// What the editor of a battle pass's rewards (#6591) holds while staff type,
// and what it sends. Pure, unit-tested; the server checks the same again.
import type { AdminCampaignRewardDto } from "@hype/contracts/progression";

/** The server's limits of one save. */
export const PASS_REWARD_LIMITS = { level: 1000, rewards: 2000 } as const;

export interface PassRewardList {
	items: AdminCampaignRewardDto[];
	/** Sent back with a save, which is refused when the list changed. */
	version: string;
}

interface RewardItem {
	id: string;
	image: string;
	name: string;
	quality: string | null;
}

export interface RewardRow {
	/** Null: the item is no longer in the store. */
	item: RewardItem | null;
	itemId: string;
	key: string;
	/** As typed. */
	level: string;
}

const WHOLE = /^\d{1,4}$/;

/** The level as a number; null when it is none a player can reach. */
function levelOf({ level }: RewardRow): number | null {
	const text = level.trim();
	const number = WHOLE.test(text) ? Number(text) : 0;
	return number >= 1 && number <= PASS_REWARD_LIMITS.level ? number : null;
}

export const rewardRows = ({ items }: PassRewardList): RewardRow[] =>
	items.map(({ id, item, itemId, level }) => ({
		item,
		itemId,
		key: id,
		level: String(level),
	}));

/** The level after the highest one so far. */
export const nextLevel = (rows: readonly RewardRow[]): number =>
	Math.min(
		Math.max(0, ...rows.map((row) => levelOf(row) ?? 0)) + 1,
		PASS_REWARD_LIMITS.level
	);

/** What is wrong with one reward, in plain words (null: nothing). */
export function rowProblem(row: RewardRow): string | null {
	if (!row.item) {
		return "This item is no longer in the store. Remove it.";
	}
	return levelOf(row) === null
		? `Enter a level from 1 to ${PASS_REWARD_LIMITS.level}.`
		: null;
}

/** What blocks saving (null: ready). `enabled`: the pass is on. */
export function rewardsProblem(
	rows: readonly RewardRow[],
	enabled: boolean
): string | null {
	if (rows.length === 0 && enabled) {
		return "This pass is on, so it needs a reward. Switch it off to empty it.";
	}
	const wrong = rows.filter((row) => rowProblem(row) !== null).length;
	if (wrong === 0) {
		return null;
	}
	return wrong === 1
		? "One reward is not right yet."
		: `${wrong} rewards are not right yet.`;
}

export const rewardsInput = (rows: readonly RewardRow[]) =>
	rows.map((row) => ({ itemId: row.itemId, level: levelOf(row) ?? 0 }));
