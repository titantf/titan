import { expect, test } from "bun:test";

import { weaponPagesOf } from "./weapon-pages";

const pageOf = weaponPagesOf([
	{ id: 45, name: "Force-a-Nature" },
	{ id: 205, name: "Rocket Launcher" },
]);

test("a weapon item leads to the page of its weapon", () => {
	expect(pageOf("random:205:soldier:Rare")).toBe("/weapons/rocket-launcher");
	expect(pageOf("giant:205:Giant Soldier's Rocket Launcher:Epic")).toBe(
		"/weapons/rocket-launcher"
	);
});

test("another look of a weapon is on the same page", () => {
	// 18 is the stock Rocket Launcher, 1078 the Festive Force-a-Nature.
	expect(pageOf("robot:18:Soldier:Common")).toBe("/weapons/rocket-launcher");
	expect(pageOf("giant:1078:Giant Scout")).toBe("/weapons/force-a-nature");
});

test("no page for a head, no key or a weapon that is not listed", () => {
	const keys = [
		"head:giant:3",
		"head:buster",
		"random:200:scout:Rare",
		"",
		null,
	];
	expect(keys.map(pageOf)).toEqual(keys.map(() => null));
	expect(pageOf(undefined)).toBeNull();
});
