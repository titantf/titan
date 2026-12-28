/// <reference types="bun" />
import { expect, mock, test } from "bun:test";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { weaponCard } = await import("./weapon-model");

const ROCKET_LAUNCHER = {
	id: 18,
	name: "Rocket Launcher",
	obtainable: true,
	robots: { custom: 2, maps: 3, missions: 1, robots: 1200 },
};

test("shows the number and who carries it", () => {
	const card = weaponCard(ROCKET_LAUNCHER);
	expect(card.title).toBe("Rocket Launcher");
	expect(card.kind).toBe("Weapondex");
	expect(card.facts).toEqual([
		{ label: "Number", value: "#018" },
		{ label: "Robots", value: "1,200" },
		{ label: "Missions", value: "1" },
	]);
	expect(card.alt).toBe(
		"Rocket Launcher, weapon #018 in the titan.tf Weapondex: 1,200 robots in 1 mission"
	);
});

test("leaves the robots out when none carries it", () => {
	const card = weaponCard({ ...ROCKET_LAUNCHER, robots: null });
	expect(card.facts).toEqual([{ label: "Number", value: "#018" }]);
});

test("says when players can't get it", () => {
	const card = weaponCard({ ...ROCKET_LAUNCHER, obtainable: false });
	expect(card.alt).toEndWith("Players can't get it");
});

test("a weapon without a picture still has a card", () => {
	const card = weaponCard({ ...ROCKET_LAUNCHER, id: 999_999 });
	expect(card.art).toEqual({ kind: "item", src: null });
});
