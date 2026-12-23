/** Measures of the detail share card (detail-card.tsx). Pure, bun-tested. */
import { stepFor, type TextStep } from "./layout";

/** Width of the picture panel and of the text column beside it. */
export const DETAIL_PANEL = 560;
export const DETAIL_TEXT = 550;

/** The text column between the lockup and the facts (or the card's foot). */
const ROOM = { facts: 330, noFacts: 410 } as const;
export const PERSON_ROOM = 84;
export const TITLE_GAP = 18;
export const TITLE_LINE = 1.05;
/** A line under a title, and a text that stands alone (a post without a title). */
export const LINE = { height: 1.35, size: 28 } as const;
export const QUOTE = { height: 1.25, size: 40 } as const;
const MAX_LINES = 6;
/** An average character of the title face, as a share of its size. */
const TITLE_CHAR = 0.66;

/** Title: 72px up to 16 characters, 56px up to 34, 44px beyond. */
export const detailTitleStep = (title: string): TextStep =>
	stepFor(title, [
		[16, 72, 2],
		[34, 56, 3],
		[Number.POSITIVE_INFINITY, 44, 3],
	]);

/** Lines the title will take, close enough to place the text under it. */
function titleLines(title: string, step: TextStep): number {
	const width = [...title].length * step.size * TITLE_CHAR;
	return Math.min(step.lines, Math.max(1, Math.ceil(width / DETAIL_TEXT)));
}

/** How many lines the text may take before it would reach the facts. */
export function textLines({
	facts,
	person,
	title,
}: {
	facts: boolean;
	person: boolean;
	title: string;
}): number {
	let room = facts ? ROOM.facts : ROOM.noFacts;
	if (person) {
		room -= PERSON_ROOM;
	}
	if (title) {
		const step = detailTitleStep(title);
		room -= titleLines(title, step) * step.size * TITLE_LINE + TITLE_GAP;
	}
	const { height, size } = title ? LINE : QUOTE;
	return Math.min(MAX_LINES, Math.max(1, Math.floor(room / (size * height))));
}

/** The picture grid of `count` items: columns and the size of a tile. */
export function itemGrid(count: number): { columns: number; tile: number } {
	if (count <= 1) {
		return { columns: 1, tile: 380 };
	}
	return count <= 4 ? { columns: 2, tile: 206 } : { columns: 3, tile: 138 };
}

/** Most pictures the grid holds. */
export const GRID_MAX = 9;
