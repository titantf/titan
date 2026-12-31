// From beui.dev/components/blocks/card-dealer (MIT, see LICENSE in this
// folder): which cards move, when each one leaves and how it lies in its zone.
// Changed for titan.tf: any number of zones, and cards that come from nowhere
// or are gone instead of a deck that lists all of them. Free of React
// (card-moves.test.ts).

/** The discard pile. Every other zone has a name the table gives it. */
export const PILE = "pile";

export interface DealerCard {
	/** What is on it, as the server told it; null while it lies face down. */
	face: string | null;
	/** The same for this one card as long as it is on the table. */
	id: string;
	/** Seconds after the card before it. Without it the cards flow. */
	pace?: number | undefined;
	zone: string;
}

export interface Deal {
	/** Every card on the table. Order within a zone is the order in the row. */
	cards: readonly DealerCard[];
	/** Seconds until a card leaves or turns; only for those that do. */
	delays: ReadonlyMap<string, number>;
	/** The last cards that were taken away, the newest on top. */
	pile: readonly DealerCard[];
}

/**
 * Cards in a multi-card move leave one after another, not as a single slab. A
 * big move shares a fixed window, so a full table still flows.
 */
const STAGGER = 0.045;
const MAX_STAGGER_WINDOW = 0.6;
/** Old cards that stay under the new ones on the pile. */
const PILE_KEEPS = 5;
/** Until a card that left lies nearly still, in seconds. */
const LANDS_AFTER = 0.4;

/** The table at the first look: everything lies there, nothing is dealt. */
export const firstDeal = (cards: readonly DealerCard[]): Deal => ({
	cards,
	delays: new Map(),
	pile: [],
});

const isSame = (a: DealerCard, b: DealerCard | undefined): boolean =>
	a.id === b?.id && a.zone === b.zone && a.face === b.face;

/**
 * The table after `cards` came. What is gone goes to the pile first, then each
 * card that is new, changed its zone or turned over leaves in their order.
 */
export function nextDeal(before: Deal, cards: readonly DealerCard[]): Deal {
	if (
		cards.length === before.cards.length &&
		cards.every((card, at) => isSame(card, before.cards[at]))
	) {
		return before;
	}
	const was = new Map(before.cards.map((card) => [card.id, card]));
	const here = new Set(cards.map(({ id }) => id));
	const gone = before.cards
		.filter(({ id }) => !here.has(id))
		.map(({ face, id }): DealerCard => ({ face, id, zone: PILE }));
	const moved = cards.filter(({ face, id, zone }) => {
		const old = was.get(id);
		return !old || old.zone !== zone || (old.face === null && face !== null);
	});
	const leaving = [...gone, ...moved];
	const step = Math.min(
		STAGGER,
		MAX_STAGGER_WINDOW / Math.max(1, leaving.length - 1)
	);
	const delays = new Map<string, number>();
	let after = 0;
	for (const { id, pace } of leaving) {
		after += delays.size === 0 ? 0 : (pace ?? step);
		delays.set(id, after);
	}
	return {
		cards,
		delays,
		pile: [...before.pile.slice(-PILE_KEEPS), ...gone].filter(
			({ id }) => !here.has(id)
		),
	};
}

/** Seconds until the last card of a deal lies there. */
export const landedAfter = ({ delays }: Deal): number =>
	delays.size === 0 ? 0 : Math.max(...delays.values()) + LANDS_AFTER;

/** How a card lies in its place: turned by degrees, lower by pixels. */
export interface FanPose {
	drop: number;
	tilt: number;
}

/**
 * The fan's outermost tilt and drop, whatever the hand size. Much less than
 * beUI's: on a full table every hand stays inside its own box.
 */
const MAX_FAN_ANGLE = 6;
const MAX_FAN_DROP = 4;

/** Card `slot` of `count`, with `angle` degrees between neighbours. */
export function fanPose(slot: number, count: number, angle: number): FanPose {
	if (angle === 0 || count < 2) {
		return { drop: 0, tilt: 0 };
	}
	const edge = Math.max((count - 1) / 2, 1);
	const reach = (slot - (count - 1) / 2) / edge;
	// Outer cards sit lower so the fan reads as held, not laid flat.
	return {
		drop: reach * reach * Math.min(edge * edge, MAX_FAN_DROP),
		tilt: reach * Math.min(angle * edge, MAX_FAN_ANGLE),
	};
}

const HASH = 31;
const HASH_SIZE = 1_000_003;
const TILTS = 17;

/** Stable per-card tilt for the pile, so a card keeps its angle there. */
export function pileTilt(id: string): number {
	let hash = 0;
	for (const char of id) {
		hash = (hash * HASH + char.charCodeAt(0)) % HASH_SIZE;
	}
	return ((hash % TILTS) - (TILTS - 1) / 2) * 1.1;
}
