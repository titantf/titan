import { describe, expect, test } from "bun:test";

import { arcadeGateView } from "./arcade-gate-view";

const player = (bracket: string | null) =>
	({ age: { bracket } }) as Parameters<typeof arcadeGateView>[0];

describe("arcade age gate", () => {
	test("signed out: the Arcade landing adds the sign-in card, other pages show as before", () => {
		expect(arcadeGateView(null, "/arcade")).toBe("page-with-sign-in");
		expect(arcadeGateView(null, "/arcade/jackpot")).toBe("page");
		expect(arcadeGateView(null, "/arcade/jackpot/fair")).toBe("page");
	});

	test("while the viewer is still loading, the page shows", () => {
		expect(arcadeGateView(undefined, "/arcade")).toBe("page");
	});

	test("signed in without the 18+ answer: the question instead of the page", () => {
		expect(arcadeGateView(player(null), "/arcade")).toBe("question");
		expect(arcadeGateView(player("16plus"), "/arcade/coinflips")).toBe(
			"question"
		);
		expect(arcadeGateView({}, "/arcade")).toBe("question");
	});

	test("the provably fair pages stay readable", () => {
		expect(arcadeGateView(player(null), "/arcade/lottery/fair")).toBe("page");
	});

	test("18+ sees the page, and on the Arcade landing that they are confirmed; under 18 sees nothing", () => {
		expect(arcadeGateView(player("18plus"), "/arcade")).toBe("page-confirmed");
		expect(arcadeGateView(player("18plus"), "/arcade/jackpot")).toBe("page");
		expect(arcadeGateView(player("under18"), "/arcade/jackpot")).toBe(
			"nothing"
		);
	});
});
