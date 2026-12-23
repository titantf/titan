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
