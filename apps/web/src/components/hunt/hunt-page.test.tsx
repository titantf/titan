/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	HUNT_CARDS,
	HUNT_GEMS,
	HUNT_TITLE_TEXT,
	type HuntAnswer,
	type HuntMine,
	type HuntView,
} from "@hype/contracts/hunt";
import type { PlayerRef } from "@hype/contracts/stats";
import { useQueryClient } from "@tanstack/react-query";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ReactNode } from "react";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { HuntPage } from "./hunt-page";
import { HuntHand } from "./hunt-prize";

const person = (name: string, steamId: string): PlayerRef => ({
	avatar: "",
	flair: null,
	name,
	nameColor: "",
	steamId,
});
const FINDER = person("Finder", "76561197960287930");
const WINNER = person("Winner", "76561197960287931");
const BUYER = person("Buyer", "76561197960287932");
const LATER = "2099-01-01T00:00:00.000Z";
const END_IN_UTC = /Jan 1, 2099, 12:00\sAM UTC/u;

/** A running hunt whose first `found` cards are found. */
function huntWith(found: number, change: Partial<HuntView> = {}): HuntView {
	return {
		cards: HUNT_CARDS.map(({ card, image, name }) => ({
			card,
			foundAt: card <= found ? "2026-12-25T10:00:00.000Z" : null,
			foundBy: card <= found ? FINDER : null,
			foundMap: card <= found ? "cp_dustbowl" : null,
			holder:
				card <= found
					? { auctionId: null, place: "inventory", player: FINDER }
					: null,
			image,
			itemId: `item-${card}`,
			name,
		})),
		endedAt: null,
		endsAt: LATER,
		found,
		gems: HUNT_GEMS,
		name: "Test hunt",
		now: {
			card: found + 1,
			clues: [],
			nextAt: LATER,
			nextClueAt: null,
			phase: "waiting",
		},
		number: 1,
		prize: {
			image: "prize.webp",
			itemId: "prize",
			name: "The Prize Hat",
			quality: "Iconic",
		},
		standings: [],
		startedAt: "2026-12-25T09:00:00.000Z",
		state: "running",
		theme: "cards",
		title: HUNT_TITLE_TEXT,
		winner: null,
		winnerCards: null,
		...change,
	};
}

/** Signed out, on /hunt: the sign-in link reads the address. */
const render = (node: ReactNode) =>
	renderWithSwitches(
		<PathnameContext.Provider value="/hunt">
			<SearchParamsContext.Provider value={new URLSearchParams()}>
				{node}
			</SearchParamsContext.Provider>
		</PathnameContext.Provider>,
		null
	);

/** What this player holds, as if the API had answered. */
function Seeded({
	children,
	held,
	leaves = [],
}: {
	children: ReactNode;
	held: number[];
	leaves?: HuntMine["leaves"];
}) {
	useQueryClient().setQueryData<HuntMine>(["hunt", "mine", 1], {
		held,
		hunt: 1,
		leaves,
	});
	return children;
}

const answerOf = (
	hunt: HuntView | null,
	change: Partial<HuntAnswer> = {}
): HuntAnswer => ({ hunt, next: null, returnDays: null, ...change });

const page = (hunt: HuntView | null, change?: Partial<HuntAnswer>) =>
	render(<HuntPage cards={HUNT_CARDS} initial={answerOf(hunt, change)} />);

const NEXT: HuntAnswer["next"] = {
	at: LATER,
	prize: {
		image: "next.webp",
		itemId: "next",
		name: "The Next Prize",
		quality: "Iconic",
	},
};

const OVER = {
	endedAt: "2026-12-26T10:00:00.000Z",
	now: {
		card: null,
		clues: [],
		nextAt: null,
		nextClueAt: null,
		phase: "over",
	},
} as const satisfies Partial<HuntView>;

const count = (html: string, part: string) => html.split(part).length - 1;

