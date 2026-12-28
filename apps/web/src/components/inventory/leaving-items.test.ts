/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { createLeaving } from "./leaving-items";

describe("items that quicksell and quick delete take out", () => {
	test("the first item stays locked while the next one is sold", () => {
		const leaving = createLeaving();
		expect(leaving.take("a")).toBe(true);
		expect(leaving.take("b")).toBe(true);
		expect(leaving.take("a")).toBe(false);
		expect([...leaving.view()]).toEqual(["a", "b"]);
	});

	test("a failed one can be pressed again, the others stay locked", () => {
		const leaving = createLeaving();
		leaving.take("a");
		leaving.take("b");
		leaving.release("a");
		expect([...leaving.view()]).toEqual(["b"]);
		expect(leaving.take("a")).toBe(true);
	});

	test("the page hears of a change, and only of a change", () => {
		const leaving = createLeaving();
		let heard = 0;
		const stop = leaving.subscribe(() => {
			heard += 1;
		});
		leaving.take("a");
		leaving.take("a");
		leaving.release("other");
		expect(heard).toBe(1);
		stop();
		leaving.release("a");
		expect(heard).toBe(1);
	});
});
