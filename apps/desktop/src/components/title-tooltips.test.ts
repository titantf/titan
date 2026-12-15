import { describe, expect, test } from "bun:test";

import { liftTitle, placeTip, restoreTitle } from "./title-tooltips";

const view = { height: 700, width: 1000 };
const tip = { height: 28, width: 120 };

describe("placeTip", () => {
	test("centres the bubble above the element", () => {
		const place = placeTip(
			{ bottom: 230, left: 400, top: 200, width: 40 },
			tip,
			view
		);
		expect(place).toEqual({ left: 420 - 60, side: "top", top: 200 - 6 - 28 });
	});

	test("goes below when there is no room above", () => {
		const place = placeTip(
			{ bottom: 40, left: 400, top: 10, width: 40 },
			tip,
			view
		);
		expect(place.side).toBe("bottom");
		expect(place.top).toBe(46);
	});

	test("stays inside the window at both edges", () => {
		const at = (left: number) =>
			placeTip({ bottom: 230, left, top: 200, width: 20 }, tip, view).left;
		expect(at(0)).toBe(8);
		expect(at(980)).toBe(1000 - 8 - 120);
	});
});

/** `liftTitle`, failing the test when nothing was lifted. */
function lift(el: Parameters<typeof liftTitle>[0]) {
	const lifted = liftTitle(el);
	if (!lifted) {
		throw new Error("expected a title to lift");
	}
	return lifted;
}

/** The few Element members the helpers use. */
function fakeElement(attrs: Record<string, string>, text = "") {
	const map = new Map(Object.entries(attrs));
	return {
		attrs: map,
		getAttribute: (name: string) => map.get(name) ?? null,
		hasAttribute: (name: string) => map.has(name),
		removeAttribute: (name: string) => {
			map.delete(name);
		},
		setAttribute: (name: string, value: string) => {
			map.set(name, value);
		},
		textContent: text,
	};
}

describe("liftTitle and restoreTitle", () => {
	test("the title is off while shown and back afterwards", () => {
		const el = fakeElement({ title: "Verify" });
		const lifted = lift(el);
		expect(lifted.text).toBe("Verify");
		expect(el.attrs.has("title")).toBe(false);
		restoreTitle(el, lifted);
		expect(el.attrs.get("title")).toBe("Verify");
	});

	test("icon-only elements keep a name while lifted, and only then", () => {
		const icon = fakeElement({ title: "Uninstall" });
		const lifted = lift(icon);
		expect(icon.attrs.get("aria-label")).toBe("Uninstall");
		restoreTitle(icon, lifted);
		expect(icon.attrs.has("aria-label")).toBe(false);

		const labelled = fakeElement({
			"aria-label": "Repair Titan Core",
			title: "Repair",
		});
		restoreTitle(labelled, lift(labelled));
		expect(labelled.attrs.get("aria-label")).toBe("Repair Titan Core");

		const withText = fakeElement({ title: "Long server name" }, "Long serv…");
		liftTitle(withText);
		expect(withText.attrs.has("aria-label")).toBe(false);
	});

	test("a title React set meanwhile is not overwritten", () => {
		const el = fakeElement({ title: "Mark as read" });
		const lifted = lift(el);
		el.setAttribute("title", "Open on titan.tf");
		restoreTitle(el, lifted);
		expect(el.attrs.get("title")).toBe("Open on titan.tf");
	});

	test("an empty title shows nothing and stays", () => {
		const el = fakeElement({ title: "  " });
		expect(liftTitle(el)).toBeNull();
		expect(el.attrs.get("title")).toBe("  ");
	});
});