describe("the hunt page", () => {
	test("shows who found which, and the others dark", () => {
		const html = page(huntWith(2));
		expect(count(html, 'class="hunt-card" data-state="found"')).toBe(2);
		expect(count(html, 'class="hunt-card" data-state="hidden"')).toBe(7);
		expect(count(html, `href="/u/${FINDER.steamId}"`)).toBe(2);
		expect(html).toContain("The Prize Hat");
		expect(html).toContain("It is hidden in");
	});

	test("shows the clues so far while a card is out", () => {
		const html = page(
			huntWith(2, {
				now: {
					card: 3,
					clues: [{ kind: "mode", text: "On a Payload map" }],
					nextAt: null,
					nextClueAt: LATER,
					phase: "hidden",
				},
			})
		);
		expect(html).toContain("The Pyro Card is out now");
		expect(html).toContain("On a Payload map");
		expect(html).toContain("Next clue in");
		// The third one is there as a step, without what it says.
		expect(html).toContain("After that");
		expect(count(html, 'class="hunt-card" data-state="out"')).toBe(1);
	});

	test("shows who holds a card now, and who found it when they are two", () => {
		const hunt = huntWith(2);
		const [first, ...others] = hunt.cards;
		if (!first) {
			throw new Error("no first card");
		}
		const html = page({
			...hunt,
			cards: [
				{
					...first,
					holder: { auctionId: null, place: "inventory", player: BUYER },
				},
				...others,
			],
		});
		expect(count(html, "Held by")).toBe(2);
		expect(count(html, "Found by")).toBe(1);
		expect(count(html, `href="/u/${BUYER.steamId}"`)).toBe(1);
		expect(count(html, `href="/u/${FINDER.steamId}"`)).toBe(2);
	});

	test("says where a card is that does not count, and links to its sale", () => {
		const hunt = huntWith(4);
		const places = [
			{ auctionId: null, place: "wrapped" },
			{ auctionId: null, place: "listing" },
			{ auctionId: "auction-1", place: "auction" },
		] as const;
		const html = page({
			...hunt,
			cards: hunt.cards.map((card, index) => {
				const place = places[index];
				return place
					? { ...card, holder: { ...place, player: FINDER } }
					: { ...card, holder: index === 3 ? null : card.holder };
			}),
		});
		expect(html).toContain("Wrapped as a present");
		expect(html).toContain('href="/market/item-2"');
		expect(html).toContain('href="/market/auctions/auction-1"');
		expect(count(html, "does not count now")).toBe(3);
		expect(html).toContain("Nobody holds it right now");
	});

	test("shows who is ahead with their cards", () => {
		const html = page(
			huntWith(3, {
				standings: [
					{ cards: [1, 3], player: BUYER },
					{ cards: [2], player: FINDER },
				],
			})
		);
		const table = html.slice(html.indexOf('id="hunt-standings"'));
		expect(table.indexOf("Buyer")).toBeLessThan(table.indexOf("Finder"));
		expect(table).toContain("2 cards");
		expect(table).toContain("1 card<");
		expect(count(table, 'class="hunt-mini"')).toBe(3);
		expect(page(huntWith(0))).toContain("Nobody has a card yet");
	});

	test("names the winner, and offers no claim any more", () => {
		const html = page(
			huntWith(9, {
				...OVER,
				state: "won",
				winner: WINNER,
				winnerCards: 9,
			})
		);
		expect(html).toContain("Winner won");
		expect(count(html, `href="/u/${WINNER.steamId}"`)).toBe(1);
		expect(html).not.toContain("Who is ahead");
		expect(html).not.toContain("Sign in to see");
		expect(html).not.toContain("Ends ");
	});

	test("says when the running hunt ends, and the rule about playing", () => {
		const html = page(huntWith(2), { returnDays: 7 });
		expect(html).toContain("Ends ");
		// The server and the first draw in the browser say the same (React #418).
		expect(html).toMatch(END_IN_UTC);
		expect(html).toContain("10 minutes in 7 days goes back into play");
		expect(page(huntWith(2))).not.toContain("goes back into play");
	});

	test("after a hunt: how it ended, and the next one with its prize", () => {
		const html = page(huntWith(3, { ...OVER, state: "over" }), { next: NEXT });
		expect(html).toContain("Nobody won");
		expect(html).toContain("The next hunt");
		expect(html).toContain("It starts in");
		expect(html).toContain("The Next Prize");
	});

	test("before the first hunt: when it starts", () => {
		const html = page(null, { next: NEXT });
		expect(html).toContain("It starts in");
		expect(html).not.toContain("No hunt yet");
	});

	test("says so when no hunt has run", () => {
		const html = page(null);
		expect(html).toContain("No hunt yet");
		expect(count(html, 'class="hunt-card" data-state="hidden"')).toBe(9);
	});
});

describe("the player's own cards", () => {
	const hand = (held: number, signedIn = true) =>
		render(
			<HuntHand
				failed={false}
				held={held}
				loading={false}
				onRetry={() => undefined}
				signedIn={signedIn}
				total={9}
			/>
		);

	test("says how many of the nine they have", () => {
		expect(hand(8)).toContain("You have 8 of 9 cards");
		expect(hand(9)).toContain("You have all 9 cards");
		expect(hand(0, false)).toContain("Sign in to see which cards you have.");
	});

	test("only a player with all nine gets the claim", () => {
		const claim = (held: number[]) =>
			render(
				<Seeded held={held}>
					<HuntPage cards={HUNT_CARDS} initial={answerOf(huntWith(9))} />
				</Seeded>
			);
		const nine = HUNT_CARDS.map(({ card }) => card);
		expect(claim(nine)).toContain("Claim the win");
		expect(claim(nine.slice(1))).not.toContain("Claim the win");
	});

	test("says until when to play to keep which card", () => {
		const html = render(
			<Seeded held={[1, 2]} leaves={[{ at: LATER, card: 2 }]}>
				<HuntPage
					cards={HUNT_CARDS}
					initial={answerOf(huntWith(2), { returnDays: 7 })}
				/>
			</Seeded>
		);
		expect(html).toContain("Play to keep your cards");
		expect(html).toContain(`dateTime="${LATER}"`);
	});
});
