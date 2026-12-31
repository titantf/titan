import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { lostPicks } from "./lost-picks";
import { LostPicksNote } from "./lost-picks-note";
import type { PickerItem } from "./model";

const item = (id: string, blocked: string | null = null): PickerItem => ({
	blocked,
	id,
	image: "",
	name: `Hat ${id}`,
	quality: "Unique",
	type: "Hat",
});

describe("lostPicks", () => {
	const picked = [item("a"), item("b"), item("c")];

	test("names a pick that left the inventory and one that is blocked now", () => {
		const now = [item("a"), item("c", "Favourited.")];
		expect(
			lostPicks(picked, now).map(({ item: pick, reason }) => [pick.id, reason])
		).toEqual([
			["b", "No longer in your inventory."],
			["c", "Favourited."],
		]);
	});

	test("says nothing while the list loads, or when every pick is fine", () => {
		expect(lostPicks(picked, undefined)).toEqual([]);
		expect(lostPicks(picked, picked)).toEqual([]);
	});

	test("an empty inventory loses every pick", () => {
		expect(lostPicks(picked, [])).toHaveLength(3);
	});
});

describe("LostPicksNote", () => {
	const note = (lost: ReturnType<typeof lostPicks>) =>
		renderToStaticMarkup(
			<LostPicksNote lost={lost} onTakeOut={() => undefined} />
		);

	test("shows the name, the reason and a way to take it out", () => {
		const html = note(lostPicks([item("a")], []));
		expect(html).toContain("Hat a");
		expect(html).toContain("No longer in your inventory.");
		expect(html).toContain("Take it out");
	});

	test("shows nothing when nothing is lost", () => {
		expect(note([])).toBe("");
	});
});
