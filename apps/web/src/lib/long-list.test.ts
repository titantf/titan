import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { longList } from "./long-list";

/** An element's `style`, as far as `longList` writes it. */
function styles() {
	const written: Record<string, string | undefined> = {};
	return {
		setProperty: (name: string, value: string) => {
			written[name] = value;
		},
		written,
	};
}

class Card {
	readonly offsetHeight: number;
	readonly style = styles();
	constructor(offsetHeight: number) {
		this.offsetHeight = offsetHeight;
	}
}

const real = {
	document: globalThis.document,
	HTMLElement: globalThis.HTMLElement,
	window: globalThis.window,
};
afterEach(() => {
	Object.assign(globalThis, real);
});

/** Opens a list with cards of these heights on `page`. */
function open(
	heights: number[],
	{ lite = true, page = "/maps", width = 650 } = {}
) {
	Object.assign(globalThis, {
		document: { documentElement: { hasAttribute: () => lite } },
		HTMLElement: Card,
		window: { location: { pathname: page } },
	});
	const cards = heights.map((height) => new Card(height));
	const style = styles();
	const leave = longList({
		children: cards,
		offsetWidth: width,
		style,
	} as unknown as HTMLElement);
	return {
		cards: cards.map(
			(card) => card.style.written["contain-intrinsic-block-size"]
		),
		leave,
		list: style.written,
	};
}

describe("the height of cards that low performance mode does not draw", () => {
	test("is the usual height of the list's first twelve cards", () => {
		expect(open([300, 320, 340]).list).toEqual({ "--long-card": "320px" });
		// The rest isn't drawn yet: its height is only the guess.
		expect(open([...new Array<number>(12).fill(300), 256, 256]).list).toEqual({
			"--long-card": "300px",
		});
	});

	test("leaves out a child without a height, such as a closed window", () => {
		expect(open([0, 300, 300]).list).toEqual({ "--long-card": "300px" });
		expect(open([]).list).toEqual({});
	});

	test("is each card's own height when you come back to the list", () => {
		open([232, 280, 0], { page: "/back" }).leave?.();
		// Not drawn again yet: only the heights from before are right.
		expect(open([232, 232, 232], { page: "/back" }).cards).toEqual([
			"auto 232px",
			"auto 280px",
			undefined,
		]);
	});

	test("is the guess again on another page, in another width, or with other cards", () => {
		open([232, 280], { page: "/left" }).leave?.();
		const none = [undefined, undefined];
		expect(open([232, 232], { page: "/other" }).cards).toEqual(none);
		expect(open([232, 232], { page: "/left", width: 400 }).cards).toEqual(none);
		expect(open([232], { page: "/left" }).cards).toEqual([undefined]);
	});

	test("measures nothing without low performance mode", () => {
		const { leave, list } = open([300], { lite: false });
		expect(list).toEqual({});
		expect(leave).toBeUndefined();
		expect(() => longList(null)).not.toThrow();
	});

	test("is the height that lite.css uses", () => {
		const css = readFileSync(join(import.meta.dir, "../lite.css"), "utf8");
		expect(css).toContain(
			"contain-intrinsic-block-size: auto var(--long-card, 16rem);"
		);
	});
});
