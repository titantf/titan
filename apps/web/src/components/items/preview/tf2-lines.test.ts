/// <reference types="bun" />

// The lines of a TF2 item's card (#1909).

import { expect, test } from "bun:test";

import { tf2Lines } from "./tf2-lines";

const texts = (...args: Parameters<typeof tf2Lines>) =>
	tf2Lines(...args).map(({ text }) => text);

test("a plain item has no lines", () => {
	expect(tf2Lines()).toEqual([]);
	expect(tf2Lines({}, null)).toEqual([]);
});

test("a weapon with everything says it all, in TF2's order", () => {
	expect(
		texts({
			effect: "Hot",
			festive: true,
			killstreak: true,
			killstreaker: "Fire Horns",
			notes: ["Quality: Strange", "Uncraftable"],
			sheen: "Team Shine",
			skin: "Night Owl (Factory New)",
			spells: ["Exorcism", "Squash Rockets"],
			style: 2,
		})
	).toEqual([
		"Unusual Effect: Hot",
		"Killstreaks Active",
		"Sheen: Team Shine",
		"Killstreaker: Fire Horns",
		"Halloween: Exorcism (spell only active during event)",
		"Halloween: Squash Rockets (spell only active during event)",
		"Festivized",
		"Skin: Night Owl (Factory New)",
		"Style: 2",
		"Quality: Strange",
		"Uncraftable",
	]);
});

test("a Strange weapon starts with its rank, its kills and its parts", () => {
	const parts = [
		{ count: 1234, name: "Robots Destroyed" },
		{ count: 0, name: "Headshot Kills" },
	];
	expect(texts({ effect: "Hot", strange: { kills: 1000, parts } })).toEqual([
		"Face-Melting, Kills: 1,000",
		"Robots Destroyed: 1,234",
		"Headshot Kills: 0",
		"Unusual Effect: Hot",
	]);
});

test("someone else's Strange weapon names its parts without numbers", () => {
	expect(texts({ strange: { parts: [{ name: "Critical Kills" }] } })).toEqual([
		"Strange Part: Critical Kills",
	]);
	expect(texts({ strange: { parts: [] } })).toEqual([]);
});

test("a hat's paint stands next to its paint spell", () => {
	expect(
		tf2Lines(
			{ effect: "Burning Flames", spells: ["Spectral Spectrum"] },
			{ color: 0x7e_7e_7e, name: "Aged Moustache Grey" }
		)
	).toEqual([
		{ text: "Unusual Effect: Burning Flames", tone: "unusual" },
		{
			text: "Halloween: Spectral Spectrum (spell only active during event)",
			tone: "positive",
		},
		{
			swatch: "#7e7e7e",
			text: "Paint Color: Aged Moustache Grey",
			tone: "neutral",
		},
	]);
});

test("a colour no paint can has is said by its code", () => {
	expect(texts({}, { color: 0x01_02_0a, name: null })).toEqual([
		"Paint Color: #01020A",
	]);
});
