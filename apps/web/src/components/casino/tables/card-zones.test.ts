/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { BlackjackRound, BlackjackSeat } from "@hype/contracts/blackjack";
import type { PokerSeat } from "@hype/contracts/poker";

import {
	type DealerCard,
	firstDeal,
	nextDeal,
} from "@/components/beui/card-moves";
import { shownRound } from "../blackjack/table-state";
import {
	handOf as blackjackHand,
	seatOf as blackjackSeat,
	viewOf as blackjackView,
} from "../blackjack/test-view";
import { shownTable } from "../poker/table-state";
import {
	endedOf,
	handOf as pokerHand,
	seatOf as pokerSeat,
	viewOf as pokerView,
} from "../poker/test-view";
import {
	BOARD_ZONE,
	blackjackCards,
	chairZone,
	DEALER_ZONE,
	handZone,
	pokerCards,
} from "./card-zones";

const facesIn = (cards: readonly DealerCard[], zone: string) =>
	cards.filter((card) => card.zone === zone).map(({ face }) => face);
const idsIn = (cards: readonly DealerCard[], zone: string) =>
	cards.filter((card) => card.zone === zone).map(({ id }) => id);
/** The cards that leave or turn, in their order. */
const movedBy = (
	before: readonly DealerCard[],
	after: readonly DealerCard[]
) => [...nextDeal(firstDeal(before), after).delays.keys()];

describe("blackjack", () => {
	const playing = (
		seats: BlackjackSeat[],
		rest: Partial<BlackjackRound> = {}
	) =>
		blackjackCards(
			shownRound(
				blackjackView({ dealer: ["9h"], phase: "playing", seats, ...rest }),
				false
			)
		);
	const settled = (seats: BlackjackSeat[], dealer: string[]) =>
		blackjackCards(
			shownRound(
				blackjackView(
					{},
					{
						last: {
							dealer,
							number: 5,
							seats,
							settledAt: "2030-01-01T00:00:00.000Z",
						},
					}
				),
				true
			)
		);

	test("nobody has a card while the bets come in", () => {
		const seats = [blackjackSeat(0, [])];
		expect(blackjackCards(shownRound(blackjackView({ seats }), false))).toEqual(
			[]
		);
	});

	test("the second card of the dealer is on the table, but not its value", () => {
		const open = playing([blackjackSeat(0, [blackjackHand("AhTc")])]);
		expect(facesIn(open, DEALER_ZONE)).toEqual(["9h", null]);
		// At the end the same card turns over, and the next one is drawn.
		const over = settled(
			[blackjackSeat(0, [blackjackHand("AhTc")])],
			["9h", "5c", "7d"]
		);
		expect(facesIn(over, DEALER_ZONE)).toEqual(["9h", "5c", "7d"]);
		expect(movedBy(open, over)).toEqual(idsIn(over, DEALER_ZONE).slice(1));
	});

	test("two rounds around the table, the dealer last", () => {
		const cards = playing([
			blackjackSeat(0, [blackjackHand("AhTc")]),
			blackjackSeat(1, [blackjackHand("2h3c")]),
		]);
		expect(cards.map(({ face }) => face)).toEqual([
			"Ah",
			"2h",
			"9h",
			"Tc",
			"3c",
			null,
		]);
	});

	test("a drawn card is the only one that moves", () => {
		const before = playing([blackjackSeat(3, [blackjackHand("2h3c")])]);
		const after = playing([blackjackSeat(3, [blackjackHand("2h3c4d")])]);
		expect(facesIn(after, handZone(3, 0))).toEqual(["2h", "3c", "4d"]);
		expect(movedBy(before, after)).toEqual(
			idsIn(after, handZone(3, 0)).slice(2)
		);
	});

	test("a split takes the second card along and deals two new ones", () => {
		const before = playing([blackjackSeat(2, [blackjackHand("8h8c")])]);
		const after = playing([
			blackjackSeat(2, [blackjackHand("8hTd"), blackjackHand("8c3s")]),
		]);
		const [first, second] = idsIn(before, handZone(2, 0));
		expect(idsIn(after, handZone(2, 0))[0]).toBe(first);
		expect(idsIn(after, handZone(2, 1))[0]).toBe(second);
		expect(movedBy(before, after)).toHaveLength(3);
		expect(movedBy(before, after)).not.toContain(first);
	});

	test("the same card of another deck has its own id", () => {
		const cards = playing(
			[0, 1, 2, 3, 4, 5, 6].map((position) =>
				blackjackSeat(position, [
					blackjackHand("8h8h2h2h"),
					blackjackHand("8h8h2h2h"),
				])
			)
		);
		expect(new Set(cards.map(({ id }) => id)).size).toBe(cards.length);
		expect(cards).toHaveLength(7 * 8 + 2);
	});

	test("an id never says what is on the card", () => {
		const one = playing([blackjackSeat(0, [blackjackHand("AhTc")])]);
		const other = playing([blackjackSeat(0, [blackjackHand("2d3s")])]);
		expect(one.map(({ id }) => id)).toEqual(other.map(({ id }) => id));
	});
});

