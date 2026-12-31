/// <reference types="bun" />

// #1806: a click on a tile opened its window, and then the tile's preview
// card on top of it. A mouse press closes the card, also one still to open.

import { describe, expect, test } from "bun:test";

import {
	CARD_ONLY,
	closeOnMousePress,
	focusedByWindow,
	isUnderWindow,
	opensOnTap,
} from "./hover-press";

/** A tile's button: an event target with attributes is all that is used. */
function tile(...attributes: string[]) {
	const target = Object.assign(new EventTarget(), {
		hasAttribute: (name: string) => attributes.includes(name),
	});
	let closed = 0;
	const stop = closeOnMousePress(target as unknown as HTMLElement, () => {
		closed += 1;
	});
	return {
		closed: () => closed,
		press: (pointerType: string, button = 0) =>
			target.dispatchEvent(
				Object.assign(new Event("pointerdown"), { button, pointerType })
			),
		stop,
	};
}

describe("a press on a tile", () => {
	test("with the mouse closes the card", () => {
		const slot = tile();
		slot.press("mouse");
		expect(slot.closed()).toBe(1);
	});

	test("with a finger leaves the card to the long press", () => {
		const slot = tile();
		slot.press("touch");
		expect(slot.closed()).toBe(0);
	});

	test("with the right button keeps the card", () => {
		const slot = tile();
		slot.press("mouse", 2);
		expect(slot.closed()).toBe(0);
	});

	test("that has no other action keeps the card", () => {
		const picture = tile(CARD_ONLY);
		picture.press("mouse");
		expect(picture.closed()).toBe(0);
	});

	test("does nothing once the tile is gone", () => {
		const slot = tile();
		slot.stop();
		slot.press("mouse");
		expect(slot.closed()).toBe(0);
	});
});

describe("a finger's tap on a picture", () => {
	/** A picture in a button or link with this attribute, or in neither. */
	const inside = (attribute: string | null) =>
		({
			closest: () =>
				attribute === null
					? null
					: { hasAttribute: (name: string) => name === attribute },
		}) as unknown as Element;

	test("opens the card where the tile does nothing else", () => {
		expect(opensOnTap(inside(CARD_ONLY))).toBe(true);
	});

	test("is left to a tile or link with an action, and to a bare picture", () => {
		expect(opensOnTap(inside("href"))).toBe(false);
		expect(opensOnTap(inside(null))).toBe(false);
	});
});

describe("a tile under a window", () => {
	/** An element inside something that matches each of `selectors`. */
	const within = (...selectors: string[]) =>
		({
			closest: (selector: string) => (selectors.includes(selector) ? {} : null),
		}) as unknown as Element;
	const HIDDEN = '[aria-hidden="true"]';
	const INERT = "[data-base-ui-inert]";

	test("is one behind a modal window", () => {
		expect(isUnderWindow(within(HIDDEN, INERT))).toBe(true);
	});

	test("is not one behind a menu, a decorative picture or a free tile", () => {
		expect(isUnderWindow(within(INERT))).toBe(false);
		expect(isUnderWindow(within(HIDDEN))).toBe(false);
		expect(isUnderWindow(within())).toBe(false);
		expect(isUnderWindow(undefined)).toBe(false);
	});
});

describe("focus on a picture", () => {
	const before = new EventTarget();
	const inside = new EventTarget();
	const own = { contains: (from: unknown) => from === inside };
	const picture = (inWindow: boolean) =>
		({ closest: () => (inWindow ? own : null) }) as unknown as Element;

	test("that its opening window puts there keeps the card shut", () => {
		expect(focusedByWindow(picture(true), before)).toBe(true);
		expect(focusedByWindow(picture(true), null)).toBe(true);
	});

	test("that the player moves there inside the window opens the card", () => {
		expect(focusedByWindow(picture(true), inside)).toBe(false);
	});

	test("on a page opens the card", () => {
		expect(focusedByWindow(picture(false), before)).toBe(false);
		expect(focusedByWindow(picture(false), null)).toBe(false);
	});
});
