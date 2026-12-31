// From beui.dev/components/blocks/card-dealer (MIT, see LICENSE in this
// folder): how a card flies, hops and turns over. Kept: the arcs and the
// springs. Changed for titan.tf: a card starts from where it was last seen on
// the page or from the deck, not from a fixed spot on one stage.
import {
	type AnimationPlaybackControls,
	animate,
	arc,
	type MotionValue,
	motionValue,
	type Transition,
} from "motion/react";

import { prefersReducedMotion } from "@/lib/a11y";
import { type Deal, type FanPose, PILE } from "./card-moves";

// A card crossing the table arcs high and lands with a small settle; a card
// changing slots inside a hand only hops.
const FLIGHT = {
	bounce: 0.18,
	type: "spring",
	visualDuration: 0.55,
} as const satisfies Transition;
export const HOP = {
	bounce: 0.2,
	type: "spring",
	visualDuration: 0.4,
} as const satisfies Transition;
// arc() bends relative to the distance travelled. A negative strength puts
// horizontal moves above the line in both directions.
const FLIGHT_STRENGTH = -0.35;
const HOP_STRENGTH = -0.3;
/** Less than this many pixels is no move. */
const NEAR = 1;
export const FACE_DOWN = 180;
/** What arrives this soon after the page belongs to the first look. */
const FIRST_LOOK_MS = 1500;
const MOVING = "data-moving";

interface Values {
	opacity: MotionValue<number>;
	rotate: MotionValue<number>;
	scale: MotionValue<number>;
	turn: MotionValue<number>;
	x: MotionValue<number>;
	y: MotionValue<number>;
}

interface Pose extends FanPose {
	/** Degrees around the long side: 0 is face up. */
	turn: number;
}

/** A card that is in the page now. */
interface Held {
	body: HTMLElement;
	pose: Pose;
	/** The box in the layout: where the card belongs. */
	spot: HTMLElement;
	values: Values;
	zone: string;
}

/** The middle of a box on the table, and how wide it is. */
interface Box {
	width: number;
	x: number;
	y: number;
}

/** Where a card was last, also when its element is gone by now. */
interface Seen {
	box: Box;
	held: Held;
	move: AnimationPlaybackControls | null;
	/** When it leaves or left, on the clock of the page. */
	startsAt: number;
	turn: AnimationPlaybackControls | null;
}

/** Where a card is seen, from the place it goes to. */
interface From {
	opacity: number;
	rotate: number;
	scale: number;
	turn: number;
	x: number;
	y: number;
}

export const newValues = ({ drop, tilt, turn }: Pose): Values => ({
	opacity: motionValue(1),
	rotate: motionValue(tilt),
	scale: motionValue(1),
	turn: motionValue(turn),
	x: motionValue(0),
	y: motionValue(drop),
});

/** Where the eye has a card that was seen before. */
const fromSeen = ({ box: old, held: { values } }: Seen, box: Box): From => ({
	opacity: values.opacity.get(),
	rotate: values.rotate.get(),
	scale: (values.scale.get() * old.width) / box.width,
	turn: values.turn.get(),
	x: old.x + values.x.get() - box.x,
	y: old.y + values.y.get() - box.y,
});

/** On top of the deck. It is seen when it leaves: the deck shows the backs. */
const fromDeck = (deck: Box, box: Box): From => ({
	opacity: 0,
	rotate: 0,
	scale: deck.width / box.width,
	turn: FACE_DOWN,
	x: deck.x - box.x,
	y: deck.y - box.y,
});

const isQuiet = () =>
	prefersReducedMotion() ||
	document.hidden ||
	document.documentElement.hasAttribute("data-quiet");

/**
 * Moves the cards of one table. The page lays every card where it belongs, and
 * this puts it back to where it was seen before and lets it fly from there.
 * Imperative so each new move can stop the last one first: an arc keeps running
 * when its target changes and would write its stale end point back.
 */
export class CardTable {
	private readonly held = new Map<string, Held>();
	private readonly seen = new Map<string, Seen>();
	private shown: Deal | null = null;
	private since = 0;

	/** Says that a card is in the page. Returns what says that it is not. */
	hold(id: string, held: Held): () => void {
		this.held.set(id, held);
		return () => {
			if (this.held.get(id) === held) {
				this.held.delete(id);
			}
		};
	}

	/** Where every card lies now. Reads all of them before anything is moved. */
	private look(stage: HTMLElement) {
		const table = stage.getBoundingClientRect();
		const boxOf = (element: Element): Box => {
			const { height, left, top, width } = element.getBoundingClientRect();
			return {
				width,
				x: left + width / 2 - table.left,
				y: top + height / 2 - table.top,
			};
		};
		const deck = stage.querySelector("[data-card-deck]");
		return {
			cards: [...this.held].map(([id, held]) => ({
				box: boxOf(held.spot),
				held,
				id,
			})),
			deck: deck ? boxOf(deck) : null,
		};
	}

