// The strip of cards of Slide as a drawing (#6313): the server says where the
// reel stops, this puts that card at the end of a run of others. From beUI's
// Slide Game (https://beui.dev/casino/slide-game), MIT licence:
// ../../beui/LICENSE. Multipliers are whole hundredths.
import { slideResult } from "@hype/contracts/slide-rules";

export const CARD_WIDTH = 80;
export const CARD_GAP = 10;
const PITCH = CARD_WIDTH + CARD_GAP;

/** Cards kept on each side when a round starts, so nothing jumps on screen. */
const KEPT = 7;
/** Cards that race past before the result, and lie after it. */
const RUN = 44;
const TAIL = 7;
/** The reel runs out anywhere in this part of the card, then clicks in. */
const SPREAD = 0.7;

export interface SlideCard {
	id: string;
	multiplier: number;
}

export interface SlideStrip {
	cards: readonly SlideCard[];
	/** Where the strip lies when the run starts. */
	from: number;
	/** The card of the result. */
	landed: number;
	/** That card in the middle. */
	rest: number;
	/** The round it was made for; null before the first. */
	round: number | null;
	/** Where the run ends, somewhere on that card. */
	to: number;
}

/** Always the same numbers for the same text. They decide nothing. */
export function seeded(seed: string): () => number {
	let state = 7;
	for (const char of seed) {
		state = (state * 31 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
	}
	state = Math.max(1, state);
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

/** Cards to look at, as often high or low as the results of the game. */
const others = (
	draw: () => number,
	count: number,
	prefix: string
): SlideCard[] =>
	Array.from({ length: count }, (_, i) => ({
		id: `${prefix}-${i}`,
		multiplier: slideResult(draw()),
	}));

/** Where the strip lies with card `index` in the middle. */
export const positionOf = (index: number, offset = 0): number =>
	-(index * PITCH + CARD_WIDTH / 2 + offset);

/** The card in the middle while the strip lies at `x`. */
export const cardAt = (x: number, count: number): number =>
	Math.min(count - 1, Math.max(0, Math.round((-x - CARD_WIDTH / 2) / PITCH)));

/** How far card `index` is from the middle, in cards. */
export const distanceAt = (x: number, index: number): number =>
	(x + index * PITCH + CARD_WIDTH / 2) / PITCH;

/** Before the first round: 1.00x in the middle, which is no result. */
export const FIRST_STRIP: SlideStrip = (() => {
	const draw = seeded("slide");
	const rest = positionOf(KEPT);
	return {
		cards: [
			...others(draw, KEPT, "before"),
			{ id: "start", multiplier: 100 },
			...others(draw, KEPT, "after"),
		],
		from: rest,
		landed: KEPT,
		rest,
		round: null,
		to: rest,
	};
})();

/** The cards on screen stay, new ones follow, and the result is among them. */
export function nextStrip(
	strip: SlideStrip,
	x: number,
	round: { id: number; result: number }
): SlideStrip {
	const middle = cardAt(x, strip.cards.length);
	const start = Math.max(0, middle - KEPT);
	const kept = strip.cards.slice(start, middle + KEPT + 1);
	const draw = seeded(`${round.id}:${round.result}`);
	const landed = kept.length + RUN;
	return {
		cards: [
			...kept,
			...others(draw, RUN, `${round.id}-run`),
			{ id: `${round.id}-result`, multiplier: round.result },
			...others(draw, TAIL, `${round.id}-tail`),
		],
		from: x + start * PITCH,
		landed,
		rest: positionOf(landed),
		round: round.id,
		to: positionOf(landed, (draw() - 0.5) * CARD_WIDTH * SPREAD),
	};
}
