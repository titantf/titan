/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { startBackFirst } from "@/lib/back-first";

import { askOnBack } from "./back-guard";

const LIST = "/admin/items";
const EDITOR = "/admin/items/1";

/**
 * A tab at the last of `opened`. As on the site, its router listens long before
 * the page has something to lose, and writes the entry again when it draws it.
 */
function openTab(opened: string[], { knowsPlace = true } = {}) {
	const entries = [...opened];
	let at = entries.length - 1;
	const waiting: number[] = [];
	const navigation = Object.assign(new EventTarget(), {
		currentEntry: {
			get index() {
				return at;
			},
		},
	});
	const tab = Object.assign(new EventTarget(), {
		history: { go: (steps = 0) => waiting.push(steps) },
		location: {
			get pathname() {
				return (entries[at] ?? "").split("?")[0] ?? "";
			},
		},
		...(knowsPlace ? { navigation } : {}),
	});
	const asked: number[] = [];
	const routed: string[] = [];
	startBackFirst(tab);
	tab.addEventListener("popstate", () => {
		routed.push(entries[at] ?? "");
		navigation.dispatchEvent(
			Object.assign(new Event("currententrychange"), {
				navigationType: "replace",
			})
		);
	});
	const stop = askOnBack(tab, (steps) => asked.push(steps));

	/** One step lands; what it asks for lands after it, as in a browser. */
	const go = (steps: number) => {
		waiting.push(steps);
		for (let next = waiting.shift(); next; next = waiting.shift()) {
			if (entries[at + next] !== undefined) {
				at += next;
				tab.dispatchEvent(
					Object.assign(new Event("popstate"), { state: { __NA: true } })
				);
			}
		}
	};
	const push = (address: string) => {
		at += 1;
		entries.splice(at, entries.length, address);
		navigation.dispatchEvent(
			Object.assign(new Event("currententrychange"), { navigationType: "push" })
		);
	};
	return {
		address: () => entries[at],
		asked,
		entries,
		go,
		push,
		routed,
		stop,
	};
}

describe("Back with something that is not saved", () => {
	for (const knowsPlace of [true, false]) {
		const browser = knowsPlace ? "a new browser" : "an older browser";

		test(`asks, and stays on the page (${browser})`, () => {
			const tab = openTab([LIST, EDITOR], { knowsPlace });
			tab.go(-1);
			expect(tab.asked).toEqual([-1]);
			expect(tab.address()).toBe(EDITOR);
			expect(tab.routed).toEqual([]);
			// Stayed: the next Back asks again.
			tab.go(-1);
			expect(tab.asked).toEqual([-1, -1]);
			expect(tab.entries).toEqual([LIST, EDITOR]);
		});

		test(`one step leaves once it is let go (${browser})`, () => {
			const tab = openTab([LIST, EDITOR], { knowsPlace });
			tab.go(-1);
			tab.stop();
			tab.go(tab.asked[0] ?? 0);
			expect(tab.address()).toBe(LIST);
			expect(tab.routed).toEqual([LIST]);
			expect(tab.asked).toHaveLength(1);
		});

		test(`a drawer or a filter goes through (${browser})`, () => {
			const tab = openTab([LIST, `${EDITOR}?tab=a`], { knowsPlace });
			tab.push(`${EDITOR}?tab=a`);
			tab.push(`${EDITOR}?tab=b`);
			tab.go(-1);
			tab.go(-1);
			expect(tab.asked).toEqual([]);
			expect(tab.routed).toHaveLength(2);
			tab.go(-1);
			expect(tab.asked).toEqual([-1]);
			expect(tab.address()).toBe(`${EDITOR}?tab=a`);
		});

		test(`closing a dialog over the page goes through (${browser})`, () => {
			const tab = openTab([LIST, EDITOR], { knowsPlace });
			tab.push("/admin/applications/2");
			tab.go(-1);
			expect(tab.asked).toEqual([]);
			expect(tab.routed).toEqual([EDITOR]);
		});
	}

	test("Forward and a jump of two are undone the same way", () => {
		const tab = openTab(["/admin", LIST, EDITOR]);
		tab.go(-2);
		expect(tab.asked).toEqual([-2]);
		expect(tab.address()).toBe(EDITOR);

		const back = openTab([LIST]);
		back.push(EDITOR);
		back.go(-1);
		back.go(1);
		expect(back.asked).toEqual([1]);
		expect(back.address()).toBe(LIST);
	});

	test("a jump out of a drawer comes back to the drawer", () => {
		const tab = openTab([LIST, EDITOR]);
		tab.push(EDITOR);
		tab.go(-2);
		expect(tab.asked).toEqual([-2]);
		expect(tab.routed).toEqual([]);
		tab.stop();
		tab.go(-2);
		expect(tab.address()).toBe(LIST);
	});
});

test("nothing asks once it is saved, and the history is as it was", () => {
	const tab = openTab([LIST, EDITOR]);
	tab.stop();
	tab.go(-1);
	expect(tab.asked).toEqual([]);
	expect(tab.address()).toBe(LIST);
	expect(tab.entries).toEqual([LIST, EDITOR]);
});
