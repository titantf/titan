// What may be published as a hint, and to whom.
import { describe, expect, test } from "bun:test";
import { LIVE_TOPICS, liveScopeOf } from "@hype/contracts/live";

import { hintEventOf, LiveHub } from "./hub";
import { oid } from "./test-helpers";

describe("hintEventOf", () => {
	test("a public topic goes to everyone, with a well-formed id only", () => {
		expect(hintEventOf({ id: "42", topic: "coinflips" })).toEqual({
			audience: { kind: "public" },
			id: "42",
			kind: "hint",
			topic: "coinflips",
		});
		expect(hintEventOf({ topic: "jackpot" })).toEqual({
			audience: { kind: "public" },
			kind: "hint",
			topic: "jackpot",
		});
		for (const id of ["", "a b", "x".repeat(65), "<script>", "a\nb", "é"]) {
			const event = hintEventOf({ id, topic: "servers" });
			expect(event).toEqual({
				audience: { kind: "public" },
				kind: "hint",
				topic: "servers",
			});
		}
	});

	test("an admin topic goes to admins only", () => {
		expect(hintEventOf({ id: oid(1), topic: "admin-game-sync" })).toEqual({
			audience: { kind: "admin" },
			id: oid(1),
			kind: "hint",
			topic: "admin-game-sync",
		});
	});

	test("an own topic goes to its users and is dropped without one", () => {
		expect(
			hintEventOf({ topic: "trades", users: [oid(1), null, oid(2), oid(1)] })
		).toEqual({
			audience: { kind: "users", userIds: [oid(1), oid(2)] },
			kind: "hint",
			topic: "trades",
		});
		expect(hintEventOf({ topic: "me", users: [] })).toBeNull();
		expect(hintEventOf({ topic: "me", users: [null, undefined] })).toBeNull();
		// Not a user id: never an audience.
		expect(hintEventOf({ topic: "me", users: ["*", "all", ""] })).toBeNull();
	});

	test("an own topic is never published as public or admin, whatever the spec says", () => {
		const forced = [
			{ topic: "me" },
			{ id: oid(1), topic: "orders" },
			{ everyone: false, topic: "challenges" },
		] as unknown as Parameters<typeof hintEventOf>[0][];
		for (const spec of forced) {
			expect(hintEventOf(spec)).toBeNull();
		}
		expect(hintEventOf({ everyone: true, topic: "challenges" })).toEqual({
			audience: { kind: "signed-in" },
			kind: "hint",
			topic: "challenges",
		});
	});

	test("a public or admin topic cannot be given users, and an unknown topic is dropped", () => {
		const forced = [
			{ topic: "servers", users: [oid(1)] },
			{ everyone: true, topic: "admin-rcon" },
			{ topic: "not-a-topic" },
		] as unknown as Parameters<typeof hintEventOf>[0][];
		for (const spec of forced) {
			expect(hintEventOf(spec)).toBeNull();
		}
	});

	test("every topic's audience follows its scope", () => {
		for (const topic of LIVE_TOPICS) {
			const scope = liveScopeOf(topic);
			const event =
				scope === "own"
					? hintEventOf({ topic, users: [oid(7)] } as never)
					: hintEventOf({ topic } as never);
			expect(event?.kind).toBe("hint");
			const kind = event?.kind === "hint" ? event.audience.kind : null;
			expect(kind).toBe(scope === "own" ? "users" : scope);
		}
	});

	test("a hint event holds a topic, an id and an audience, nothing else", () => {
		const event = hintEventOf({
			id: "7",
			topic: "coinflips",
			// A caller that passes more than the spec allows.
			...({ amount: 5000, steamId: "76561198000000001" } as object),
		});
		expect(Object.keys(event ?? {}).sort()).toEqual([
			"audience",
			"id",
			"kind",
			"topic",
		]);
	});
});

describe("LiveHub", () => {
	test("hint() publishes what is allowed and returns null otherwise", () => {
		const hub = new LiveHub(10);
		expect(hub.hint({ topic: "me", users: [] })).toBeNull();
		expect(hub.head()).toBe(0);
		expect(hub.hint({ topic: "jackpot" })?.seq).toBe(1);
		expect(hub.reset().event).toEqual({ kind: "reset" });
		expect(hub.head()).toBe(2);
	});
});
