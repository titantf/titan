// The way of a Plinko ball as a drawing (#6313): the server says left or right
// at each row, this says where the ball is and when. From beUI's Plinko
// (https://beui.dev/casino/plinko), MIT licence: ../../beui/LICENSE.
import { PLINKO_ROWS } from "@hype/contracts/plinko-rules";

/** Units of the drawing, which grows with its box. */
export const GAP = 32;
const ROW = 30;
export const PEG = 3.5;
export const BALL = 7.5;
/** Room over the first row, where the ball comes in. */
const TOP = 40;
const MARGIN = 5;

/** The slots lie under the drawing, one gap wide each. */
export const BOARD_WIDTH = (PLINKO_ROWS + 1) * GAP + 2 * MARGIN;
export const BOARD_HEIGHT = TOP + PLINKO_ROWS * ROW;
/** The part of the width beside the slots, on each side. */
export const SLOT_INSET = MARGIN / BOARD_WIDTH;

const CENTER = BOARD_WIDTH / 2;
const FIRST_FALL = 0.22; // seconds from the top to the first peg
const HOP_TIME = 0.09; // rising from a peg
const FALL_TIME = 0.16; // falling to the next
const HOP_HEIGHT = 7;

/** Where the middle of the ball is when it touches a peg of `row`. */
export const contactY = (row: number): number => TOP + row * ROW - PEG - BALL;

/** The row whose peg is touched at the height `y`. */
export const rowAt = (y: number): number => Math.round((y - contactY(0)) / ROW);

const pegId = (row: number, column: number) => `${row}-${column}`;

/**
 * Every row goes one peg past the reach of the ball on both sides, so the
 * pegs of the last row stand between the slots.
 */
export const PEGS = Array.from({ length: PLINKO_ROWS }, (_, row) =>
	Array.from({ length: row + 3 }, (__, i) => ({
		id: pegId(row, i - 1),
		x: CENTER + (i - 1 - row / 2) * GAP,
		y: TOP + row * ROW,
	}))
).flat();

export interface Drop {
	/** Seconds until the ball lies in its slot. */
	duration: number;
	/** The peg it touches in each row, from the top. */
	pegs: string[];
	slot: number;
	/** When it is at each point, from 0 to 1. */
	times: number[];
	xs: number[];
	ys: number[];
}

/** `path`: 1 is right and 0 is left, one step for each row. */
export function planDrop(path: readonly number[]): Drop {
	const xs = [CENTER];
	const ys = [BALL];
	const steps = [FIRST_FALL];
	const pegs: string[] = [];
	let column = 0;
	for (const [row, step] of path.entries()) {
		const x = CENTER + (column - row / 2) * GAP;
		pegs.push(pegId(row, column));
		xs.push(x, x + (step === 1 ? GAP / 4 : -GAP / 4));
		ys.push(contactY(row), contactY(row) - HOP_HEIGHT);
		steps.push(HOP_TIME, FALL_TIME);
		column += step;
	}
	xs.push(CENTER + (column - path.length / 2) * GAP);
	ys.push(BOARD_HEIGHT - BALL + 3);
	const duration = steps.reduce((sum, step) => sum + step, 0);
	const times = [0];
	let passed = 0;
	for (const step of steps) {
		passed += step;
		times.push(Math.min(1, passed / duration));
	}
	return { duration, pegs, slot: column, times, xs, ys };
}

/** 1050 as "10.5": thirteen of them stand side by side on a phone. */
export const slotText = (pays: number): string => String(pays / 100);
