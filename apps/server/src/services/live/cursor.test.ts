// The sealed cursor of the live stream: it opens only for the seal that made
// it and shows nothing of the position it holds.
import { describe, expect, test } from "bun:test";

import { CursorSeal, LIVE_CURSOR_LENGTH, LIVE_CURSOR_MAX_SEQ } from "./cursor";
import { LiveHub } from "./hub";
import { oid } from "./test-helpers";

const CURSOR_SHAPE = /^[A-Za-z0-9_-]{22}$/u;

describe("the cursor seal", () => {
	test("a cursor opens to its position, for its own seal only", () => {
		const seal = new CursorSeal();
		const other = new CursorSeal();
		for (const seq of [0, 1, 255, 65_536, 123_456_789, LIVE_CURSOR_MAX_SEQ]) {
			const cursor = seal.seal(seq);
			expect(cursor).toMatch(CURSOR_SHAPE);
			expect(cursor.length).toBe(LIVE_CURSOR_LENGTH);
			expect(seal.open(cursor)).toBe(seq);
			expect(other.open(cursor)).toBeNull();
		}
	});

	test("two cursors of one position differ", () => {
		const seal = new CursorSeal();
		const cursors = new Set<string>();
		for (let i = 0; i < 200; i += 1) {
			cursors.add(seal.seal(41));
		}
		expect(cursors.size).toBe(200);
		for (const cursor of cursors) {
			expect(seal.open(cursor)).toBe(41);
		}
	});

	test("a changed, cut, padded or made-up cursor does not open", () => {
		const seal = new CursorSeal();
		const cursor = seal.seal(7);
		const flipped = `${cursor.slice(0, 5)}${cursor[5] === "A" ? "B" : "A"}${cursor.slice(6)}`;
		for (const bad of [
			flipped,
			cursor.slice(1),
			`${cursor}A`,
			` ${cursor.slice(1)}`,
			"0".repeat(LIVE_CURSOR_LENGTH),
			"A".repeat(LIVE_CURSOR_LENGTH),
			"00000000.7",
			"7",
			"",
			null,
			undefined,
		]) {
			expect(seal.open(bad)).toBeNull();
		}
	});

	test("a position outside the cursor's range is refused", () => {
		const seal = new CursorSeal();
		for (const seq of [-1, 1.5, LIVE_CURSOR_MAX_SEQ + 1, Number.NaN]) {
			expect(() => seal.seal(seq)).toThrow(RangeError);
		}
	});
});

describe("the hub's cursors", () => {
	test("hints a stream may not receive leave no trace a client can read", () => {
		const hub = new LiveHub();
		const before = hub.cursor();
		for (let i = 0; i < 25; i += 1) {
			hub.hint({ topic: "orders", users: [oid(i + 1)] });
		}
		const after = hub.cursor();
		// The positions are 0 and 25; the strings say neither, and a second
		// cursor of the same position is as different as one of another.
		expect(hub.parse(before)).toBe(0);
		expect(hub.parse(after)).toBe(25);
		for (const cursor of [before, after, hub.cursor(), hub.cursor(0)]) {
			expect(cursor).toMatch(CURSOR_SHAPE);
		}
		expect(new Set([before, after, hub.cursor(), hub.cursor(0)]).size).toBe(4);
	});

	test("a cursor of another hub, or ahead of this one, is not parsed", () => {
		const hub = new LiveHub();
		const other = new LiveHub();
		other.hint({ topic: "safe" });
		expect(hub.parse(other.cursor())).toBeNull();
		expect(hub.parse("00000000.0")).toBeNull();
		expect(hub.parse(null)).toBeNull();
		hub.hint({ topic: "safe" });
		expect(hub.parse(hub.cursor(1))).toBe(1);
		expect(hub.parse(hub.cursor(0))).toBe(0);
		expect(hub.parse(hub.cursor(2))).toBeNull();
	});
});
