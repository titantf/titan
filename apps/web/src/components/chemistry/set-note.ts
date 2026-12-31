import type { ChemistrySetView } from "@hype/contracts/chemistry";
import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import { plainText } from "@hype/contracts/colour-codes";

const BLOCK_TEXT: Record<NonNullable<ChemistrySetView["blocked"]>, string> = {
	ALREADY_ACTIVE: "This set is already on your bench.",
	TOO_MANY_ACTIVE: `Your bench is full (${CHEMISTRY_RULES.maxActive} sets).`,
};

/** What an unopened set takes and gives, or why it cannot be started now. */
export const setNote = (
	set: Pick<ChemistrySetView, "blocked" | "copiesNeeded" | "rarity"> & {
		target: { name: string };
	}
): string =>
	set.blocked
		? BLOCK_TEXT[set.blocked]
		: `Takes ${set.copiesNeeded} copies, gives one ${set.rarity} ${plainText(set.target.name)}.`;

const FREE_TEXT: Record<NonNullable<ChemistrySetView["blocked"]>, string> = {
	ALREADY_ACTIVE: "Complete or abandon that one to start this one.",
	TOO_MANY_ACTIVE: "Complete or abandon one to start this set.",
};

/** Over the bench, opened from a set that waits for it. */
export const benchNote = (blocked: ChemistrySetView["blocked"]): string =>
	blocked
		? `${BLOCK_TEXT[blocked]} ${FREE_TEXT[blocked]}`
		: "There is room on your bench now.";

/** What abandoning a running set takes. */
export const abandonNote = (added: number): string => {
	if (added === 0) {
		return "The set itself is lost. Nothing is returned.";
	}
	const copies = added === 1 ? "1 copy" : `${added} copies`;
	return `The ${copies} you added and the set itself are lost. Nothing is returned.`;
};

/** The line over the crafted sets: the server sends only the newest ones. */
export const shelfNote = (shown: number): string =>
	shown === 1 ? "The last set you completed." : `Your last ${shown} sets.`;
