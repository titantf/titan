/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import type { BattlepassDetail, RewardItem } from "@hype/contracts/progression";

// lib/seo reads the site origin from the env at load; tests have no varlock.
mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { BATTLEPASS_SLUG_RE, battlepassCard, battlepassSeo } = await import(
	"./battlepass-model"
);

const reward = (name: string, quality: string): RewardItem => ({
	description: "",
	id: name,
	image: "/assets/images/items/name_tag.png",
	key: name,
	name,
	quality,
});

const PASS: BattlepassDetail = {
	campaign: {
		banner: "https://media.titan.tf/pass.jpg",
		ended: false,
		endsAt: "2027-02-28T23:00:00.000Z",
		id: "p",
		name: "#ff0000Winter Tour",
		slug: "wintertour",
		startsAt: "2026-12-01T00:00:00.000Z",
	},
	levels: [
		{ items: [reward("Name Tag", "Rare")], level: 1 },
		{
			items: [reward("Golden Pan", "Mythic"), reward("Name Tag", "Rare")],
			level: 2,
		},
	],
	maxLevel: 2,
	progress: null,
};
const DURING = new Date("2026-12-25T00:00:00.000Z");

describe("battlepassCard", () => {
	test("shows the banner, what it gives and when it ends", () => {
		expect(battlepassCard(PASS, DURING)).toEqual({
			alt: "Winter Tour, a battle pass on titan.tf with 2 tiers and 3 rewards. Ends 28 Feb 2027.",
			art: { kind: "cover", src: "https://media.titan.tf/pass.jpg" },
			facts: [
				{ label: "Tiers", value: "2" },
				{ label: "Rewards", value: "3" },
				{ label: "Ends", value: "28 Feb 2027" },
			],
			kind: "Battle pass",
			text: "Rewards include Golden Pan and Name Tag.",
			title: "Winter Tour",
		});
	});

	test("without a banner it shows the rarest rewards, each once", () => {
		const { art } = battlepassCard(
			{ ...PASS, campaign: { ...PASS.campaign, banner: "" } },
			DURING
		);
		expect(art).toEqual({
			items: [
				{
					color: "rgb(255 215 0)",
					src: "/assets/images/items/name_tag.png",
				},
				{
					color: "rgb(0 142 193)",
					src: "/assets/images/items/name_tag.png",
				},
			],
			kind: "items",
		});
	});

	test("names a reward once when it comes in more than one quality", () => {
		const levels = ["Mythic", "Epic", "Rare"].map((quality, i) => ({
			items: [reward("Chest", quality)],
			level: i + 1,
		}));
		levels.push({ items: [reward("Name Tag", "Common")], level: 4 });
		expect(battlepassCard({ ...PASS, levels }, DURING).text).toBe(
			"Rewards include Chest and Name Tag."
		);
	});

	test("names the qualities when every reward has the same name", () => {
		const levels = ["Rare", "Epic", "Mythic", "Common"].map((quality, i) => ({
			items: [reward("Chest", quality)],
			level: i + 1,
		}));
		expect(battlepassCard({ ...PASS, levels }, DURING).text).toBe(
			"Rewards include Mythic Chest, Epic Chest and Rare Chest."
		);
	});

	test("the date follows the state", () => {
		const dateAt = (iso: string) =>
			battlepassCard(PASS, new Date(iso)).facts?.at(-1);
		expect(dateAt("2026-11-01T00:00:00.000Z")).toEqual({
			label: "Starts",
			value: "1 Dec 2026",
		});
		expect(dateAt("2027-03-01T00:00:00.000Z")).toEqual({
			label: "Ended",
			value: "28 Feb 2027",
		});
	});

	test("what is not known is left out", () => {
		const card = battlepassCard(
			{
				...PASS,
				campaign: { ...PASS.campaign, endsAt: "", startsAt: "" },
				levels: [],
			},
			DURING
		);
		expect(card.alt).toBe("Winter Tour, a battle pass on titan.tf.");
		expect(card.facts).toEqual([]);
		expect(card.text).toBeNull();
	});
});

test("battlepassSeo names the pass, its dates and its best rewards", () => {
	expect(battlepassSeo(PASS)).toEqual({
		description:
			"Winter Tour battle pass, 1 Dec 2026 to 28 Feb 2027: 2 tiers and 3 rewards, among them Golden Pan and Name Tag.",
		title: "Winter Tour · Battle Pass",
	});
});

test("BATTLEPASS_SLUG_RE takes a slug and no path", () => {
	expect(BATTLEPASS_SLUG_RE.test("wintertour")).toBe(true);
	for (const bad of ["", "a/b", "../admin", "a".repeat(65)]) {
		expect(BATTLEPASS_SLUG_RE.test(bad)).toBe(false);
	}
});
