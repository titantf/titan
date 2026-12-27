import { afterAll, beforeAll, expect, test } from "bun:test";

import { cameBack, startSpot } from "./use-list-restore";

const kept = new Map<string, string>();
/** A window with only what is read here: the event that runs right now, and
 * what the tab keeps. */
const page: {
	event: { type: string } | undefined;
	sessionStorage: Pick<Storage, "getItem" | "removeItem">;
} = {
	event: undefined,
	sessionStorage: {
		getItem: (key) => kept.get(key) ?? null,
		removeItem: (key) => {
			kept.delete(key);
		},
	},
};
const before = Object.getOwnPropertyDescriptor(globalThis, "window");

beforeAll(() => {
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: page,
		writable: true,
	});
});

afterAll(() => {
	if (before) {
		Object.defineProperty(globalThis, "window", before);
	} else {
		Reflect.deleteProperty(globalThis, "window");
	}
});

test("a list the router draws while Back still runs came from Back", () => {
	expect(cameBack()).toBe(false);

	page.event = { type: "popstate" };
	expect(cameBack()).toBe(true);

	page.event = { type: "click" };
	expect(cameBack()).toBe(false);
});

test("Back goes to the old spot; a fresh visit forgets it for good", () => {
	const key = "titan:list:/workshop#submissions";
	kept.set(key, JSON.stringify({ pages: 3, y: 2400 }));
	expect(startSpot(key, true)).toEqual({ pages: 3, y: 2400 });

	expect(startSpot(key, false)).toBeNull();
	// Back to that fresh visit, which was never scrolled.
	expect(startSpot(key, true)).toBeNull();
});
