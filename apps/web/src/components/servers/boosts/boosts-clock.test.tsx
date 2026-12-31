/// <reference types="bun" />
// When a boost is free again and how long its XP runs are times of the server:
// right on a PC whose clock is not.
import { afterEach, expect, test } from "bun:test";
import type { MyServerBoosts } from "@hype/contracts/server-boosts-rules";

import { learnServerClock } from "@/lib/server-clock";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { server } from "../server-fixtures";
import { MyBoosts } from "./my-boosts";
import { ServerBoostPanel } from "./server-boost-panel";

const MINUTE = 60_000;

/** The server's clock is `ms` ahead of this PC's. */
const serverAheadBy = (ms: number) =>
	learnServerClock(
		new Headers({ date: new Date(Date.now() + ms).toUTCString() }),
		true
	);
const inMs = (ms: number) => new Date(Date.now() + ms).toISOString();

/** The member's boost that is free again at `freeAt`. */
const boostsPage = (freeAt: string) => {
	const mine: MyServerBoosts = {
		boosts: [{ freeAt, placedAt: null, server: null, slot: 1 }],
		plus: true,
		servers: [],
	};
	return renderWithSwitches(<MyBoosts mine={mine} picked={null} />, null);
};
const serverPage = (xpEndsAt: string) =>
	renderWithSwitches(
		<ServerBoostPanel
			server={server(1, {
				boost: { boosts: 1, level: 1, mode: "play", players: [], xpEndsAt },
			})}
		/>,
		null
	);

afterEach(() => serverAheadBy(0));

test("a PC that is 10 minutes slow can place a boost that is free", () => {
	serverAheadBy(10 * MINUTE);
	const html = boostsPage(inMs(5 * MINUTE));
	expect(html).toContain("Ready to place.");
	expect(html).toContain("Place boost");
	expect(serverPage(inMs(5 * MINUTE))).toContain("are over");
});

test("a PC that is 10 minutes fast sees that a boost still waits and runs", () => {
	serverAheadBy(-10 * MINUTE);
	const html = boostsPage(inMs(-5 * MINUTE));
	expect(html).toContain("You can place it again in");
	expect(html).not.toContain("Place boost");
	expect(serverPage(inMs(-5 * MINUTE))).toContain("for everyone here");
});
