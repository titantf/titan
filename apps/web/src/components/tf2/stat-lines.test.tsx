import { expect, test } from "bun:test";
import type { ItemStat } from "@hype/contracts/item-details";
import { renderToStaticMarkup } from "react-dom/server";

import { StatLines } from "./stat-lines";

const stats = (count: number): ItemStat[] =>
	Array.from({ length: count }, (_, at) => ({
		text: `+${at}% damage bonus`,
		tone: at % 2 ? "bad" : "good",
	}));

const html = (props: Parameters<typeof StatLines>[0]) =>
	renderToStaticMarkup(<StatLines {...props} />);

test("one line per stat, in the game's colours", () => {
	const text = html({ stats: stats(2) });
	expect(text.split("<li")).toHaveLength(3);
	expect(text).toContain("text-[#99ccff]");
	expect(text).toContain("text-[#ff4040]");
	expect(text).not.toContain("<button");
});

test("no mark in front of a stat, a screen reader still hears its tone (#1884)", () => {
	const text = html({ stats: stats(2) });
	expect(text).not.toContain("<svg");
	// A plain line follows its place: centred on an item card, else at the edge.
	expect(text).not.toContain("flex");
	expect(text.split(">Good: </span>")).toHaveLength(2);
	expect(text.split(">Bad: </span>")).toHaveLength(2);
	const plain = html({ stats: [{ text: "Banned", tone: "plain" }] });
	expect(plain).not.toContain("sr-only");
	expect(plain).not.toContain("rounded-full");
});

test("a long stat goes on in a second line, it is never cut", () => {
	const text = html({ max: 3, stats: stats(1) });
	expect(text).toContain("break-words");
	expect(text).not.toContain("truncate");
});

test("a long list folds on a phone and says how much is behind it", () => {
	const text = html({ stats: stats(9) });
	expect(text.split("<li")).toHaveLength(10);
	expect(text.split("max-sm:hidden")).toHaveLength(5);
	expect(text).toContain("Show 4 more stats");
});

test("a short place counts the rest instead", () => {
	const text = html({ max: 3, stats: stats(4) });
	expect(text.split("<li")).toHaveLength(4);
	expect(text).toContain("+1 more stat<");
	expect(text).not.toContain("<button");
});

test("nothing without stats", () => {
	expect(html({ stats: [] })).toBe("");
});