	/** The page has another width: the cards went along with it. */
	measure(stage: HTMLElement): void {
		for (const { box, held, id } of this.look(stage).cards) {
			const seen = this.seen.get(id);
			if (seen?.held.values === held.values) {
				seen.box = box;
			} else {
				this.put(id, held, box);
			}
		}
	}

	/** After each commit, before it is painted. */
	lay(stage: HTMLElement, deal: Deal): void {
		if (deal === this.shown) {
			this.measure(stage);
			return;
		}
		const now = performance.now();
		if (!this.shown) {
			this.since = now;
		}
		this.shown = deal;
		const still = now - this.since < FIRST_LOOK_MS || isQuiet();
		const { cards, deck } = this.look(stage);
		for (const { box, held, id } of cards) {
			const delay = deal.delays.get(id) ?? 0;
			const seen = this.seen.get(id);
			if (still || box.width === 0) {
				this.put(id, held, box);
			} else if (seen) {
				this.follow(id, held, box, seen, now + delay * 1000);
			} else if (deck?.width && held.zone !== PILE) {
				this.fly(id, held, box, fromDeck(deck, box), now + delay * 1000);
			} else {
				this.put(id, held, box);
			}
		}
		for (const id of [...this.seen.keys()]) {
			if (!this.held.has(id)) {
				this.seen.delete(id);
			}
		}
	}

	private halt(id: string): void {
		const seen = this.seen.get(id);
		seen?.move?.stop();
		seen?.turn?.stop();
	}

	/** Puts a card where it belongs. */
	private put(id: string, held: Held, box: Box): void {
		this.halt(id);
		const { pose, spot, values } = held;
		values.opacity.jump(1);
		values.rotate.jump(pose.tilt);
		values.scale.jump(1);
		values.turn.jump(pose.turn);
		values.x.jump(0);
		values.y.jump(pose.drop);
		spot.removeAttribute(MOVING);
		this.seen.set(id, { box, held, move: null, startsAt: 0, turn: null });
	}

	/** A card that was on the table before: it stays, turns, hops or flies. */
	private follow(
		id: string,
		held: Held,
		box: Box,
		seen: Seen,
		startsAt: number
	): void {
		const { pose, zone } = held;
		const from = fromSeen(seen, box);
		// A card that waits for its turn to leave does not turn over before that.
		const starts = Math.max(startsAt, seen.startsAt);
		if (seen.held.values !== held.values || seen.held.zone !== zone) {
			this.fly(id, held, box, from, starts);
			return;
		}
		const before = seen.held.pose;
		const shifted =
			Math.abs(box.x - seen.box.x) > NEAR ||
			before.tilt !== pose.tilt ||
			before.drop !== pose.drop;
		if (shifted) {
			const flying = held.spot.hasAttribute(MOVING);
			this.fly(
				id,
				held,
				box,
				// Lines above the row that came or went are no move of the card.
				flying ? from : { ...from, y: before.drop },
				starts,
				!flying
			);
			return;
		}
		seen.box = box;
		seen.held = held;
		if (before.turn !== pose.turn) {
			seen.turn?.stop();
			seen.startsAt = starts;
			seen.turn = this.flip(held, starts);
			this.mark(id, seen);
		}
	}

	private fly(
		id: string,
		held: Held,
		box: Box,
		from: From,
		startsAt: number,
		hop = false
	): void {
		this.halt(id);
		const { body, pose, values } = held;
		values.opacity.jump(from.opacity);
		values.rotate.jump(from.rotate);
		values.scale.jump(from.scale);
		values.turn.jump(from.turn);
		values.x.jump(from.x);
		values.y.jump(from.y);
		const delay = Math.max(0, startsAt - performance.now()) / 1000;
		const far = Math.hypot(from.x, from.y - pose.drop) > NEAR;
		const strength = hop ? HOP_STRENGTH : FLIGHT_STRENGTH;
		const move = animate(
			body,
			{ opacity: 1, rotate: pose.tilt, scale: 1, x: 0, y: pose.drop },
			{
				...(hop ? HOP : FLIGHT),
				delay,
				opacity: { delay, duration: 0.01 },
				...(far ? { path: arc({ strength }) } : {}),
			}
		);
		const seen: Seen = {
			box,
			held,
			move,
			startsAt,
			turn: from.turn === pose.turn ? null : this.flip(held, startsAt),
		};
		this.seen.set(id, seen);
		this.mark(id, seen);
	}

	private flip({ pose, values }: Held, startsAt: number) {
		const delay = Math.max(0, startsAt - performance.now()) / 1000;
		return animate(values.turn, pose.turn, { ...FLIGHT, delay });
	}

	/** A card on its way lies over the others. */
	private mark(id: string, seen: Seen): void {
		const { move, turn } = seen;
		const { spot } = seen.held;
		spot.setAttribute(MOVING, "");
		Promise.all([move?.finished, turn?.finished]).then(() => {
			const now = this.seen.get(id);
			if (now === seen && now.move === move && now.turn === turn) {
				spot.removeAttribute(MOVING);
			}
		});
	}
}
