/** Columns for a number of plans that would not fill rows of three. */
const COLUMNS: Readonly<Record<number, string>> = {
	1: "sm:grid-cols-1",
	2: "sm:grid-cols-2",
	4: "sm:grid-cols-4",
};

/**
 * The columns of the Titan+ key prices from a small tablet up. Staff set the
 * plans in the trade bot, so there can be more than the usual three: four
 * stand in one row instead of leaving the last one alone under the others.
 */
export const keyPlanColumns = (plans: number): string =>
	COLUMNS[plans] ?? "sm:grid-cols-3";
