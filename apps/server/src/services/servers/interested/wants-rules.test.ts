// Run: bun test src/services/servers/interested/wants-rules.test.ts
import { describe, expect, test } from "bun:test";

import {
	groupWants,
	type Listed,
	listOrder,
	type Sign,
	stillWanting,
	takesPart,
} from "./wants-rules";

const MAP = "map:pl_upward";
const sign = (
	userId: string,
	minute: number,
	more: Partial<Sign> = {}
): Sign => ({
	at: new Date(Date.UTC(2026, 11, 26, 12, minute)),
	by: "pick",
	steamId: `steam-${userId}`,
	target: MAP,
	userId,
	...more,
});
const listed = (
	count: number,
	at: number,
	on: Listed["state"]["on"] = null
): Listed => ({ at, state: { count, needed: 5, on } });

describe("groupWants", () => {
	test("a player who pressed and waits in the queue counts once", () => {
		const wants = groupWants([
			sign("b", 5, { by: "queue" }),
			sign("a", 3),
			sign("b", 1),
		]).get(MAP);
		expect(wants?.map(({ userId }) => userId)).toEqual(["b", "a"]);
		expect([...(wants?.[0]?.by ?? [])]).toEqual(["pick", "queue"]);
		expect(wants?.[0]?.at).toEqual(sign("b", 1).at);
	});

	test("one player can want two things", () => {
		const groups = groupWants([
			sign("a", 1),
			sign("a", 2, { target: "mode:mvm-x10" }),
		]);
		expect([...groups.keys()]).toEqual([MAP, "mode:mvm-x10"]);
	});
});

describe("stillWanting", () => {
	test("who plays it is out, unless their party looks for players", () => {
		const wants =
			groupWants([
				sign("a", 1),
				sign("b", 2, { by: "party" }),
				sign("c", 3, { by: "party", looking: true }),
			]).get(MAP) ?? [];
		const rest = stillWanting(wants, (steamId) => steamId !== "steam-a");
		expect(rest.map(({ userId }) => userId)).toEqual(["a", "c"]);
	});
});

describe("takesPart", () => {
	const wantBy = (...ways: Sign["by"][]) =>
		groupWants(ways.map((by, n) => sign("a", n, { by }))).get(MAP)?.[0];

	test("the party goes before the queue and the press", () => {
		expect(takesPart(wantBy("pick", "queue", "party"), false)).toBe("party");
		expect(takesPart(wantBy("pick", "queue"), false)).toBe("queue");
		expect(takesPart(wantBy("pick"), true)).toBe("pick");
	});

	test("on a server with it, or not at all", () => {
		expect(takesPart(undefined, true)).toBe("playing");
		expect(takesPart(undefined, false)).toBeNull();
	});
});

describe("listOrder", () => {
	test("own first, then the fewest still needed, then the newest", () => {
		const mine = listed(1, 1, "pick");
		const almost = listed(4, 2);
		const older = listed(2, 3);
		const newer = listed(2, 9);
		const enough = listed(8, 1);
		expect([older, almost, newer, mine, enough].sort(listOrder)).toEqual([
			mine,
			enough,
			almost,
			newer,
			older,
		]);
	});

	test("a game the player is in already is not theirs to wait for", () => {
		const playing = listed(1, 1, "playing");
		const other = listed(4, 1);
		expect([playing, other].sort(listOrder)).toEqual([other, playing]);
	});
});
