// What the MvM Book says about a mission and its chests (#4074).
import {
	BOOK_STARS,
	type BookExtraReason,
	type BookMapChest,
	type BookMine,
	type BookStar,
	bookChestState,
} from "@hype/contracts/mission-book";
import {
	MISSION_TIME_GROUPS,
	missionTimeGroup,
} from "@hype/contracts/mission-times";
import { MVM_RECORD_REWARDS } from "@hype/game-contract/domains/presentation-gamemodes/mvm-record-numbers";

import { countLabel } from "@/lib/format";

import { missionTime, teamLabel } from "../mission-times";

/** The chest for so many stars: "Common". */
export const chestOf = (star: BookStar): string =>
	MVM_RECORD_REWARDS.stars[star];

export const CHESTS_ABOUT = `The first 2 stars on a mission pay a ${chestOf(2)} Chest, 3 an ${chestOf(3)}, 4 a ${chestOf(4)} and 5 an ${chestOf(5)}.`;

/** "2 players, x1000"; the game's own weapons and upgrades go without saying. */
function playedWith({
	extended,
	teamSize,
	x1000,
}: {
	extended: boolean;
	teamSize?: number;
	x1000: boolean;
}): string {
	const group = missionTimeGroup(x1000, extended);
	return [
		teamSize === undefined ? null : teamLabel(teamSize).toLowerCase(),
		group === MISSION_TIME_GROUPS[0] ? null : group.label.toLowerCase(),
	]
		.filter(Boolean)
		.join(", ");
}

const inBrackets = (text: string): string => (text ? ` (${text})` : "");

/** "4:12.345 (solo, x1000)"; `null` without a ranked run. */
export function bestLine({ best }: Pick<BookMine, "best">): string | null {
	return best
		? `${missionTime(best.seconds, best.exact)}${inBrackets(playedWith(best))}`
		: null;
}

/** What the next star asks for; `null` when there is none to get. */
export function nextLine({
	best,
	next,
	stars: held,
}: Pick<BookMine, "best" | "next" | "stars">): string | null {
	if (!next) {
		return null;
	}
	if (!best && held === 0) {
		return "Finish a ranked run to get stars.";
	}
	const { at, stars } = next;
	if (!at) {
		return "This mission has no star times yet.";
	}
	const goal = `${countLabel(stars, "star")}: ${missionTime(at.seconds)} or faster${inBrackets(playedWith(at))}`;
	if (!best) {
		// Stars from before, and no time of a ranked run to compare with.
		return `${goal}.`;
	}
	return at.gap > 0
		? `${goal}, ${missionTime(Math.ceil(at.gap))} to go.`
		: `${goal}. The best time is fast enough now, so finish it once more.`;
}

const nameChests = (stars: readonly BookStar[]): string => {
	const names = stars.map(chestOf);
	const last = names.pop();
	return names.length > 0 ? `${names.join(", ")} and ${last}` : (last ?? "");
};

/** Why a chest is not here although the stars are. */
export function chestNotes(mine: BookMine): string[] {
	const inState = (state: "owed" | "waves") =>
		BOOK_STARS.filter((star) => bookChestState(mine, star) === state);
	const owed = inState("owed");
	const waves = inState("waves");
	const notes: string[] = [];
	if (owed.length > 0) {
		notes.push(
			`${nameChests(owed)} ${owed.length === 1 ? "chest is" : "chests are"} on the way. Chests are paid every hour.`
		);
	}
	if (waves.length > 0) {
		notes.push(
			`${nameChests(waves)} ${waves.length === 1 ? "chest" : "chests"}: play at least half of the waves in a run with ${countLabel(Math.max(...waves), "star")}.`
		);
	}
	return notes;
}

/** What the chest of a whole map still asks for. */
export function mapChestLine({ earned, left }: BookMapChest): string {
	if (earned) {
		return "Earned";
	}
	return left > 0
		? `5 stars on ${countLabel(left, "more mission")}`
		: "On the way. Chests are paid every hour.";
}

/** Why a mission is not part of the 100%. */
export const EXTRA_TEXT: Readonly<Record<BookExtraReason, string>> = {
	other: "Not on our mission lists, so it does not count here.",
	short: "Too short for chests, so it does not count here.",
	unused: "No server plays it any more, so it does not count here.",
};
