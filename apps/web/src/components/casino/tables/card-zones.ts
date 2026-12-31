// Where every card of a coin table lies (#6313), from the server's answer: the
// one list that the card dealer moves cards by. A card that nobody has been
// told has no face here, so none can get into the page. Ids say which card of
// the hand it is, never what is on it. Free of React (card-zones.test.ts).
import { chairsOn } from "@hype/contracts/poker-rules";

import type { DealerCard } from "@/components/beui/card-moves";
import type { ShownRound } from "../blackjack/table-state";
import { isLive, type ShownTable } from "../poker/table-state";

export const DEALER_ZONE = "dealer";
export const BOARD_ZONE = "board";
/** One hand of a blackjack player; the second one after a split is 1. */
export const handZone = (position: number, hand: number): string =>
	`seat-${position}-${hand}`;
/** The two cards of a poker player. */
export const chairZone = (place: number): string => `chair-${place}`;

/* -------------------------------- blackjack ------------------------------- */

/** Between two cards the dealer turns over or draws at the end, in seconds. */
const DEALER_PACE = 0.4;

/**
 * Six decks have the same card more than once, so an id counts the cards. A
 * split takes the second card of the hand along to the new one.
 */
function handCards(
	number: number,
	position: number,
	hands: ShownRound["seats"][number]["hands"]
): DealerCard[][] {
	const split = hands.length > 1;
	return hands.map(({ cards }, hand) =>
		cards.map((face, at) => {
			const first = split && at === 0;
			const drawn = split && at > 0;
			const nth = drawn ? `${hand}-${at}` : String(first ? hand : at);
			return {
				face,
				id: `${number}-seat-${position}-${nth}`,
				zone: handZone(position, hand),
			};
		})
	);
}

/** Every card of a blackjack table, in the order they are dealt. */
export function blackjackCards(shown: ShownRound): DealerCard[] {
	const { dealer, number, over, seats } = shown;
	const hands = seats.flatMap((seat) =>
		handCards(number, seat.position, seat.hands)
	);
	const hides = !over && dealer.length === 1;
	const house = [...dealer, ...(hides ? [null] : [])].map(
		(face, at): DealerCard => ({
			face,
			id: `${number}-dealer-${at}`,
			pace: over && at > 0 ? DEALER_PACE : undefined,
			zone: DEALER_ZONE,
		})
	);
	return [
		...hands.flatMap((cards) => cards.slice(0, 1)),
		...house.slice(0, 1),
		...hands.flatMap((cards) => cards.slice(1, 2)),
		// The dealer goes on when every player is done.
		...hands.flatMap((cards) => cards.slice(2)),
		...house.slice(1),
	];
}

/* ---------------------------------- poker --------------------------------- */

/** Between two cards of the board, or two players who show, in seconds. */
const BOARD_PACE = 0.25;
const BOTH = [0, 1];

/**
 * Every card of a poker table, in the order they are dealt. `own` are the two
 * cards of the viewer, who also sees them after folding; a folded hand of
 * somebody else is off the table.
 */
export function pokerCards(
	{ board, button, chairs, ended, number }: ShownTable,
	mine: number | null,
	own: readonly string[]
): DealerCard[] {
	const from = button ?? 0;
	const seats = chairs
		.flatMap((seat) => (seat?.hand ? [seat] : []))
		.sort((a, b) => chairsOn(from, a.place) - chairsOn(from, b.place));
	const hands = seats.map((seat) => {
		const open = seat.place === mine ? own : (seat.hand?.cards ?? []);
		return isLive(seat) || open.length > 0
			? BOTH.map(
					(at): DealerCard => ({
						face: open[at] ?? null,
						id: `${number}-chair-${seat.place}-${at}`,
						pace: ended && at === 0 ? BOARD_PACE : undefined,
						zone: chairZone(seat.place),
					})
				)
			: [];
	});
	const table = board.map(
		(face, at): DealerCard => ({
			face,
			id: `${number}-board-${at}`,
			pace: BOARD_PACE,
			zone: BOARD_ZONE,
		})
	);
	// At the end the board comes first, then the players show.
	return ended
		? [...table, ...hands.flat()]
		: [
				...BOTH.flatMap((at) =>
					hands.flatMap((cards) => cards.slice(at, at + 1))
				),
				...table,
			];
}
