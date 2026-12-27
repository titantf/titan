/// <reference types="bun" />

// All item pictures share one preview card. An item that had sent the focus
// into it earlier still listened to its keys, so Tab went round between two
// items for ever and never reached the rest of the page.

import { describe, expect, test } from "bun:test";

import { tabIntoCard } from "./card-tab";

const asElement = (target: EventTarget) => target as unknown as HTMLElement;

/** A page with one card of two buttons; `focused` is every focus in order. */
function page() {
	const focused: string[] = [];
	const button = (name: string) =>
		asElement(
			Object.assign(new EventTarget(), {
				focus: () => {
					focused.push(name);
				},
			})
		);
	const first = button("first");
	const last = button("last");
	const card = asElement(
		Object.assign(new EventTarget(), {
			querySelector: () => first,
			querySelectorAll: () => [first, last],
		})
	);
	const send = (
		at: HTMLElement,
		target: HTMLElement,
		type: "click" | "keydown",
		more: { detail?: number; key?: string; shiftKey?: boolean }
	) => {
		const event = Object.assign(new Event(type, { cancelable: true }), more);
		// The card hears what happens on its buttons.
		Object.defineProperty(event, "target", { value: target });
		at.dispatchEvent(event);
		return event;
	};
	const item = (name: string) => {
		const host = asElement(
			Object.assign(new EventTarget(), {
				focus: () => {
					focused.push(name);
				},
				matches: () => true,
				querySelector: () => null,
			})
		);
		return {
			stop: tabIntoCard(host, () => card),
			tab: () => send(host, host, "keydown", { key: "Tab" }),
		};
	};
	return {
		focused,
		item,
		onFirst: (key: string, shiftKey = false) =>
			send(card, first, "keydown", { key, shiftKey }),
		onLast: (key: string) => send(card, last, "keydown", { key }),
		press: () => send(card, first, "click", { detail: 0 }),
	};
}

describe("Tab through the item cards", () => {
	test("goes into the card, and past its last button on from the item", () => {
		const { focused, item, onLast } = page();
		const tag = item("tag");
		expect(tag.tab().defaultPrevented).toBe(true);
		expect(onLast("Tab").defaultPrevented).toBe(false);
		expect(focused).toEqual(["first", "tag"]);
	});

	test("only the item that sent the focus in gets it back", () => {
		const { focused, item, onLast } = page();
		const before = item("before");
		const after = item("after");
		before.tab();
		onLast("Tab");
		after.tab();
		onLast("Tab");
		expect(focused).toEqual(["first", "before", "first", "after"]);
	});

	test("an item the focus left by mouse no longer listens", () => {
		const { focused, item, onFirst } = page();
		const before = item("before");
		const after = item("after");
		before.tab();
		after.tab();
		onFirst("Escape");
		expect(focused).toEqual(["first", "first", "after"]);
	});

	test("Shift+Tab, Escape and a key press on a button go back", () => {
		const { focused, item, onFirst, press } = page();
		const tag = item("tag");
		tag.tab();
		expect(onFirst("Tab", true).defaultPrevented).toBe(true);
		tag.tab();
		onFirst("Escape");
		tag.tab();
		press();
		expect(focused).toEqual(["first", "tag", "first", "tag", "first", "tag"]);
	});

	test("an item that is gone does not end the visit of another", () => {
		const { focused, item, onLast } = page();
		const before = item("before");
		const after = item("after");
		before.tab();
		after.tab();
		before.stop();
		onLast("Tab");
		expect(focused).toEqual(["first", "first", "after"]);
	});
});
