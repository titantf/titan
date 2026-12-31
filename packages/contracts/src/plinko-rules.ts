// The rules of Plinko (#6313): a ball falls through twelve rows of pegs, left
// or right at each with the same chance, and lands in one of thirteen slots.
// Read by the server and the page. Free of imports (zod-free.test.ts).

/** Rows of pegs; there is one slot more. */
export const PLINKO_ROWS = 12;

export const PLINKO_RISKS = ["low", "medium", "high"] as const;
export type PlinkoRisk = (typeof PLINKO_RISKS)[number];

export const PLINKO_RISK_NAMES: Record<PlinkoRisk, string> = {
	high: "High",
	low: "Low",
	medium: "Medium",
};

/** From the edge to the middle; the other half is the same. */
const HALF: Record<PlinkoRisk, readonly number[]> = {
	high: [16_900, 2390, 790, 190, 70, 20, 20],
	low: [1050, 300, 140, 130, 110, 100, 50],
	medium: [3350, 1100, 380, 190, 110, 60, 30],
};

const whole = (half: readonly number[]): readonly number[] => [
	...half,
	...half.slice(0, -1).reverse(),
];

/**
 * What each slot pays, left to right, in hundredths of the bet. At every risk a
 * bet comes back as 36/37 of itself on average, less a rest below 0.02%
 * because the pays have one decimal: the table keeps 1/37, as in roulette.
 */
export const PLINKO_PAYS: Record<PlinkoRisk, readonly number[]> = {
	high: whole(HALF.high),
	low: whole(HALF.low),
	medium: whole(HALF.medium),
};

/** The way of the ball: 1 is right, 0 is left. `draw(i)` is in [0, 1). */
export const plinkoPath = (draw: (row: number) => number): number[] =>
	Array.from({ length: PLINKO_ROWS }, (_, row) => (draw(row) < 0.5 ? 0 : 1));

/** Where the ball lands, 0 to 12: the times it went right. */
export const plinkoSlot = (path: readonly number[]): number =>
	path.reduce((sum, step) => sum + step, 0);

/** What the slot pays, in hundredths of the bet. */
export const plinkoPays = (risk: PlinkoRisk, slot: number): number =>
	PLINKO_PAYS[risk][slot] ?? 0;
