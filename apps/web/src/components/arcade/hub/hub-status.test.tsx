/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { ArcadeOverview } from "@hype/contracts/arcade-overview";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { SleighCard } from "./game-cards";
import { gameStatus, StatusView } from "./hub-status";
import { overviewPoll } from "./overview-poll";
import { ArcadeOverviewProvider } from "./overview-provider";

const NOW = Date.parse("2026-12-25T12:00:00.000Z");
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();
/** Far from now on any clock, for what the test does not look at. */
const FAR = "2099-01-01T00:00:00.000Z";

const QUIET: ArcadeOverview = {
	bingo: {
		cards: 0,
		mine: null,
		phase: "sale",
		players: 0,
		pot: 0,
		startsAt: FAR,
	},
	blackjack: null,
	climb: { best: null, leader: null, nextAt: FAR },
	coinflips: { best: 0, open: 0 },
	crash: null,
	daily: { me: null, nextResetAt: FAR },
	farm: { me: null },
	fishing: { best: null, me: null, total: 24 },
	fortune: { me: null },
	giveaways: { active: 0, nextEndsAt: null, pot: 0 },
	jackpot: { coins: 0, drawAt: null, entered: false, players: 0 },
	lottery: {
		drawAt: FAR,
		mine: null,
		number: 277,
		pot: 1500,
		ticketCount: 1,
	},
	mine: { me: null },
	mines: null,
	plinko: null,
	poker: null,
	rhythm: { best: null, leader: null },
	roulette: null,
	safe: { attemptCount: 1309, number: 136, pot: 1500, startedAt: at(-60) },
	sleigh: { best: null, closesAt: FAR, mine: null },
	slide: null,
};

const TAGS = /<[^>]*>/g;
const DAYS_LEFT = /\d+d \d+h \d+m/;
const SECONDS_LEFT = /\d+m \d+s/;
const seen = (
	game: keyof ArcadeOverview,
	overview: Partial<ArcadeOverview> = {}
) =>
	renderToStaticMarkup(
		<StatusView {...gameStatus(game, { ...QUIET, ...overview })} />
	).replace(TAGS, " ");

describe("the live part of a game's card", () => {
	test("nothing running says what to do, never a bare 0", () => {
		expect(seen("coinflips")).toContain("No open flips. Start one.");
		expect(seen("jackpot")).toContain("Put in the first coins.");
		expect(seen("giveaways")).toContain("Host one.");
		expect(seen("climb")).toContain("Be the first.");
	});

	test("the Christmas game shows the score to beat and the time left", () => {
		const leader = { name: "Ann", score: 98_150, you: false };
		const closesAt = at(3600);
		expect(seen("sleigh")).toContain("Be the first.");
		const visitor = seen("sleigh", {
			sleigh: { best: leader, closesAt, mine: null },
		});
		expect(visitor).toContain("98,150");
		expect(visitor).toContain("to beat today");
		const flown = seen("sleigh", {
			sleigh: { best: leader, closesAt, mine: 70_200 },
		});
		expect(flown).toContain("70,200");
		expect(flown).toContain("Ann leads with 98,150");
		expect(
			seen("sleigh", {
				sleigh: { best: { ...leader, you: true }, closesAt, mine: 98_150 },
			})
		).toContain("you lead today");
	});

	test("a game that could not be read says so", () => {
		expect(seen("poker")).toContain("not available right now");
	});

	test("a visitor is asked to sign in where the status is a player's own", () => {
		for (const game of [
			"daily",
			"farm",
			"fishing",
			"fortune",
			"mine",
		] as const) {
			expect(seen(game)).toContain("Sign in");
		}
	});

	test("a running round shows its numbers", () => {
		const jackpot = seen("jackpot", {
			jackpot: { coins: 40, drawAt: null, entered: true, players: 1 },
		});
		expect(jackpot).toContain("40");
		expect(jackpot).toContain("player in");
		expect(jackpot).toContain("waiting for players");
		expect(jackpot).toContain("you are in");
		expect(seen("coinflips", { coinflips: { best: 25, open: 3 } })).toContain(
			"open flips to join"
		);
	});

	test("Mines shows the coins of an open round, the others their best pay", () => {
		expect(seen("mines", { mines: { mine: null } })).toContain("Find the gems");
		const open = seen("mines", { mines: { mine: 40 } });
		expect(open).toContain("40");
		expect(open).toContain("in your open round");
		expect(seen("plinko", { plinko: { best: null } })).toContain("first ball");
		expect(seen("plinko", { plinko: { best: 2390 } })).toContain("23.90x");
		expect(seen("slide", { slide: { best: 731 } })).toContain("7.31x");
	});

	test("a countdown of days leaves out the seconds, so its line keeps its width", () => {
		expect(seen("lottery")).toMatch(DAYS_LEFT);
		expect(seen("lottery")).not.toMatch(SECONDS_LEFT);
	});

	test("ripe crops go before growing ones", () => {
		const farm = seen("farm", {
			farm: {
				me: { dripCap: 24, drips: 7, growing: 2, nextNeeds: 3, ready: 1 },
			},
		});
		expect(farm).toContain("ready to harvest");
		expect(farm).toContain("2 growing");
		expect(farm).toContain("water tank 7 of 24");
	});
});

describe("the card of the Christmas game", () => {
	/** A page made with `initial` that has read `live` since. */
	const page = (initial: ArcadeOverview | null, live?: ArcadeOverview) => {
		const client = new QueryClient();
		if (live) {
			client.setQueryData(["arcade", "overview"], live);
		}
		return renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<ArcadeOverviewProvider initial={initial}>
					<SleighCard />
				</ArcadeOverviewProvider>
			</QueryClientProvider>
		);
	};
	const closed: ArcadeOverview = { ...QUIET, sleigh: null };

	test("shows in December only", () => {
		expect(page(QUIET)).toContain("Smissmas Sleigh Run");
		expect(page(closed)).toBe("");
		expect(page(null)).toBe("");
	});

	test("leaves a page that was open when the year ended", () => {
		const closesAt = "2027-01-01T00:00:00.000Z";
		const december: ArcadeOverview = {
			...QUIET,
			sleigh: { best: null, closesAt, mine: null },
		};
		const lastSeconds = Date.parse("2026-12-31T23:59:55.000Z");
		expect(overviewPoll(december, lastSeconds)).toBe(6500);
		expect(page(december, december)).toContain("Smissmas Sleigh Run");
		expect(page(december, closed)).toBe("");
	});
});

describe("when the page reads the status again", () => {
	test("every 20 seconds while no countdown ends", () => {
		expect(overviewPoll(undefined, NOW)).toBe(20_000);
		expect(overviewPoll(QUIET, NOW)).toBe(20_000);
	});

	test("right after a countdown ends, and soon while the next round starts", () => {
		const draw = (seconds: number) =>
			overviewPoll(
				{
					...QUIET,
					jackpot: {
						coins: 40,
						drawAt: at(seconds),
						entered: false,
						players: 2,
					},
				},
				NOW
			);
		expect(draw(5)).toBe(6500);
		expect(draw(-3)).toBe(4000);
		expect(draw(-600)).toBe(20_000);

		// Low performance mode asks less often, but not later at a countdown.
		const page = globalThis.document;
		globalThis.document = {
			documentElement: { hasAttribute: () => true },
		} as unknown as Document;
		try {
			expect(draw(-600)).toBe(60_000);
			expect(draw(30)).toBe(31_500);
		} finally {
			globalThis.document = page;
		}
	});
});