describe("poker", () => {
	const playing = (
		seats: PokerSeat[],
		own: readonly string[] = [],
		board: string[] = []
	) =>
		pokerCards(
			shownTable(
				pokerView({ board, button: 0, playing: true, seats }, { mine: 0 })
			),
			0,
			own
		);
	const live = [0, 1, 2].map((place) => pokerSeat(place, pokerHand()));

	test("the others have two closed cards without a value", () => {
		const cards = playing(live, ["As", "4s"]);
		expect(facesIn(cards, chairZone(0))).toEqual(["As", "4s"]);
		expect(facesIn(cards, chairZone(1))).toEqual([null, null]);
		expect(facesIn(cards, chairZone(2))).toEqual([null, null]);
	});

	test("the viewer's cards are closed until the server tells them", () => {
		const before = playing(live);
		expect(facesIn(before, chairZone(0))).toEqual([null, null]);
		const after = playing(live, ["As", "4s"]);
		expect(movedBy(before, after)).toEqual(idsIn(after, chairZone(0)));
	});

	test("one card for each player, twice around the table", () => {
		const zones = playing(live).map(({ zone }) => zone);
		expect(zones.slice(0, 3)).toEqual(zones.slice(3));
		expect(new Set(zones.slice(0, 3)).size).toBe(3);
	});

	test("a folded hand leaves the table, the viewer still sees theirs", () => {
		const folded = [0, 1, 2].map((place) =>
			pokerSeat(place, pokerHand({ folded: place < 2 }))
		);
		const cards = playing(folded, ["As", "4s"]);
		expect(facesIn(cards, chairZone(0))).toEqual(["As", "4s"]);
		expect(facesIn(cards, chairZone(1))).toEqual([]);
		expect(facesIn(cards, chairZone(2))).toEqual([null, null]);
	});

	test("who waits for the next hand has no cards", () => {
		const cards = playing([...live, pokerSeat(4)]);
		expect(facesIn(cards, chairZone(4))).toEqual([]);
	});

	test("the turn is the only card that moves when it comes", () => {
		const flop = ["2s", "7s", "9s"];
		const before = playing(live, ["As", "4s"], flop);
		const after = playing(live, ["As", "4s"], [...flop, "Kd"]);
		expect(facesIn(after, BOARD_ZONE)).toEqual([...flop, "Kd"]);
		expect(movedBy(before, after)).toEqual(idsIn(after, BOARD_ZONE).slice(3));
	});

	test("at the end the board comes first, then who shows", () => {
		const seats = [
			pokerSeat(0, pokerHand({ cards: ["As", "4s"], payout: 30 })),
			pokerSeat(1, pokerHand({ cards: ["Kh", "Qc"] })),
			pokerSeat(2, pokerHand({ folded: true })),
		];
		const board = ["2s", "7s", "9s", "Kd", "3h"];
		const view = pokerView(
			{ seats: [0, 1, 2].map((place) => pokerSeat(place)) },
			{ last: endedOf(seats, board), mine: 0 }
		);
		const after = pokerCards(shownTable(view), 0, ["As", "4s"]);
		expect(after.slice(0, 5).map(({ zone }) => zone)).toEqual(
			board.map(() => BOARD_ZONE)
		);
		expect(facesIn(after, chairZone(1))).toEqual(["Kh", "Qc"]);
		expect(facesIn(after, chairZone(2))).toEqual([]);
	});

	test("nobody shows when all others folded: the cards stay closed", () => {
		const seats = [
			pokerSeat(0, pokerHand({ folded: true })),
			pokerSeat(1, pokerHand({ payout: 30 })),
		];
		const view = pokerView(
			{ seats: [pokerSeat(0), pokerSeat(1)] },
			{ last: endedOf(seats) }
		);
		const cards = pokerCards(shownTable(view), null, []);
		expect(facesIn(cards, chairZone(1))).toEqual([null, null]);
		expect(cards).toHaveLength(2);
	});
});
